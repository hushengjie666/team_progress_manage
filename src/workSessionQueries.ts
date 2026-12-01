import { sortedByUpdatedAt } from "./workSessionSignals";
import { resolveMemberIdForProject } from "./memberIdentity";
import type { AppState, WorkSession } from "./types";

export const latestActiveOrPausedWorkSession = (state: AppState, taskId?: string, workSessionId?: string) =>
  sortedByUpdatedAt(state.workSessions)
    .filter((session) => session.status === "active" || session.status === "paused")
    .find((session) => (workSessionId ? session.id === workSessionId : true) && (taskId ? session.taskId === taskId : true));

export const activeWorkSessionForExecutor = (state: AppState, executorMemberId?: string) =>
  state.workSessions.find((session) => (session.status === "active" || session.status === "paused") && session.executorMemberId === executorMemberId);

export function workSessionBelongsToCurrentUser(state: AppState, session: WorkSession) {
  if (session.ownerAccountId) return session.ownerAccountId === state.auth.account?.id;
  if (session.executorMemberId) {
    const task = state.tasks.find((item) => item.id === session.taskId);
    return Boolean(task && resolveMemberIdForProject(state, task.projectId) === session.executorMemberId);
  }
  const timer = state.activeTimer;
  return timer?.mode === "focus" && !timer.prepared && timer.taskId === session.taskId &&
    (timer.workSessionId ? timer.workSessionId === session.id : timer.sessionId === session.focusSessionId);
}
