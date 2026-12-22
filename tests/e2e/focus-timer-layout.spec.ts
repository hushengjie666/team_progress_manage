import { expect, test } from "@playwright/test";
import { authenticatedState } from "./support/authenticatedState";
import { openApp } from "./support/openApp";
import { endSessionInState, startTimerInState } from "../../src/appModel";
import type { Task } from "../../src/types";
import { mockTeamBackend } from "./support/mockTeamBackend";
import { MOCK_SERVER } from "./support/constants";
import { rowsFromState } from "./support/mockTeamBackendState";

test.use({ viewport: { width: 1280, height: 820 } });

test("removes a running task from today's list while keeping its timer available", async ({ page }) => {
  const initial = authenticatedState();
  const task = initial.tasks[0];
  const state = startTimerInState(initial, "focus", task.id, new Date().toISOString(), "focus_outside_today",
    { workSessionId: "work_outside_today" });
  const showFocus = () => page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  const todayList = page.locator(".focus-todo-list");
  const currentTask = page.locator(".focus-current-panel");
  const pause = page.locator(".focus-timer-panel").getByRole("button", { name: "暂停", exact: true });

  await openApp(page, state);
  await showFocus();
  await expect(todayList).toContainText(task.title);
  await expect(pause).toBeVisible();

  await page.getByLabel("页面导航").getByRole("button", { name: "我的任务" }).click();
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/remove-task"));
  await page.locator(".task-item").filter({ hasText: task.title }).getByRole("button", { name: "移回活动清单" }).click();
  expect((await saved).ok()).toBe(true);

  await showFocus();
  await expect(todayList).not.toContainText(task.title);
  await expect(currentTask).toContainText(task.title);
  await expect(currentTask).toContainText("未列入今日任务");
  await expect(pause).toBeVisible();

  await page.reload();
  await showFocus();
  await expect(todayList).not.toContainText(task.title);
  await expect(currentTask).toContainText("未列入今日任务");
  await expect(pause).toBeVisible();
});

test("keeps today's plan intact when starting an unplanned task from a project fails", async ({ page }) => {
  const state = authenticatedState();
  const planned = state.tasks[0];
  const unplanned = { ...planned, id: "task_unplanned_start", title: "未安排的项目任务", status: "pool" as const };
  state.tasks.push(unplanned);
  await openApp(page, state);
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") writes.push(new URL(request.url()).pathname);
  });
  await page.route(`${MOCK_SERVER}/tasks/${unplanned.id}/start*`, (route) => route.fulfill({
    status: 403, contentType: "application/json", body: JSON.stringify({ error: "start denied" }),
  }));

  await page.getByRole("button", { name: "进入项目", exact: true }).first().click();
  await page.getByRole("button", { name: "任务", exact: true }).click();
  const row = page.locator(".project-task-row").filter({ hasText: unplanned.title });
  await row.getByTitle("开始番茄并加入今日计划").click();

  await expect(page.getByRole("alert")).toContainText("start denied");
  await expect(page.locator(".focus-todo-list")).toContainText(planned.title);
  await expect(page.locator(".focus-todo-list")).not.toContainText(unplanned.title);
  expect(writes.filter((path) => path.endsWith("/add-task"))).toEqual([]);
});

test("keeps today project cards in place when starting and switching tasks", async ({ page }, testInfo) => {
  const state = authenticatedState();
  const firstProject = state.projects[0];
  const secondProject = { ...firstProject, id: "project_focus_second", name: "第二个项目" };
  state.projects.push(secondProject);
  const member = { ...state.projectMembers[0], id: "member_focus_second", projectId: secondProject.id };
  state.projectMembers.push(member);
  state.tasks[0].project = firstProject.name;
  const secondTask = {
    ...state.tasks[0], id: "task_focus_second", title: "第二个项目的任务",
    projectId: secondProject.id, project: secondProject.name, sortOrder: 20,
    primaryExecutorMemberId: member.id, creatorMemberId: member.id,
  };
  state.tasks.push(secondTask);
  state.dailyPlans[0].committedTaskIds.push(secondTask.id);
  await openApp(page, state);
  await page.route(`${MOCK_SERVER}/tasks/*/start*`, async (route) => {
    const id = new URL(route.request().url()).pathname.split("/")[2];
    const task = state.tasks.find((item) => item.id === id)!;
    task.status = "in_progress";
    task.updatedAt = new Date().toISOString();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        delta: true, mutation_id: route.request().headers()["x-timemanage-mutation-id"],
        rows: rowsFromState(state).filter((row) => row.entity === "task" && row.id === id),
        deleted: [], settings: {}, server_time: task.updatedAt,
      }),
    });
  });
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  const headings = page.locator(".focus-project-heading strong");
  const expectedOrder = [firstProject.name, secondProject.name];
  await expect(headings).toHaveText(expectedOrder);
  const first = page.locator(".focus-todo-item").filter({ hasText: state.tasks[0].title });
  const second = page.locator(".focus-todo-item").filter({ hasText: secondTask.title });
  await second.getByRole("button", { name: "开始", exact: true }).click();
  await expect(second).toContainText("执行中");
  await expect(headings).toHaveText(expectedOrder);
  await first.getByRole("button", { name: "开始", exact: true }).click();
  await expect(first).toContainText("执行中");
  await expect(headings).toHaveText(expectedOrder);
  await page.screenshot({ path: testInfo.outputPath("focus-stable-project-order.png") });
  await page.reload();
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  await expect(headings).toHaveText(expectedOrder);
});

test("shows a recoverable page error instead of an empty window", async ({ page }) => {
  const state = authenticatedState();
  state.projects[0].name = { invalid: true } as unknown as string;
  await openApp(page, state);
  await expect(page.getByRole("heading", { name: "页面暂时无法显示" })).toBeVisible();
  await mockTeamBackend(page, authenticatedState());
  await page.getByRole("button", { name: "重新加载", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "页面导航", exact: true })).toBeVisible();
});

test("settles an expired focus timer without blanking the app when a task has no estimate history", async ({ page }) => {
  const initial = authenticatedState();
  initial.settings.notificationsEnabled = false;
  const state = startTimerInState(initial, "focus", initial.tasks[0].id,
    new Date(Date.now() - 26 * 60_000).toISOString(), "focus_missing_history",
    { workSessionId: "work_missing_history" });
  state.tasks[0] = { ...state.tasks[0], estimateHistory: null } as unknown as Task;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await openApp(page, state);
  await page.getByRole("dialog", { name: "专注完成" }).getByRole("button", { name: "知道了" }).click();
  await expect(page.getByRole("navigation", { name: "页面导航", exact: true })).toBeVisible();
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  await expect(page.locator(".timer-face")).toContainText("短休息");
  await expect(page.locator(".timer-countdown")).toHaveText("05:00");
  expect(errors).toEqual([]);
});

test("keeps the focus timer geometry stable while the countdown changes", async ({ page }, testInfo) => {
  const state = authenticatedState();
  const now = Date.now();
  state.tasks[0] = {
    ...state.tasks[0],
    status: "in_progress",
    actualPomodoros: 13,
    estimatePomodoros: 3,
  };
  state.activeTimer = {
    sessionId: "session_layout_stability",
    taskId: state.tasks[0].id,
    mode: "focus",
    duration: 600,
    remaining: 600,
    isRunning: true,
    startedAt: new Date(now).toISOString(),
    plannedEndAt: new Date(now + 10_000).toISOString(),
    totalPausedSeconds: 0,
    cycleIndex: 1,
    speedMultiplier: 60,
  };

  await openApp(page, state);
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();

  const orbit = page.locator(".focus-orbit");
  const face = page.locator(".timer-face");
  const countdown = page.locator(".timer-countdown");
  await expect(orbit).toBeVisible();
  await expect(face).toBeVisible();
  await expect(countdown).toBeVisible();

  const samples: Array<{
    orbit: { x: number; y: number; width: number; height: number };
    face: { x: number; y: number; width: number; height: number };
  }> = [];
  for (let index = 0; index < 12; index += 1) {
    const [orbitBounds, faceBounds] = await Promise.all([orbit.boundingBox(), face.boundingBox()]);
    expect(orbitBounds).not.toBeNull();
    expect(faceBounds).not.toBeNull();
    samples.push({ orbit: orbitBounds!, face: faceBounds! });
    await page.waitForTimeout(120);
  }

  const roundBounds = (bounds: { x: number; y: number; width: number; height: number }) => ({
    x: Math.round(bounds.x * 100) / 100,
    y: Math.round(bounds.y * 100) / 100,
    width: Math.round(bounds.width * 100) / 100,
    height: Math.round(bounds.height * 100) / 100,
  });
  const normalizedBounds = samples.map(({ orbit: orbitBounds, face: faceBounds }) => ({
    orbit: roundBounds(orbitBounds),
    face: roundBounds(faceBounds),
  }));
  expect(new Set(normalizedBounds.map((bounds) => JSON.stringify(bounds))).size).toBe(1);
  const stableOrbit = normalizedBounds[0].orbit;
  const stableFace = normalizedBounds[0].face;
  expect(stableOrbit.width).toBe(stableOrbit.height);
  expect(stableFace.width).toBe(stableFace.height);
  expect(stableFace.width).toBe(stableOrbit.width - 20);
  expect(stableFace.x + stableFace.width / 2).toBe(stableOrbit.x + stableOrbit.width / 2);
  expect(stableFace.y + stableFace.height / 2).toBe(stableOrbit.y + stableOrbit.height / 2);

  const countdownLayout = await countdown.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const faceBounds = element.closest(".timer-face")!.getBoundingClientRect();
    return {
      leftInset: bounds.left - faceBounds.left,
      rightInset: faceBounds.right - bounds.right,
      centerOffset: (bounds.left + bounds.width / 2) - (faceBounds.left + faceBounds.width / 2),
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    };
  });
  expect(countdownLayout.leftInset).toBeGreaterThanOrEqual(30);
  expect(countdownLayout.rightInset).toBeGreaterThanOrEqual(30);
  expect(countdownLayout.leftInset).toBeCloseTo(countdownLayout.rightInset, 1);
  expect(countdownLayout.centerOffset).toBeCloseTo(0, 1);
  expect(countdownLayout.scrollWidth).toBeLessThanOrEqual(countdownLayout.clientWidth);

  await expect(countdown).toHaveCSS("font-variant-numeric", "tabular-nums");
  await expect(orbit.locator(".focus-orbit-progress")).toHaveCount(1);
  await testInfo.attach("focus-timer-layout", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});

test("starts the selected break at its configured duration before the first focus session", async ({ page }) => {
  const state = authenticatedState();
  state.focusSessions = [];
  state.settings.shortBreakMinutes = 7;
  state.settings.longBreakMinutes = 23;
  state.settings.longBreakEvery = 4;
  await page.clock.setFixedTime(new Date());
  await openApp(page, state);
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();

  const modes = page.locator(".mode-switcher");
  const face = page.locator(".timer-face");
  await modes.getByRole("button", { name: "长休息" }).click();
  await expect(face.locator(".timer-countdown")).toHaveText("23:00");
  await expect(face).toContainText("长休息");
  await modes.getByRole("button", { name: "短休息" }).click();
  await expect(face.locator(".timer-countdown")).toHaveText("07:00");
  await expect(face).toContainText("短休息");
});

test("keeps a configured short break running after the team data refresh interval", async ({ page }, testInfo) => {
  const state = authenticatedState();
  state.settings.shortBreakMinutes = 7;
  await openApp(page, state);
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();
  await page.locator(".mode-switcher").getByRole("button", { name: "短休息" }).click();

  const timerFace = page.locator(".timer-face");
  const countdown = timerFace.locator(".timer-countdown");
  await expect(timerFace).toContainText("短休息");
  await expect(countdown).toHaveText(/06:5\d|07:00/);

  await page.waitForTimeout(6_000);

  await expect(timerFace).toContainText("短休息");
  await expect(countdown).toHaveText(/06:[45]\d/);
  await page.screenshot({ path: testInfo.outputPath("short-break-desktop.png") });
});

test("prepares the next stage at full duration and waits for the user to start", async ({ page }) => {
  const initial = authenticatedState();
  initial.settings = {
    ...initial.settings,
    focusMinutes: 1,
    devTimerSpeed100xEnabled: true,
  };
  const timestamp = new Date().toISOString();
  const state = startTimerInState(
    initial,
    "focus",
    initial.tasks[0].id,
    timestamp,
    "session_natural_finish",
    { workSessionId: "work_natural_finish" },
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const observed = { contexts: 0, oscillators: 0, peak: 0 };
    Object.assign(window, { timerAudioObserved: observed });
    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      constructor() {
        super();
        observed.contexts += 1;
      }
      createOscillator() {
        observed.oscillators += 1;
        return super.createOscillator();
      }
      createGain() {
        const gain = super.createGain();
        const connect = gain.connect.bind(gain);
        gain.connect = ((destination: AudioNode) => {
          if (destination !== this.destination) return connect(destination);
          const analyser = this.createAnalyser();
          analyser.connect(destination);
          const samples = new Float32Array(analyser.fftSize);
          const handle = setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            observed.peak = Math.max(observed.peak, ...samples.map(Math.abs));
          }, 25);
          setTimeout(() => clearInterval(handle), 5000);
          return connect(analyser);
        }) as typeof gain.connect;
        return gain;
      }
    };
  });
  let finishes = 0;
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    let firstBoot = true;
    window.fetch = async (...args) => {
      const input = args[0];
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const delay = firstBoot && url.pathname === "/app/bootstrap";
      if (delay) firstBoot = false;
      const response = await fetch(...args);
      if (delay) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      return response;
    };
  });
  const bootRequest = page.waitForRequest((request) => new URL(request.url()).pathname === "/app/bootstrap");
  const opening = openApp(page, state);
  await bootRequest;
  await page.route(`${MOCK_SERVER}/work-sessions/work_natural_finish/finish*`, async (route) => {
    finishes += 1;
    const ended = endSessionInState(state, "completed");
    await route.fulfill({ json: {
      mutation_id: route.request().headers()["x-timemanage-mutation-id"], delta: true,
      rows: rowsFromState(ended), deleted: [], settings: {}, server_time: ended.updatedAt,
    } });
  });
  await opening;
  await page.getByRole("dialog", { name: "专注完成" }).getByRole("button", { name: "知道了" }).click();
  await page.getByLabel("页面导航").getByRole("button", { name: "开始工作" }).click();

  const timerFace = page.locator(".timer-face");
  const countdown = timerFace.locator(".timer-countdown");
  const startButton = page.locator(".timer-controls").getByRole("button", { name: "开始" });
  await expect(timerFace).toContainText("短休息", { timeout: 5_000 });
  await expect(countdown).toHaveText("05:00");
  await expect(startButton).toBeVisible();
  const audioResult = () => page.evaluate(() =>
    (window as unknown as { timerAudioObserved: { contexts: number; oscillators: number; peak: number } }).timerAudioObserved);
  await expect.poll(async () => (await audioResult()).peak).toBeGreaterThan(0.001);
  expect(await audioResult()).toMatchObject({ contexts: 1, oscillators: state.settings.timerEndSoundRepeats });
  expect(errors).toEqual([]);

  await page.waitForTimeout(1_200);
  await expect(countdown).toHaveText("05:00");

  expect(finishes).toBe(1);
  await startButton.click();
  await expect(page.locator(".timer-controls").getByRole("button", { name: "暂停" })).toBeVisible();
  await expect(countdown).not.toHaveText("05:00", { timeout: 2_500 });
});
