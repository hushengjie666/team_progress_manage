import { expect, test, type Locator } from "@playwright/test";
import { PET_SETTING } from "../../src/accountSettingKeys";
import { foods, outfits } from "../../src/focusPet/catalog";
import { DAY, emptyPet } from "../../src/focusPet/model";
import { authenticatedState } from "./support/authenticatedState";
import { openApp } from "./support/openApp";

async function expectVisibleRows(grid: Locator, columns: number, rows: number) {
  const bounds = await grid.evaluate((el, columns) => {
    const view = el.getBoundingClientRect();
    const cards = [...el.querySelectorAll(".pet-item")];
    const rects = cards.map(card => card.getBoundingClientRect());
    const inside = (r: DOMRect) => r.top >= view.top && r.bottom <= view.top + el.clientHeight &&
      r.left >= view.left && r.right <= view.left + el.clientWidth;
    return {
      scrollTop: el.scrollTop,
      firstRow: rects.filter(r => Math.abs(r.top - rects[0].top) <= 1).length,
      rows: cards.map((card, i) => ({ row: Math.floor(i / columns), visible: inside(rects[i]) &&
        [...card.querySelectorAll("button")].every(button => inside(button.getBoundingClientRect())) })),
    };
  }, columns);
  expect(bounds.scrollTop).toBe(0);
  expect(bounds.firstRow).toBe(columns);
  expect(bounds.rows.length).toBeGreaterThan(columns);
  expect(bounds.rows.filter(card => card.row < rows && !card.visible)).toEqual([]);
}

for (const [width, height] of [[1365, 900], [1280, 800], [1280, 720], [390, 844]]) {
  const mobile = width === 390;
  test.describe(`house inventory at ${width} × ${height}`, () => {
    test.use({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    test("shows complete cards and scrolls below the fixed stage", async ({ page }, info) => {
      const state = authenticatedState();
      const now = Date.now();
      const pet = { ...emptyPet(), coins: 60, wardrobe: outfits.map(item => item.id),
        bag: Object.fromEntries(foods.map(food => [food.id, 3])),
        pet: { name: "团团", species: "shiba", born: now - DAY, hungryAt: now + DAY / 2 } };
      await openApp(page, { ...state, settings: { ...state.settings, [PET_SETTING]: pet } });
      await page.getByRole("navigation", { name: mobile ? "手机页面导航" : "页面导航", exact: true })
        .getByRole("button", { name: mobile ? "专注" : "开始工作", exact: true }).click();
      const launch = page.locator(".pet-launch");
      const origin = await launch.boundingBox();
      await launch.click();
      await page.getByRole("button", { name: "宠物小屋", exact: true }).click();
      const house = page.getByRole("dialog", { name: "宠物小屋" });
      const box = (await house.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      expect(await launch.boundingBox()).toEqual(origin);
      const grid = house.locator(".pet-items");
      for (const tab of ["背包喂食", "道具商店", "服饰", "衣橱换装"]) {
        await house.getByRole("button", { name: tab, exact: true }).click();
        await expectVisibleRows(grid, mobile ? 2 : 3, mobile || height < 800 ? 1 : 2);
        if (tab === "服饰") {
          await page.screenshot({ path: info.outputPath(`shop-${width}x${height}.png`) });
          const stage = house.locator(".pet-stage");
          const before = await stage.boundingBox();
          await grid.focus();
          await page.keyboard.press("End");
          await expect.poll(() => grid.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
          expect(await stage.boundingBox()).toEqual(before);
        }
      }
      await house.getByRole("button", { name: "关闭宠物小屋" }).click();
      await expect(launch).toBeFocused();
      expect(await launch.boundingBox()).toEqual(origin);
    });
  });
}
