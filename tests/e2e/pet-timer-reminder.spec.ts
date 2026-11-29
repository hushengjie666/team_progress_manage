import { expect, test } from "@playwright/test";
import { PET_SETTING } from "../../src/accountSettingKeys";
import { startTimerInState } from "../../src/appModel";
import { DAY, emptyPet } from "../../src/focusPet/model";
import { authenticatedState } from "./support/authenticatedState";
import { MOCK_SERVER } from "./support/constants";
import { openApp } from "./support/openApp";

for (const mobile of [false, true]) {
  const surface = mobile ? "mobile" : "desktop";
  test.describe(surface, () => {
    test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1365, height: 900 }, isMobile: mobile, hasTouch: mobile });

    test("previews, celebrates natural expiry, starts the next stages and respects opt-out", async ({ page }, info) => {
      const initial = authenticatedState();
      const now = Date.now();
      initial.settings.focusMinutes = 5;
      initial.settings.shortBreakMinutes = 1;
      const state = startTimerInState(initial, "focus", initial.tasks[0].id, new Date(now).toISOString(), "focus-reminder");
      const pet = { ...emptyPet(), pet: { species: "penguin", name: "小满", born: now - DAY, hungryAt: now + DAY },
        wearing: { head: "beret", body: "vest", charm: "bell" } };
      await page.clock.install({ time: new Date(now) });
      await openApp(page, { ...state, settings: { ...state.settings, [PET_SETTING]: pet } });
      for (const path of ["/work-sessions/*/finish*", "/tasks/*/start*"]) {
        await page.route(MOCK_SERVER + path, route => route.fulfill({ json: {
          delta: true, rows: [], deleted: [], settings: {}, server_time: new Date().toISOString(),
        } }));
      }
      const nav = page.getByRole("navigation", { name: mobile ? "手机页面导航" : "页面导航", exact: true });
      const focus = () => nav.getByRole("button", { name: mobile ? "专注" : "开始工作", exact: true }).click();
      const settings = async () => {
        await nav.getByRole("button", { name: mobile ? "更多" : "管理中心" }).click();
        if (mobile) await page.getByRole("dialog", { name: "更多功能" }).getByRole("button", { name: "管理中心" }).click();
        await page.getByRole("button", { name: "计时偏好" }).click();
      };
      await settings();
      const master = page.getByRole("checkbox", { name: "倒计时结束宠物提醒弹窗" });
      const independent = page.getByRole("checkbox", { name: "独立宠物桌面弹窗" });
      await expect(master).toBeChecked();
      await expect(independent).toBeChecked();
      const preview = page.getByRole("button", { name: "预览宠物弹窗" });
      const dialog = page.locator(".reminder-dialog");
      await preview.click();
      await expect(dialog).toContainText("小满");
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await preview.click();
      await page.mouse.click(4, 4);
      await expect(dialog).toHaveCount(0);
      await focus();
      await page.clock.fastForward(5 * 60_000);
      await expect(dialog).toHaveAccessibleName("专注完成");
      await expect(dialog).toContainText(initial.tasks[0].title);
      await expect(dialog.locator("[data-outfit]")).toHaveCount(3);
      await page.clock.fastForward(6000);
      await expect(dialog).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: info.outputPath(surface + "-celebration.png") });
      await dialog.getByRole("button", { name: "立即开始短休息" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator(".timer-controls")).toContainText("暂停");
      await nav.getByRole("button", { name: "我的任务", exact: true }).click();
      await page.clock.fastForward(61_000);
      await expect(dialog).toHaveAccessibleName("短休息结束");
      await expect(dialog).toContainText(initial.tasks[0].title);
      await page.emulateMedia({ reducedMotion: "reduce" });
      expect(await dialog.locator(".pet-figure").evaluate(el => getComputedStyle(el).animationName)).toBe("none");
      await page.screenshot({ path: info.outputPath(surface + "-wake.png") });
      await dialog.getByRole("button", { name: "开始下一个番茄" }).click();
      await focus();
      await expect(page.locator(".timer-controls")).toContainText("暂停");
      await page.getByRole("button", { name: "作废", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await settings();
      await master.uncheck();
      await expect(independent).toBeDisabled();
      await page.reload();
      await settings();
      await expect(master).not.toBeChecked();
      await focus();
      await page.getByRole("button", { name: "短休息", exact: true }).click();
      await page.clock.fastForward(61_000);
      await expect(page.locator(".timer-controls").getByRole("button", { name: "开始", exact: true })).toBeVisible();
      await expect(dialog).toHaveCount(0);
    });

    test("keeps the clock fallback usable on project detail through a long break", async ({ page }) => {
      const initial = authenticatedState();
      initial.settings.longBreakEvery = 1;
      const state = startTimerInState(initial, "focus", initial.tasks[0].id, new Date().toISOString(), "long-break-reminder");
      await page.clock.install();
      await openApp(page, state);
      await page.route(MOCK_SERVER + "/work-sessions/*/finish*", route => route.fulfill({
        json: { delta: true, rows: [], deleted: [], settings: {}, server_time: new Date().toISOString() },
      }));
      await page.getByRole("button", { name: "进入项目" }).first().click();
      await page.clock.fastForward(initial.settings.focusMinutes * 60_000 + 1000);
      const card = page.locator(".reminder-dialog");
      await expect(card.getByRole("img", { name: "跃动闹钟" })).toBeVisible();
      await card.getByRole("button", { name: "立即开始阶段休息" }).click();
      await expect(card).toHaveCount(0);
      await page.clock.fastForward(initial.settings.longBreakMinutes * 60_000 + 1000);
      await expect(card).toHaveAccessibleName("阶段休息结束");
      await card.getByRole("button", { name: "知道了" }).click();
      await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
      await expect(card).toHaveCount(0);
    });
  });
}
