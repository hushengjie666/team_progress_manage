import { expect, test } from "@playwright/test";
import { startTimerInState } from "../../src/appModel";
import { authenticatedState } from "./support/authenticatedState";
import { STORAGE_KEY } from "./support/constants";
import { openApp } from "./support/openApp";

for (const mobile of [false, true]) {
  const surface = mobile ? "mobile" : "desktop";
  test.describe(surface, () => {
    test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 820 }, isMobile: mobile, hasTouch: mobile });

    test("keeps one looping audio source and a quiet cache while the focus clock advances", async ({ page }, testInfo) => {
      const initial = authenticatedState();
      initial.settings.soundEnabled = true;
      initial.settings.whiteNoise = "off";
      const state = startTimerInState(initial, "focus", initial.tasks[0].id, new Date().toISOString(), "noise-focus", {
        workSessionId: "noise-work",
      });
      await page.addInitScript((storageKey) => {
        const counters = { starts: 0, stops: 0, writes: 0 };
        Object.assign(window, { noiseCounters: counters });
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
          if (this.loop) counters.starts++;
          return start.apply(this, args);
        };
        const stop = AudioBufferSourceNode.prototype.stop;
        AudioBufferSourceNode.prototype.stop = function (...args) {
          if (this.loop) counters.stops++;
          return stop.apply(this, args);
        };
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === storageKey && this === localStorage) counters.writes++;
          return setItem.call(this, key, value);
        };
      }, STORAGE_KEY);
      const counters = () => page.evaluate(() => ({
        ...(window as Window & { noiseCounters: { starts: number; stops: number; writes: number } }).noiseCounters,
      }));
      await openApp(page, state);
      const nav = page.getByRole("navigation", { name: mobile ? "手机页面导航" : "页面导航", exact: true });
      await nav.getByRole("button", { name: mobile ? "更多" : "管理中心" }).click();
      if (mobile) await page.getByRole("dialog", { name: "更多功能" }).getByRole("button", { name: "管理中心" }).click();
      await page.getByRole("button", { name: "计时偏好", exact: true }).click();
      const noise = page.getByRole("combobox", { name: "白噪音", exact: true });
      await noise.selectOption("rain");
      await expect.poll(async () => (await counters()).starts).toBe(1);
      await noise.selectOption("brown");
      await expect.poll(counters).toMatchObject({ starts: 2, stops: 1 });
      await page.getByRole("group", { name: "白噪音音量" }).getByRole("button", { name: "提高音量" }).click();
      await expect.poll(counters).toMatchObject({ starts: 3, stops: 2 });
      await nav.getByRole("button", { name: mobile ? "专注" : "开始工作" }).click();
      const countdown = page.locator(".timer-countdown");
      await expect(page.locator(".timer-face")).toContainText("专注番茄");
      // Wait through an entire tick before taking the baseline so the settings debounce has fired.
      const firstTitle = await page.title();
      await expect(page).not.toHaveTitle(firstTitle);
      await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key)!).settings.whiteNoise, STORAGE_KEY)).toBe("brown");
      const baseline = await counters();
      for (let i = 0; i < 3; i++) {
        const current = await page.title();
        await expect(page).not.toHaveTitle(current);
      }
      expect(await counters()).toEqual(baseline);
      await countdown.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath(surface + "-focus-noise.png") });
      await page.locator(".mode-switcher").getByRole("button", { name: "短休息" }).click();
      await expect.poll(counters).toMatchObject({ starts: 3, stops: 3 });
      const controls = page.locator(".timer-controls");
      await controls.getByRole("button", { name: "暂停" }).click();
      await controls.getByRole("button", { name: "继续" }).click();
      await controls.getByRole("button", { name: "作废" }).click();
      await expect(page.locator(".timer-face")).toContainText("准备开始");
    });
  });
}
