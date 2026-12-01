# Day 1：故事创意工作台

## 业务目标与验收标准

解决创意停留在聊天记录、人工修改容易被重新生成覆盖、提案不能可靠重新读取的问题。本日闭环为：创建作品 → 输入创意 → 生成结构化候选 → 人工采用和编辑 → 明确保存 → 重新打开。

正式提案与生成候选分离，只有明确点击保存才写入正式内容。重复生成不会修改已保存数据。正式提案每项目一份，version 是并发控制计数，不是历史版本。

## 实际结构与职责

```text
storyforge-ai/
  apps/web/src/
    app/                    根布局、页面和七个 HTTP 操作
    components/             主题 Provider、工作台和类型化 HTTP 客户端
    features/projects/      作品创建与修改弹窗
    features/story-proposals/proposal-editor.tsx
    server/
      http.ts               请求解析、依赖装配、安全错误映射
      services/             作品与提案保存、故事生成编排
      repositories/         Drizzle 访问和事务
  packages/ai/src/           共享业务 Schema、Mock、服务端 Provider
  packages/db/src/           三张表、惰性连接、人工迁移入口
  packages/db/drizzle/       初始 SQL 和迁移元数据
  tests/                    Schema、生成编排、保存服务契约
  docs/day1.md
```

模块化单体避免跨进程通信。Route Handler 只解析并调用 Service；Service 处理流程；Repository 处理 SQL、映射与事务；Provider 处理模型；Schema 是客户端与服务端共同的业务契约。没有 shared 包、DI 容器或通用 Repository 框架。

根布局为服务端组件；AntdRegistry 负责 App Router 首屏样式，客户端 Providers 承担中文 ConfigProvider 和反馈上下文；Tailwind 只承担布局与间距。参考 [Next.js 安装要求](https://nextjs.org/docs/app/getting-started/installation)、[Ant Design App Router 集成](https://ant.design/docs/react/use-with-next/)。无远程字体、图片。

`db/client`、Repository、HTTP 装配和 AI Provider 有 server-only 边界。Schema 与类型可以进入浏览器，密钥与数据库模块不能。Service 通过窄构造参数可测试，不导入运行时 Repository；生产入口仅在 server-only HTTP 装配中使用。

## 数据模型

- projects：UUID、标题、描述、创建/更新时间；`updated_at DESC` 索引服务列表排序。
- story_proposals：UUID、project_id 唯一外键、brief/content JSONB、正整数 version、时间。唯一约束已经覆盖按项目读取所需索引，不重复添加。
- ai_generation_runs：UUID、项目外键、running/succeeded/failed 检查约束、provider/model、duration_ms/error_code、开始/结束时间；`(project_id, created_at DESC)` 索引用于按作品查运行记录。

所有时间带时区。两个外键都采用 RESTRICT，避免未来误删导致内容或审计记录丢失；今天不暴露删除接口。JSONB 写前用共享 Schema 校验，读取用 Schema 重新解析，不用 `$type` 断言假装验证。

保存事务先锁定项目行，再执行首次 insert 或版本条件 update，最后更新项目时间。首次 insert `ON CONFLICT DO NOTHING` 以唯一约束保护并发创建，未返回行即 409。更新 SQL 的 WHERE 同时包含 project_id 和 expectedVersion，更新成功才 version + 1；没有先读版本再无条件覆盖。冲突导致事务回滚，项目时间也不会变更。固定先锁项目、再写提案的顺序降低死锁风险。

模型请求不在事务中。记录开始/结束各使用短数据库操作；最终记录写失败返回 GENERATION_RECORD_ERROR，即使模型已经生成内容，也不声称完整成功。进程退出、崩溃会留下 running 记录；当前需人工排查，不实现后台恢复。

## 字段限制

所有必填字符串 trim 后非空。JavaScript/Zod 字符串长度按 UTF-16 code unit 计算（常用汉字一单位，部分 emoji 两单位）。

| 字段                 | 限制                           |
| -------------------- | ------------------------------ |
| 作品标题、提案标题   | 1～100                         |
| 作品描述             | 0～1000                        |
| storyIdea            | 10～2000                       |
| genre                | 1～50                          |
| targetLength         | 1～100                         |
| styleRequirements    | 0～1000                        |
| logline              | 1～500                         |
| theme                | 1～1000                        |
| 人物 name / role     | 各 1～100                      |
| 人物 motivation      | 1～1000                        |
| characters           | 1～12 人                       |
| 每幕 title / summary | 1～100 / 1～3000               |
| acts                 | 数组严格三项，编号依次 1、2、3 |

`StoryProposalSchema` 同时校验 Mock、真实模型输出、人工保存、数据库读取和客户端响应。类型从 Zod 推导。目标篇幅是说明文本，不在本日实现正文长度控制。

## 两条数据流

1. 创意输入 → 客户端校验并复制提交快照 → POST generate → 服务端 BriefSchema/UUID 校验 → 查作品 → 插入 running → Provider（Mock 或真实模型）→ 共享提案 Schema 校验 → 标记 succeeded → 返回候选与来源快照 → 人工确认采用 → 编辑区。失败写 failed，任何路径都不调用正式提案保存。
2. 编辑稿及来源快照 → PUT proposal（expectedVersion 为 null 或当前版本）→ 服务端统一 Schema 校验 → Repository 事务条件写入 → 更新项目时间 → 返回新版本 → 客户端更新保存基线 → 再进入项目时 GET 项目和正式提案 → JSONB 解析与完整输出校验 → 恢复内容、来源和版本。

创作输入在生成期间仍可修改，因为服务端处理的是提交快照。采用候选会恢复该快照。生成、保存期间锁定跨项目操作；同页重复生成有 ref 锁。项目加载以递增 token 拦截旧响应；候选在切换时清理。列表刷新也忽略旧结果。离开、刷新及冲突重新加载对未保存修改提供确认。保存期间禁用编辑，失败不清空内容。

## HTTP 与错误

| 方法 / 路径                              | 成功语义                                          |
| ---------------------------------------- | ------------------------------------------------- |
| GET /api/projects                        | 200 项目数组，更新时间倒序                        |
| POST /api/projects                       | 201 新作品                                        |
| GET /api/projects/:id                    | 200 作品；不存在 404                              |
| PATCH /api/projects/:id                  | 200 更新后的作品                                  |
| GET /api/projects/:id/proposal           | 200 `{proposal: null}` 为尚未保存；作品不存在 404 |
| PUT /api/projects/:id/proposal           | 200 正式提案；版本冲突 409                        |
| POST /api/projects/:id/proposal/generate | 200 候选及输入快照                                |

错误统一 `{error:{code,message,fieldErrors?}}`。VALIDATION_ERROR=400，PROJECT_NOT_FOUND=404，VERSION_CONFLICT=409，AI_CONFIG_ERROR=503，AI_TIMEOUT=504，AI_PROVIDER_ERROR/AI_OUTPUT_INVALID=502，GENERATION_RECORD_ERROR=503，INTERNAL_ERROR=500。请求 JSON 不合法映射 400。不会返回数据库或供应商原始错误，也不记录请求头、Secret。数据库缺失/损坏读取作为安全的内部错误显示，不伪造空列表。

## Mock 与真实模型

Mock 是确定性函数，结合题材、创意、篇幅和风格生成提案，用同一个 Schema 校验，明确标注模拟内容。Mock 仍写数据库生成记录，并非无数据库模式。

真实 Provider 使用 DeepSeek 官方 Chat Completions API（`https://api.deepseek.com/v1/chat/completions`）。复用现有 `@ai-sdk/openai` 作为 OpenAI 协议适配器，显式调用 `.chat(AI_MODEL)`，不使用默认 Responses 接口，也不请求 OpenAI 服务；无需安装第二个供应商适配器。

按实际安装版源码确认：`generateText` + `Output.json()` 使适配器发送 `response_format: {type: 'json_object'}`。Prompt 明确要求 JSON，并附上由统一 Zod Schema 导出的字段定义；返回后再次运行 `StoryProposalSchema.safeParse`。JSON 模式仅保障 JSON 语法，不能声称供应商强制约束完整提案结构。无效 JSON 或业务结构均映射 `AI_OUTPUT_INVALID`。参考 [DeepSeek JSON 输出官方说明](https://api-docs.deepseek.com/guides/json_mode/)。

模型 ID 由 `AI_MODEL` 配置，不硬编码，须选择支持 JSON 输出的 DeepSeek 模型；密钥改为仅服务端的 `DEEPSEEK_API_KEY`。默认仍为 Mock。缺少配置通过生成失败路径记录后返回配置错误。三幕为定长数组加顺序校验，服务端严格验证编号。

超时默认 30000ms，可配置 100～120000ms。AbortController 的 signal 直接传给 SDK，`maxRetries: 0`；并非只有 Promise.race 的假超时。超时后无法保证供应商尚未开始计费，不能自动重试。本日无 Agent Loop、工具调用或后台任务。

## 最值得阅读的三个文件

1. `packages/ai/src/schemas.ts`：BriefSchema 接收未知创作输入，输出 trim 后的类型安全数据；StoryProposalSchema 接收模型/编辑/JSONB 未知值，输出统一提案类型。关键分支是三幕长度与顺序、人物数量和字符串边界。
2. `apps/web/src/server/services/story-generation-service.ts`：`generate(projectId, unknown)` 输出 Candidate。调用 Repository 和 Provider，开始记录失败时不发模型请求，Provider 异常与超时分类，结束记录失败时不返回成功。正式保存不属于它的权限范围。
3. `apps/web/src/server/repositories/story-repository.ts`：`saveProposal(projectId, SaveProposal)` 输出 SavedProposal。首次 null 版本与条件更新分支都在事务里，冲突抛出 409；JSONB 读写解析；不接受无条件覆盖。

## 检查与尚未验证事项

实际工具版本、命令结果在本文末尾的执行记录中。所有单元测试只用内存替身/Mock，不调用数据库或付费模型。保存服务测试验证首次/更新的版本契约、冲突传播、不自动重试、无效内容不进入 Repository；**不等于真实 SQL 并发、事务和外键验收**。

不运行全量构建、Docker、后台服务、迁移、watch、压力测试、全量 E2E 或付费模型调用。没有启动浏览器/开发服务器，因此 UI 实际渲染和交互需要以下手工验收。没有认证与用户隔离，只能本地单用户使用，不进行公网部署。

## 本地手工验收清单（均待实际执行）

配置 PostgreSQL、人工审核并运行迁移、启动 `pnpm dev` 后：

- [ ] 创建作品，列表出现新作品。
- [ ] 修改标题和描述，刷新后保持。
- [ ] 填写合法创意，Mock 生成题材对应的三幕提案，明确看到 Mock 标识。
- [ ] 采用候选，修改人物动机、主题、一幕摘要；增删人物，验证 1～12 限制。
- [ ] 保存成功显示 v1；再次保存显示 v2。
- [ ] 切换作品后返回，读取保存的内容和来源输入。
- [ ] 修改编辑区，再次生成；编辑区和正式内容不变；采用新候选需要确认。
- [ ] 修改内容后断开数据库再保存：显示失败，编辑内容保留；恢复连接重试。
- [ ] 双标签页读取相同版本，A 保存后 B 用旧版本保存返回 HTTP 409；数据库保留 A 内容；B 编辑区保留，重新加载需确认。
- [ ] 双标签页在尚无提案时采用并首次保存：只有一个成功创建 v1，另一个返回 409。
- [ ] real 模式移除密钥或模型配置后生成：AI_CONFIG_ERROR，不泄漏 Secret；已有正式提案不变。
- [ ] 生成期间改输入，返回内容对应提交快照；采用后输入恢复该快照。
- [ ] 编辑后切换作品、刷新、冲突重新加载都出现离开确认；快速选择不同作品无串稿。
- [ ] 窄屏纵向排列，人物/三幕字段可访问，读取失败有重试，空提案有空状态。
- [ ] 真实模型调用仅在用户另行授权后手工验证，不自动执行。

数据库集成补充验证：在测试专用库迁移后，用两个浏览器/HTTP 客户端执行以上并发首次保存和并发更新；用 SQL 检查每项目一条提案、正版本、失败保存后项目时间不变。尝试向 proposal/run 插入不存在的 project_id，应被外键拒绝；尝试删除有关联的项目，应被 RESTRICT 拒绝。仅在可丢弃测试库中执行这些人为错误操作。集成测试还需验证保存 JSONB、项目时间在事务失败时一起回滚。

## 练习（未实现答案）

新增业务规则：人物姓名 trim 后不允许重复，并在编辑保存时显示可定位到人物的错误。

验收：不同姓名通过；`林舟` 与 `林舟` 被拒绝；Mock 正常通过；模型输出、人工保存和读取共用规则；增加两个有价值的 Schema 测试。不要只在前端去重，也不要增加表或接口。

## 后续扩展条件

只有当作品数使列表明显变慢时增加分页；有多用户需求时先增加认证、授权、数据隔离再考虑公网；有历史回溯需求再加版本历史表；生成任务需跨进程持久化时再评估任务恢复和队列。小说、剧本、分镜在有对应验收闭环后单独建模。

## 实际依赖与选择依据

本次执行环境：Node.js **24.18.0**（24 LTS 系列）、pnpm **9.15.7**。pnpm-lock.yaml 已生成并保留，后续安装使用 `--frozen-lockfile`。没有安装或运行 PostgreSQL 服务，因此没有可报告的数据库服务端版本。

| 依赖                         | 实际安装版本      | 选择依据                                                                                                           |
| ---------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| Next.js / eslint-config-next | 16.4.6 / 16.4.6   | App Router 稳定系列，配套 lint 配置同版本；Node 24 满足要求                                                        |
| React / React DOM            | 19.3.1 / 19.3.1   | 与 Next.js peer 范围匹配                                                                                           |
| Ant Design / nextjs-registry | 6.7.0 / 1.3.0     | 中文表单与反馈、官方 App Router 首屏样式集成                                                                       |
| Tailwind / PostCSS 适配器    | 4.3.5 / 4.3.5     | v4 CSS 导入与布局工具                                                                                              |
| ai / @ai-sdk/openai          | 6.0.332 / 3.0.143 | 兼容的 SDK 6 与适配器 3；仅安装一个真实供应商，按安装版本文档和类型实现                                            |
| Zod                          | 4.6.7             | Schema 与类型共同来源、JSONB 和模型输出运行时验证                                                                  |
| drizzle-orm / drizzle-kit    | 0.44.7 / 0.31.11  | 保守兼容系列、SQL 可审查、显式事务与迁移                                                                           |
| postgres                     | 3.4.9             | Drizzle 的 postgres-js 驱动，小连接池                                                                              |
| TypeScript                   | 5.9.3             | strict 模式，处于安装版 typescript-eslint 支持范围                                                                 |
| Vitest                       | 4.1.12            | 单次测试、单 worker，无需启动应用                                                                                  |
| ESLint / typescript-eslint   | 9.39.5 / 8.72.2   | 兼容本次 Next 与 TS 插件；安装时 ESLint 9 已有上游停止维护提示，本日保留已验证组合，后续可单独评估 10 的插件兼容性 |
| Prettier                     | 3.10.1            | 统一格式，检查与修复分离                                                                                           |

SDK 没有盲目追逐最新大版本；最终以锁文件、包内文档、peer 范围与实际类型检查为准。未加入任何未使用的模型适配器、缓存、队列或共享基础设施。

## 本次实际执行记录

以下于 2026-11-15 完成；不是数据库或浏览器验收结果。

| 命令                                | 实际结果                                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `node --version` / `pnpm --version` | v24.18.0 / 9.15.7                                                                                         |
| `pnpm install`                      | 首次沙箱 DNS 失败；获得联网权限后成功，生成锁文件                                                         |
| `pnpm exec prettier --write .`      | 已格式化新项目源文件与文档                                                                                |
| `pnpm lint`                         | 初次发现状态更新规则与配置警告，已修复；最终退出码 0、零警告                                              |
| `pnpm typecheck`                    | 最终退出码 0，AI → DB → Web 严格串行，然后检查测试与 Vitest 配置                                          |
| `pnpm test:unit`                    | 3 个文件、18 个测试通过，最终运行约 252ms，无数据库/模型请求                                              |
| `pnpm db:generate`                  | 成功生成 `packages/db/drizzle/0000_burly_greymalkin.sql` 及元数据；三表、两外键、两普通索引及提案唯一约束 |
| `pnpm format:check`                 | 通过，所有匹配文件格式正确                                                                                |

首次类型检查曾使用 pnpm 默认递归调度，AI 与 DB 子包短暂同时检查；发现后将根脚本改为 `--workspace-concurrency=1` 并重新串行通过。测试初次提示配置文件 CommonJS/ESM 不匹配，已通过根 package.json 的 `type: module` 修复，最终无该警告。

未执行：`pnpm dev`、全量构建、`pnpm db:migrate`、Docker/数据库启动、浏览器/E2E、真实模型调用、真实 SQL 并发/事务/外键验证。没有读取或复制其他项目代码，没有启动并行 Agent，没有公网部署。

## DeepSeek 接入调整

真实供应商改为 DeepSeek：使用 `AI_PROVIDER=real`、`DEEPSEEK_API_KEY` 和 `AI_MODEL`，Mock 默认不变。复用现有 OpenAI 协议适配器，未新增依赖或修改数据库迁移。

新增离线 Provider 请求测试：运行真实 AI SDK/协议适配器，但拦截全部 fetch；验证 DeepSeek 地址、JSON 模式、配置模型、Schema 校验、配置缺失、取消信号、不自动重试以及 Mock 无密钥可用。调整后 4 个文件、26 个单元测试通过；Lint、串行类型检查、格式检查通过。类型检查曾发现测试使用的 Promise.withResolvers 超出项目 ES2022 类型目标，已改为普通 Promise，不提升全项目目标来迁就测试。

未进行真实 DeepSeek 请求；真实模型可用性、账户权限、额度和输出质量仍需用户自行授权验收。旧的执行记录保留初始 Day 1 结果，最新供应商与验证结果以本节为准。

## 本地数据库恢复记录（2026-11-15）

用户报告作品列表失败后，只读诊断确认 `/api/projects` 返回 500、连接本机 5432 端口报 ECONNREFUSED。用户随后授权启动数据库和执行迁移。

复用本地已有 `postgres:17-alpine` 镜像，新建 StoryForge 专用容器 `storyforge-ai-postgres-1` 与独立数据卷 `storyforge-ai_postgres_data`，仅绑定 `127.0.0.1:5432`。容器健康检查通过。执行 `pnpm db:migrate` 成功，目标为 `localhost:5432/storyforge_ai`。复查 `GET http://127.0.0.1:3322/api/projects` 返回 HTTP 200 和空数组，确认列表读取链路恢复。

新增 `scripts/start-local-db.mjs`，仅供用户显式启动本地数据库；不挂接 `pnpm dev`，不自动执行迁移，也不会下载镜像或输出密码。容器初始化参数通过 stdin 传入 Compose，避免把密码放入命令参数。

以上更新了此前“迁移未执行”的状态，但不代表创建、保存、并发控制或真实 DeepSeek 已完成验收。本次未调用付费模型，未新增演示作品或删除数据。
