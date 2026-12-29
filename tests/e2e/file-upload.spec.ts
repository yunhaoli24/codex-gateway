import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { expect, test } from "./fixtures/remote-workspace";
import { authenticatedFetch, openApp, resetGatewayConfig } from "./helpers/app";
import { execRemoteSsh } from "./helpers/remote-codex";
import { shellQuote } from "../../server/utils/gateway/infra/ssh/shell";
import { transferTaskSchema } from "../../shared/transfer-task";

test("uploads files, downloads their folder and deletes it without following symlinks", async ({
  page,
  remoteWorkspace,
}) => {
  await openApp(page, { interceptRealtime: false });
  const name = `file-upload-${Date.now()}`;
  const root = `/home/${remoteWorkspace.remote.username}/${name}`;
  const folder = `${root}/folder with spaces`;
  const outside = `${root}-outside`;
  await execRemoteSsh(
    remoteWorkspace.remote,
    [
      `mkdir -p ${shellQuote(`${folder}/nested/empty`)} ${shellQuote(outside)}`,
      `printf 'hello\\n' > ${shellQuote(`${folder}/nested/.hidden.txt`)}`,
      `printf 'private' > ${shellQuote(`${outside}/private.txt`)}`,
      `ln -s ${shellQuote(outside)} ${shellQuote(`${folder}/escape`)}`,
      `ln -s ${shellQuote(`${outside}/private.txt`)} ${shellQuote(`${folder}/link.txt`)}`,
    ].join(" && "),
  );
  const directory = folder;
  const { host, project } = await remoteWorkspace.provision({ remotePath: root });
  const threadId = await remoteWorkspace.startThread(project.remotePath);
  try {
    await page.locator('[data-testid="workspace-dock-tab"][data-panel-kind="files"]').click();
    const tree = page.getByTestId("remote-file-tree");
    const folderRow = tree.locator(`[data-file-path="${folder}"]`);
    await folderRow.click();
    await test.step("upload by picker and folder drop without overwriting", async () => {
      const selected = {
        name: "picked.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("picker bytes\n"),
      };
      const picker = page.waitForEvent("filechooser");
      await tree.getByRole("button", { name: "上传文件", exact: true }).click();
      await (await picker).setFiles([selected]);
      const progress = page.getByTestId("workspace-upload-progress");
      await expect(progress).toBeVisible();
      await expect(progress.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
      await expect(tree.locator(`[data-file-path="${directory}/picked.txt"]`)).toBeVisible();
      await expect(progress.getByText("上传完成", { exact: true })).toBeVisible();
      await expect(progress.getByText("已上传 1/1 个文件", { exact: true })).toBeVisible();
      // Upload details live in a dismissible overlay, leaving the directory list in place.
      await expect(tree.getByRole("progressbar")).toHaveCount(0);
      await progress.getByRole("button", { name: "关闭", exact: true }).click();
      await expect(progress).not.toBeVisible();
      await tree.getByRole("button", { name: "上传文件", exact: true }).click();
      await expect(progress.getByText(selected.name, { exact: true })).toBeVisible();
      const duplicatePicker = page.waitForEvent("filechooser");
      await progress.getByRole("button", { name: "选择文件", exact: true }).click();
      await (await duplicatePicker).setFiles([selected]);
      await expect(
        progress.getByText("文件已存在，请使用其他文件名", { exact: true }),
      ).toBeVisible();
      await progress.getByRole("button", { name: "关闭", exact: true }).click();
      expect(
        (
          await execRemoteSsh(
            remoteWorkspace.remote,
            `cat ${shellQuote(`${directory}/picked.txt`)}`,
          )
        ).stdout,
      ).toBe("picker bytes\n");

      const transfer = await page.evaluateHandle(() => {
        const data = new DataTransfer();
        data.items.add(
          new File([new Uint8Array([0, 1, 2, 255])], "dropped.bin", {
            type: "application/octet-stream",
          }),
        );
        data.items.add(
          new File([new Uint8Array(8 * 1024 * 1024), "second file"], "second.txt", {
            type: "text/plain",
          }),
        );
        return data;
      });
      await folderRow.dispatchEvent("dragover", { dataTransfer: transfer });
      await expect(folderRow).toHaveAttribute("data-upload-target", "true");
      await folderRow.dispatchEvent("drop", { dataTransfer: transfer });
      await expect(tree.locator(`[data-file-path="${directory}/dropped.bin"]`)).toBeVisible();
      await expect(tree.locator(`[data-file-path="${directory}/second.txt"]`)).toBeVisible();
      await expect(progress.getByText("已上传 2/2 个文件", { exact: true })).toBeVisible();
      await progress.getByRole("button", { name: "关闭", exact: true }).click();
      expect(
        (
          await execRemoteSsh(
            remoteWorkspace.remote,
            `od -An -tu1 ${shellQuote(`${directory}/dropped.bin`)}`,
          )
        ).stdout.trim(),
      ).toMatch(/0\s+1\s+2\s+255/);
      expect(
        (
          await execRemoteSsh(
            remoteWorkspace.remote,
            `tail -c 11 ${shellQuote(`${directory}/second.txt`)}`,
          )
        ).stdout,
      ).toBe("second file");
      await transfer.dispose();
    });
    await test.step("download a ZIP with the uploaded files and hidden entries", async () => {
      await folderRow.click({ button: "right" });
      const downloadPromise = page.waitForEvent("download");
      await page.getByRole("menuitem", { name: "将文件夹下载为 ZIP" }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe("folder with spaces.zip");
      const files = unzipSync(await readFile(await download.path()));
      expect(Object.keys(files).sort()).toEqual([
        "folder with spaces/",
        "folder with spaces/dropped.bin",
        "folder with spaces/nested/",
        "folder with spaces/nested/.hidden.txt",
        "folder with spaces/nested/empty/",
        "folder with spaces/picked.txt",
        "folder with spaces/second.txt",
      ]);
      expect(Buffer.from(files["folder with spaces/nested/.hidden.txt"] ?? []).toString()).toBe(
        "hello\n",
      );

      await page.getByRole("button", { name: "传输中心" }).click();
      const again = page.waitForEvent("download");
      await page.getByRole("button", { name: "保存到本地" }).first().click();
      expect(await readFile(await (await again).path())).toEqual(
        await readFile(await download.path()),
      );
      await page.keyboard.press("Escape");
      for (const path of [outside, `${folder}/escape`]) {
        const query = new URLSearchParams({ hostId: String(host.id), rootPath: root, path });
        const response = await page.request.post(`/api/transfers/download?${query}`, {
          headers: {
            authorization: `Bearer ${await page.evaluate(() =>
              localStorage.getItem("codex-gateway-auth-token"),
            )}`,
          },
        });
        expect(response.status()).toBe(403);
      }
    });
    await test.step("enforce remote path, size and concurrent write limits", async () => {
      // Exercise the authenticated HTTP boundary too: forged destinations, symlinks, duplicate
      // names and concurrent requests must not escape the project or replace existing bytes.
      const upload = async (
        path: string,
        fileName: string,
        contents: string | number,
        claimedRoot = root,
      ) => {
        const result = await page.evaluate(
          async (input) => {
            const form = new FormData();
            const contents =
              typeof input.contents === "number" ? new Uint8Array(input.contents) : input.contents;
            form.append("files", new File([contents], input.fileName));
            const query = new URLSearchParams({
              hostId: String(input.hostId),
              rootPath: input.root,
              path: input.path,
            });
            const response = await fetch(`/api/remote/uploads?${query}`, {
              method: "POST",
              headers: {
                authorization: `Bearer ${localStorage.getItem("codex-gateway-auth-token")}`,
              },
              body: form,
            });
            return { status: response.status, body: await response.text() };
          },
          { hostId: host.id, root: claimedRoot, path, fileName, contents },
        );
        if (result.status !== 202) return { status: result.status, files: [] };
        let task = transferTaskSchema.parse(JSON.parse(result.body));
        await expect
          .poll(
            async () => {
              task = await authenticatedFetch(page, { url: `/api/transfers/${task.id}` }, (value) =>
                transferTaskSchema.parse(value),
              );
              return task.phase;
            },
            { timeout: 60000 },
          )
          .toMatch(/^(complete|failed)$/);
        return { status: result.status, files: task.files };
      };
      const maximumBytes =
        Number(process.env.CODEX_GATEWAY_MAX_UPLOAD_FILE_MIB ?? 25) * 1024 * 1024;
      const maximum = await upload(directory, "maximum.bin", maximumBytes);
      expect(maximum.status).toBe(202);
      expect(maximum.files).toMatchObject([
        { name: "maximum.bin", path: `${directory}/maximum.bin` },
      ]);
      expect(
        (
          await execRemoteSsh(
            remoteWorkspace.remote,
            `stat -c %s ${shellQuote(`${directory}/maximum.bin`)}`,
          )
        ).stdout.trim(),
      ).toBe(String(maximumBytes));
      expect((await upload(directory, "oversized.bin", maximumBytes + 1)).status).toBe(413);
      expect(
        (
          await execRemoteSsh(
            remoteWorkspace.remote,
            `find ${shellQuote(directory)} -name oversized.bin`,
          )
        ).stdout,
      ).toBe("");
      const duplicate = await upload(directory, "picked.txt", "must not replace");
      expect(duplicate.status).toBe(202);
      expect(duplicate.files[0]).toMatchObject({
        name: "picked.txt",
        error: "remoteFileAlreadyExists",
      });
      for (const path of [outside, `${root}/../${name}-outside`, `${directory}/escape`]) {
        expect((await upload(path, "forbidden.txt", "outside")).status).toBe(403);
      }
      expect((await upload(outside, "forbidden.txt", "outside", outside)).status).toBe(403);
      await authenticatedFetch(
        page,
        {
          url: "/api/projects",
          method: "POST",
          body: {
            hostId: host.id,
            name: "000-parent-project",
            remotePath: `/home/${remoteWorkspace.remote.username}`,
          },
        },
        () => undefined,
      );
      expect((await upload(`${directory}/escape`, "forbidden.txt", "outside")).status).toBe(403);
      const concurrent = await Promise.all([
        upload(directory, "race.txt", "first"),
        upload(directory, "race.txt", "second"),
      ]);
      expect(concurrent.map((result) => result.status)).toEqual([202, 202]);
      expect(concurrent.filter((result) => result.files[0]?.error === null)).toHaveLength(1);
      expect(
        concurrent.filter((result) => result.files[0]?.error === "remoteFileAlreadyExists"),
      ).toHaveLength(1);
      expect(
        (
          await execRemoteSsh(
            remoteWorkspace.remote,
            `cat ${shellQuote(`${directory}/picked.txt`)}`,
          )
        ).stdout,
      ).toBe("picker bytes\n");
      expect(
        (
          await execRemoteSsh(
            remoteWorkspace.remote,
            `find ${shellQuote(outside)} -type f -printf "%f"`,
          )
        ).stdout,
      ).toBe("private.txt");
      expect(
        (
          await execRemoteSsh(
            remoteWorkspace.remote,
            `find ${shellQuote(directory)} -name '.codex-gateway-upload-*'`,
          )
        ).stdout,
      ).toBe("");
    });
    await test.step("delete the folder and close its file tab", async () => {
      await tree.getByText("nested", { exact: true }).click();
      const nestedFile = `${folder}/nested/.hidden.txt`;
      await tree.getByText(".hidden.txt", { exact: true }).click();
      const fileTab = page.locator(
        `[data-testid="file-workspace-tab"][data-file-path="${nestedFile}"]`,
      );
      await expect(fileTab).toBeVisible();

      await folderRow.click({ button: "right" });
      await page.getByRole("menuitem", { name: "删除文件夹" }).click();
      await expect(page.getByRole("alertdialog")).toContainText(folder);
      await page.getByRole("button", { name: "永久删除" }).click();
      await expect(folderRow).toHaveCount(0);
      await expect(fileTab).toHaveCount(0);
      await execRemoteSsh(
        remoteWorkspace.remote,
        `test ! -e ${shellQuote(folder)} && test -f ${shellQuote(`${outside}/private.txt`)}`,
      );
    });
    await page.reload();
    await page.getByRole("button", { name: "传输中心" }).click();
    await expect(
      page.getByTestId("workspace-upload-progress").getByText("dropped.bin", { exact: true }),
    ).toBeVisible();
  } finally {
    try {
      await authenticatedFetch(
        page,
        { url: "/api/e2e/archive-threads", method: "POST", body: { hostId: host.id, threadId } },
        () => undefined,
      );
    } finally {
      await execRemoteSsh(
        remoteWorkspace.remote,
        `rm -rf -- ${shellQuote(root)} ${shellQuote(outside)}`,
      );
      await resetGatewayConfig(page);
    }
  }
});
