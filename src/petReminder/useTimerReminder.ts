import { createContext, useCallback, useEffect, useState } from "react";
import type { AppState, ActiveTimer } from "../types";
import { uid } from "../seed";
import { expirationReminder, type Reminder } from "./model";

type Controls = { reminder: Reminder | null; preview: () => void; act: (id: string, start: boolean) => void };
export const TimerReminderContext = createContext<Controls | null>(null);

export function useTimerReminder(state: AppState | null, stateRef: { current: AppState | null }, start: () => void) {
  const [request, setRequest] = useState<Reminder | null>(null);
  const expired = useCallback((timer: ActiveTimer, next: AppState) => setRequest(expirationReminder(timer, next)), []);
  const preview = () => setRequest({
    id: uid("reminder_preview"), preview: true, mode: "focus", nextMode: "short_break",
    preparedId: stateRef.current?.activeTimer?.sessionId,
  });
  const active = state?.activeTimer;
  const valid = request?.preparedId === active?.sessionId && (request?.preview || active?.prepared);
  const reminder = valid && state?.auth.token && (request?.preview || state.settings.timerEndPopupEnabled !== false) ? request : null;
  useEffect(() => {
    if (request && !reminder) setRequest(null);
  }, [request, reminder]);
  const act = (id: string, shouldStart: boolean) => {
    if (!reminder || reminder.id !== id) return;
    setRequest(null);
    const current = stateRef.current?.activeTimer;
    if (shouldStart && !reminder.preview && current?.prepared && current.sessionId === reminder.preparedId) start();
  };
  return { expired, controls: { reminder, preview, act } };
}
