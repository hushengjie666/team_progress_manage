import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { prepareTimerStageInState, startTimerInState } from "../../appTimerStartSessionState";
import { createInitialState } from "../../test/fixtures";
import { WorkbenchTaskActions } from "./WorkbenchTaskActions";
import { WorkspaceWorkbenchColumns } from "./WorkspaceWorkbenchColumns";

vi.mock("../completion/CompletionFeedback", () => ({ useCompletionFeedback: () => vi.fn() }));

const state = createInitialState();
const task = state.tasks[0];
const timer = startTimerInState(state, "focus", task.id, state.updatedAt, "focus_test").activeTimer!;
const paused = { ...timer, isRunning: false, pausedAt: state.updatedAt };
const prepared = prepareTimerStageInState(state, "focus", task.id, state.updatedAt).activeTimer!;
const noop = () => {};

describe("workbench task timer states", () => {
  it.each([
    ["paused", paused, false],
    ["prepared", prepared, false],
    ["running", timer, true],
    ["running break", { ...timer, mode: "short_break" as const }, false],
    ["running on another task", { ...timer, taskId: "other" }, false],
  ] as const)("renders the correct primary action for a %s timer", (_, activeTimer, running) => {
    const renderColumn = (pool: boolean) => renderToStaticMarkup(
      <WorkspaceWorkbenchColumns
        quickTaskButton={null}
        myProjectTaskCards={[]}
        poolWorkbenchTasks={pool ? [{ ...task, status: "pool" }] : []}
        committedWorkbenchTasks={pool ? [] : [task]}
        selectedWorkbenchProjectIds={[]}
        toggleWorkbenchProject={noop}
        activeTimer={activeTimer}
        commitTask={noop}
        removeCommittedTask={noop}
        completeTask={async () => undefined}
        acceptTask={noop}
        canReviewTask={() => false}
        deleteTask={noop}
        selectTask={noop}
        moveCommittedTask={noop}
        splitTask={noop}
        beginFocus={noop}
      />,
    );

    const pool = renderColumn(true);
    expect(pool).toMatch(/<button class="small-button task-primary-action"[^>]*>.*加入队列<\/button>/);
    expect(pool).not.toMatch(/已暂停|执行中|running-task/);

    const queue = renderColumn(false);
    expect(queue).not.toContain("已暂停");
    if (running) {
      expect(queue).toContain("running-task");
      expect(queue).toContain("执行中");
      expect(queue).not.toContain("task-primary-action\"");
    } else {
      expect(queue).toMatch(/<button class="small-button task-primary-action"[^>]*>.*开始<\/button>/);
      expect(queue).not.toMatch(/执行中|running-task/);
    }
  });

  it.each(["加入队列", "开始"])("passes the task ID when clicking %s", (actionLabel) => {
    const onAction = vi.fn();
    const actions = WorkbenchTaskActions({
      task,
      actionLabel,
      actionIcon: null,
      isCompletedTask: false,
      isRunningTask: false,
      canSubmitReview: true,
      onAction,
    });
    const primary = actions.props.children.find((child: React.JSX.Element) => child.props.className === "task-primary-actions");
    const button = primary.props.children;
    expect(button.type).toBe("button");
    button.props.onClick();
    expect(onAction).toHaveBeenCalledExactlyOnceWith(task.id);
  });
});
