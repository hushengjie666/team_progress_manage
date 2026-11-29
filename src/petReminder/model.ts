import type { ActiveTimer, AppState, SessionMode } from "../types";
import { condition, type PetState } from "../focusPet/model";

export type Reminder = {
  id: string;
  mode: SessionMode;
  nextMode: SessionMode;
  task?: string;
  progress?: number;
  preparedId?: string;
  preview?: boolean;
};

export type ReminderCardData = Reminder & {
  pet?: { name: string; species: NonNullable<PetState["pet"]>["species"]; wearing: PetState["wearing"] };
};

export function expirationReminder(timer: ActiveTimer, next: AppState): Reminder | null {
  const prepared = next.activeTimer;
  if (!prepared?.prepared || next.settings.timerEndPopupEnabled === false) return null;
  const taskId = timer.mode === "focus" ? timer.taskId : prepared.taskId;
  return {
    id: timer.sessionId, mode: timer.mode, nextMode: prepared.mode, preparedId: prepared.sessionId,
    task: next.tasks.find(item => item.id === taskId)?.title,
    progress: timer.mode === "focus" ? timer.cycleIndex : undefined,
  };
}

export function reminderPet(state: PetState, now: number): ReminderCardData["pet"] {
  if (!state.pet || condition(state, now).dead) return undefined;
  return { name: state.pet.name, species: state.pet.species, wearing: state.wearing };
}

export const breakName = (mode: SessionMode) => mode === "long_break" ? "阶段休息" : "短休息";
