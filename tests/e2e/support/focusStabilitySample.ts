import { authenticatedState } from "./authenticatedState";

export function focusStabilitySample() {
  const state = authenticatedState();
  const base = state.tasks[0];
  const [a, b, c, old, shared] = ["核对需求", "整理访谈", "编写摘要", "上周的交付", "队友的联调"].map((title, index) =>
    ({ ...base, title, id: "focus_" + index, sortOrder: index }));
  const peer = { ...state.projectMembers[0], id: "peer_member", accountId: "peer_account", email: "peer@example.com" };
  state.projectMembers.push(peer);
  state.tasks = [{ ...old, status: "in_progress" }, { ...shared, primaryExecutorMemberId: peer.id,
    collaboratorMemberIds: [base.primaryExecutorMemberId!] }, a, b, c];
  state.dailyPlans[0].committedTaskIds = [a.id, b.id, c.id];
  state.workSessions = (["active", "paused"] as const).map((status) => ({
    id: "peer_" + status, focusSessionId: "peer_focus_" + status, status, taskId: shared.id, ownerAccountId: peer.accountId,
    executorMemberId: peer.id, startedAt: state.updatedAt, createdAt: state.updatedAt, updatedAt: state.updatedAt, totalPausedSeconds: 0,
  }));
  state.focusSessions = state.workSessions.map((session) => ({
    id: session.focusSessionId, taskId: session.taskId, mode: "focus", duration: 1500,
    startedAt: session.startedAt, interruptionCounts: { internal: 0, external: 0 },
  }));
  state.settings = { ...state.settings, focusMinutes: 5, shortBreakMinutes: 1, timerEndPopupEnabled: false };
  return { state, a, b, c, shared };
}
