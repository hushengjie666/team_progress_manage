import { expect, test, type Page } from "@playwright/test";
import { authenticatedState } from "./support/authenticatedState";
import { openApp } from "./support/openApp";
import { workspaceMemberState } from "./support/scenarioStates";

const openFocus = async (page: Page, state: ReturnType<typeof authenticatedState>) => {
  await openApp(page, state);
  await page.getByLabel("页面导航", { exact: true }).getByRole("button", { name: "开始工作" }).click();
  return page.locator(".focus-current-panel");
};

for (const [width, height] of [[1280, 720], [1365, 768]]) {
  test(`keeps the current task readable and controls stationary at ${width}×${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const state = authenticatedState();
    const project = "智能家居";
    state.projects[0].name = project;
    const cases = [
      { name: "short", title: "检查门锁", notes: "", actual: 0 },
      { name: "balanced", title: "管家应该基于违反的时长进行加强规劝 而不是重复", notes: "  ", actual: 1 },
      { name: "notes", title: "检查离家模式", notes: "确认所有房间的灯已关闭。\n记录传感器反馈。", actual: 2 },
      { name: "long", title: "检查所有房间的传感器是否能正确响应离家模式，并逐一核对设备在线状态和自动化联动执行记录，确保没有遗漏。", notes: "逐项核对设备并记录测试结果。".repeat(50) + "记录结束", actual: 4 },
    ];
    state.tasks = cases.map(({ name, title, notes, actual }, index) => ({
      ...state.tasks[0], id: name, project, title, notes, actualPomodoros: actual, sortOrder: index + 1,
    }));
    state.dailyPlans[0].committedTaskIds = state.tasks.map(task => task.id);
    const panel = await openFocus(page, state);
    const description = panel.locator(".current-description");
    const action = panel.getByRole("button", { name: "完成任务" });
    const geometry = () => page.locator(".focus-quote, .focus-orbit, .timer-controls")
      .evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()));
    await expect(panel.getByRole("heading", { name: "当下清单" })).toBeVisible();
    await expect(panel).not.toContainText("当前工作");
    const before = await geometry();
    for (const { name, title, notes, actual } of cases) {
      await page.getByRole("button", { name: title, exact: true }).click();
      const heading = description.locator("strong");
      await expect(heading).toHaveText(title);
      await expect(description.locator(".task-meta")).toHaveText(project);
      if (notes.trim()) await expect(description.locator("p")).toHaveText(notes);
      else await expect(description.locator("p")).toHaveCount(0);
      if (name === "balanced") {
        const lines = await heading.evaluate(node => node.clientHeight / parseFloat(getComputedStyle(node).lineHeight));
        expect(Math.round(lines)).toBe(2);
      }
      await expect(panel.getByRole("group", { name: `已完成 ${actual} 个番茄，估算 3 个番茄` })).toContainText(`${actual} / 3`);
      await expect(panel.locator(".current-progress-track span")).toHaveCount(3);
      await expect(panel.locator(".current-progress-track .filled")).toHaveCount(Math.min(3, actual));
      expect(await geometry()).toEqual(before);
      const overflow = await page.locator("html, .focus-current-panel, .focus-current-content, .current-description")
        .evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.tagName));
      expect(overflow).toEqual([]);
      await expect(action).toBeInViewport({ ratio: 1 });
      expect((await action.boundingBox())!.width).toBe((await description.boundingBox())!.width);
      await page.screenshot({ path: info.outputPath(`current-${width}-${name}.png`) });
      if (name === "long") {
        await description.press("End");
        await expect.poll(() => description.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(1);
        expect(await description.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
        await page.keyboard.press("Tab");
        await expect(action).toBeFocused();
        await expect(action).toBeInViewport({ ratio: 1 });
      }
    }
  });
}

for (const [actual, estimate] of [[2, 0], [1, 1], [4, 8], [3, 12], [14, 12]]) {
  test(`shows actual progress for ${actual} of ${estimate} estimated pomodoros`, async ({ page }) => {
    const state = authenticatedState();
    Object.assign(state.tasks[0], { actualPomodoros: actual, estimatePomodoros: estimate });
    const panel = await openFocus(page, state);
    const track = panel.locator(".current-progress-track");
    await expect(panel.getByRole("group")).toContainText(`${actual} / ${estimate || "未估算"}`);
    if (!estimate) {
      await expect(track).toHaveCount(0);
      await expect(panel.getByRole("group")).toHaveAccessibleName("已完成 2 个番茄，未估算");
    } else if (estimate > 8) {
      await expect(track.locator("span")).toHaveCount(1);
      const fraction = (await track.locator(".filled").boundingBox())!.width / (await track.boundingBox())!.width;
      expect(fraction).toBeCloseTo(Math.min(1, actual / estimate), 2);
    } else {
      await expect(track.locator("span")).toHaveCount(estimate);
      await expect(track.locator(".filled")).toHaveCount(actual);
      expect((await track.locator(".filled").first().boundingBox())!.width).toBeGreaterThan(0);
    }
  });
}

test("keeps the review action disabled after keyboard submission", async ({ page }) => {
  const state = authenticatedState();
  state.projects[0].autoAcceptCompletedTasks = false;
  const panel = await openFocus(page, state);
  await panel.getByRole("button", { name: "提交验收" }).press("Enter");
  await expect(panel.getByRole("button", { name: "已提交验收" })).toBeDisabled();
  await expect(page.locator(".completion-overlay")).toHaveCount(0);
});

test("hides completion on an unassigned task for a workspace member", async ({ page }) => {
  const state = workspaceMemberState();
  state.dailyPlans[0].ownerAccountId = state.auth.account.id;
  state.tasks[0].primaryExecutorMemberId = undefined;
  state.projectMembers.push({ ...state.projectMembers[0], id: "executor", accountId: state.auth.account.id,
    email: state.auth.account.email, roles: ["executor"] });
  const panel = await openFocus(page, state);
  await expect(panel).toContainText(state.tasks[0].title);
  await expect(panel.getByRole("button")).toHaveCount(0);
});

test("preserves the empty queue prompt", async ({ page }) => {
  const state = authenticatedState();
  state.tasks = [];
  state.dailyPlans[0].committedTaskIds = [];
  const panel = await openFocus(page, state);
  await expect(panel).toContainText("工作队列为空，先从左侧清单选择任务。");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await expect(panel.getByRole("group")).toHaveCount(0);
});

test.describe("mobile current task", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("keeps the existing progress dots and completion flow", async ({ page }, info) => {
    const state = authenticatedState();
    await openApp(page, state);
    await page.getByLabel("手机页面导航").getByRole("button", { name: "专注" }).tap();
    const panel = page.locator(".focus-current-panel");
    await expect(panel).toContainText(state.tasks[0].title);
    await expect(panel.locator(".pomodoro-dot")).toHaveCount(3);
    await expect(panel.locator(".current-progress")).toHaveCount(0);
    await panel.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(panel.getByRole("button", { name: "完成任务" })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath("current-mobile.png") });
    await panel.getByRole("button", { name: "完成任务" }).tap();
    await expect(page.locator(".completion-banner")).toContainText("今日任务全部达成");
  });
});
