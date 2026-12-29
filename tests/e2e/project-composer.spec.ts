import { z } from "zod";
import { expect, test } from "./fixtures/remote-workspace";
import { openApp, reloadApp } from "./helpers/app";
import { execRemoteSsh } from "./helpers/remote-codex";
import { sendRealtimeRequest } from "./helpers/realtime";
import {
  installRealtimeSocketProbe,
  realtimeClientMessageCount,
  waitForRealtimeClientMessage,
} from "./helpers/realtime-socket-probe";
import { shellQuote } from "../../server/utils/gateway/infra/ssh/shell";

test("a delayed real upload cannot enter another project's draft", async ({
  page,
  remoteWorkspace,
}) => {
  test.setTimeout(6 * 60_000);
  await openApp(page, { interceptRealtime: false });
  const root = `/tmp/project-upload-scope-${Date.now()}`;
  await execRemoteSsh(remoteWorkspace.remote, `mkdir -p '${root}/first' '${root}/second'`);
  let releaseUpload = () => {};
  let markUploadReady = () => {};
  let uploadedPath = "";
  const uploadGate = new Promise<void>((resolve) => {
    releaseUpload = resolve;
  });
  const uploadReady = new Promise<void>((resolve) => {
    markUploadReady = resolve;
  });
  await page.route("**/api/uploads?**", async (route) => {
    const response = await route.fetch();
    const files = z
      .object({ files: z.array(z.object({ path: z.string() })) })
      .parse(await response.json());
    uploadedPath = files.files[0]!.path;
    markUploadReady();
    await uploadGate;
    await route.fulfill({ response });
  });
  try {
    const { host, project: first } = await remoteWorkspace.provision({
      remotePath: `${root}/first`,
    });
    const second = await remoteWorkspace.addProject(
      host.id,
      "Second upload project",
      `${root}/second`,
    );
    await page.getByTestId(`project-button-${first.remotePath}`).click();
    const editor = page.getByPlaceholder("输入后续修改要求");
    await editor.fill("First upload draft");
    await page.getByRole("button", { name: "附加文件或图片" }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: "scoped-upload.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("scope-bound upload"),
    });
    await uploadReady;
    await expect(page.getByTestId("send-turn-button")).toBeDisabled();
    await page.getByTestId(`project-button-${second.remotePath}`).click();
    await editor.fill("Second upload draft");
    releaseUpload();
    await expect(page.getByRole("button", { name: "附加文件或图片" })).toBeEnabled();
    await expect(page.getByText("scoped-upload.txt", { exact: true })).toBeHidden();
    await expect(editor).toHaveAttribute("data-value", "Second upload draft");
    await page.getByTestId(`project-button-${first.remotePath}`).click();
    await expect(editor).toHaveAttribute("data-value", "First upload draft");
    await expect(page.getByRole("button", { name: "移除附件" })).toBeVisible();
  } finally {
    releaseUpload();
    if (uploadedPath !== "")
      await execRemoteSsh(
        remoteWorkspace.remote,
        `rm -- ${shellQuote(uploadedPath)} && rmdir -- ${shellQuote(uploadedPath.slice(0, uploadedPath.lastIndexOf("/")))}`,
      );
    await execRemoteSsh(remoteWorkspace.remote, `rm -rf '${root}'`);
  }
});

test("sends the first message directly from a project and restores it in another browser", async ({
  page,
  context,
  remoteWorkspace,
}) => {
  test.setTimeout(6 * 60_000);
  await installRealtimeSocketProbe(page);
  await openApp(page, { interceptRealtime: false });
  const { host, project } = await remoteWorkspace.provision();
  const existingThreadId = await remoteWorkspace.startThread(project.remotePath);
  await page.getByTestId(`project-button-${project.remotePath}`).click();
  await expect(page.getByTestId("project-thread-list")).toBeVisible();
  const editor = page.getByPlaceholder("输入后续修改要求");
  const send = page.getByTestId("send-turn-button");
  await expect(send).toBeDisabled();
  await editor.fill("   ");
  await expect(send).toBeDisabled();
  const marker = `project-first-${Date.now()}`;
  const text = `不要调用工具，只回复 ${marker}`;
  await editor.fill(text);
  await expect(send).toBeEnabled();
  const offset = await realtimeClientMessageCount(page);
  await send.click();
  const started = await waitForRealtimeClientMessage(page, "thread.start", offset);
  expect(started).toMatchObject({ hostId: host.id, cwd: project.remotePath, provider: "codex" });
  expect(started.model).toBeUndefined();
  expect(started.effort).toBeUndefined();
  const turn = await waitForRealtimeClientMessage(page, "turn.start", offset);
  expect(turn).toMatchObject({ hostId: host.id, cwd: project.remotePath, text });
  expect(turn.model).toBeUndefined();
  expect(turn.effort).toBeUndefined();
  const threadId = z.string().min(1).parse(turn.threadId);
  expect(threadId).not.toBe(existingThreadId);
  await expect.poll(() => new URL(page.url()).searchParams.get("threadId")).toBe(threadId);
  await expect(page.getByTestId("chat-scroll-area").locator(".is-assistant").last()).toContainText(
    marker,
    { timeout: 180_000 },
  );
  await expect(send).toHaveAttribute("aria-label", "已完成", { timeout: 180_000 });
  await expect(page.locator(".thread-user-message").filter({ hasText: text })).toHaveCount(1);
  expect(
    await page.evaluate(
      (offset) =>
        (window.__gatewayRealtimeProbe?.messages ?? [])
          .slice(offset)
          .filter((message) => message.type === "thread.start").length,
      offset,
    ),
  ).toBe(1);
  const other = await context.newPage();
  await openApp(other, { resetConfig: false, interceptRealtime: false });
  await other.getByTestId(`thread-button-${threadId}`).click();
  await expect(other.getByTestId("chat-scroll-area").locator(".is-assistant").last()).toContainText(
    marker,
  );
  await reloadApp(page);
  await expect(page.locator(".thread-user-message").filter({ hasText: text })).toHaveCount(1);
  await expect(page.getByTestId(`thread-button-${threadId}`)).toBeVisible();
});

test("mobile Enter creates a thread with the chosen model and an uploaded first-message attachment", async ({
  page,
  remoteWorkspace,
}) => {
  test.setTimeout(6 * 60_000);
  await installRealtimeSocketProbe(page);
  await openApp(page, { interceptRealtime: false });
  const { host, project } = await remoteWorkspace.provision();
  await page.setViewportSize({ width: 390, height: 844 });
  const model = z.string().min(1).parse(remoteWorkspace.remote.testModel);
  await page.getByTestId("model-select").click();
  await page.getByTestId(`model-option-${model}`).click();
  await page.getByTestId("model-selector-close").click();
  await expect(page.getByRole("button", { name: "附加文件或图片" })).toBeEnabled();
  await page.getByRole("button", { name: "附加文件或图片" }).click();
  const uploaded = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/uploads" && response.request().method() === "POST",
  );
  await page.locator('input[type="file"]').setInputFiles({
    name: "first-message.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("first-message attachment"),
  });
  const uploadResponse = await uploaded;
  expect(uploadResponse.ok()).toBe(true);
  const file = z
    .object({
      files: z.array(
        z.object({
          path: z.string(),
          name: z.string(),
          size: z.number(),
          mimeType: z.string().nullable(),
          isImage: z.boolean(),
        }),
      ),
    })
    .parse(await uploadResponse.json()).files[0]!;
  try {
    // A transfer card shows the filename before the remote attachment is ready.
    await expect(page.getByRole("button", { name: "移除附件" })).toBeVisible();
    await expect(page.getByText(file.name, { exact: true })).toBeVisible();
    const marker = `mobile-first-${Date.now()}`;
    const editor = page.getByPlaceholder("输入后续修改要求");
    await editor.fill(`无需读取附件，不要调用工具，只回复 ${marker}`);
    const offset = await realtimeClientMessageCount(page);
    await expect(page.getByTestId("send-turn-button")).toBeEnabled();
    await editor.press("Enter");
    const started = await waitForRealtimeClientMessage(page, "thread.start", offset);
    expect(started).toMatchObject({ hostId: host.id, cwd: project.remotePath, model });
    const turn = await waitForRealtimeClientMessage(page, "turn.start", offset);
    expect(turn).toMatchObject({
      hostId: host.id,
      cwd: project.remotePath,
      model,
      files: [expect.objectContaining(file)],
    });
    const threadId = z.string().min(1).parse(turn.threadId);
    await expect(
      page.getByTestId("chat-scroll-area").locator(".is-assistant").last(),
    ).toContainText(marker, { timeout: 180_000 });
    await expect
      .poll(
        async () => {
          const response = await sendRealtimeRequest(page, {
            type: "thread.attachments.list",
            requestId: "project-first-attachment",
            hostId: host.id,
            threadId,
          });
          if (response.type !== "thread.attachments.page") throw new Error("Expected attachments");
          return response.data;
        },
        { timeout: 30_000 },
      )
      .toEqual([expect.objectContaining({ attachmentType: "file", identityKey: file.path })]);
    await expect(editor).toHaveAttribute("data-value", "");
  } finally {
    await execRemoteSsh(
      remoteWorkspace.remote,
      `rm -- ${shellQuote(file.path)} && rmdir -- ${shellQuote(file.path.slice(0, file.path.lastIndexOf("/")))}`,
    );
  }
});

test("switching projects during creation keeps separate drafts and never sends into the new selection", async ({
  page,
  remoteWorkspace,
}) => {
  test.setTimeout(6 * 60_000);
  let releaseStarted = () => {};
  let markStartedReady = () => {};
  const startedGate = new Promise<void>((resolve) => {
    releaseStarted = resolve;
  });
  const startedReady = new Promise<void>((resolve) => {
    markStartedReady = resolve;
  });
  let holdStarted = true;
  await page.routeWebSocket("**/api/realtime", (route) => {
    const upstream = route.connectToServer();
    route.onMessage((raw) => upstream.send(raw));
    upstream.onMessage((raw) => {
      if (
        holdStarted &&
        typeof raw === "string" &&
        z.object({ type: z.literal("thread.started") }).safeParse(JSON.parse(raw)).success
      ) {
        holdStarted = false;
        markStartedReady();
        void startedGate.then(() => route.send(raw));
        return;
      }
      route.send(raw);
    });
  });
  await installRealtimeSocketProbe(page);
  await openApp(page, { interceptRealtime: false });
  const root = `/tmp/project-composer-${Date.now()}`;
  await execRemoteSsh(remoteWorkspace.remote, `mkdir -p '${root}/first' '${root}/second'`);
  try {
    const { host, project: first } = await remoteWorkspace.provision({
      remotePath: `${root}/first`,
    });
    const second = await remoteWorkspace.addProject(host.id, "Second", `${root}/second`);
    const editor = page.getByPlaceholder("输入后续修改要求");
    await editor.fill("Draft for the second project");
    await page.getByTestId(`project-button-${first.remotePath}`).click();
    await expect(editor).toHaveAttribute("data-value", "");
    const firstDraft = "Draft for the first project";
    await editor.fill(firstDraft);
    const offset = await realtimeClientMessageCount(page);
    await page.getByTestId("send-turn-button").click();
    await startedReady;
    await expect(page.getByTestId("send-turn-button")).toBeDisabled();
    await page.keyboard.press("Enter");
    await page.getByTestId(`project-button-${second.remotePath}`).click();
    await expect(editor).toHaveAttribute("data-value", "Draft for the second project");
    releaseStarted();
    await expect(editor).toBeEnabled();
    expect(
      await page.evaluate(
        (offset) =>
          (window.__gatewayRealtimeProbe?.messages ?? [])
            .slice(offset)
            .filter((message) => message.type === "turn.start").length,
        offset,
      ),
    ).toBe(0);
    expect(
      await page.evaluate(
        (offset) =>
          (window.__gatewayRealtimeProbe?.messages ?? [])
            .slice(offset)
            .filter((message) => message.type === "thread.start").length,
        offset,
      ),
    ).toBe(1);
    await expect.poll(() => new URL(page.url()).searchParams.get("cwd")).toBe(second.remotePath);
    expect(new URL(page.url()).searchParams.get("threadId")).toBeNull();
    await page.getByTestId(`project-button-${first.remotePath}`).click();
    await expect(editor).toHaveAttribute("data-value", firstDraft);
    await expect(page.getByTestId("send-turn-button")).toBeEnabled();
  } finally {
    releaseStarted();
    await execRemoteSsh(remoteWorkspace.remote, `rm -rf '${root}'`);
  }
});
