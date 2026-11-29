import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { platformCapabilities } from "../platformCapabilities";
import type { PetState } from "../focusPet/model";
import { reminderPet } from "./model";
import { ReminderCard, type ReminderAction } from "./ReminderCard";
import { TimerReminderContext } from "./useTimerReminder";

// Finish native creates, updates and closes in intent order, including on account switches.
let windowOperation = Promise.resolve();
function enqueue(command: () => Promise<void>) {
  windowOperation = windowOperation.then(command).catch(error => console.error("Pet reminder window", error));
}

export function ReminderHost({ pet, independent }: { pet: PetState; independent: boolean }) {
  const controls = useContext(TimerReminderContext);
  const latest = useRef(controls);
  latest.current = controls;
  const request = controls?.reminder;
  const portrait = request ? reminderPet(pet, Date.now()) : undefined;
  const data = useMemo(() => request && { ...request, pet: portrait }, [
    request, portrait?.name, portrait?.species, portrait?.wearing.head, portrait?.wearing.body, portrait?.wearing.charm,
  ]);
  const platform = platformCapabilities();
  const native = independent && platform.isTauri && !platform.isMobile;
  const [fallback, setFallback] = useState<string | null>(null);
  const nativeId = useRef<string | null>(null);

  useEffect(() => {
    if (!native || !data) {
      if (nativeId.current) {
        const id = nativeId.current;
        nativeId.current = null;
        enqueue(() => invoke("close_pet_reminder", { id }));
      }
      return;
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    enqueue(async () => {
      if (disposed) return;
      try {
        unlisten = await listen<{ id: string; action: ReminderAction }>("pet-reminder:action", ({ payload }) => {
          latest.current?.act(payload.id, payload.action === "start");
        }, { target: { kind: "WebviewWindow", label: "main" } });
        if (disposed) { unlisten(); return; }
        nativeId.current = data.id;
        await invoke("show_pet_reminder", { payload: data });
        if (!disposed) setFallback(null);
      } catch {
        if (!disposed) setFallback(data.id);
      }
    });
    return () => { disposed = true; unlisten?.(); };
  }, [data, native]);
  useEffect(() => () => {
    const id = nativeId.current;
    if (id) enqueue(() => invoke("close_pet_reminder", { id }));
  }, []);
  if (!data || (native && fallback !== data.id)) return null;
  return <ReminderCard data={data} onAction={action => controls?.act(data.id, action === "start")}/>;
}
