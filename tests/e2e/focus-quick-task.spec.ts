import { expect, test } from "@playwright/test";
import { startTimerInState } from "../../src/appModel";
import { authenticatedState } from "./support/authenticatedState";
import { openApp } from "./support/openApp";
import { MOCK_SERVER } from "./support/constants";

test.use({ viewport: { width: 1280, height: 820 } });

test("creates a configured task in another project and joins today without changing the active timer", async ({ page }, testInfo) => {
  const initial = authenticatedState();
  const project = { ...initial.projects[0], id: "project_quick_regular", workspaceId: "workspace_private_account_owner", name: "快捷新增项目", taskStageMode: "regular" as const };
  initial.projects.push(project);
  initial.projectMembers.push({ ...initial.projectMembers[0], id: "member_quick_owner", workspaceId: project.workspaceId, projectId: project.id });
  const state = startTimerInState(initial, "focus", initial.tasks[0].id, new Date().toISOString(), "quick_task_timer", { workSessionId: "quick_task_work" });
  const creates: Record<string, unknown>[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/tasks") creates.push(request.postDataJSON());
  });
  await openApp(page, state);
  const workspaceFilter = page.getByRole("group", { name: "工作区筛选" });
  await workspaceFilter.getByRole("button", { name: "E2E 工作区", exact: true }).click();
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  await page.getByRole("button", { name: "快捷新增今日任务" }).click();
  const dialog = page.getByRole("dialog", { name: "新增任务" });
  await dialog.getByLabel("同时加入今日任务").check();
  await expect(dialog.getByRole("button", { name: "创建并加入今日" })).toBeDisabled();
  await expect(dialog.getByLabel("所属工作区")).toHaveValue("workspace_e2e");
  await expect(dialog.getByLabel("所属项目").locator("option")).toHaveCount(1);
  await dialog.getByLabel("标题", { exact: true }).fill("快速记录一个今日任务");
  await dialog.getByLabel("备注").fill("从开始工作页面直接创建");
  await dialog.getByLabel("所属工作区").selectOption(project.workspaceId);
  await expect(dialog.getByLabel("所属项目")).toHaveValue(project.id);
  await expect(dialog.getByLabel("所属项目").locator("option")).toHaveCount(1);
  await expect(dialog.getByLabel("主执行人")).toHaveValue("member_quick_owner");
  await expect(dialog.getByRole("radio", { name: "规划", exact: true })).toHaveAttribute("aria-checked", "true");
  await expect(dialog.getByLabel("标题", { exact: true })).toHaveValue("快速记录一个今日任务");
  await expect(dialog.getByLabel("备注")).toHaveValue("从开始工作页面直接创建");
  await expect(workspaceFilter.getByRole("button", { name: "E2E 工作区", exact: true })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("估算时长（小时）").fill("0.5");
  await dialog.getByRole("button", { name: "展开更多字段" }).click();
  await dialog.getByLabel("优先级").selectOption("high");
  await dialog.getByLabel("标签", { exact: true }).fill("临时, 今日");
  const screenshot = testInfo.outputPath("focus-quick-task-dialog.png");
  await page.screenshot({ path: screenshot });
  await testInfo.attach("focus-quick-task-dialog", { path: screenshot, contentType: "image/png" });
  await dialog.getByRole("button", { name: "创建并加入今日" }).click();
  await expect(dialog).toHaveCount(0);
  const group = page.locator(".focus-project-group").filter({ hasText: project.name });
  await expect(group).toHaveCount(0);
  await workspaceFilter.getByRole("button", { name: "E2E 工作区", exact: true }).click();
  await expect(group).toContainText("快速记录一个今日任务");
  await expect(group).toContainText("0/2 番茄");
  await expect(page.locator(".timer-controls").getByRole("button", { name: "暂停" })).toBeVisible();
  await expect(page.locator(".timer-face")).toContainText(initial.tasks[0].title);
  expect(creates).toHaveLength(1);
  expect(creates[0]).toMatchObject({ workspaceId: project.workspaceId, projectId: project.id, primaryExecutorMemberId: "member_quick_owner", stage: "planning", priority: "high", tags: ["临时", "今日"], estimatePomodoros: 2 });
  await expect(page.getByText("已加入工作队列", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  await expect(group).toContainText("快速记录一个今日任务");
});

test("allows switching away from a workspace without available projects and preserves the draft", async ({ page }, testInfo) => {
  const state = authenticatedState();
  state.projects.push({ ...state.projects[0], id: "project_archived_private", workspaceId: "workspace_private_account_owner", archivedAt: new Date().toISOString() });
  await openApp(page, state);
  await page.getByRole("group", { name: "工作区筛选" }).getByRole("button", { name: "私人", exact: true }).click();
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  await page.getByRole("button", { name: "快捷新增今日任务" }).click();
  const dialog = page.getByRole("dialog", { name: "新增任务" });
  await expect(dialog.getByLabel("所属工作区")).toHaveValue("workspace_private_account_owner");
  await expect(dialog.getByText("该工作区暂无可用项目，请切换工作区或先创建项目。")).toBeVisible();
  await expect(dialog.getByLabel("所属项目")).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "仅创建到项目" })).toBeDisabled();
  await dialog.getByLabel("同时加入今日任务").check();
  await expect(dialog.getByRole("button", { name: "创建并加入今日" })).toBeDisabled();
  await dialog.getByLabel("所属工作区").selectOption("workspace_e2e");
  await dialog.getByLabel("标题", { exact: true }).fill("切换工作区后保留的草稿");
  await dialog.getByLabel("备注").fill("保留备注");
  await dialog.getByRole("radio", { name: "开发", exact: true }).click();
  await dialog.getByLabel("所属工作区").selectOption("");
  await expect(dialog.getByLabel("所属项目")).toHaveValue(state.projects[0].id);
  await expect(dialog.getByRole("radio", { name: "开发", exact: true })).toHaveAttribute("aria-checked", "true");
  await dialog.getByLabel("所属工作区").selectOption("workspace_private_account_owner");
  await expect(dialog.getByLabel("所属项目")).toHaveValue("");
  await expect(dialog.getByRole("button", { name: "创建并加入今日" })).toBeDisabled();
  await dialog.getByLabel("所属工作区").selectOption("workspace_e2e");
  await expect(dialog.getByLabel("标题", { exact: true })).toHaveValue("切换工作区后保留的草稿");
  await expect(dialog.getByLabel("备注")).toHaveValue("保留备注");
  await expect(dialog.getByLabel("主执行人")).toHaveValue(state.projectMembers[0].id);
  const screenshot = testInfo.outputPath("focus-quick-task-workspace.png");
  await page.screenshot({ path: screenshot });
  await testInfo.attach("focus-quick-task-workspace", { path: screenshot, contentType: "image/png" });
  await dialog.getByRole("button", { name: "创建并加入今日" }).click();
  await expect(dialog).toHaveCount(0);
});

test("keeps the draft when task creation fails and allows retry", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  await page.getByRole("button", { name: "快捷新增今日任务" }).click();
  const dialog = page.getByRole("dialog", { name: "新增任务" });
  await dialog.getByLabel("同时加入今日任务").check();
  await dialog.getByLabel("标题", { exact: true }).fill("保存失败后重试的任务");
  await page.route(`${MOCK_SERVER}/tasks?**`, (route) => route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "测试保存失败" }) }));
  await dialog.getByRole("button", { name: "创建并加入今日" }).click();
  await expect(dialog.getByRole("alert")).toContainText("任务保存失败");
  await expect(dialog.getByLabel("标题", { exact: true })).toHaveValue("保存失败后重试的任务");
  await expect(page.locator(".focus-todo-item").filter({ hasText: "保存失败后重试的任务" })).toHaveCount(0);
  await page.unroute(`${MOCK_SERVER}/tasks?**`);
  await dialog.getByRole("button", { name: "创建并加入今日" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".focus-todo-item").filter({ hasText: "保存失败后重试的任务" })).toBeVisible();
});

test("retries a failed queue addition without creating the task twice", async ({ page }) => {
  let creates = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/tasks") creates += 1;
  });
  await openApp(page);
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  await page.getByRole("button", { name: "快捷新增今日任务" }).click();
  const dialog = page.getByRole("dialog", { name: "新增任务" });
  await dialog.getByLabel("同时加入今日任务").check();
  await dialog.getByLabel("标题", { exact: true }).fill("只创建一次的今日任务");
  await page.route(`${MOCK_SERVER}/daily-plans/**`, (route) => route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "测试队列保存失败" }) }));
  await dialog.getByRole("button", { name: "创建并加入今日" }).click();
  await expect(dialog.getByRole("alert")).toContainText("任务已创建，但未加入今日队列");
  const joinToday = dialog.getByRole("checkbox", { name: "同时加入今日任务" });
  await expect(joinToday).toBeChecked();
  await expect(joinToday).toBeDisabled();
  await expect(dialog.getByLabel("所属工作区")).toBeDisabled();
  await expect(dialog.getByLabel("所属项目")).toBeDisabled();
  await expect(dialog.getByLabel("标题", { exact: true })).toBeDisabled();
  await page.unroute(`${MOCK_SERVER}/daily-plans/**`);
  await dialog.getByRole("button", { name: "重试加入今日" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".focus-todo-item").filter({ hasText: "只创建一次的今日任务" })).toHaveCount(1);
  expect(creates).toBe(1);
});

test("closes the dialog and keeps the task usable while queue confirmation is delayed", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  let releaseWrite = () => undefined;
  let markWriteStarted = () => undefined;
  const writeGate = new Promise<void>((resolve) => { releaseWrite = resolve; });
  const writeStarted = new Promise<void>((resolve) => { markWriteStarted = resolve; });
  await page.route(`${MOCK_SERVER}/daily-plans/**`, async (route) => {
    markWriteStarted();
    await writeGate;
    await route.fallback();
  });
  await page.getByRole("button", { name: "快捷新增今日任务" }).click();
  const dialog = page.getByRole("dialog", { name: "新增任务" });
  await dialog.getByLabel("同时加入今日任务").check();
  await dialog.getByLabel("标题", { exact: true }).fill("后台确认中的新任务");
  await dialog.getByRole("button", { name: "创建并加入今日" }).click();
  await writeStarted;
  try {
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".focus-todo-item").filter({ hasText: "后台确认中的新任务" })).toBeVisible();
    await expect(page.getByText("今日工作 · 保存中…", { exact: true })).toBeVisible();
    await expect(page.getByText("项目任务已创建", { exact: true })).toHaveCount(0);
    await expect(page.getByText("已加入工作队列", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "快捷新增今日任务" }).click();
    await expect(dialog.getByLabel("标题", { exact: true })).toHaveValue("");
    await dialog.getByRole("button", { name: "取消", exact: true }).click();
  } finally {
    releaseWrite();
  }
  await expect(page.getByText("已加入工作队列", { exact: true })).toBeVisible();
  await expect(page.getByText("今日工作 · 保存中…", { exact: true })).toHaveCount(0);
});

test("does not replace a new draft when an earlier background queue save fails", async ({ page }) => {
  await openApp(page);
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  let releaseWrite = () => undefined;
  let markWriteStarted = () => undefined;
  const writeGate = new Promise<void>((resolve) => { releaseWrite = resolve; });
  const writeStarted = new Promise<void>((resolve) => { markWriteStarted = resolve; });
  await page.route(`${MOCK_SERVER}/daily-plans/**`, async (route) => {
    markWriteStarted();
    await writeGate;
    await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "上一个任务队列保存失败" }) });
  });
  await page.getByRole("button", { name: "快捷新增今日任务" }).click();
  const dialog = page.getByRole("dialog", { name: "新增任务" });
  await dialog.getByLabel("同时加入今日任务").check();
  await dialog.getByLabel("标题", { exact: true }).fill("上一个后台保存的任务");
  await dialog.getByRole("button", { name: "创建并加入今日" }).click();
  await writeStarted;
  try {
    await expect(dialog).toHaveCount(0);
    await page.getByRole("button", { name: "快捷新增今日任务" }).click();
    await dialog.getByLabel("标题", { exact: true }).fill("正在填写的新草稿");
  } finally {
    releaseWrite();
  }
  await expect(page.locator(".backend-error-banner")).toContainText("上一个任务队列保存失败");
  await expect(dialog.getByLabel("标题", { exact: true })).toHaveValue("正在填写的新草稿");
  await expect(dialog.getByLabel("标题", { exact: true })).toBeEnabled();
});

for (const mobile of [false, true]) {
  test.describe(mobile ? "mobile quick capture" : "desktop quick capture", () => {
    test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1365, height: 900 },
      isMobile: mobile, hasTouch: mobile });

    test("keeps project-only tasks in the pool and daily tasks in today's plan", async ({ page }, info) => {
      const initial = authenticatedState();
      const state = startTimerInState(initial, "focus", initial.tasks[0].id, new Date().toISOString(), "capture_timer");
      const runtime = await openApp(page, state);
      const nav = page.getByRole("navigation", { name: mobile ? "手机页面导航" : "页面导航", exact: true });
      await nav.getByRole("button", { name: mobile ? "专注" : "开始工作", exact: true }).click();
      const add = page.getByRole("button", { name: "快捷新增今日任务" });
      const dialog = page.getByRole("dialog", { name: "新增任务" });
      const checkbox = dialog.getByRole("checkbox", { name: "同时加入今日任务" });
      const title = dialog.getByLabel("标题", { exact: true });
      const items = page.locator(".focus-todo-item");
      await add.click();
      const onlyCreate = dialog.getByRole("button", { name: "仅创建到项目" });
      await expect(checkbox).not.toBeChecked();
      await expect(onlyCreate).toBeDisabled();
      await checkbox.check();
      await expect(dialog.getByRole("button", { name: "创建并加入今日" })).toBeDisabled();
      await checkbox.uncheck();
      await expect(onlyCreate).toBeDisabled();
      await checkbox.check();
      await title.fill("今天跟进的事项");
      await dialog.getByRole("button", { name: "创建并加入今日" }).click();
      await expect(items.filter({ hasText: "今天跟进的事项" })).toBeVisible();
      const before = await items.allTextContents();
      const queueWrites: string[] = [];
      page.on("request", (request) => {
        if (request.method() !== "GET" && new URL(request.url()).pathname.startsWith("/daily-plans/")) queueWrites.push(request.url());
      });
      await add.click();
      await expect(checkbox).not.toBeChecked();
      await dialog.getByLabel("所属工作区").selectOption("workspace_e2e");
      await expect(checkbox).not.toBeChecked();
      await expect(onlyCreate).toBeDisabled();
      await title.fill("留给项目的想法");
      await dialog.getByRole("button", { name: "展开更多字段" }).click();
      const daily = dialog.getByRole("checkbox", { name: "日常任务" });
      await daily.check();
      await expect(checkbox).toBeChecked();
      await expect(checkbox).toBeDisabled();
      await expect(checkbox).toHaveAccessibleDescription("每日任务会自动出现在每日计划中");
      await expect(dialog.getByRole("button", { name: "创建并加入今日" })).toBeEnabled();
      await daily.uncheck();
      await expect(checkbox).toBeEnabled();
      await expect(checkbox).not.toBeChecked();
      await checkbox.scrollIntoViewIfNeeded();
      const dialogBounds = await dialog.boundingBox();
      expect(dialogBounds!.x).toBeGreaterThanOrEqual(0);
      expect(dialogBounds!.x + dialogBounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      for (const section of [dialog, dialog.locator(".project-task-create-body")]) {
        expect(await section.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      }
      await expect(page.getByText("已加入工作队列", { exact: true })).toBeHidden();
      await page.screenshot({ path: info.outputPath("project-only-dialog.png") });
      await onlyCreate.click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole("status").filter({ hasText: `已创建任务到「${initial.projects[0].name}」（未加入今日）` })).toBeVisible();
      expect(await items.allTextContents()).toEqual(before);
      await expect(page.locator(".timer-face")).toContainText(initial.tasks[0].title);
      expect(queueWrites).toEqual([]);
      const tasks = runtime.workspaceStates.workspace_e2e.tasks.filter(task => task.title === "留给项目的想法");
      expect(tasks).toHaveLength(1);
      expect(tasks[0]).toMatchObject({ projectId: initial.projects[0].id, status: "pool" });
      await add.click();
      await expect(checkbox).not.toBeChecked();
      await dialog.getByRole("button", { name: "取消", exact: true }).click();
      await nav.getByRole("button", { name: "我的任务", exact: true }).click();
      const pool = page.locator(".task-column").filter({ has: page.getByRole("heading", { name: "活动清单" }) });
      await expect(pool.getByText("留给项目的想法", { exact: true })).toBeVisible();
      await page.screenshot({ path: info.outputPath("project-pool.png") });
      await nav.getByRole("button", { name: mobile ? "总览" : "项目总览", exact: true }).click();
      await page.getByRole("button", { name: "进入项目" }).first().click();
      await expect(page.locator(".project-stage-overview").getByText("留给项目的想法", { exact: true })).toBeVisible();
    });
  });
}
