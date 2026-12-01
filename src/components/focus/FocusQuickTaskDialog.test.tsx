import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "../../test/fixtures";
import * as draftModel from "../projectDetail/projectDetailControllerModel";
import { FocusQuickTaskDialog, saveFocusQuickTask } from "./FocusQuickTaskDialog";

const state = createInitialState();
const projectId = state.projects[0].id;
const task = state.tasks[0];
const draft = { ...draftModel.createEmptyProjectTaskDraft(), title: "记录项目事项" };
const actions = () => ({
  createProjectTask: vi.fn().mockResolvedValue(task),
  commitTask: vi.fn().mockResolvedValue(true),
});

describe("focus quick task", () => {
  it("offers joining today by default", () => {
    const html = renderToStaticMarkup(<FocusQuickTaskDialog state={state} projects={state.projects}
      taskActions={actions()} onClose={vi.fn()} onQueueFailure={vi.fn()} />);
    expect(html).toMatch(/<input type="checkbox" checked=""\/>同时加入今日任务/);
    expect(html).toContain("创建并加入今日");
  });

  it("locks the today choice and explains why for a daily draft", () => {
    vi.spyOn(draftModel, "createEmptyProjectTaskDraft").mockReturnValueOnce({ ...draft, isDaily: true });
    try {
      const html = renderToStaticMarkup(<FocusQuickTaskDialog state={state} projects={state.projects}
        taskActions={actions()} onClose={vi.fn()} onQueueFailure={vi.fn()} />);
      expect(html).toMatch(/<input type="checkbox" disabled="" aria-describedby="quick-task-daily-note" checked=""\/>/);
      expect(html).toContain("每日任务会自动出现在每日计划中");
    } finally {
      vi.restoreAllMocks();
    }
  });

  it.each([true, false])("creates once and respects the queue choice %s", async (joinToday) => {
    const commands = actions();
    const saved = vi.fn();
    const failed = vi.fn();
    await saveFocusQuickTask(commands, projectId, draft, joinToday, undefined, saved, failed);
    expect(commands.createProjectTask).toHaveBeenCalledExactlyOnceWith(projectId, draft, { notify: false });
    if (joinToday) expect(commands.commitTask).toHaveBeenCalledExactlyOnceWith(task.id);
    else expect(commands.commitTask).not.toHaveBeenCalled();
    expect(saved).toHaveBeenCalledOnce();
    expect(failed).not.toHaveBeenCalled();
  });

  it("lets the daily plan include daily tasks without a second queue write", async () => {
    const commands = actions();
    const saved = vi.fn();
    await saveFocusQuickTask(commands, projectId, { ...draft, isDaily: true }, true, undefined, saved, vi.fn());
    expect(commands.commitTask).not.toHaveBeenCalled();
    expect(saved).toHaveBeenCalledOnce();
  });

  it("recovers the existing project task after a queue failure", async () => {
    const commands = actions();
    commands.commitTask.mockResolvedValueOnce(false);
    const failed = vi.fn();
    await saveFocusQuickTask(commands, projectId, draft, true, undefined, vi.fn(), failed);
    const recovery = { taskId: task.id, projectId, draft };
    expect(failed).toHaveBeenCalledExactlyOnceWith(recovery);
    await saveFocusQuickTask(commands, projectId, draft, true, recovery, vi.fn(), failed);
    expect(commands.createProjectTask).toHaveBeenCalledOnce();
    expect(commands.commitTask.mock.calls).toEqual([[task.id], [task.id]]);
    expect(failed).toHaveBeenCalledOnce();
  });
});
