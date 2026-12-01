import { workSessionBelongsToCurrentUser } from "./workSessionQueries";
import { dailyTaskBelongsToAccount } from "./dailyTasks";
import { resolveMemberIdForProject } from "./memberIdentity";
import { todayKey, uid } from "./seed";
import type { AppState, WorkSession } from "./types";
import { createExecutionSignal } from "./workSessionTransitions";
import { claimTodayPlanTasksForCurrentMemberInState, ensurePlanInState } from "./workSessionTodayPlan";
import { nowIso, today } from "./appClock";
import { currentAccountDailyPlansForDate, dailyPlanBelongsToCurrentAccount, workspaceIdForTask } from "./dailyPlanScope";
import { endActiveWorkSessionsForTaskInState } from "./appTimerWorkSession";

export const removeTaskFromTodayInState = (state: AppState, taskId: string, timestamp: string): AppState => {
  const endedState = endActiveWorkSessionsForTaskInState(state, taskId, timestamp);
  return {
    ...endedState,
    dailyPlans: endedState.dailyPlans.map((item) =>
      item.date === today() && dailyPlanBelongsToCurrentAccount(endedState, item) && item.committedTaskIds.includes(taskId)
        ? {
            ...item,
            committedTaskIds: item.committedTaskIds.filter((id) => id !== taskId),
            updatedAt: timestamp,
          }
        : item,
    ),
    tasks: endedState.tasks.map((task) =>
      task.id === taskId && task.status === "committed"
        ? { ...task, status: "pool", updatedAt: timestamp }
        : task,
    ),
    updatedAt: timestamp,
  };
};

const claimCurrentAccountTodayPlans = (state: AppState, date: string, timestamp: string) =>
  currentAccountDailyPlansForDate(state, date).reduce(
    (current, plan) => claimTodayPlanTasksForCurrentMemberInState(current, plan, timestamp),
    state,
  );

export const ensureTodayPlan = (state: AppState): AppState => {
  const todayDate = today();
  const timestamp = nowIso();
  const activeTimer = state.activeTimer;
  const activeTimerTask = activeTimer?.mode === "focus" && !activeTimer.prepared && activeTimer.taskId
    ? state.tasks.find((task) => task.id === activeTimer.taskId)
    : undefined;
  const hasActiveTimerWorkSession = Boolean(
    activeTimer &&
      state.workSessions.some((session) =>
        activeTimer.workSessionId ? session.id === activeTimer.workSessionId : session.focusSessionId === activeTimer.sessionId,
      ),
  );
  const repairedState =
    activeTimer && activeTimerTask && !hasActiveTimerWorkSession
      ? (() => {
          const workSession: WorkSession = {
            id: activeTimer.workSessionId ?? uid("work_session"),
            taskId: activeTimerTask.id,
            ownerAccountId: state.auth.account?.id,
            executorMemberId: resolveMemberIdForProject(state, activeTimerTask.projectId),
            focusSessionId: activeTimer.sessionId,
            status: activeTimer.isRunning ? "active" : "paused",
            startedAt: activeTimer.startedAt,
            pausedAt: activeTimer.pausedAt,
            totalPausedSeconds: activeTimer.totalPausedSeconds,
            createdAt: activeTimer.startedAt,
            updatedAt: timestamp,
          };
          return {
            ...state,
            workSessions: [workSession, ...state.workSessions],
            executionSignals: [createExecutionSignal(workSession, "work_started", timestamp, { source: "active_timer_repair" }), ...state.executionSignals],
            activeTimer: { ...activeTimer, workSessionId: workSession.id },
            updatedAt: timestamp,
          };
        })()
      : state;
  const ownSessions = repairedState.workSessions.filter((session) =>
    (session.status === "active" || session.status === "paused") && workSessionBelongsToCurrentUser(repairedState, session));
  const stale = ownSessions.filter((session) => todayKey(new Date(session.startedAt)) !== todayDate);
  const staleIds = new Set(stale.map((session) => session.id));
  let withActiveTasks = repairedState;
  for (const taskId of new Set(stale.map((session) => session.taskId))) {
    withActiveTasks = endActiveWorkSessionsForTaskInState(withActiveTasks, taskId, timestamp, "stale_active_session", staleIds);
  }
  for (const session of ownSessions) {
    if (staleIds.has(session.id)) continue;
    const taskId = session.taskId;
    const task = withActiveTasks.tasks.find((item) => item.id === taskId);
    if (!task || task.status === "completed" || task.status === "split" || task.status === "archived") continue;
    if (task.isDaily && (!dailyTaskBelongsToAccount(withActiveTasks, task) ||
      task.dailyRemovedDates?.[withActiveTasks.auth.account!.id] === todayDate)) continue;
    const { state: withPlan, plan } = ensurePlanInState(withActiveTasks, todayDate, timestamp, workspaceIdForTask(withActiveTasks, task));
    withActiveTasks = plan.committedTaskIds.includes(taskId)
      ? withPlan
      : {
          ...withPlan,
          dailyPlans: withPlan.dailyPlans.map((item) =>
            item.id === plan.id
              ? {
                  ...item,
                  committedTaskIds: Array.from(new Set([...item.committedTaskIds, taskId])),
                  updatedAt: timestamp,
                }
              : item,
          ),
          updatedAt: timestamp,
        };
  }
  if (currentAccountDailyPlansForDate(withActiveTasks, todayDate).length === 0) {
    withActiveTasks = ensurePlanInState(withActiveTasks, todayDate, timestamp).state;
  }
  return claimCurrentAccountTodayPlans(withActiveTasks, todayDate, timestamp);
};
