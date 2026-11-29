import { dailyTaskCache, restoreDailyTaskFields } from "./dailyTaskCache";
import { withoutAccountOwnedSettings } from "./accountSettingKeys";
import { createInitialState } from "./seed";
import type {
  AppState,
  AuthState,
  BackendConnectionState,
  Settings,
} from "./types";

const STORAGE_KEY = "timemanage.app_state.v4";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));

type StoredAppRuntime = {
  version: 4 | 5;
  dailyTaskCache?: ReturnType<typeof dailyTaskCache>;
  settings: Partial<Settings>;
  auth: Partial<AuthState>;
  backend: Pick<BackendConnectionState, "serverUrl" | "username" | "deviceId" | "token">;
  updatedAt: string;
};

export const isCurrentAppStatePayload = (payload: unknown): payload is StoredAppRuntime => {
  if (!isRecord(payload)) return false;

  const backend = payload.backend;

  return (
    (payload.version === 4 || payload.version === 5) &&
    isRecord(payload.settings) &&
    isRecord(payload.auth) &&
    isRecord(backend) &&
    typeof payload.updatedAt === "string"
  );
};

export const parseCurrentAppStatePayload = (payload: unknown): AppState => {
  if (!isCurrentAppStatePayload(payload)) {
    throw new Error("不是当前版本的完整 TimeManage 数据。");
  }

  const initial = createInitialState();
  const state: AppState = {
    ...initial,
    settings: {
      ...initial.settings,
      ...withoutAccountOwnedSettings(payload.settings),
    },
    auth: {
      ...initial.auth,
      ...payload.auth,
      workspaces: undefined,
      workspaceMemberships: undefined,
    },
    backend: {
      ...initial.backend,
      serverUrl: payload.backend.serverUrl,
      username: payload.backend.username,
      deviceId: payload.backend.deviceId,
      token: payload.backend.token,
    },
    updatedAt: payload.updatedAt,
  };
  return state;
};

const readStoredState = (payload: string): AppState => parseCurrentAppStatePayload(JSON.parse(payload));

export async function loadState(): Promise<AppState> {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return createInitialState();
    return readStoredState(stored);
  } catch {
    return createInitialState();
  }
}

export function hydrateCachedDailyTaskFields(state: AppState, accountId: string) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const cached: StoredAppRuntime | null = raw && JSON.parse(raw);
    return restoreDailyTaskFields(state.tasks, cached?.dailyTaskCache, accountId, state.backend.serverUrl);
  } catch {
    return state.tasks;
  }
}

export function stateCacheContents(state: AppState): Omit<StoredAppRuntime, "updatedAt"> {
  return {
    version: 5,
    dailyTaskCache: dailyTaskCache(state),
    settings: withoutAccountOwnedSettings(state.settings),
    auth: {
      status: state.auth.status,
      token: state.auth.token,
      expiresAt: state.auth.expiresAt,
      account: state.auth.account,
      workspace: state.auth.workspace,
      membership: state.auth.membership,
      bootstrapped: state.auth.bootstrapped,
      message: state.auth.message,
    },
    backend: {
      serverUrl: state.backend.serverUrl,
      username: state.backend.username,
      deviceId: state.backend.deviceId,
      token: state.backend.token,
    },
  };
}

export async function saveState(state: AppState, contents = stateCacheContents(state)): Promise<void> {
  const payload = { ...contents, updatedAt: new Date().toISOString() };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Tauri/WebView privacy modes can make localStorage unavailable; runtime state still remains in memory.
  }
}
