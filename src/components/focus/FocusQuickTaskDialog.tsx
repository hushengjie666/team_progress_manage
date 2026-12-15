import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { defaultTaskStageForMode } from "../../appModel";
import { activeWorkspaceIdsForCurrentAccount, workspaceIdForProject, workspacesForState } from "../../accessControl";
import { resolveMemberIdForProject } from "../../memberIdentity";
import type { AppTaskActionsRuntime } from "../../appTaskActionsTypes";
import type { AppState, Project } from "../../types";
import type { ProjectTaskInput } from "../../projectDetail";
import { ProjectTaskCreateDialog } from "../projectDetail/ProjectTaskCreateDialog";
import { createEmptyProjectTaskDraft } from "../projectDetail/projectDetailControllerModel";

export type FocusQuickTaskRecovery = {
  taskId: string;
  projectId: string;
  draft: ProjectTaskInput;
};

type QuickTaskActions = Pick<AppTaskActionsRuntime, "createProjectTask" | "commitTask">;

export async function saveFocusQuickTask(
  actions: QuickTaskActions, projectId: string, draft: ProjectTaskInput, joinToday: boolean,
  recovery: FocusQuickTaskRecovery | undefined, onSaved: () => void,
  onQueueFailure: (recovery: FocusQuickTaskRecovery) => void,
) {
  const taskId = recovery?.taskId ?? (await actions.createProjectTask(projectId, draft, { notify: false }))?.id;
  if (!taskId) return false;

  if ((!joinToday || draft.isDaily) && !recovery) {
    onSaved();
    return true;
  }

  try {
    const savingQueue = actions.commitTask(taskId);
    onSaved();
    if (await savingQueue) return true;
  } catch {
    // The project task already exists. Retry only its queue write.
  }
  onQueueFailure({ taskId, projectId, draft });
  return true;
}

export function FocusQuickTaskDialog({ state, projects, defaultWorkspaceId, defaultProjectId, taskActions, recovery, onClose, onQueueFailure }: {
  state: AppState;
  projects: Project[];
  defaultWorkspaceId?: string;
  defaultProjectId?: string;
  taskActions: QuickTaskActions;
  recovery?: FocusQuickTaskRecovery;
  onClose: () => void;
  onQueueFailure: (recovery: FocusQuickTaskRecovery) => void;
}) {
  const recoveryProject = projects.find((project) => project.id === recovery?.projectId);
  const [workspaceId, setWorkspaceId] = useState(
    recoveryProject ? workspaceIdForProject(state, recoveryProject) ?? "" : defaultWorkspaceId ?? "",
  );
  const workspaceProjects = projects.filter((project) => !workspaceId || workspaceIdForProject(state, project) === workspaceId);
  const initialProject = recoveryProject ?? workspaceProjects.find((project) => project.id === defaultProjectId) ?? workspaceProjects[0];
  const [projectId, setProjectId] = useState(initialProject?.id ?? "");
  const [draft, setDraft] = useState<ProjectTaskInput>(() => recovery?.draft ?? ({
    ...createEmptyProjectTaskDraft(initialProject?.taskStageMode),
    primaryExecutorMemberId: initialProject ? resolveMemberIdForProject(state, initialProject.id) : undefined,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(recovery ? "任务已创建，但未加入今日队列。点击重试即可继续，不会重复创建任务。" : "");
  const [joinToday, setJoinToday] = useState(false);
  const includeToday = joinToday || Boolean(draft.isDaily) || Boolean(recovery);
  const [notice, setNotice] = useState<{ message: string; dismiss: () => void }>();
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(notice.dismiss, 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const submittingRef = useRef(false);
  const selectedProject = workspaceProjects.find((project) => project.id === projectId);
  const members = state.projectMembers.filter((member) => member.projectId === projectId && member.status !== "disabled");
  const accessibleWorkspaceIds = activeWorkspaceIdsForCurrentAccount(state);
  const workspaces = workspacesForState(state).filter((workspace) =>
    accessibleWorkspaceIds.has(workspace.id) || projects.some((project) => workspaceIdForProject(state, project) === workspace.id));

  const changeProject = (id: string) => {
    const project = projects.find((item) => item.id === id);
    setProjectId(id);
    setDraft((current) => ({
      ...current,
      stage: defaultTaskStageForMode(project?.taskStageMode ?? "software"),
      primaryExecutorMemberId: project ? resolveMemberIdForProject(state, id) : undefined,
      collaboratorMemberIds: [],
    }));
    setError("");
  };

  const changeWorkspace = (id: string) => {
    setWorkspaceId(id);
    const availableProjects = projects.filter((project) => !id || workspaceIdForProject(state, project) === id);
    if (!availableProjects.some((project) => project.id === projectId)) changeProject(availableProjects[0]?.id ?? "");
  };

  const submit = async () => {
    if (submittingRef.current || !selectedProject || !draft.title.trim()) return;
    submittingRef.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await saveFocusQuickTask(taskActions, projectId, draft, includeToday, recovery, () => {
        if (includeToday) onClose();
        else setNotice({ message: `已创建任务到「${selectedProject.name}」（未加入今日）`, dismiss: onClose });
      }, onQueueFailure);
      if (!saved) setError("任务保存失败，请重试。已填写的内容已保留。");
    } catch {
      setError("任务保存失败，请重试。已填写的内容已保留。");
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  if (notice) {
    const toast = <div className="global-toast" role="status">{notice.message}</div>;
    const stack = document.querySelector(".notification-stack");
    return stack ? createPortal(toast, stack) : <div className="notification-stack">{toast}</div>;
  }

  return (
    <ProjectTaskCreateDialog
      open
      heading="新增任务"
      confirmLabel={recovery ? "重试加入今日" : includeToday ? "创建并加入今日" : "仅创建到项目"}
      draft={draft}
      setDraft={setDraft}
      members={members}
      executors={members.filter((member) => member.roles.includes("executor") || member.id === draft.primaryExecutorMemberId)}
      taskStageMode={selectedProject?.taskStageMode ?? "software"}
      canEdit={Boolean(selectedProject)}
      fieldsDisabled={Boolean(recovery)}
      busy={busy}
      error={error}
      onCancel={onClose}
      onConfirm={() => void submit()}
      projectField={(
        <div className="focus-quick-task-location">
          <label>
            所属工作区
            <select value={workspaceId} disabled={busy || Boolean(recovery)} onChange={(event) => changeWorkspace(event.target.value)}>
              <option value="">全部工作区</option>
              {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
          <label>
            所属项目
            <select value={selectedProject?.id ?? ""} disabled={busy || Boolean(recovery) || !workspaceProjects.length} onChange={(event) => changeProject(event.target.value)}>
              {!workspaceProjects.length && <option value="">暂无可用项目</option>}
              {workspaceProjects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}{!workspaceId && ` · ${workspaces.find((workspace) => workspace.id === workspaceIdForProject(state, project))?.name ?? "未归属工作区"}`}
                </option>
              ))}
            </select>
          </label>
          <label className="focus-quick-task-today">
            <input type="checkbox" checked={includeToday} disabled={busy || Boolean(draft.isDaily) || Boolean(recovery)}
              aria-describedby={draft.isDaily ? "quick-task-daily-note" : undefined}
              onChange={(event) => setJoinToday(event.target.checked)} />
            同时加入今日任务
          </label>
          {draft.isDaily && <p className="empty" id="quick-task-daily-note">每日任务会自动出现在每日计划中</p>}
          {!workspaceProjects.length && <p className="empty">该工作区暂无可用项目，请切换工作区或先创建项目。</p>}
        </div>
      )}
    />
  );
}
