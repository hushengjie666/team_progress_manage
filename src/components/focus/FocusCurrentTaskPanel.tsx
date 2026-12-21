import { useSyncExternalStore } from "react";
import { useCompletionFeedback } from "../completion/CompletionFeedback";
import type { CompleteTask } from "../../appTaskActionsTypes";
import { Check, Target } from "lucide-react";
import type { Task } from "../../types";
import { PomodoroProgress } from "./PomodoroProgress";

// Match the side-by-side layout in focus-responsive.css.
const desktopLayout = typeof window === "undefined" ? undefined : window.matchMedia("(min-width: 1181px)");

function subscribeLayout(update: () => void) {
  desktopLayout?.addEventListener("change", update);
  return () => desktopLayout?.removeEventListener("change", update);
}

function CurrentProgress({ actual, estimate }: { actual: number; estimate: number }) {
  const estimated = estimate > 0;
  const proportional = estimate > 8 || !Number.isInteger(estimate);
  const label = estimated ? `估算 ${estimate} 个番茄` : "未估算";
  return (
    <div className="current-progress" role="group" aria-label={`已完成 ${actual} 个番茄，${label}`}>
      <div className="current-progress-reading">
        番茄进度
        <span>{actual} / {estimated ? estimate : label}</span>
      </div>
      {estimated && (
        <div className={proportional ? "current-progress-track continuous" : "current-progress-track"} aria-hidden="true">
          {proportional ? (
            <span className="filled" style={{ width: `${Math.min(1, actual / estimate) * 100}%` }} />
          ) : Array.from({ length: estimate }, (_, index) => (
            <span key={index} className={index < actual ? "filled" : undefined} />
          ))}
        </div>
      )}
    </div>
  );
}

export function FocusCurrentTaskPanel(props: {
  currentTask?: Task;
  outsideTodayList: boolean;
  completionLabel?: string;
  saving: boolean;
  completeTask: CompleteTask;
}) {
  const desktop = useSyncExternalStore(subscribeLayout, () => desktopLayout?.matches ?? false, () => false);
  const prepareFeedback = useCompletionFeedback();
  const { currentTask } = props;
  const notes = desktop ? currentTask?.notes?.trim() : currentTask?.notes || "番茄期间只做这一件事。";
  const isPendingReview = currentTask?.status === "pending_review";

  const metadata = currentTask && (
    <div className="task-meta">
      <span>{currentTask.project}</span>
      {props.outsideTodayList && <span className="task-state-chip">未列入今日任务</span>}
    </div>
  );

  return (
    <div className="focus-current-panel">
      {desktop ? (
        <h2 className="current-heading"><Target size={17} aria-hidden="true" />当下清单</h2>
      ) : (
        <div className="section-title">
          <div>
            <p className="eyebrow">当前工作</p>
            <h2>当下清单</h2>
          </div>
          <Target size={20} />
        </div>
      )}
      {currentTask ? (
        <div className="focus-current-content">
          <div key={currentTask.id} className="current-description" tabIndex={desktop ? 0 : undefined}>
            {desktop && metadata}
            <strong>{currentTask.title}</strong>
            {notes && <p>{notes}</p>}
          </div>
          {desktop ? (
            <CurrentProgress actual={currentTask.actualPomodoros} estimate={currentTask.estimatePomodoros} />
          ) : (
            <PomodoroProgress actual={currentTask.actualPomodoros} estimate={currentTask.estimatePomodoros} />
          )}
          {!desktop && metadata}
          {isPendingReview ? (
            <button className="small-button" disabled>
              <Check size={15} />
              已提交验收
            </button>
          ) : props.completionLabel && (
            <button className="small-button" disabled={props.saving} onClick={(event) => props.completeTask(currentTask.id, prepareFeedback(currentTask.id, event))}>
              <Check size={15} />
              {props.completionLabel === "完成" ? "完成任务" : props.completionLabel}
            </button>
          )}
        </div>
      ) : (
        <p className="empty">工作队列为空，先从左侧清单选择任务。</p>
      )}
    </div>
  );
}
