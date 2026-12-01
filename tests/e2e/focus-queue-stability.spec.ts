import { expect, test, type WebSocketRoute } from "@playwright/test";
import type { BusinessRow } from "../../src/teamBusinessRows";
import { MOCK_SERVER } from "./support/constants";
import { focusStabilitySample } from "./support/focusStabilitySample";
import { openApp } from "./support/openApp";

for (const mobile of [false, true]) {
  const surface = mobile ? "mobile" : "desktop";
  test.describe(surface, () => {
    test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1365, height: 900 }, isMobile: mobile, hasTouch: mobile });

    test("keeps the personal queue and focus through refresh, teammate sync and a full cycle", async ({ page }, info) => {
      const { state, a, b, c, shared } = focusStabilitySample();
      let socket: WebSocketRoute | undefined;
      await page.routeWebSocket("**/app/events?*", (route) => { socket = route; });
      await page.clock.install();
      await openApp(page, state);
      await page.route(MOCK_SERVER + "/app/events/ticket", (route) => route.fulfill({ json: { ticket: "sample" } }));
      const nav = page.getByRole("navigation", { name: mobile ? "手机页面导航" : "页面导航", exact: true });
      const openFocus = () => nav.getByRole("button", { name: mobile ? "专注" : "开始工作", exact: true }).click();
      const queued = page.locator(".focus-todo-item strong");
      const checkQueue = () => expect.poll(async () => (await queued.allTextContents()).sort()).toEqual([a.title, b.title, c.title].sort());
      await openFocus();
      await checkQueue();
      await page.reload();
      await openFocus();
      await checkQueue();

      const started: string[] = [];
      await page.route(MOCK_SERVER + "/tasks/*/start*", route => {
        started.push(new URL(route.request().url()).pathname.split("/")[2]);
        return route.fulfill({ json: { delta: true, rows: [], deleted: [], settings: {}, server_time: new Date().toISOString() } });
      });
      await page.route(MOCK_SERVER + "/work-sessions/*/finish*", route => route.fulfill({
        json: { delta: true, rows: [], deleted: [], settings: {}, server_time: new Date().toISOString() },
      }));
      const current = page.locator(".focus-current-content strong").first();
      const controls = page.locator(".timer-controls");
      const face = page.locator(".timer-face");
      await page.getByRole("button", { name: b.title, exact: true }).click();
      await expect(current).toHaveText(b.title);
      await expect.poll(() => Boolean(socket)).toBe(true);
      const rows: BusinessRow[] = [a, shared].map(task => ({ entity: "task", id: task.id, workspace_id: task.workspaceId,
        updated_at: state.updatedAt, payload: { ...task, status: "in_progress" } }));
      const peerSession = state.workSessions[1];
      rows.push({ entity: "work_session", id: peerSession.id, workspace_id: shared.workspaceId,
        account_id: peerSession.ownerAccountId, updated_at: state.updatedAt, payload: { ...peerSession, status: "active" } });
      socket!.send(JSON.stringify({ type: "business_delta", payload: {
        mutation_id: "teammate-progress", delta: true, rows, deleted: [], settings: {}, server_time: state.updatedAt,
      } }));
      await expect(page.locator(".focus-todo-item").filter({ hasText: a.title })).toHaveAttribute("data-status", "in_progress");
      await expect(current).toHaveText(b.title);
      await checkQueue();
      await controls.getByRole("button", { name: "开始工作" }).click();
      await expect(controls).toContainText("暂停");
      await page.clock.fastForward(301_000);
      await expect(face).toContainText("短休息");
      await expect(current).toHaveText(b.title);
      await checkQueue();
      await controls.getByRole("button", { name: "开始", exact: true }).click();
      await expect(controls).toContainText("暂停");
      await page.clock.fastForward(61_000);
      await expect(face).toContainText(b.title);
      await expect(controls).toContainText("开始");
      await checkQueue();
      await page.screenshot({ path: info.outputPath(surface + "-after-break.png"), fullPage: true });

      const selectC = page.getByRole("button", { name: c.title, exact: true });
      await selectC.evaluate((button) => button.scrollIntoView({ block: "center" }));
      await selectC.click();
      await expect(current).toHaveText(c.title);
      await expect(face).toContainText(c.title);
      await controls.getByRole("button", { name: "开始", exact: true }).click();
      await expect(controls).toContainText("暂停");
      await expect(face).toContainText(c.title);
      await checkQueue();
      expect(started).toEqual([b.id, c.id]);
      await page.screenshot({ path: info.outputPath(surface + "-next-focus.png"), fullPage: true });
    });
  });
}
