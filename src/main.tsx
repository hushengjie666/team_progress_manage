import React from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { platformCapabilities } from "./platformCapabilities";
import ReactDOM from "react-dom/client";
import { DesktopReminder } from "./petReminder/DesktopReminder";
import { App } from "./App";
import { scheduleTauriLaunchFocus } from "./tauriLaunchFocus";
import { installTimerSoundUnlock } from "./notifications";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import "./styles.css";

const prepareTauriSmokeRuntime = async () => {
  if (import.meta.env.VITE_WDIO_TAURI === "1") {
    await import("@wdio/tauri-plugin");
  }
};

void prepareTauriSmokeRuntime().then(() => {
  const platform = platformCapabilities();
  const reminder = platform.isTauri && !platform.isMobile && getCurrentWindow().label === "pet-timer-reminder";
  if (!reminder) {
    scheduleTauriLaunchFocus();
    installTimerSoundUnlock();
  }

  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <AppErrorBoundary>
        {reminder ? <DesktopReminder /> : <App />}
      </AppErrorBoundary>
    </React.StrictMode>,
  );
});
