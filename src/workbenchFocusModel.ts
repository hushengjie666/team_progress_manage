import { getTodayPlan } from "./appTodayPlan";
import { accessibleProjectIdsForCurrentUser } from "./accessControl";
import { projectIdsForWorkspace } from "./workspaceScope";
import { dailyTaskForDate } from "./dailyTasks";
import { resolveCurrentMember } from "./memberIdentity";
import { filterTodayCommittedTasksForMember } from "./projectOverview";
import type { ActiveTimer, AppState, DailyPlan, ProjectMember, Task } from "./types";

export const committedTasksForPlan = (state: AppState, todayPlan: DailyPlan): Task[] =>
  todayPlan.committedTaskIds
    .map((id) => state.tasks.find((task) => task.id === id))
    .filter((task): task is Task => task !== undefined && task.status !== "split" && task.status !== "archived")
    .map((task) => dailyTaskForDate(task, todayPlan.date));

export const currentMemberForState = (state: AppState): ProjectMember | undefined => resolveCurrentMember(state);

export const focusTasksForMember = (state: AppState, committedTasks: Task[], currentMember?: ProjectMember): Task[] => {
  const accessible = accessibleProjectIdsForCurrentUser(state, currentMember);
  const visible = new Set(state.projects.filter((project) => !project.archivedAt && accessible.has(project.id)).map((project) => project.id));
  return filterTodayCommittedTasksForMember(state, committedTasks.filter((task) => visible.has(task.projectId)),
    currentMember, { includeUnassigned: true });
};

export function todayFocusQueue(state: AppState, workspaceId?: string | null, date?: string) {
  const tasks = committedTasksForPlan(state, getTodayPlan(state, date));
  const projects = workspaceId ? projectIdsForWorkspace(state, workspaceId) : undefined;
  return focusTasksForMember(state, projects ? tasks.filter((task) => projects.has(task.projectId)) : tasks,
    currentMemberForState(state));
}

export function nextExecutableFocusTask(queue: Task[], first?: string | null, second?: string | null) {
  const executable = queue.filter((task) => task.status === "committed" || task.status === "in_progress" || task.status === "pool");
  return executable.find((task) => task.id === first) ?? executable.find((task) => task.id === second) ?? executable[0];
}

const focusTaskRank = (task: Task) => {
  if (task.status === "in_progress") return 0;
  if (task.status === "pending_review") return 1;
  if (task.status === "committed") return 2;
  return 3;
};

const canShowAsFocusTask = (task: Task) => focusTaskRank(task) < 3;

export const activeTimerForFocus = (
  state: AppState,
  allowedProjectIds?: ReadonlySet<string>,
): ActiveTimer | undefined => {
  const active = state.activeTimer;
  if (!active?.taskId || !allowedProjectIds) return active;
  const activeTask = state.tasks.find((task) => task.id === active.taskId);
  return activeTask && allowedProjectIds.has(activeTask.projectId) ? active : undefined;
};

export const currentTaskForFocus = (
  state: AppState,
  focusCommittedTasks: Task[],
  preferredTaskId?: string | null,
  allowedProjectIds?: ReadonlySet<string>,
): Task | undefined => {
  const scopedActive = activeTimerForFocus(state, allowedProjectIds);
  if (state.activeTimer?.prepared && state.activeTimer.mode === "focus") {
    return nextExecutableFocusTask(focusCommittedTasks, preferredTaskId, scopedActive?.taskId);
  }
  if (scopedActive && scopedActive.mode !== "focus" && scopedActive.lastFocusTaskId) {
    const previous = focusCommittedTasks.find((task) => task.id === scopedActive.lastFocusTaskId && canShowAsFocusTask(task));
    if (previous) return previous;
  }
  if (scopedActive?.taskId) {
    const queued = focusCommittedTasks.find((task) => task.id === scopedActive.taskId);
    if (queued && canShowAsFocusTask(queued)) return queued;
    // Keep the user's already-started session actionable until it ends when the queue is cleared.
    if (!queued && !focusCommittedTasks.some(canShowAsFocusTask)) {
      const restored = state.tasks.find((task) => task.id === scopedActive.taskId && canShowAsFocusTask(task));
      if (restored) return restored;
    }
  }

  const preferredTask = preferredTaskId
    ? focusCommittedTasks.find((task) => task.id === preferredTaskId && canShowAsFocusTask(task))
    : undefined;
  if (preferredTask) return preferredTask;
  if (preferredTaskId) return focusCommittedTasks.find(canShowAsFocusTask);
  return [...focusCommittedTasks]
    .filter(canShowAsFocusTask)
    .sort((left, right) => focusTaskRank(left) - focusTaskRank(right) || left.sortOrder - right.sortOrder)[0];
};

export const taskById = (state: AppState, taskId?: string | null): Task | undefined => {
  if (!taskId) return undefined;
  return state.tasks.find((task) => task.id === taskId);
};
