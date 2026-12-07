import { expect, test } from "@playwright/test";
import { authenticatedState } from "./support/authenticatedState";
import { MOCK_SERVER } from "./support/constants";
import { openApp } from "./support/openApp";

for (const mobile of [false, true]) {
  const surface = mobile ? "mobile" : "desktop";
  test.describe(surface, () => {
    test.use({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1365, height: 900 },
      isMobile: mobile,
      hasTouch: mobile,
    });

    test("keeps workbench actions available around a paused or running timer", async ({ page }, info) => {
      const state = authenticatedState();
      const task = state.tasks[0];
      const nextTask = { ...task, id: "task_e2e_next", title: "整理下一项工作", sortOrder: task.sortOrder + 10 };
      state.tasks.push(nextTask);
      state.dailyPlans[0].committedTaskIds.push(nextTask.id);
      await openApp(page, state);

      const timerActions: string[] = [];
      for (const path of ["/tasks/*/start*", "/work-sessions/*/pause*", "/work-sessions/*/resume*"]) {
        await page.route(MOCK_SERVER + path, (route) => {
          timerActions.push(new URL(route.request().url()).pathname.split("/").pop()!);
          return route.fulfill({ json: { delta: true, rows: [], deleted: [], settings: {}, server_time: new Date().toISOString() } });
        });
      }

      const nav = page.getByRole("navigation", { name: mobile ? "手机页面导航" : "页面导航", exact: true });
      const showFocus = () => nav.getByRole("button", { name: mobile ? "专注" : "开始工作", exact: true }).click();
      const showWorkbench = () => nav.getByRole("button", { name: "我的任务", exact: true }).click();
      const taskInColumn = (name: string) => page.locator("section.task-column")
        .filter({ has: page.getByRole("heading", { name, exact: true }) }).locator("article").filter({ hasText: task.title });
      const queue = taskInColumn("工作队列");
      const pool = taskInColumn("活动清单");
      const focusCard = page.locator(".focus-todo-item").filter({ hasText: task.title });
      const panel = page.locator(".focus-timer-panel");
      const pause = panel.getByRole("button", { name: "暂停", exact: true });
      const resume = panel.getByRole("button", { name: "继续", exact: true });
      const mini = page.getByLabel("迷你计时器", { exact: true });

      await showFocus();
      await focusCard.getByRole("button", { name: "开始", exact: true }).click();
      await expect(pause).toBeVisible();
      await expect.poll(() => timerActions).toEqual(["start"]);
      await showWorkbench();
      await expect(queue.getByLabel("当前正在执行的任务")).toHaveText("执行中");

      await showFocus();
      await pause.click();
      await expect(resume).toBeVisible();
      const remaining = await panel.locator(".timer-countdown").innerText();
      await expect(focusCard).not.toContainText("已暂停");
      await showWorkbench();
      await expect(queue).not.toContainText(/已暂停|执行中/);
      await expect(mini.getByTitle("继续", { exact: true })).toBeVisible();
      const start = queue.getByRole("button", { name: "开始", exact: true });
      await expect(start).toBeEnabled();
      await start.evaluate((button) => button.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath(`${surface}-queue.png`) });
      await start.click();
      await expect(resume).toBeVisible();
      await expect(panel.locator(".timer-countdown")).toHaveText(remaining);
      expect(timerActions).toEqual(["start", "pause"]);

      await showWorkbench();
      const remove = queue.getByRole("button", { name: "移回活动清单" });
      await remove.evaluate((button) => button.scrollIntoView({ block: "center" }));
      const [removed] = await Promise.all([
        page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/remove-task")),
        remove.click(),
      ]);
      expect(removed.ok()).toBe(true);
      await expect(queue).toHaveCount(0);
      await expect(pool).not.toContainText(/已暂停|执行中/);
      const join = pool.getByRole("button", { name: "加入队列" });
      await expect(join).toBeEnabled();
      await join.evaluate((button) => button.scrollIntoView({ block: "center" }));
      await page.screenshot({ path: info.outputPath(`${surface}-pool.png`) });
      const [joined] = await Promise.all([
        page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/add-task")),
        join.click(),
      ]);
      expect(joined.ok()).toBe(true);
      await expect(queue).toBeVisible();
      await expect(pool).toHaveCount(0);
      await mini.getByTitle("继续", { exact: true }).click();
      await expect(queue.getByLabel("当前正在执行的任务")).toHaveText("执行中");
      await expect(mini.getByTitle("暂停", { exact: true })).toBeVisible();

      await showFocus();
      await pause.click();
      await expect(resume).toBeVisible();
      await resume.click();
      await expect(pause).toBeVisible();
      await expect.poll(() => timerActions).toEqual(["start", "pause", "resume", "pause", "resume"]);
      await expect(focusCard).toContainText("执行中");
    });
  });
}
