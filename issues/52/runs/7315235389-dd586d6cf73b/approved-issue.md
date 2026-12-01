# 修复今日任务自动添加他人或历史任务与自动切换任务问题

## 目标与使用场景
用户在使用「今日任务」与专注计时器时反馈了一个严重影响信任感的问题：**「今日任务会自动添加任务，还会自动切换任务」**。

经逐行排查代码，定位到三处确凿的逻辑缺陷：
1. **休息结束时从全库乱抓任务，导致自动切换并连带自动加今日**：`src/appTimerExpirationState.ts` 中 `finishExpiredTimerInState` 在短休/长休结束准备下一轮专注时，执行 `ended.tasks.find((task) => task.status === "committed" || task.status === "in_progress")`——它完全没有限定在「当前用户的今日任务队列（`todayPlan.committedTaskIds`）」内查找，也没有过滤工作区/项目/执行人，更没有记住用户休息前正在推进的任务，导致休息一结束就突然切到一个陌生/历史/他人的任务；一旦用户再点开始，后端又顺手把这个乱切出来的任务自动塞进了今日任务列表。
2. **`ensureTodayPlan` 未过滤执行人，把队友的活跃会话自动塞进自己今日任务**：`src/appTodayPlanState.ts` 中 `ensureTodayPlan` 收集所有今天处于 `active / paused` 状态的 `workSessions`，**完全未校验该会话是否属于当前账号/当前成员**，在团队项目里只要队友今天有进行中或暂停的工作会话，刷新/加载后就会自动把队友的任务添加到当前用户的今日计划里。
3. **当前焦点任务在同步与状态切换时容易无故跳走**：`src/workbenchFocusModel.ts` 与 `src/appWorkspaceViewModelHooks.ts` 在焦点任务未锁定或刚结束一轮番茄后，容易因为排序权重（`in_progress > pending_review > committed`）或他人任务状态更新触发重排而自动切走用户当前正在看的任务。

本次需求彻底根治上述“自动乱加今日任务”与“无故自动切换任务”的问题，让今日任务清单和当前专注任务始终严格受用户本人掌控。

## 依赖关系
- 与同期需求 `AD-017`（每日一句与宠物弹窗滚动条优化）、`AD-018`（今日任务面板新增任务可选是否加入今日）无文件交集，彼此独立，可直接并行实施与合并。

## 本次范围
1. **彻底修复「今日任务自动添加他人/无关任务」**
   - 修复 `src/appTodayPlanState.ts` 中 `ensureTodayPlan` 的活跃会话补录逻辑：
     - 只允许针对**当前登录账号/当前成员本人**的今日有效活跃会话（如匹配当前 `activeTimer` 对应的本机活跃会话，或 `executorMemberId` 确认为当前账号在对应项目中的成员 ID）做今日计划一致性修复；
     - **严禁把其他团队成员的 `active / paused` `workSessions` 对应任务自动加入当前用户的 `dailyPlans.committedTaskIds`**；
     - 同样不得在修复阶段误把其他成员的过期会话当作当前用户会话乱改。
   - 审查 `src/appTodayPlan.ts`、`src/dailyPlanScope.ts` 与 `src/teamActiveTimerReconciliation.ts`（如涉及）中所有会往 `committedTaskIds` 追加任务的路径，确保除了「用户主动加入今日 / 用户主动对某任务点击开始专注 / 属于当前用户且当日未移除的每日打卡任务（`isDaily`）」之外，没有任何后台路径会悄悄往今日任务塞进陌生任务。
2. **彻底修复「休息结束/计时流转时自动乱切任务」**
   - 重构 `src/appTimerExpirationState.ts` 中 `finishExpiredTimerInState`（以及调用方 `src/appLifecycleTimerHooks.ts` / `src/appTimerStartSessionState.ts` 必要上下文传递）：
     - 记录专注阶段结束前的目标任务（例如在进入休息的 `activeTimer` 或状态流转中保留刚专注过的 `lastFocusTaskId` / 上一焦点任务，或由调用方传入当前合法的今日队列与 `preferredFocusTaskId`）；
     - 休息（短休息 / 阶段休息）自然结束准备下一轮专注时，**绝对禁止扫描全量 `ended.tasks`**，改按以下严格优先级选择下一准备任务：
       1. 休息前刚专注的任务（前提：仍在**当前用户的今日任务队列**中、属于当前可见作用域，且状态未完成/未归档/未拆分）；
       2. 用户当前显式选中的 `preferredFocusTaskId`（同样须在当前用户今日队列内且未完成）；
       3. **当前用户的今日任务队列**（`focusCommittedTasks`）中按队列顺序排在最前面的未完成任务；
       4. 若当前用户今日队列里已无可执行任务，则准备为**无任务自由专注**（`taskId: undefined`），**绝不把今日队列外的历史任务或他人任务强行拉来替代**。
3. **稳定当前焦点任务，防止同步/重排无故自动切换**
   - 优化 `src/workbenchFocusModel.ts` 与 `src/appWorkspaceViewModelHooks.ts`：
     - 用户在专注页选中某个任务、开始/完成一个番茄（任务本身尚未点完成）后，应稳定保持该任务为当前焦点任务，不因其他任务变为 `in_progress`（例如团队成员更新了同项目另一任务）或收到实时增量同步而突然跳走；
     - 仅当当前焦点任务被用户主动切换、被完成、被移出今日队列、被删除/归档或切出了所属工作空间时，才平滑回退到今日队列中的下一个合法任务；
     - 检查 `activeTimer.prepared === true`（未点开始的准备态）时的展示优先级：当用户已经手动点击切换了另一项今日任务（更新 `preferredFocusTaskId`）时，允许尊重用户手动选择（同步更新准备态目标任务或避免被旧准备态强行拉回旧任务），杜绝“刚点选任务 B，又自动弹回任务 A”的体验。

## 明确不做
- 不移除用户主动点击「每日任务（`isDaily`）」的既定每日自动出现能力（当天移除仍继续尊重 `dailyRemovedDates`）。
- 不修改「用户主动点击某任务的开始专注按钮」时的既有行为。
- 不修改 Go 后端（`team-server/`）或数据库迁移（若涉及检查客户端与服务端交互，在前端严格做好账号/成员隔离即可）。
- 不修改 `AD-017` 涉及的每日一句/宠物弹窗，也不修改 `AD-018` 涉及的新增任务弹窗 UI。

## 业务规则与异常边界
- **跨账号/团队隔离硬约束**：团队工作区中存在成员 A（当前登录用户）与成员 B（队友），当成员 B 有 `status: "active"` 或 `"paused"` 的 `workSession` 时，成员 A 登录、刷新页面或收到 WebSocket 增量同步后，成员 B 的任务**绝不得**出现在成员 A 的今日任务中，也绝不得把成员 A 的当前焦点任务切换成成员 B 的任务。
- **今日队列外隔离硬约束**：仓库中存在未列入今日计划的历史 `committed` / `in_progress` 任务时，无论专注结束进入休息还是休息结束进入下一番茄，**绝不得**自动切到该任务，更不得因此将其自动加入今日任务。
- **连续专注同一任务不跑偏**：用户今日队列有任务 A、任务 B，用户选择任务 B 专注完 1 个番茄并度过短休息后，准备好的下一轮番茄仍应稳稳停在任务 B（只要任务 B 未完成且仍在今日队列），不会自动跳回排在前面的任务 A。
- **用户手动选任务不被打回**：当处于休息后 `prepared: true` 准备态时，用户点击今日队列中另一个任务 C，当前焦点应稳定停在任务 C 且随后点「开始专注」启动的就是任务 C。
- **已完成任务平滑过渡**：若任务 B 在休息期间或专注结束后已被用户标记完成，休息结束时自动选今日队列内下一个未完成任务；若今日队列全已完成，则进入无任务自由专注态，不乱抓池外任务。

## 验收标准
1. **不再自动添加他人或无关任务**：在团队多成员数据场景（队友存在今日活跃/暂停工作会话、项目中存在历史 `committed / in_progress` 非今日任务）下，登录、刷新、同步与完整跑完「专注 → 短休 → 下一番茄」流程，当前用户的今日任务列表不会自动多出任何未主动添加的他人或历史任务。
2. **不再无故自动切换任务**：
   - 选中今日队列第 2 项任务 B 跑完专注 + 短休息后，下一番茄仍准确保持在任务 B，不会自动跳回任务 A 或其他无关任务；
   - 收到队友任务状态变为 `in_progress` 的同步更新时，当前焦点任务纹丝不动；
   - 处于准备态时手动切换到任务 C，不会自动弹回旧任务，点击开始后正常以任务 C 计时。
3. **原有合法行为不受影响**：每日任务（`isDaily`）按规则出现与当日移除、用户主动加入/移除今日、用户主动点击任意任务开始专注、以及所有既有计时器队列与工作会话测试全部保持通过。
4. **自动化验证与代码健康全绿**：新增针对上述所有复现路径的单元测试与 E2E 回归测试通过；`npm run verify:fast`、`npm run typecheck:unused`、`npm run audit:health` 全部通过。

## 必要技术约束与方案
- 严格限定改动在前端状态与计时流转域（`src/appTodayPlanState.ts`、`src/appTimerExpirationState.ts`、`src/workbenchFocusModel.ts`、`src/appWorkspaceViewModelHooks.ts`、`src/appFocusActionsRuntime.ts`、`src/appLifecycleTimerHooks.ts` 等核心域文件及对应测试），与 `AD-017`、`AD-018` 保持零文件交集。
- 严格遵守仓库健康审计（单份 TS/TSX ≤ 500 行；注意 `src/timerTodayQueue.test.ts` 已有 317 行、`src/appFocusActionsRuntime.test.ts` 已有 280 行，必要时拆出清晰聚焦的新测试文件如 `src/todayPlanStability.test.ts`）。

## 测试计划
- **静态与单元测试**：
  - 新增聚焦单元测试覆盖：
    1. `ensureTodayPlan` 在队友拥有今日 `active / paused` `workSession` 时，绝不将其任务塞入当前用户今日计划，而当前用户自己的有效活跃会话仍正常修复；
    2. `finishExpiredTimerInState` 在短休/长休结束时：不抓今日外历史 `committed/in_progress` 任务、优先保留休息前正在专注的未完成任务 B、若 B 已完成则按今日队列顺序选下一项、今日队列为空时 `taskId` 为 `undefined`；
    3. `currentTaskForFocus` 与准备态交互：队友任务变 `in_progress` 同步不抢焦点、手动切换 `preferredFocusTaskId` 不被旧 `prepared` 计时器顶回。
  - 回归 `src/timerTodayQueue.test.ts`、`src/timerTodayQueueRepair.test.ts`、`src/workbenchFocusModel.test.ts`、`src/appLifecycleTimerHooks.test.ts`、`src/appFocusActionsRuntime.test.ts`。
  - 执行 `npm run verify:fast`、`npm run typecheck:unused`、`npm run audit:health`。
- **浏览器自动化验证（桌面 + 手机视口）**：
  - 在专注页构造多任务 + 队友活跃会话 + 池外历史 `committed` 任务场景，模拟专注结束 → 短休结束 → 启动下一番茄，以及实时同步他人进行中任务，断言今日任务集合与当前焦点任务全程稳定无异常新增或乱切，留存验收证据。

## 未决问题
- 无。

## 决策记录
- **2026-12-01**：
  - 经源码排查实锤定位两处核心缺陷：`appTimerExpirationState.ts` 休息结束扫描全库 `ended.tasks` 导致乱切任务并连带触发开始时自动加今日；`appTodayPlanState.ts` 的 `ensureTodayPlan` 未过滤 `workSessions` 所属成员导致队友活跃任务被写入当前用户今日计划。
  - 本需求聚焦今日任务与焦点任务稳定性修复，与 `AD-017`、`AD-018` 零文件交集，可并行实施。

<!-- autodev-task:AD-019 -->
