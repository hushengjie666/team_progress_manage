import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ReminderCard } from "./ReminderCard";
import type { ReminderCardData } from "./model";

export function DesktopReminder() {
  const [data, setData] = useState<ReminderCardData | null>(null);
  useEffect(() => {
    let disposed = false;
    let generation = 0;
    const refresh = async () => {
      const revision = ++generation;
      const next = await invoke<ReminderCardData | null>("read_pet_reminder");
      if (!disposed && revision === generation) setData(next);
    };
    const listener = listen("pet-reminder:changed", refresh, { target: { kind: "WebviewWindow", label: "pet-timer-reminder" } });
    void listener.then(() => { if (!disposed) void refresh(); });
    return () => { disposed = true; void listener.then(remove => remove()); };
  }, []);
  return data && <ReminderCard desktop data={data} onAction={action => {
    void invoke("act_on_pet_reminder", { id: data.id, action });
  }}/>;
}
