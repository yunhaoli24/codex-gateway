import { z } from "zod";
import { expect, test } from "./fixtures/remote-workspace";
import { authenticatedFetch, openApp, reloadApp } from "./helpers/app";

const threadPageSchema = z.object({ data: z.array(z.object({ id: z.string() }).loose()) }).loose();

for (const removal of [
  { mode: "archive", width: 1280, height: 800 },
  { mode: "delete", width: 390, height: 844 },
]) {
  test(`${removal.mode} works directly from a project thread card at width ${removal.width}`, async ({
    page,
    remoteWorkspace,
  }) => {
    test.setTimeout(6 * 60_000);
    await openApp(page, { interceptRealtime: false });
    const { project } = await remoteWorkspace.provision();
    const threadId = await remoteWorkspace.startThread(project.remotePath);
    const remainingThreadId = await remoteWorkspace.startThread(project.remotePath);
    await page.getByTestId(`project-button-${project.remotePath}`).click();
    await expect(page.getByTestId("project-thread-list")).toBeVisible();
    await page.setViewportSize({ width: removal.width, height: removal.height });
    const card = page.getByTestId(`project-thread-card-${threadId}`);
    const action = page.getByTestId(`project-thread-${removal.mode}-${threadId}`);
    await expect(action).toBeVisible();
    // Dockview can still report the previous width until its resize observer runs.
    await expect(async () => {
      const cardBounds = await card.boundingBox();
      const actionBounds = await action.boundingBox();
      expect(cardBounds).not.toBeNull();
      expect(actionBounds).not.toBeNull();
      expect(cardBounds!.x).toBeGreaterThanOrEqual(0);
      expect(cardBounds!.x + cardBounds!.width).toBeLessThanOrEqual(removal.width);
      expect(actionBounds!.x + actionBounds!.width).toBeLessThanOrEqual(
        cardBounds!.x + cardBounds!.width,
      );
    }).toPass({ timeout: 5000 });

    await action.click();
    await expect(page.getByTestId("remove-thread-dialog")).toBeVisible();
    expect(new URL(page.url()).searchParams.get("threadId")).toBeNull();
    await page
      .getByTestId("remove-thread-dialog")
      .getByRole("button", { name: "取消", exact: true })
      .click();
    await expect(card).toBeVisible();
    await action.click();
    await page.getByTestId("remove-thread-submit").click();
    await expect(page.getByTestId("remove-thread-dialog")).toBeHidden();
    await expect(card).toBeHidden();
    await expect(page.getByTestId(`project-thread-card-${remainingThreadId}`)).toBeVisible();
    await reloadApp(page);
    await expect(page.getByTestId("project-thread-list")).toBeVisible();
    await expect(card).toBeHidden();
    await page.getByTestId(`project-thread-row-${remainingThreadId}`).click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get("threadId"))
      .toBe(remainingThreadId);
  });
}

for (const removal of [
  { action: "归档会话", mode: "archive" },
  { action: "删除会话", mode: "delete" },
]) {
  test(`${removal.mode} removes a pinned thread in Codex, clears both browsers, and survives reload`, async ({
    page,
    context,
    remoteWorkspace,
  }) => {
    test.setTimeout(6 * 60_000);
    await openApp(page, { interceptRealtime: false });
    const { host, project } = await remoteWorkspace.provision();
    const threadId = await remoteWorkspace.startThread(project.remotePath);
    await page.getByTestId(`thread-button-${threadId}`).click({ button: "right" });
    await page.getByRole("menuitem", { name: "置顶会话", exact: true }).click();
    const pinnedTestId = `pinned-thread-button-${threadId}`;
    await expect(page.getByTestId(pinnedTestId)).toBeVisible();
    const other = await context.newPage();
    await openApp(other, { resetConfig: false, interceptRealtime: false });
    await other.getByTestId(pinnedTestId).click();
    await expect.poll(() => new URL(other.url()).searchParams.get("threadId")).toBe(threadId);

    await page.getByTestId(pinnedTestId).click({ button: "right" });
    await page.getByRole("menuitem", { name: removal.action, exact: true }).click();
    await page
      .getByTestId("remove-thread-dialog")
      .getByRole("button", { name: "取消", exact: true })
      .click();
    await expect(page.getByTestId(pinnedTestId)).toBeVisible();
    await page.getByTestId(pinnedTestId).click({ button: "right" });
    await page.getByRole("menuitem", { name: removal.action, exact: true }).click();
    // Hold a real pre-removal response so the browser must invalidate it and reload Codex's
    // catalog rather than letting the delayed response resurrect the removed conversation.
    let releaseList = () => {};
    let markListReady = () => {};
    const listGate = new Promise<void>((resolve) => {
      releaseList = resolve;
    });
    const listReady = new Promise<void>((resolve) => {
      markListReady = resolve;
    });
    let holdNextList = true;
    await page.route(/\/api\/threads\?/, async (route) => {
      if (!holdNextList) return route.continue();
      holdNextList = false;
      const response = await route.fetch();
      markListReady();
      await listGate;
      await route.fulfill({ response });
    });
    const delayedList = page.evaluate(async () => {
      const driver = window.__codexGatewayE2e;
      if (!driver) throw new Error("Gateway E2E driver is unavailable");
      await driver.navigation.listThreads();
    });
    await listReady;
    await page.getByTestId("remove-thread-submit").click();
    await expect(page.getByTestId("remove-thread-dialog")).toBeHidden();
    releaseList();
    await delayedList;
    for (const browserPage of [page, other]) {
      await expect(browserPage.getByTestId(pinnedTestId)).toBeHidden();
      await expect(browserPage.getByTestId(`thread-button-${threadId}`)).toBeHidden();
      await expect.poll(() => new URL(browserPage.url()).searchParams.get("threadId")).toBeNull();
    }
    const threads = await authenticatedFetch(
      page,
      { url: `/api/threads?hostId=${host.id}&cwd=${encodeURIComponent(project.remotePath)}` },
      (value) => threadPageSchema.parse(value),
    );
    expect(threads.data.some((thread) => thread.id === threadId)).toBe(false);
    await reloadApp(page);
    await expect(page.getByTestId(pinnedTestId)).toBeHidden();
    await expect(page.getByTestId(`thread-button-${threadId}`)).toBeHidden();
  });
}
