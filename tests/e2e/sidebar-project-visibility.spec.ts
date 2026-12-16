import { z } from "zod";
import { expect, test } from "./fixtures/remote-workspace";
import { authenticatedFetch, openApp, reloadApp } from "./helpers/app";

const threadPageSchema = z.object({ data: z.array(z.object({ id: z.string() }).loose()) }).loose();

test("hides a project across browsers and restores it when added again without removing threads", async ({
  page,
  context,
  remoteWorkspace,
}) => {
  test.setTimeout(6 * 60_000);
  await openApp(page, { interceptRealtime: false });
  const { host, project } = await remoteWorkspace.provision();
  const threadId = await remoteWorkspace.startThread(project.remotePath);
  const other = await context.newPage();
  await openApp(other, { resetConfig: false, interceptRealtime: false });
  const projectTestId = `project-button-${project.remotePath}`;
  await expect(other.getByTestId(projectTestId)).toBeVisible();

  await page.getByTestId(projectTestId).click({ button: "right" });
  await page.getByRole("menuitem", { name: "隐藏项目", exact: true }).click();
  await expect(page.getByTestId(projectTestId)).toBeHidden();
  await expect(other.getByTestId(projectTestId)).toBeHidden();
  await reloadApp(page);
  await expect(page.getByTestId(projectTestId)).toBeHidden();
  const threads = await authenticatedFetch(
    page,
    { url: `/api/threads?hostId=${host.id}&cwd=${encodeURIComponent(project.remotePath)}` },
    (value) => threadPageSchema.parse(value),
  );
  expect(threads.data.some((thread) => thread.id === threadId)).toBe(true);

  await remoteWorkspace.addProject(host.id, project.name, project.remotePath);
  await expect(page.getByTestId(projectTestId)).toBeVisible();
  await expect(other.getByTestId(projectTestId)).toBeVisible();
  await expect(page.getByTestId(`thread-button-${threadId}`)).toBeVisible();
});
