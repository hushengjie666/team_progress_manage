import { useCallback, useMemo, useRef } from "react";
import { createAppLoadedRuntimes } from "./appLoadedRuntimes";
import { TimerReminderContext, useTimerReminder } from "./petReminder/useTimerReminder";
import { useAppLifecycleHooks } from "./appLifecycleHooks";
import { useAppKeyboardShortcuts } from "./appKeyboardShortcuts";
import { useAppViewModelHooks } from "./appViewModelHooks";
import { createAppRootRuntimes } from "./appRootRuntimes";
import { AppAuthenticatedShellContainer } from "./AppAuthenticatedShellContainer";
import { BootScreen } from "./components/BootScreen";
import { AppCompatibilityGate } from "./components/AppCompatibilityGate";
import { AppUnauthenticatedGate } from "./components/AppUnauthenticatedGate";
import { useAppShellState } from "./appShellState";
import { matchesDesktopTimerAction, startDesktopShortBreak, useDesktopTimerStatus, type DesktopTimerActionSource } from "./desktopTimerStatus";
import { useNativeTimerSync } from "./useNativeTimerSync";
import { useIOSDeepLinks } from "./useIOSDeepLinks";
import { createTeamDataRuntime } from "./teamStateRuntime";
import { createDailyPlanForDate, nowIso, today } from "./appModel";
import { taskById } from "./workbenchModel";

export function App() {
  const appShell = useAppShellState();
  const loadedRuntimesRef = useRef<ReturnType<typeof createAppLoadedRuntimes> | null>(null);
  const {
    state, setState, tab,
    selectedProjectId, projectTaskFilters, taskFilters,
    loaded, setLoaded, toast, setToast, setToastVisible,
    suppressAutoLogin,
    selectedTaskId, preferredFocusTaskId, setPreferredFocusTaskId,
    selectedWorkbenchProjectIds, setSelectedWorkbenchProjectIds,
    selectedWorkspaceId, setSelectedWorkspaceId,
    platformAccounts, setPlatformAccounts, setWorkspaceInvitations, setProjectInvitations,
    stateRef, reminderSentRef, stopNoiseRef, undoTimerRef, tabRef, selectedTaskIdRef,
  } = appShell;
  const teamDataRuntimeRef = useRef<ReturnType<typeof createTeamDataRuntime> | null>(null);
  if (!teamDataRuntimeRef.current) {
    teamDataRuntimeRef.current = createTeamDataRuntime({
      getState: () => stateRef.current,
      setState: (updater) => {
        const current = stateRef.current;
        const next = typeof updater === "function" ? updater(current) : updater;
        stateRef.current = next;
        setState(next);
      },
      setToast,
    });
  }
  const teamDataRuntime = teamDataRuntimeRef.current;
  const {
    runTeamCommand,
    workspaceAccountRuntime,
    updateState,
    backendActions,
    authActions,
  } = useMemo(() => createAppRootRuntimes(appShell, teamDataRuntime), [
    teamDataRuntime, appShell.backendPassword, platformAccounts, appShell.workspaceInvitations, appShell.projectInvitations,
  ]);

  const timerReminder = useTimerReminder(state, stateRef, () => loadedRuntimesRef.current?.focusActions.toggleTimer());
  useAppLifecycleHooks({
    onTimerExpired: timerReminder.expired,
    selectedWorkspaceId,
    preferredFocusTaskId,
    state,
    loaded,
    toast,
    tab,
    selectedTaskId,
    stateRef,
    tabRef,
    selectedTaskIdRef,
    undoTimerRef,
    stopNoiseRef,
    reminderSentRef,
    runTeamCommand,
    setState,
    setToast,
    setToastVisible,
    setLoaded,
    setPlatformAccounts,
    setWorkspaceInvitations,
    setProjectInvitations,
  });

  useAppKeyboardShortcuts({
    shell: appShell,
    beginTimer: (mode, taskId) => loadedRuntimesRef.current?.focusActions.beginTimer(mode, taskId) ?? Promise.resolve(),
    toggleTimer: () => loadedRuntimesRef.current?.focusActions.toggleTimer(),
    moveCommittedTask: (taskId, direction) => loadedRuntimesRef.current?.taskActions.moveCommittedTask(taskId, direction),
  });

  const appViewModel = useAppViewModelHooks({
    state,
    platformAccounts,
    taskFilters,
    selectedWorkbenchProjectIds,
    setSelectedWorkbenchProjectIds,
    selectedWorkspaceId,
    setSelectedWorkspaceId,
    preferredFocusTaskId,
    setPreferredFocusTaskId,
    selectedTaskId,
    selectedProjectId,
    projectTaskFilters,
  });
  const { workspaceModel } = appViewModel;
  const activeTimerTask = useMemo(
    () => state ? taskById(state, state.activeTimer?.taskId) : undefined,
    [state?.tasks, state?.activeTimer?.taskId],
  );
  const todayPlan = appViewModel.todayPlan ?? (state ? createDailyPlanForDate(state, today(), nowIso()) : undefined);
  const toggleDesktopTimerStatus = useCallback((source: DesktopTimerActionSource) => {
    if (!matchesDesktopTimerAction(stateRef.current, source)) return;
    loadedRuntimesRef.current?.focusActions.toggleTimer();
  }, [stateRef]);
  const abortDesktopTimerStatus = useCallback((source: DesktopTimerActionSource) => {
    if (!matchesDesktopTimerAction(stateRef.current, source)) return;
    void loadedRuntimesRef.current?.focusActions.finishTimer("aborted");
  }, [stateRef]);
  const startDesktopShortBreakFromMenu = useCallback((sessionId: string) => (
    startDesktopShortBreak(stateRef.current, sessionId, loadedRuntimesRef.current?.focusActions.beginTimer)
  ), [stateRef]);
  useDesktopTimerStatus({
    state,
    currentTask: activeTimerTask,
    toggleTimer: toggleDesktopTimerStatus,
    abortTimer: abortDesktopTimerStatus,
    startShortBreak: startDesktopShortBreakFromMenu,
  });
  useNativeTimerSync(state, activeTimerTask);
  useIOSDeepLinks(appShell.setTab);

  const authenticated = state?.auth.status === "authenticated" && Boolean(state.auth.token)
    && state.backend.status !== "incompatible" && Boolean(todayPlan && workspaceModel);
  const loadedRuntimes = useMemo(() => state && authenticated ? createAppLoadedRuntimes({
    shell: appShell,
    state,
    viewModel: appViewModel,
    updateState,
    runTeamCommand,
  }) : null, [
    authenticated, updateState, runTeamCommand, state?.auth.workspaces, state?.auth.workspace,
    appShell.tab, appShell.workspaceMode, selectedProjectId, selectedWorkspaceId, preferredFocusTaskId,
    appShell.draft, selectedTaskId, appShell.pendingDeleteTask, appShell.deletedTaskSnapshot,
    appShell.pendingSplit, appShell.quickNote, appShell.quickProjectDraft,
    workspaceModel?.projectOverviewCards[0]?.projectId, appViewModel.currentTask?.id, appViewModel.focusCommittedTasks[0]?.id,
  ]);
  loadedRuntimesRef.current = loadedRuntimes;

  if (!state) {
    return <BootScreen />;
  }

  if (state.backend.status === "incompatible") {
    return (
      <AppCompatibilityGate
        serverUrl={state.backend.serverUrl}
        compatibility={state.backend.compatibility}
        retry={() => window.location.reload()}
      />
    );
  }

  if (!todayPlan || !workspaceModel) {
    return <BootScreen />;
  }

  if (!loadedRuntimes) {
    return (
      <AppUnauthenticatedGate
        status={state.auth.status}
        serverUrl={state.backend.serverUrl}
        message={state.auth.message}
        suppressAutoLogin={suppressAutoLogin}
        updateServerUrl={(serverUrl) => backendActions.updateBackendSetting("serverUrl", serverUrl)}
        login={authActions.handleWorkspaceLogin}
      />
    );
  }

  return (
    <TimerReminderContext.Provider value={timerReminder.controls}>
      <AppAuthenticatedShellContainer
        shell={appShell}
        viewModel={{
          ...appViewModel,
          todayPlan,
          workspaceModel,
        }}
        state={state}
        navigation={loadedRuntimes.navigation}
        quickProject={loadedRuntimes.quickProject}
        workspaceAccountRuntime={workspaceAccountRuntime}
        taskActions={loadedRuntimes.taskActions}
        focusActions={loadedRuntimes.focusActions}
        projectActions={loadedRuntimes.projectActions}
        settingsActions={loadedRuntimes.settingsActions}
        backendActions={backendActions}
        authActions={authActions}
        loadDemoData={loadedRuntimes.loadDemoData}
        runCommand={loadedRuntimes.runCommand}
      />
    </TimerReminderContext.Provider>
  );
}
