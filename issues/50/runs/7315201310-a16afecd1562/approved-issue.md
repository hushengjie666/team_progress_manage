# 优化每日一句完整显示并消除倒计时宠物弹窗滚动条

## 目标与使用场景
目前专注页与倒计时提醒存在两处明显影响观感的展示问题：
1. **每日一句显示不全**：`src/styles/daily-quotes.css` 对 `.focus-quote-body` 使用了单行 `white-space: nowrap; overflow: hidden; text-overflow: ellipsis;` 并搭配 `20px` 大字号，稍长一点的名言（约 25 字以上）就被硬截断成 `...`，无法直接完整阅读，窄屏下尤其严重。
2. **倒计时宠物弹窗出现丑陋滚动条**：桌面独立宠物小窗（`src-tauri/src/pet_reminder_window.rs`）写死了 `354 × 378` 的固定高度，且 `<dialog className="reminder-dialog">` 与独立窗 `html / body` 未禁止外层滚动，导致内容（尤其带任务名或较长文案时）超出几像素后直接冒出原生滚动条，破坏圆角卡片整体质感；网页端弹窗在较长任务名或紧凑视口下也存在类似风险。

本次需求集中打磨这两处 UI 展示体验：让每日一句常规完整可读且超长可展开，同时彻底消除倒计时宠物弹窗（含 Tauri 独立桌面悬浮窗与网页弹窗）的丑陋滚动条。

## 依赖关系
- 与同期需求 `AD-018`（今日任务面板新增任务可选是否加入今日）、`AD-019`（修复今日任务自动添加与自动切换）无文件交集，彼此独立，可直接并行实施与合并。

## 本次范围
1. **优化「每日一句」完整显示与超长展开**
   - 修改 `src/components/focus/FocusDailyQuote.tsx` 与 `src/styles/daily-quotes.css`：
     - 取消 `.focus-quote-body` 单行 `white-space: nowrap` 硬截断，改为自然换行与协调字号（例如 `clamp(15px, 1.35vw, 18px)`、`line-height: 1.45`），让常规名言（最多 2–3 行）在桌面与手机端无需点击即可直接完整阅读；
     - 超过 3 行的极长名言（如用户自定义的段落语录）默认温和收起至 3 行（`-webkit-line-clamp: 3`），并仅在实际溢出截断时在清晰位置显示「展开全文」/「收起」轻按钮（或点击弹出已有 `.quote-details` 完整查看卡片），支持鼠标与键盘操作；
     - 保持专注页顶部名言条整体高度紧凑优雅，不挤压下方番茄钟主舞台或破坏现有番茄钟几何稳定性（`tests/e2e/focus-timer-layout.spec.ts` 全绿），且无横向溢出。
2. **彻底消除「倒计时宠物弹窗」滚动条（桌面独立窗 + 网页弹窗）**
   - 优化 `src/petReminder/reminder.css`、`src/petReminder/ReminderCard.tsx`、`src/petReminder/DesktopReminder.tsx` 及 `src-tauri/src/pet_reminder_window.rs`：
     - **桌面独立宠物悬浮窗**：放宽窗口默认尺寸以充足容纳完整卡片（例如适当增高至约 `440–460px`，并建议在内容渲染后通过 Rust 命令或安全尺寸计算使独立窗口高度精准贴合卡片实际高度，兼顾高 DPI/字体缩放），同时对 `html:has(.standalone)`、`body` 与 `.reminder-dialog.standalone` 设置 `overflow: hidden`，确保桌面独立窗边缘圆角干净、**绝对不出现任何纵向或横向滚动条，也不裁切按钮或宠物**。
     - **网页应用内弹窗**：收敛卡片内部垂直节奏，对超长任务名（`.reminder-task`）限制最多 2 行并省略号（完整任务名通过 `title` 保留），设置常规桌面与手机视口（如 `1280×800`、`390×844`）下 `<dialog className="reminder-dialog">` 完整容纳全部内容、**不出现滚动条**（`scrollHeight <= clientHeight`）；仅在极端超矮屏幕（如视口高度 `< 420px`）时允许内部平滑滚动且不暴露丑陋外框滚条。

## 明确不做
- 不修改每日名言的轮播逻辑、账号配置同步或管理页数据结构。
- 不修改倒计时宠物弹窗的触发时机、设置页开关、轻快可爱节奏舞动画风格或主窗口通信协议。
- 不修改 Go 后端（`team-server/`）或与 `AD-018` / `AD-019` 重叠的业务逻辑文件。

## 业务规则与异常边界
- **常规名言零截断**：长度在 15–70 个中文字符内的内置及自定义名言，在标准桌面宽度（`1280×800`、`1365×900`）下应全部自然换行完整显示，不得再被单行截断成 `...`。
- **超长语录优雅降级**：超过 3 行的超长自定义语录显示清晰可点击的展开全文入口，展开后能读到全部内容并可收起/关闭；切换名言时正确重置展开状态。
- **弹窗零滚动条硬约束**：无论「专注完成」（含宠物、长任务名、进度与金币提示）、「短休息/阶段休息结束」还是「提醒预览」，在桌面网页端、手机窄屏（`390×844`）以及 Tauri 独立桌面窗下，宠物弹窗内均不得出现纵向或横向滚动条（`scrollHeight <= clientHeight + 1` 且 `scrollWidth <= clientWidth + 1`），且底部按钮完整可见可点。
- **跨平台编译与无障碍**：Tauri 独立窗口尺寸调整逻辑须保持 `#[cfg(desktop)]` 隔离不破坏 iOS 构建；遵循 `prefers-reduced-motion: reduce` 与键盘 `Esc` 关闭行为。

## 验收标准
1. **每日一句清晰完整**：在专注页查看较长的每日一句（如 40–60 字名言），桌面与手机端均自然换行完整可见、不再被单行 `...` 截断；输入超长语录（超过 3 行）时出现「展开全文」入口且可完整查看，番茄钟区域不被挤歪或跳动。
2. **倒计时宠物弹窗零滚动条（网页 + 桌面独立窗）**：触发专注完成、休息结束与设置页「预览宠物弹窗」（包含较长任务标题与底部「知道了 / 打开 TimeManage」双按钮），网页弹窗与 Tauri macOS 独立宠物桌面悬浮窗均无任何滚动条、无圆角裁切、所有文案与按钮完整清晰。
3. **全回归与代码健康全绿**：前端单测、Playwright 桌面+手机回归（含每日一句、番茄钟布局稳定性、宠物提醒弹窗）、Rust `cargo check` / `cargo test`、`npm run verify:fast`、`npm run typecheck:unused`、`npm run audit:health` 全部通过。

## 必要技术约束与方案
- 严格限定改动在每日一句展示（`src/components/focus/FocusDailyQuote.tsx`、`src/styles/daily-quotes.css`）和倒计时宠物弹窗展示（`src/petReminder/*`、`src-tauri/src/pet_reminder_window.rs`）及相关测试，与 `AD-018`、`AD-019` 保持零文件交集。
- 严格遵守仓库健康审计（TS/TSX/RS ≤ 500 行、CSS ≤ 1000 行；注意 `tests/e2e/daily-quotes.spec.ts` 已有 333 行，保持在 500 行以内或按场景拆分）。

## 测试计划
- **静态与单元测试**：
  - 执行 `npm run verify:fast`、`npm run typecheck:unused`、`npm run audit:health`；
  - 执行 `cargo check --manifest-path src-tauri/Cargo.toml` 与 `cargo test --manifest-path src-tauri/Cargo.toml`。
- **浏览器自动化验证（桌面 + 手机视口）**：
  - 验证中等长度名言完整自然换行展示（非单行省略）、超长名言可展开查看全文、番茄钟布局测试 `tests/e2e/focus-timer-layout.spec.ts` 稳定通过；
  - 验证宠物提醒弹窗（专注完成、休息结束、预览、带长任务名、桌面独立模式 `standalone` 样式与网页模式）在桌面与手机视口下均满足 `scrollHeight <= clientHeight + 1`、`scrollWidth <= clientWidth + 1`（零滚动条）且按钮完整可见，留存验收截图。
- **原生桌面验收（Tauri macOS）**：
  - 启动桌面验收样例触发预览及倒计时结束独立宠物小窗，核对圆角悬浮窗完全无滚动条、无裁切。

## 未决问题
- 无。

## 决策记录
- **2026-12-01**：
  - 排查确认每日一句被截断是因为 `.focus-quote-body` 写了 `white-space: nowrap`；倒计时宠物弹窗冒滚动条是因为 Tauri 独立窗写死 `354×378` 且未禁外层滚动。
  - 用户确认默认设计：每日一句日常自然换行完整显示、超 3 行提供展开全文；倒计时宠物弹窗彻底消除滚动条。本需求与 `AD-018`、`AD-019` 零文件冲突，可并行开发。

<!-- autodev-task:AD-017 -->
