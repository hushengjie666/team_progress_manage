import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { endSessionInState, initialFilters, startTimerInState } from "./appModel";
import { initialProjectTaskFilters } from "./projectDetail";
import { useAppViewModelHooks } from "./appViewModelHooks";
import { useDebouncedStatePersistence } from "./appLifecyclePersistenceHooks";
import { useRunningTimerInterval, useTaskReminderInterval, useTimerRuntimeEffects } from "./appLifecycleTimerHooks";
import { createInitialState } from "./test/fixtures";
import { todayKey } from "./seed";
import type { AppState } from "./types";

const { stop, startWhiteNoise, playTimerSound } = vi.hoisted(() => {
  const stop = vi.fn();
  return { stop, startWhiteNoise: vi.fn(() => stop), playTimerSound: vi.fn() };
});
vi.mock("./notifications", () => ({ startWhiteNoise, playTimerSound, sendTimerNotification: vi.fn() }));
vi.mock("./useLocalDate", () => ({ useLocalDate: () => todayKey() }));
// Exercise dependency changes and effect cleanup across renders in the Node unit suite.
const harness = vi.hoisted(() => {
  type Slot = { deps: readonly unknown[]; value?: unknown; cleanup?: () => void };
  let slots: Slot[] = [];
  let index = 0;
  const changed = (slot: Slot | undefined, deps: readonly unknown[]) =>
    !slot || deps.length !== slot.deps.length || deps.some((dep, i) => !Object.is(dep, slot.deps[i]));
  function useMemo<T>(compute: () => T, deps: readonly unknown[]): T {
    const i = index++;
    if (changed(slots[i], deps)) slots[i] = { deps, value: compute() };
    return slots[i].value as T;
  }
  return {
    useMemo,
    useRef: <T>(current: T) => useMemo(() => ({ current }), []),
    useEffect(effect: () => void | (() => void), deps: readonly unknown[]) {
      const i = index++;
      if (!changed(slots[i], deps)) return;
      slots[i]?.cleanup?.();
      slots[i] = { deps, cleanup: effect() || undefined };
    },
    render<T>(hook: () => T): T {
      index = 0;
      return hook();
    },
    unmount() {
      slots.forEach((slot) => slot.cleanup?.());
      slots = [];
      index = 0;
    },
  };
});
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useMemo: harness.useMemo, useEffect: harness.useEffect, useRef: harness.useRef,
}));

const setToast = vi.fn();
const setItem = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), {
    location: new URL("http://localhost"), setTimeout, clearTimeout, setInterval, clearInterval,
  }));
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("localStorage", { setItem, getItem: () => null });
});
afterEach(() => {
  harness.unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function runningState() {
  const state = createInitialState();
  state.settings = { ...state.settings, whiteNoise: "rain", soundEnabled: true };
  return startTimerInState(state, "focus", state.tasks[0].id, new Date().toISOString(), "tick",
    { workSessionId: "work_tick" });
}

function tick(state: AppState) {
  const timer = state.activeTimer!;
  return { ...state, activeTimer: { ...timer, remaining: timer.remaining - 1 }, updatedAt: new Date().toISOString() };
}

it("keeps the audio source alive across ticks while the title counts down", () => {
  let state = runningState();
  const stopNoiseRef = { current: null };
  const render = () => harness.render(() => useTimerRuntimeEffects({ state, stopNoiseRef }));
  render();
  const title = document.title;
  for (let i = 0; i < 4; i++) {
    state = tick(state);
    render();
  }
  expect(document.title).not.toBe(title);
  expect(startWhiteNoise).toHaveBeenCalledTimes(1);
  expect(stop).not.toHaveBeenCalled();
  state.settings = { ...state.settings, whiteNoise: "brown" };
  render();
  state.settings = { ...state.settings, whiteNoiseVolume: 37 };
  render();
  expect(startWhiteNoise).toHaveBeenLastCalledWith("brown", 37);
  state.activeTimer = { ...state.activeTimer!, isRunning: false };
  render();
  expect(stop).toHaveBeenCalledTimes(3);
  state.activeTimer = { ...state.activeTimer, isRunning: true, mode: "short_break" };
  render();
  expect(startWhiteNoise).toHaveBeenCalledTimes(3);
  state.activeTimer = { ...state.activeTimer, mode: "focus" };
  render();
  state.settings = { ...state.settings, soundEnabled: false };
  render();
  expect(stop).toHaveBeenCalledTimes(4);
  expect(startWhiteNoise).toHaveBeenCalledTimes(4);
});

it("debounces durable cache changes even when faster countdown ticks continue", () => {
  let state = runningState();
  state.auth = { ...state.auth, status: "authenticated", account: {
    id: "sample", workspaceId: "sample-workspace", email: "sample@example.com", name: "Sample", createdAt: state.updatedAt, updatedAt: state.updatedAt,
  } };
  const render = () => harness.render(() => useDebouncedStatePersistence({ state, loaded: true, setToast }));
  render();
  for (let i = 0; i < 10; i++) {
    vi.advanceTimersByTime(100);
    state = tick(state);
    render();
  }
  expect(setItem).toHaveBeenCalledTimes(1);
  state.backend = { ...state.backend, status: "saving" };
  state.tasks = [...state.tasks];
  render();
  vi.advanceTimersByTime(300);
  expect(setItem).toHaveBeenCalledTimes(1);
  state.settings = { ...state.settings, whiteNoiseVolume: 28 };
  render();
  state.tasks = state.tasks.map((task, i) => i ? task : { ...task, isDaily: true });
  render();
  vi.advanceTimersByTime(249);
  expect(setItem).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(setItem).toHaveBeenCalledTimes(2);
  expect(JSON.parse(setItem.mock.lastCall![1])).toMatchObject({
    version: 5, settings: { whiteNoiseVolume: 28 }, dailyTaskCache: { tasks: [{ isDaily: true }] },
  });
  state.auth = { ...state.auth, status: "signed_out" };
  state.backend = { ...state.backend, serverUrl: "https://example.invalid" };
  render();
  vi.advanceTimersByTime(250);
  expect(JSON.parse(setItem.mock.lastCall![1])).toMatchObject({
    auth: { status: "signed_out" }, backend: { serverUrl: "https://example.invalid" },
  });
});

it("retains the derived models across ticks and invalidates task, project and plan changes", () => {
  let state = runningState();
  const options = {
    taskFilters: initialFilters, selectedWorkbenchProjectIds: [], setSelectedWorkbenchProjectIds: vi.fn(),
    selectedWorkspaceId: null, setSelectedWorkspaceId: vi.fn(), preferredFocusTaskId: null,
    setPreferredFocusTaskId: vi.fn(), platformAccounts: [], selectedTaskId: state.tasks[0].id,
    selectedProjectId: state.projects[0].id, projectTaskFilters: initialProjectTaskFilters,
  };
  const render = () => harness.render(() => useAppViewModelHooks({ state, ...options }));
  const initial = render();
  for (let i = 0; i < 4; i++) {
    state = tick(state);
    const next = render();
    for (const key of ["workspaceModel", "projectDetailModel", "todayPlan", "committedTasks", "poolTasks", "currentTask"] as const) {
      expect(next[key]).toBe(initial[key]);
    }
  }
  state = { ...state, tasks: state.tasks.map((task, i) => i ? task : { ...task, title: "Changed" }) };
  const edited = render();
  expect(edited.workspaceModel).not.toBe(initial.workspaceModel);
  expect(edited.projectDetailModel?.allProjectTasks.find(task => task.id === options.selectedTaskId)?.title).toBe("Changed");
  expect(edited.currentTask?.title).toBe("Changed");
  state = { ...state, projects: state.projects.map(project => ({ ...project, name: "Renamed" })) };
  expect(render().workspaceModel?.projectOverviewCards[0].name).toBe("Renamed");
  state = { ...state, dailyPlans: state.dailyPlans.map(plan => ({ ...plan, reflection: "updated" })) };
  expect(render().todayPlan?.reflection).toBe("updated");
});

it("settles once with the latest command after a callback change and foreground restore", () => {
  const state = runningState();
  const stateRef = { current: state };
  const setState = vi.fn();
  const old = vi.fn(), latest = vi.fn();
  const onTimerExpired = vi.fn();
  const render = (runTeamCommand: typeof old) => harness.render(() =>
    useRunningTimerInterval({ state, stateRef, setState, setToast, runTeamCommand, onTimerExpired }));
  render(old);
  render(latest);
  stateRef.current = { ...state, activeTimer: { ...state.activeTimer!, plannedEndAt: new Date(0).toISOString() } };
  window.dispatchEvent(new Event("pageshow"));
  window.dispatchEvent(new Event("focus"));
  vi.advanceTimersByTime(1000);
  expect(old).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
  expect(latest).toHaveBeenCalledWith(expect.objectContaining({ id: "work_tick", action: "finish" }));
  expect(playTimerSound).toHaveBeenCalledOnce();
});

it("resumes reminders after compatibility recovers and marks the task once with the latest command", () => {
  const state = createInitialState();
  state.settings.notificationsEnabled = true;
  state.backend.status = "incompatible";
  state.tasks = [{ ...state.tasks[0], reminderAt: new Date(0).toISOString() }];
  const stateRef = { current: state }, reminderSentRef = { current: new Set<string>() };
  const old = vi.fn(), latest = vi.fn();
  const render = (runTeamCommand: typeof old) => harness.render(() =>
    useTaskReminderInterval({ state: stateRef.current, stateRef, reminderSentRef, runTeamCommand }));
  render(old);
  vi.advanceTimersByTime(30_000);
  stateRef.current = { ...state, backend: { ...state.backend, status: "idle" } };
  render(old);
  vi.advanceTimersByTime(29_000);
  render(latest);
  vi.advanceTimersByTime(1000);
  expect(latest).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(30_000);
  expect(old).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledOnce();
});

it.each(["aborted", "completed", "disabled"] as const)("suppresses the reminder after %s", outcome => {
  const state = runningState();
  state.settings.timerEndPopupEnabled = outcome !== "disabled";
  const stateRef = { current: state };
  const onTimerExpired = vi.fn();
  harness.render(() => useRunningTimerInterval({ state, stateRef, setState: vi.fn(), setToast, runTeamCommand: vi.fn(), onTimerExpired }));
  if (outcome === "disabled") {
    stateRef.current = { ...state, activeTimer: { ...state.activeTimer!, plannedEndAt: new Date(0).toISOString() } };
  } else {
    stateRef.current = endSessionInState(state, outcome);
  }
  window.dispatchEvent(new Event("focus"));
  vi.advanceTimersByTime(1000);
  expect(onTimerExpired).not.toHaveBeenCalled();
});
