# 修复番茄钟白噪音每秒重启并消除计时每秒全量重算与落盘

## 目标与使用场景
在专注计时运行期间，前端当前存在明显的性能浪费与音频缺陷：
1. **白噪音每秒被停掉并重建**：`useTimerRuntimeEffects` 的 `useEffect` 依赖数组包含了整个 `state` 对象，而 `updateWhiteNoisePlayback` 每次执行都会先停止再重启白噪音。番茄钟运行时每秒（加速模式每 250ms）都会生成新的 `state`，导致开启白噪音时每秒反复销毁并重建 Web Audio 节点，带来爆音、断续和额外 CPU 开销。
2. **计时每秒触发全应用重算、闭包重建与无效落盘**：计时器每秒把 `activeTimer.remaining` 写回顶层 `AppState` 后，`useAppWorkspaceViewModelHooks` / `useAppProjectDetailViewModelHooks` 几乎所有 `useMemo` 都以整个 `state` 为依赖，导致工作台与项目详情模型每秒全量重算；`App.tsx` 每次渲染无条件重新调用 `createAppRootRuntimes` / `createAppLoadedRuntimes` 产生全新对象引用；`useDebouncedStatePersistence` 监听整个 `[state, loaded]`，尽管 `saveState` 根本不保存 `activeTimer.remaining`，仍被迫每秒执行一次 `dailyTaskCache` + `JSON.stringify` + `localStorage.setItem`。

本次优化修复白噪音每秒重建 Bug，并消除番茄钟计时期间不必要的全量派生计算、回调引用抖动与无效 `localStorage` 写入。

## 本次范围
1. **修复白噪音副作用与计时器 Hook 依赖缺陷**
   - 修复 `src/appLifecycleTimerHooks.ts` 中 `useTimerRuntimeEffects` 的依赖数组，移除整对象 `state` 依赖，仅在影响白噪音播放的实际状态（`activeTimer?.isRunning`、`activeTimer?.mode`、`settings.soundEnabled`、`settings.whiteNoise`、`settings.whiteNoiseVolume`）变化时才启停或重建白噪音。
   - 排查并修复同文件中 `useRunningTimerInterval` 与 `useTaskReminderInterval` 的过期闭包/依赖遗漏问题（如通过稳定引用读取最新 `runTeamCommand`，并正确响应 `backend.status` 变化），确保计时结束结算与任务提醒不丢失、不重复。
2. **消除计时每秒 tick 引发的 ViewModel 全量重算**
   - 细化 `src/appWorkspaceViewModelHooks.ts` 与 `src/appProjectDetailViewModelHooks.ts` 中各 `useMemo` 的依赖项，按实际读取的业务切片（如 `projects`、`projectMembers`、`tasks`、`dailyPlans`、`workSessions`、`focusSessions`、`executionSignals`、`auth`、`settings` 等）进行依赖声明，避免仅因 `activeTimer.remaining` 或 `updatedAt` 跳动而反复重算工作台与项目详情模型。
   - 若将 `activeTimer.remaining` 高频变化与非计时派生计算做进一步隔离，须保持 `currentTask`、页面标题倒计时（`document.title`）、桌面托盘同步（`useDesktopTimerStatus`）和原生计时同步（`useNativeTimerSync`）的行为完全一致。
3. **稳定 `App` 层 Runtime 闭包引用**
   - 优化 `src/App.tsx` 中 `createAppRootRuntimes` 与 `createAppLoadedRuntimes` 的创建时机与依赖粒度，避免在无关状态（尤其是每秒计时 tick）变化时每次渲染都生成全新的对象引用传入 `AppAuthenticatedShellContainer`。
4. **消除计时期间每秒无效 `localStorage` 持久化**
   - 优化 `src/appLifecyclePersistenceHooks.ts` 中的 `useDebouncedStatePersistence`：仅当 `saveState` 实际持久化的数据内容（即 `dailyTaskCache` 所需任务字段、`settings`、`auth`、`backend` 持久化字段）发生变化时才触发防抖落盘；仅 `activeTimer.remaining` 或 `updatedAt` 跳动时不得触发 `saveState` / `localStorage.setItem`。
   - 保留 `pagehide` 与 `visibilitychange(hidden)` 时的保底刷盘逻辑。

## 明确不做
- 不修改 Go 后端（`team-server/`）、Tauri Rust 代码（`src-tauri/`）、CLI（`cli/`）或数据库迁移。
- 不改变 `localStorage` 的存储 key（`timemanage.app_state.v4`）与数据版本格式（`version: 5`），保证现有本地缓存无缝兼容。
- 不改变现有番茄钟视觉外观、白噪音音色、倒计时结算逻辑、快捷键或专注宠物交互。
- 不引入第三方状态管理库（如 Redux/Zustand）。

## 业务规则与异常边界
- **白噪音播放连续性**：专注计时开启白噪音后，在连续运行多个 tick 期间，白噪音节点必须保持连续播放（不重复调用 `stopWhiteNoise` / `startWhiteNoise`）；仅在暂停、结束、切换休息模式、关闭声音开关、切换白噪音类型或调整音量时才正确启停/更新。
- **持久化准确性**：用户修改设置、登录态切换、服务器地址变更、创建/编辑/完成任务或变更今日计划后，250ms 防抖保存仍正常触发；而在无上述变更的纯倒计时运行期间，不应产生无意义的 `localStorage.setItem`。
- **结算与同步正确性**：番茄钟正常到期、加速模式到期、切后台再切回（`visibilitychange` / `focus` / `pageshow`）恢复结算，以及向后端发送 `work-sessions finish` 命令的行为必须与原逻辑完全一致，且不得重复触发提示音或重复结算。
- **跨视图状态一致性**：在工作台、专注页、项目详情页与设置页切换，以及收到 WebSocket 实时增量更新时，所有 ViewModel 必须立即反映最新业务数据，不得因过度缓存导致界面数据陈旧。

## 验收标准
1. **白噪音不随计时每秒重启**：在专注页开启白噪音并启动番茄钟，持续倒计时多秒期间，音频平稳连续播放无每秒中断/重启动作；暂停、切换白噪音类型、调整音量或关闭声音时立即生效。
2. **计时期间无无效全量重算与落盘**：自动化单元测试可证明，在番茄钟连续每秒 tick（`remaining` 递减）期间：
   - `startWhiteNoise` / `stopWhiteNoise` 不会随 tick 被重复调用；
   - `saveState` / `localStorage.setItem` 不会随 tick 被重复调用，而真实业务/设置变更时正常落盘；
   - 工作台与项目详情 ViewModel 的派生结果引用保持稳定，不会因 `remaining` 跳动而每秒重算，业务字段变化时立即更新。
3. **计时与回归全通过**：番茄钟启动、暂停、继续、作废、自然到期结算、页面标题倒计时更新、任务提醒与既有专注页/工作台 E2E 测试全部通过，无功能退化。
4. **代码健康达标**：`npm run typecheck:unused`、`npm run audit:health` 与 `npm run verify:fast` 全部通过，不新增超长文件或未清理代码。

## 必要技术约束与方案
- 严格限定改动范围在前端 `src/` 与对应测试文件，与同期后端优化任务 `AD-014` 保持零文件交集以便并行实施与合并。
- 严格遵守仓库健康审计（单份 TS/TSX 文件不超过 500 行、建议控制在 300 行以内，不引入 `as any` 或无意义的透传包装文件）。
- 优先通过细化依赖与稳定引用解决问题，避免过度重构影响不相关组件。

## 测试计划
- **静态与单元测试**：
  - 扩展 `src/appLifecycleTimerHooks.test.ts`（或新增聚焦测试文件），覆盖：白噪音在连续 tick 中不重启、切换开关/类型/音量时正确重建、暂停/停止时正确清理、到期结算与提醒使用最新回调。
  - 新增单元测试覆盖 `useDebouncedStatePersistence` 在纯计时 tick 下不触发 `saveState`，在设置/任务/认证变更时正常防抖保存。
  - 新增单元测试覆盖 ViewModel 在纯计时 `remaining` 变化时保持派生结果引用稳定，在任务/项目/计划变化时正常重算。
  - 运行 `npm run verify:fast`、`npm run typecheck:unused`、`npm run audit:health`。
- **浏览器自动化验证（桌面 + 手机视口）**：
  - 回归专注页计时器、专注页布局稳定性和工作台核心 E2E 用例（如 `tests/e2e/focus-timer-layout.spec.ts`、`tests/e2e/workspace.spec.ts` 等），确认倒计时运行、白噪音设置切换、暂停/继续与页面交互完全正常。

## 未决问题
- 无。

## 决策记录
- **2026-11-29**：
  - 经代码审查确认 `src/appLifecycleTimerHooks.ts`、`src/appWorkspaceViewModelHooks.ts`、`src/appProjectDetailViewModelHooks.ts`、`src/appLifecyclePersistenceHooks.ts` 与 `src/App.tsx` 存在白噪音每秒重建及每秒 tick 连锁全量重算/落盘问题。
  - 本需求严格限定在前端范围内，与后端优化需求 `AD-014` 无文件交集，可直接并行实施。

<!-- autodev-task:AD-013 -->
