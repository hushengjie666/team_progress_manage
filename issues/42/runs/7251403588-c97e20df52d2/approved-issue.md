# 优化 Go 后端实时广播 N+1 查询、连接池、写协程回收与接口防护

## 目标与使用场景
对 `team-server/` Go 后端进行全面排查后，发现几处影响并发性能、资源回收与服务安全边界的突出隐患：
1. **实时广播存在 N+1 MySQL 查询风暴**：`realtime_hub.go` 每次广播业务变更时，对「每个在线 WebSocket 连接 × 每条变更/删除行」逐行调用 `businessRowVisibleToAccount`，反复查询工作区可见性、项目成员权限和关联任务，随在线人数和批量操作增长呈 `O(连接数 × 变更行数)` 级数据库查询放大。
2. **MySQL 连接池过小**：`mysql_store.go` 硬编码 `SetMaxOpenConns(5)` / `SetMaxIdleConns(2)`，并发广播和探活极易占满连接池导致正常业务请求排队。
3. **WebSocket 断连后写协程滞留**：`realtimeHub.remove` 仅关闭了 socket，未通知 `writeLoop` 退出，导致断连后写协程最长滞留 25 秒直到下一次心跳。
4. **`/health` 每次请求执行全套业务表 `COUNT(*)`**：高频探活不仅反复扫描所有业务表消耗数据库连接，也存在放大负载风险。
5. **服务端安全边界与长周期查询待加固**：`/auth/login` 缺少频控防爆破；`http.Server` 缺少 `IdleTimeout` 与 `MaxHeaderBytes`；CORS 与 WebSocket Origin 缺少可选白名单配置；`businessLoadDailyPlanRowsForProjects` 会拉取整个工作区全部历史日计划到内存过滤。

本次需求在保持对外 API 与 MySQL schema 完全向后兼容的前提下，集中解决上述 Go 后端性能、资源回收与安全边界问题。

## 本次范围
1. **消除 WebSocket 广播 N+1 数据库查询**
   - 优化 `team-server/realtime_hub.go` 的 `broadcast` / `filterDelta` / 可见性判定逻辑：在单次广播内按 `(accountID, workspaceID)` 缓存工作区可见性、账号可访问项目集合以及必要的任务-项目映射（批量查询或广播内局部缓存），避免逐连接、逐行重复查询 MySQL。
   - 严格保持原有权限隔离语义不变（工作区全可见成员、仅项目成员、`reward_state` 仅本人可见、`daily_plan` 本人或引用可见项目任务、跨账号不广播私有 `Settings`、删除行按 `preimage` 过滤）。
2. **及时回收断连 WebSocket 写协程**
   - 为 `realtimeConnection` 引入并发安全的关闭信号（如 `done chan struct{}` + `sync.Once`），在 `remove()` 时立即触发关闭，使 `writeLoop` 在断连瞬间立即退出（不再等待 25 秒心跳），并确保并发广播写入不会向已关闭 channel 发送造成 panic。
3. **MySQL 连接池参数优化与可配置**
   - 提升 `openMySQLDB` 默认连接池容量（例如默认 `MaxOpenConns = 25`、`MaxIdleConns = 10`、`ConnMaxIdleTime = 5m`），并支持通过配置文件/环境变量覆盖（未配置时使用安全默认值，兼顾低配 Windows Server 2008 / MySQL 默认连接数限制）。
4. **`/health` 探活查询缓存与轻量探活模式**
   - 对 `healthStorageSummary` 增加进程内短 TTL 缓存（例如 15 秒）与并发合并（防惊群/防缓存击穿），大幅降低高频探活对 MySQL 的 `SELECT COUNT(*)` 压力。
   - **严格保留 `/health` 现有默认返回 JSON 字段结构**（包括 `storage.driver / database / business_rows / business_projects / business_tasks` 等），确保前端团队后台诊断（`teamBackendDiagnosticConnectionSteps.ts`）、部署脚本与现有测试零破坏。
   - 支持可选轻量探活查询参数（如 `/health?probe=1`），跳过全表计数仅做数据库连接探活，供高频负载均衡/监控探针使用。
5. **HTTP 安全边界、登录限流与查询收敛**
   - **HTTP Server 参数**：在 `team-server/server.go` 为 `http.Server` 补齐合理的 `IdleTimeout`（如 `60s`）与 `MaxHeaderBytes`（如 `1 << 20`），不影响 WebSocket 长连接。
   - **登录防爆破限流**：为 `/auth/login` 增加进程内并发安全的频控机制（同时支持按客户端 IP 与登录账号维度限制单位时间内的失败/高频尝试，超限返回 `429 Too Many Requests` 与清晰错误消息，时间窗口过后自动恢复，并支持通过配置调整或关闭，默认阈值须宽松合理以免误伤正常使用和自动化测试）。
   - **可选 Origin 白名单**：为 CORS（`withCORS`）与 WebSocket（`realtimeUpgrader.CheckOrigin`）增加可选 `allowed_origins` 配置（配置文件/环境变量）：未配置时保持现有兼容行为（避免破坏桌面 Tauri/iOS/局域网访问）；配置白名单后仅放行匹配来源。
   - **日计划查询优化**：优化 `businessLoadDailyPlanRowsForProjects`（及关联的批量 `IN` 查询分批保护），避免在历史日计划持续累积或任务 ID 列表较长时触发全量低效扫描或超长 SQL，同时确保返回数据集合与原语义完全一致。

## 明确不做
- 不修改前端代码（`src/`）、Tauri Rust 代码（`src-tauri/`）或 CLI（`cli/`）。
- 不新增或修改数据库表结构及 `team-server/migrations/` 下的 SQL 迁移文件。
- 不更改 API 协议版本、路由路径或破坏既有 `/health` 与业务接口的响应结构。
- 不引入 Redis 等外部服务依赖，所有缓存与限流均为 Go 进程内实现并保持 Windows Server 2008 交叉编译兼容（`npm run backend:build:windows`）。

## 业务规则与异常边界
- **权限语义零退化**：广播缓存仅限于单次广播生命周期内，不得跨请求长期缓存过期的成员/项目权限，避免成员被移出工作区或项目后仍收到实时增量。
- **并发与竞态安全**：所有新增缓存、限流器、连接池配置与 WebSocket `done` 信号必须通过 `go test -race ./...`，不得在高频并发断连/广播下出现死锁、goroutine 泄漏或 send on closed channel panic。
- **限流边界**：登录限流需正确处理清理过期桶防止内存无限增长；正常用户登录成功或错误 1–3 次不得误触限流；短时间高频暴力尝试（例如单 IP 或单账号连续失败达到阈值）明确返回 `429`。
- **兼容旧配置**：未填写新增配置项（连接池参数、Origin 白名单、登录限流参数）时，旧版 `backend.local.json` 与现有环境变量启动必须完全兼容、无报错。
- **Windows 编译兼容**：保持 `GOOS=windows GOARCH=amd64` 交叉编译通过。

## 验收标准
1. **广播 N+1 消除且权限准确**：自动化测试证明单次向多个在线连接广播多条变更/删除行时，可见性与项目权限在同一广播内复用缓存（查询次数不随 `连接数 × 行数` 线性膨胀），且各类角色的权限过滤结果与原逻辑完全一致。
2. **WebSocket 写协程即时回收**：自动化测试证明客户端断连后 `writeLoop` 在毫秒级退出（远小于 25 秒心跳间隔），高并发开关连接与广播在 `-race` 下无竞态、无 panic。
3. **`/health` 缓存与兼容性达标**：默认 `/health` 返回字段与现有契约完全一致；短时间连续多次请求 `/health` 命中缓存不再重复执行全套 `COUNT(*)`；`/health?probe=1` 可完成轻探活。
4. **登录限流、Origin 白名单与配置兼容**：自动化测试覆盖 `/auth/login` 触发 `429` 与窗口恢复、配置 `allowed_origins` 时拒绝非白名单来源并放行白名单来源、未配置时保持原有兼容行为、连接池配置生效且旧配置无破坏。
5. **构建与全回归通过**：`npm run verify:backend`（含 `go test -race ./...`）、`npm run backend:build`、`npm run backend:build:windows` 与 `npm run audit:health` 全部通过。

## 必要技术约束与方案
- 严格限定改动范围在 `team-server/` 内，与同期前端优化任务 `AD-013` 保持零文件交集以便并行实施与合并。
- 严格遵守仓库健康审计（单份 Go 源文件/测试文件不超过 500 行、建议控制在 300 行以内；新增功能如登录限流、健康缓存等请拆分为高内聚的独立小文件，不要继续把代码堆入已超 300 行的 `realtime_hub.go` / `business_store.go`）。
- 涉及 MySQL 测试时沿用仓库现有测试环境与约定，确保无 MySQL 依赖的纯单元测试与依赖 MySQL 的集成测试均清晰可运行。

## 测试计划
- **Go 单元测试与竞态检测（`go test -race ./...`）**：
  1. 实时广播权限过滤正确性测试 + 广播内缓存/查询次数收敛验证；
  2. WebSocket 断连后 `writeLoop` 即时退出测试与并发广播/关闭压力测试；
  3. `/health` 短 TTL 缓存命中、并发请求合并、`?probe=1` 轻探活与既有 JSON 契约回归测试；
  4. `/auth/login` 频控限流（正常登录、连续失败触发 `429`、窗口恢复、内存桶清理）测试；
  5. `withCORS` / `CheckOrigin` 白名单放行与拦截、未配置默认兼容测试；
  6. `businessLoadDailyPlanRowsForProjects` 及长列表分批查询回归测试。
- **构建与健康检查**：
  - 执行 `npm run verify:backend`、`npm run backend:build`、`npm run backend:build:windows` 与 `npm run audit:health`。
  - 注：本次为纯 Go 后端优化，无前端页面交互或视觉改动；验收以自动化测试回执、竞态检查与关键接口试用验证为主。

## 未决问题
- 无（默认保持 `/health` 现有返回字段完全兼容以防影响前端诊断与脚本，同时通过短 TTL 缓存消除数据库压力并新增 `?probe=1` 轻探活；默认未配置 `allowed_origins` 时保持兼容放行）。

## 决策记录
- **2026-11-29**：
  - 经核对 `src/teamBackendDiagnosticConnectionSteps.ts` 与 `team-server/main_test.go`，前端诊断与现有单测依赖 `/health` 返回 `storage` 汇总字段，因此本次对 `/health` 采用「保留字段契约 + 进程内短 TTL 缓存防击穿 + `?probe=1` 轻探活」方案，确保零破坏且与前端解耦。
  - 本需求严格限定在 `team-server/` 范围内，与前端优化需求 `AD-013` 无文件交集，可直接并行实施。

<!-- autodev-task:AD-014 -->
