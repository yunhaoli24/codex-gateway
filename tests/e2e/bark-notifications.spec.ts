import { expect, test } from "./fixtures/remote-workspace";
import { openApp } from "./helpers/app";
import { configureBarkNotifications, useBarkReceiver } from "./helpers/bark";
import { sendTextTurn } from "./helpers/remote-codex";
import { sendRealtimeRequest } from "./helpers/realtime";
import { AGENT_OUTPUT_TIMEOUT_MS } from "./helpers/timeouts";

test("Bark sends ordinary turn notifications and only notifies when an app-server goal ends", async ({
  page,
  remoteWorkspace,
}) => {
  const bark = await useBarkReceiver();
  await openApp(page);
  await configureBarkNotifications(page, bark.url, bark.deviceKey);

  // A user may enable Web Push for their account before authorizing this browser. With no
  // browser subscription, real turn completion must still reach the configured Bark device.
  const webPush = page.getByRole("switch", { name: "启用网页通知" });
  await webPush.click();
  await expect(webPush).toBeChecked();
  await expect(webPush).toBeEnabled();

  const { host, project } = await remoteWorkspace.provision({
    hostName: `bark-notification-host-${Date.now()}`,
  });
  const threadId = await remoteWorkspace.startThread(project.remotePath);

  await sendTextTurn(page, `E2E 普通通知 ${Date.now()}`);
  // This case verifies ordinary completion notification, not tool selection. Waiting for a
  // command item would make the assertion depend on whether the model elects to call a tool.
  // Bark delivery is the authoritative end-to-end completion signal under test.
  await expect
    .poll(async () => (await bark.readRequests()).length, { timeout: AGENT_OUTPUT_TIMEOUT_MS })
    .toBe(1);
  expect((await bark.readRequests())[0]?.title).toContain("回合已结束");
  const turnToast = page.locator("[data-sonner-toast]").filter({ hasText: "回合已结束" });
  await expect(turnToast).toBeVisible();
  await turnToast.getByRole("button", { name: "打开会话" }).click();
  await expect(page).toHaveURL(new RegExp(`threadId=${threadId}`));

  await sendRealtimeRequest(page, {
    type: "thread.goal.set",
    requestId: `goal-active-${Date.now()}`,
    hostId: host.id,
    threadId,
    objective: "验证 Bark 只在目标整体结束时通知",
    tokenBudget: null,
  });
  await expect(page.getByTestId("composer-mode-strip").getByText("目标").first()).toBeVisible({
    timeout: 30_000,
  });
  await page.waitForTimeout(2_000);
  expect(await bark.readRequests()).toHaveLength(1);

  await sendRealtimeRequest(page, {
    type: "thread.goal.set",
    requestId: `goal-complete-${Date.now()}`,
    hostId: host.id,
    threadId,
    status: "complete",
  });
  await expect.poll(async () => (await bark.readRequests()).length, { timeout: 30_000 }).toBe(2);
  const requests = await bark.readRequests();
  expect(requests[1]?.title).toContain("目标已结束");
  expect(requests[1]?.body).toContain("推进");
  expect(requests[1]?.body).toContain("tokens");
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "目标已结束" })).toBeVisible();

  // Completing a Goal updates Goal metadata; it does not stop the active Turn. Stop that Turn
  // through the normal composer control, then verify a later ordinary Turn still notifies.
  const sendButton = page.getByTestId("send-turn-button");
  await expect(sendButton).toHaveAttribute("aria-label", "停止生成");
  await sendButton.click();
  await expect(sendButton).toHaveAttribute("aria-label", "已中断", {
    timeout: AGENT_OUTPUT_TIMEOUT_MS,
  });
  expect(await bark.readRequests()).toHaveLength(2);

  await sendTextTurn(page, `E2E 目标完成后的普通通知 ${Date.now()}`);
  await expect
    .poll(async () => (await bark.readRequests()).length, {
      timeout: AGENT_OUTPUT_TIMEOUT_MS,
    })
    .toBe(3);
  expect((await bark.readRequests())[2]?.title).toContain("回合已结束");
});

test("Bark keeps monitoring an active main turn after the last browser closes", async ({
  page,
  remoteWorkspace,
}) => {
  const bark = await useBarkReceiver();
  await openApp(page);
  await configureBarkNotifications(page, bark.url, bark.deviceKey);

  const { project } = await remoteWorkspace.provision({
    hostName: `bark-handoff-host-${Date.now()}`,
  });
  await remoteWorkspace.startThread(project.remotePath);
  await page
    .getByPlaceholder("输入后续修改要求")
    .fill(
      [
        "运行下面的命令，命令结束后简短回复。",
        "sleep 8; printf 'browser lease handoff finished\\n'",
      ].join("\n"),
    );
  await page.getByTestId("send-turn-button").click();
  await waitForInProgressCommand(page);
  await page.close();

  // Closing the last browser releases its UI lease, not the active app-server subscription.
  // The background monitor must own it until turn/completed so VS Code-only and closed-page
  // workflows receive the same completion notification as an open Gateway page.
  await expect
    .poll(async () => (await bark.readRequests()).length, { timeout: AGENT_OUTPUT_TIMEOUT_MS })
    .toBe(1);
  expect((await bark.readRequests())[0]?.title).toContain("回合已结束");
});

test("plan-mode user questions render and notify through Sonner and Bark", async ({
  page,
  remoteWorkspace,
}) => {
  const bark = await useBarkReceiver();
  await openApp(page);
  await configureBarkNotifications(page, bark.url, bark.deviceKey);

  const hostName = `bark-plan-question-host-${Date.now()}`;
  const { project } = await remoteWorkspace.provision({ hostName });
  await remoteWorkspace.startThread(project.remotePath);
  await page.getByPlaceholder("输入后续修改要求").fill("/");
  await page.getByTestId("slash-command-plan").click();
  await expect(page.getByTestId("composer-mode-strip").getByText("计划模式").first()).toBeVisible();

  // Async user questions are advertised by the model catalog, not by Plan mode alone. Exercise
  // the real capability-bearing model so this test verifies Gateway rendering and notification
  // delivery instead of asking Luna to call a tool that its official metadata does not expose.
  await page.getByTestId("model-select").click();
  await page.getByTestId("model-option-gpt-6-astra").click();
  await page.getByTestId("model-selector-close").click();
  // Model settings are persisted through the real app-server request. Wait for the visible
  // trigger to reflect the selected model before sending the turn; otherwise the turn can race
  // the settings update and run with the host default model.
  await expect(page.getByTestId("model-select")).toContainText(/gpt-6-astra/i, {
    timeout: 30_000,
  });

  const question = "E2E 方案";
  await page
    .getByPlaceholder("输入后续修改要求")
    .fill(
      `制定计划前需要我先做一个选择。请调用 request_user_input_async 工具弹出交互式选择卡片，问题为“${question}”，选项为“方案 A”和“方案 B”。请等待我点击选项，不要用普通文本或 Markdown 列出选项。`,
    );
  await page.getByTestId("send-turn-button").click();

  const requestCard = page
    .getByTestId("async-user-question-card")
    .getByTestId("async-user-question-title")
    .filter({ hasText: question });
  const requestToast = page.locator("[data-sonner-toast]").filter({ hasText: "等待回答" });
  await Promise.all([
    expect(requestCard).toBeVisible({ timeout: AGENT_OUTPUT_TIMEOUT_MS }),
    expect(requestToast).toBeVisible({ timeout: AGENT_OUTPUT_TIMEOUT_MS }),
  ]);
  // The app-server keeps an async question in both agentMessage.text and
  // agentMessage.questions. The UI must expose only the structured card, not
  // render the protocol summary as a second plain-text question.
  await expect(requestCard).toHaveCount(1);
  await expect.poll(async () => (await bark.readRequests()).length, { timeout: 30_000 }).toBe(1);
  const request = (await bark.readRequests())[0];
  expect(request?.title).toContain("等待回答");
  expect(request?.body).toContain(hostName);
  expect(request?.body).toContain(question);
  expect(request?.id).toMatch(/^[A-Za-z0-9_-]{43}$/);
});

async function waitForInProgressCommand(page: import("@playwright/test").Page) {
  await expect
    .poll(() => page.getByTestId("command-status-running").count(), {
      timeout: AGENT_OUTPUT_TIMEOUT_MS,
    })
    .toBeGreaterThan(0);
}
