use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{Emitter, EventTarget, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const LABEL: &str = "pet-timer-reminder";

#[derive(Clone, Deserialize, Serialize)]
pub struct Payload {
    id: String,
    #[serde(flatten)]
    card: serde_json::Map<String, serde_json::Value>,
}

#[derive(Default)]
pub struct ReminderState(Mutex<Option<Payload>>);

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Start,
    Open,
    Dismiss,
}

#[derive(Clone, Serialize)]
struct Response<'a> {
    id: &'a str,
    action: Action,
}

fn require_window(window: &WebviewWindow, expected: &str) -> Result<(), String> {
    if window.label() == expected {
        Ok(())
    } else {
        Err("Unexpected reminder command source".into())
    }
}

fn take_matching(slot: &mut Option<Payload>, id: &str) -> bool {
    if slot.as_ref().is_some_and(|p| p.id == id) {
        slot.take();
        true
    } else {
        false
    }
}

#[tauri::command]
pub async fn show_pet_reminder(window: WebviewWindow, payload: Payload) -> Result<(), String> {
    require_window(&window, "main")?;
    let app = window.app_handle();
    let state = app.state::<ReminderState>();
    *state.0.lock().unwrap() = Some(payload);
    let show = || -> tauri::Result<()> {
        let child = match app.get_webview_window(LABEL) {
            Some(child) => child,
            None => WebviewWindowBuilder::new(
                app,
                LABEL,
                WebviewUrl::App("index.html?window=pet-timer-reminder".into()),
            )
            .title("宠物计时提醒")
            .inner_size(354.0, 378.0)
            .center()
            .resizable(false)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .focused(false)
            .visible(false)
            .build()?,
        };
        child.set_always_on_top(true)?;
        child.show()?;
        app.emit_to(
            EventTarget::webview_window(LABEL),
            "pet-reminder:changed",
            (),
        )?;
        Ok(())
    };
    show().map_err(|err| {
        state.0.lock().unwrap().take();
        if let Some(child) = app.get_webview_window(LABEL) {
            let _ = child.destroy();
        }
        err.to_string()
    })
}

#[tauri::command]
pub fn read_pet_reminder(window: WebviewWindow) -> Result<Option<Payload>, String> {
    require_window(&window, LABEL)?;
    let state = window.state::<ReminderState>();
    let current = state.0.lock().unwrap().clone();
    Ok(current)
}

// Native close shortcuts bypass the card buttons. Release the matching reminder in main as well.
pub fn notify_native_close(app: &tauri::AppHandle) {
    let state = app.state::<ReminderState>();
    let current = state.0.lock().unwrap().take();
    if let Some(payload) = current {
        let _ = app.emit_to(
            EventTarget::webview_window("main"),
            "pet-reminder:action",
            Response {
                id: &payload.id,
                action: Action::Dismiss,
            },
        );
    }
}

#[tauri::command]
pub async fn close_pet_reminder(window: WebviewWindow, id: String) -> Result<(), String> {
    require_window(&window, "main")?;
    let state = window.state::<ReminderState>();
    if take_matching(&mut state.0.lock().unwrap(), &id) {
        if let Some(child) = window.app_handle().get_webview_window(LABEL) {
            child.destroy().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn act_on_pet_reminder(
    window: WebviewWindow,
    id: String,
    action: Action,
) -> Result<(), String> {
    require_window(&window, LABEL)?;
    let state = window.state::<ReminderState>();
    if !take_matching(&mut state.0.lock().unwrap(), &id) {
        return Ok(());
    }
    let app = window.app_handle();
    app.emit_to(
        EventTarget::webview_window("main"),
        "pet-reminder:action",
        Response { id: &id, action },
    )
    .map_err(|e| e.to_string())?;
    if matches!(action, Action::Open) {
        super::restore_main_window_on_main_thread(app);
    }
    window.destroy().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_actions_leave_the_latest_card_intact() {
        let json = serde_json::json!({"id":"second","nextMode":"long_break","pet":{"name":"团团"}});
        let mut current = Some(serde_json::from_value(json.clone()).unwrap());
        assert!(!take_matching(&mut current, "first"));
        assert_eq!(serde_json::to_value(&current).unwrap(), json);
        assert!(take_matching(&mut current, "second"));
        assert!(!take_matching(&mut current, "second"));
    }
}
