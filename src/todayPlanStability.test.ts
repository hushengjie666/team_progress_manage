import { describe, expect, it } from "vitest";
import { ensureTodayPlan, finishExpiredTimerInState, getTodayPlan, startTimerInState } from "./appModel";
import { currentTaskForFocus } from "./workbenchFocusModel";
import { createTestState } from "./test/fixtures";
import type { AppState, WorkSession } from "./types";

const stamp = new Date().toISOString();
const yesterday = new Date(Date.now() - 86_400_000).toISOString();

function sample() {
  const state = createTestState();
  state.auth = {
    ...state.auth, status: "authenticated",
    account: { id: "account_owner", name: "Owner", email: "owner@example.com", workspaceId: "workspace_test",
      createdAt: stamp, updatedAt: stamp },
  };
  const [first, second] = state.tasks;
  const historical = { ...first, id: "old", status: "in_progress" as const };
  const peer = { ...first, id: "peer", primaryExecutorMemberId: "teammate" };
  state.tasks = [historical, peer, first, second];
  state.dailyPlans = [{ ...getTodayPlan(state), committedTaskIds: [first.id, second.id] }];
  return { state, first, second, historical, peer };
}

describe("today queue stability", () => {
  it("repairs only today's own sessions and closes only the stale session even on a shared task", () => {
    const { state, first, second, peer } = sample();
    const make = (id: string, taskId: string, executorMemberId: string, status: WorkSession["status"], startedAt = stamp): WorkSession =>
      ({ id, taskId, executorMemberId, status, focusSessionId: "focus_" + id, startedAt, createdAt: startedAt,
        updatedAt: startedAt, totalPausedSeconds: 0 });
    const others = [
      make("active-peer", peer.id, "teammate", "active"),
      make("paused-peer", peer.id, "teammate", "paused"),
      make("stale-peer", first.id, "teammate", "paused", yesterday),
      { ...make("foreign-owner", peer.id, "member_owner", "active"), ownerAccountId: "another-account" },
    ];
    state.workSessions = [...others, make("stale-own", first.id, "member_owner", "active", yesterday),
      make("current-own", first.id, "member_owner", "paused"), make("another-own", second.id, "member_owner", "active")];
    state.dailyPlans[0].committedTaskIds = [];
    const repaired = ensureTodayPlan(state);
    expect(getTodayPlan(repaired).committedTaskIds).toEqual([first.id, second.id]);
    expect(repaired.workSessions.slice(0, others.length)).toEqual(others);
    expect(repaired.workSessions.find((s) => s.id === "stale-own")?.status).toBe("ended");
    expect(repaired.workSessions.find((s) => s.id === "current-own")?.status).toBe("paused");
  });

  it.each(["short_break", "long_break"] as const)("resumes the same queued task across %s and falls back safely", (mode) => {
    const { state, first, second, historical } = sample();
    state.settings.longBreakEvery = mode === "long_break" ? 1 : 4;
    state.focusSessions = [];
    const focused = startTimerInState(state, "focus", second.id, stamp);
    const resting = finishExpiredTimerInState(focused, stamp);
    expect(resting.activeTimer?.mode).toBe(mode);
    const running = startTimerInState(resting, mode, undefined, stamp);
    const next = (s: AppState, preferred = first.id, workspace?: string) =>
      finishExpiredTimerInState(s, stamp, preferred, workspace).activeTimer?.taskId;
    expect(next(running)).toBe(second.id);
    expect(next(running, second.id, "different-workspace")).toBeUndefined();
    const third = { ...first, id: "third" };
    running.tasks.push(third);
    running.dailyPlans[0].committedTaskIds.push(third.id);
    running.tasks = running.tasks.map((t) => t.id === second.id ? { ...t, status: "completed" } : t);
    expect(next(running, third.id)).toBe(third.id);
    expect(next(running, historical.id)).toBe(first.id);
    running.dailyPlans[0].committedTaskIds = [second.id];
    expect(next(running)).toBeUndefined();
    running.dailyPlans[0].committedTaskIds = [];
    expect(next(running)).toBeUndefined();
  });

  it("falls back when a synced plan removes the currently timed task", () => {
    const { state, first, second } = sample();
    const running = startTimerInState(state, "focus", second.id, stamp);
    running.dailyPlans[0].committedTaskIds = [first.id];
    expect(currentTaskForFocus(running, [first], second.id)?.id).toBe(first.id);
  });

  it("ignores an old prepared target when repairing or selecting work", () => {
    const { state, historical, first, second } = sample();
    const prepared = finishExpiredTimerInState(startTimerInState(state, "short_break", undefined, stamp), stamp);
    prepared.activeTimer = { ...prepared.activeTimer!, taskId: historical.id };
    const repaired = ensureTodayPlan(prepared);
    expect(repaired.workSessions).toEqual(prepared.workSessions);
    expect(getTodayPlan(repaired).committedTaskIds).toEqual([first.id, second.id]);
    const synced = [{ ...first, status: "in_progress" as const }, second];
    expect(currentTaskForFocus(repaired, synced, second.id)?.id).toBe(second.id);
    expect(currentTaskForFocus(repaired, synced)?.id).toBe(first.id);
    expect(currentTaskForFocus(repaired, [])).toBeUndefined();
  });
});
