# 移除任务卡片已暂停状态并解除活动清单与工作队列按钮锁定

## 目标与使用场景
用户在「我的任务（工作台）」发现明显的业务语义与交互缺陷（见 [问题参考图](https://github.com/hushengjie666/team_progress_manage/blob/8190ed17533c138bb834a37eef77ec70f08fe94b/attachments/fa833643c6ada1f5536847769db6ddae77c85e85e38b078e74c0738eab2c5075/image.jpg?raw=true)）：
- 处于「待安排任务池 · 活动清单」中的任务竟然在标题旁显示 `已暂停`，且原本的 `+ 加入队列` 操作按钮被替换成一个无法点击的 `已暂停` 死标签，导致用户无法将其加入今日队列；
- 根源在于 `WorkbenchTaskCard.tsx` 将 `activeTimer?.taskId === task.id && activeTimer.mode === "focus" && !activeTimer.isRunning` 错判为任务本身的 `isPausedTask`（连未开始的准备态 `prepared: true` 也会误命中），并在 `WorkbenchTaskSummary.tsx` 与 `WorkbenchTaskActions.tsx` 中把它渲染成任务状态与禁用标签。

业务原则十分明确：**「暂停 / 继续」只属于倒计时器本身，任务不存在「已暂停」状态，也绝不应因倒计时暂停或准备态而锁死任务卡片操作**。本次需求彻底移除任务卡片上的「已暂停」状态展示与按钮锁定。

## 依赖关系
- 与当前待验收的 `AD-017`、`AD-018`、`AD-019` 均无文件交集，改动聚焦在工作台任务卡片（`src/components/workspace/WorkbenchTaskCard.tsx`、`WorkbenchTaskSummary.tsx`、`WorkbenchTaskActions.tsx` 及对应测试），无前置依赖，可直接并行推进。

## 本次范围
1. **彻底移除任务卡片上的「已暂停」状态与死按钮**
   - 修改 `src/components/workspace/WorkbenchTaskCard.tsx`：
     - 移除 `isPausedTask` 及把暂停/准备态倒计时混入 `hasTimerState` 的逻辑；
     - 仅当任务当前存在**正在运行中**的专注倒计时（`activeTimer?.taskId === task.id && activeTimer.mode === "focus" && activeTimer.isRunning`）时，才视为 `isRunningTask`（运行中态）。
   - 修改 `src/components/workspace/WorkbenchTaskSummary.tsx`：
     - 删除任务标题旁的 `<span className="status-pill">已暂停</span>` 展示（及不再需要的 `isPausedTask` prop）。
   - 修改 `src/components/workspace/WorkbenchTaskActions.tsx`：
     - 删除 `{isPausedTask ? "已暂停" : "执行中"}` 中的「已暂停」标签；
     - 倒计时暂停（`!activeTimer.isRunning`）或处于准备态（`activeTimer.prepared`）时，**不**把主操作按钮替换成不可点击的 `<span>` 标签，而是正常展示可点击的主操作按钮：
       - 在「待安排任务池 · 活动清单」中，始终可点击 **`加入队列`**；
       - 在「今日准备执行 · 工作队列」中，正常显示可点击的主按钮（如开始/进入专注），仅当该任务**确有正在运行中的倒计时**（`isRunningTask`）时才显示 `执行中`。
     - 确保在「待安排任务池 · 活动清单」中的任务卡片永远不会因任何计时器状态锁死 `加入队列` 按钮（即使在异常场景下某池内任务恰好关联了计时器，也不应把「加入队列」替换成不可点击标签）。
2. **全应用范围一致性核查**
   - 复核 `src/components/focus/FocusTaskList.tsx`、任务详情、项目详情任务列表、进度看板等所有任务卡片视图，确认没有任何任务卡片展示「已暂停」状态或因倒计时暂停而锁死操作按钮。
   - 保持倒计时器本身（`FocusTimerPanel`、`MiniTimer`、桌面菜单栏托盘及 `Toast` 提示）的「暂停 / 继续」文案与行为完全不变。

## 明确不做
- 不修改倒计时器本身（专注页倒计时、悬浮迷你计时器、桌面托盘）的「暂停 / 继续」功能与文案。
- 不修改后端 Go API、数据库结构或 `WorkSession` 底层数据模型（`workSessions` 中用于统计净专注时长的暂停时间记录逻辑保持不变）。
- 不改动 `AD-017` / `AD-018` / `AD-019` 涉及的文件。

## 业务规则与异常边界
- **任务零「已暂停」展示**：无论用户暂停了正在进行的番茄钟、重置了番茄钟、把任务从工作队列移回活动清单、还是处于休息结束后的准备态（`prepared: true`），在「活动清单」「工作队列」「专注页今日任务」「项目详情」等任何任务列表中，任务卡片都**绝对不得**出现「已暂停」文案或徽章。
- **活动清单永远可加入队列**：在「活动清单（待安排任务池）」中，未完成且未归档/未拆分的任务卡片主按钮必须始终保持可点击的「加入队列」，点击后正常加入今日工作队列。
- **工作队列交互顺滑**：在「工作队列」中，任务正在倒计时运行（`isRunning === true`）时展示「执行中」高亮状态；用户点击暂停倒计时后，回到工作台查看该任务卡片时不再显示「已暂停」死标签，而是恢复为可点击的主操作按钮（点击可回到专注/继续推进），且倒计时器本身（如悬浮 MiniTimer 或专注页）仍准确处于暂停态、可随时继续。
- **兼容既有状态**：已完成任务（「已完成」）、已归档、已拆分、待验收等原有任务状态标签与按钮逻辑保持不变。

## 验收标准
1. **活动清单不出现「已暂停」且可正常加入队列**：在专注页启动某任务倒计时后点击暂停（或移回活动清单 / 处于准备态），切到「我的任务 → 活动清单」，该任务标题旁不显示「已暂停」，右侧按钮为正常可点击的「加入队列」，点击后可顺利加入今日队列。
2. **工作队列暂停倒计时后不显示「已暂停」死标签**：在「我的任务 → 工作队列」中，针对已暂停倒计时的任务，标题旁不显示「已暂停」，右侧不再是不可点击的「已暂停」标签，而是可正常点击的主操作按钮；仅当倒计时真正在运行时才显示「执行中」。
3. **倒计时器暂停功能完全正常**：专注页倒计时、悬浮迷你计时器与菜单栏托盘仍准确区分运行中与暂停态并支持随时继续。
4. **全回归与代码健康全绿**：新增覆盖上述场景的单元测试与 Playwright E2E 测试通过；`npm run verify:fast`、`npm run typecheck:unused`、`npm run audit:health` 全部通过。

## 必要技术约束与方案
- 严格限定改动在 `src/components/workspace/WorkbenchTaskCard.tsx`、`src/components/workspace/WorkbenchTaskSummary.tsx`、`src/components/workspace/WorkbenchTaskActions.tsx`（及必要的直接调用方与测试文件），与 `AD-017`、`AD-018`、`AD-019` 保持零文件交集。
- 严格遵守仓库健康审计（单份 TS/TSX ≤ 500 行、CSS ≤ 1000 行；注意 `tests/e2e/workspace.spec.ts` 已有 312 行，注意保持在 500 行上限以内或拆出独立聚焦测试）。

## 测试计划
- **静态与单元测试**：
  - 新增/扩展单元测试覆盖：`WorkbenchTaskCard` / `WorkbenchTaskSummary` / `WorkbenchTaskActions` 在 `activeTimer` 为暂停态、准备态、运行中态以及活动清单/工作队列场景下的渲染与点击回调（验证暂停态与准备态不渲染「已暂停」且主按钮可点击；运行中态在工作队列渲染「执行中」）。
  - 执行 `npm run verify:fast`、`npm run typecheck:unused`、`npm run audit:health`。
- **浏览器自动化验证（桌面 + 手机视口）**：
  - 在工作台与专注页验证：启动任务计时 → 暂停倒计时 → 切回「我的任务」核对工作队列不出现「已暂停」且主按钮可点 → 将任务移回「活动清单」核对不出现「已暂停」且可再次点击「加入队列」重新加入今日，留存验收截图。

## 未决问题
- 无。

## 决策记录
- **2026-12-07**：
  - 用户反馈并提供截图（[问题参考图](https://github.com/hushengjie666/team_progress_manage/blob/8190ed17533c138bb834a37eef77ec70f08fe94b/attachments/fa833643c6ada1f5536847769db6ddae77c85e85e38b078e74c0738eab2c5075/image.jpg?raw=true)）：活动清单任务出现「已暂停」并锁死按钮；明确业务原则“任务不应该出现暂停，暂停的只是倒计时”。
  - 本需求聚焦移除工作台任务卡片的「已暂停」状态与按钮锁定，与待验收的 `AD-017`、`AD-018`、`AD-019` 无文件交集，可直接并行开工。

<!-- autodev-task:AD-020 -->
