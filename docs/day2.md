# Day 2：小说章节大纲工作台

## 业务问题与交付范围

Day 1 把创意变为正式故事提案，Day 2 解决“提案如何展开为可编辑章节计划、计划到底依据哪一版提案”的问题。本日闭环为：读取正式提案 → 生成章节大纲候选 → 人工采用与编辑 → 保存 → 重新读取 → 识别来源是否更新。

先写大纲是为了低成本检查人物行动、冲突升级、章节节奏和悬念，再决定是否进入正文写作。今天不生成小说正文、剧本或分镜，不要求三幕平均分配章节。没有增加队列、Worker、认证、向量库、状态库或新框架，也没有新增依赖。

用户本次确认 Day 1 手工闭环“尚未完整验证”。静态确认现有代码满足生成/保存分离、SQL 版本条件、保存失败保留编辑内容、Mock 不依赖真实密钥；原有 26 个单元测试继续保留并通过。不能把这些事实当作 Day 1 完整浏览器验收通过。

## 目录与职责

```text
packages/ai/src/
  outline-schemas.ts           大纲、参数、来源、候选、保存与读取契约
  mock-outline.ts              按正式提案和章数生成确定性 Mock
  provider.ts                  显式故事/大纲能力，共享 DeepSeek JSON 传输
packages/db/src/schema.ts      新大纲表，生成记录新增 kind/input_snapshot
packages/db/drizzle/0001_chunky_mongu.sql
apps/web/src/
  server/services/
    outline-generation-service.ts  校验、读取正式提案、运行记录、候选返回
    outline-service.ts             HTTP 到读写边界的输入校验
    generation-lifecycle.ts        两种生成共享的取消、错误分类与最终记录
  server/repositories/
    outline-repository.ts          来源校验、JSONB 解析、条件写入和事务
    outline-source.ts              可信记录验证及来源过时判断
  app/api/projects/[projectId]/outline/
    route.ts                       GET / PUT
    generate/route.ts              POST
  components/workspace.tsx         项目、区域切换、列表、统一离开保护
  features/
    workspace-status.ts            区域状态报告与放弃修改确认
    story-proposals/story-workspace.tsx
    novel-outlines/outline-workspace.tsx
    novel-outlines/outline-editor.tsx
```

工作区按业务职责拆分，没有按行数机械切块。根组件只协调作品和区域，会话编号过滤旧区域的状态报告。故事工作区保留创作输入/候选/编辑/保存行为，大纲工作区管理自身参数、候选、编辑稿、来源、保存版本和错误。切换确认后卸载原区域，候选与未保存状态丢弃，重新进入从数据库读取；没有自动保存、离线草稿或全局状态库。

保留 Day 1 的修复：作品弹窗仅在点击后挂载，表单实例由弹窗内部管理，不使用 forceRender 强制在 SSR 中输出 Portal。根布局仍为服务端组件，暖纸白/墨蓝主题不变。

## 大纲 Schema 与字段边界

所有必填字符串 trim 后非空，长度与 Day 1 一样按 JavaScript UTF-16 code unit 计算。

| 字段                   | 限制                          |
| ---------------------- | ----------------------------- |
| title（大纲标题）      | 1～100                        |
| synopsis（整体梗概）   | 1～3000                       |
| chapterCount           | 3～20 的整数                  |
| additionalRequirements | 0～1000，省略时为空字符串     |
| chapters               | 3～20 项                      |
| chapterNumber          | 1～20 整数，必须从 1 连续递增 |
| 章节 title             | 1～100                        |
| summary                | 1～2000                       |
| conflict               | 1～1000                       |
| endingHook             | 1～500                        |

`NovelOutlineSchema` 同时用于 Mock、真实模型、生成 Service、人工保存、数据库读取和客户端响应。TypeScript 类型由 Schema 推导。`outlineForChapterCount(count)` 在同一个基础 Schema 上额外要求章数等于指定值：生成时匹配请求，保存和读取时匹配可信来源的生成参数，因此不能通过人工请求绕过 UI 改变章数。

UI 允许编辑所有内容字段，不允许改变章节编号、增删章节或拖拽排序。若需要不同章数，应重新生成并采用。输入参数使用 strictObject，客户端自报的提案内容、版本等额外字段会被拒绝。

## 大纲版本、来源版本与快照

- `novel_outlines.version` 是当前正式大纲的乐观锁计数，每次成功保存加一。
- `source_proposal_version` 表示生成来源的提案版本，编辑大纲不会让它加一。
- 例如：大纲 v4 可以始终来自提案 v1，当前正式提案可能已经是 v2。
- 提案表只存当前内容，版本数字不是历史版本表外键。快照保留“当时依据什么生成”，不能用当前提案内容覆盖旧快照。

来源更新后保留旧大纲，因为人工修改可能包含重要创作决策。系统只提示差异，不替用户决定是否抛弃。允许继续保存旧来源大纲，响应仍显示旧来源版本、最新提案版本和 `isOutdated: true`。

过时判断比较来源提案 ID 和版本；当前来源不存在也视为过时。每次进入/重新加载大纲、完成生成和保存后会更新可得到的当前版本。不轮询、不实时订阅；另一个标签页更新后，需要重新进入或手动重新加载才能看到最新状态。

## 数据模型与迁移

新增 `novel_outlines`：UUID 主键；project_id 唯一外键；source_proposal_id 外键；正整数 source_proposal_version；source_proposal_content JSONB；generation_input JSONB；content JSONB；正整数 version 默认 1；带时区创建/更新时间。

两个外键均为 ON DELETE RESTRICT。没有项目删除接口，避免误删来源或关联内容。项目唯一约束已覆盖按项目读取所需索引，不重复创建相同索引。来源 ID 外键只保证提案存在，保存时还通过 SQL 检查它属于当前项目。

`ai_generation_runs` 新增：

- kind：story_proposal / novel_outline，检查约束，默认 story_proposal。迁移时已有记录自然成为 story_proposal。
- input_snapshot：可空 JSONB。大纲记录保存来源提案 ID、版本、内容和 chapterCount/additionalRequirements。历史记录保持 NULL，不伪造从未保存过的快照；本日故事提案生成记录也可以为空。

初始迁移 `0000` 不变。增量 `0001_chunky_mongu.sql` 只新增表、列和约束，不清空已有数据。生成迁移不访问数据库；没有自动执行迁移。

## 可信来源与两种保存请求

生成请求只含章数和补充要求。服务端读取正式提案，将来源写进 running 记录，调用模型并校验后标记 succeeded，再返回 `generationRunId` 和候选。

首次保存，或采用新候选后保存：

```json
{
  "expectedVersion": null,
  "source": {
    "mode": "generation",
    "generationRunId": "成功的大纲生成记录UUID"
  },
  "content": "此处实际应为符合NovelOutlineSchema的对象"
}
```

上例中 content 用说明字符串省略长内容，不能直接作为真实请求发送。更新已有大纲采用新候选时，expectedVersion 应为当前大纲版本数字。

服务端检查生成记录存在、属于当前项目、kind=novel_outline、status=succeeded、input_snapshot 合法，并检查快照来源提案确实属于当前项目。失败、运行中、故事提案生成记录或其他项目记录都不能用于保存。浏览器传来的候选来源仅用于展示，不作为写库依据。

仅编辑已有正式大纲：

```json
{
  "expectedVersion": 2,
  "source": { "mode": "existing" },
  "content": "此处实际应为符合NovelOutlineSchema的对象"
}
```

服务端从已保存大纲取来源，既不要求重新生成，也不读取当前提案来重标来源。首次保存不能使用 existing。请求不接受客户端来源快照或生成参数来代替可信记录。

没有签名 Token、事件溯源或通用工作流框架；来源追溯只依赖已有的服务端生成记录和正式大纲。

## 事务与并发

保存事务：锁定项目行 → 读取现有大纲或指定成功记录 → 校验可信来源 → 确认来源提案属于项目 → 校验内容/章数 → 条件写大纲 → 更新项目 updated_at → 返回大纲及当前版本。

固定先锁项目，与故事提案保存保持相同锁顺序。同项目提案更新和大纲保存由此串行化，但仍严格使用 SQL 乐观锁：更新 WHERE 同时包含 project_id 与 expectedVersion，写成功才 version + 1。不能先读版本再无条件写。

首次保存使用 `ON CONFLICT DO NOTHING` 和 project_id 唯一约束，未插入时返回 409。更新未返回行同样 409。不自动覆盖、不自动重试，冲突事务不会更新项目时间。初次/更新事务和外键的实际数据库行为仍需集成验收。

模型请求不在事务内。开始/结束记录各使用短数据库操作。开始记录失败时不请求模型；最终状态写失败返回 GENERATION_RECORD_ERROR，不伪装完整成功。失败不写正式提案或正式大纲。进程中断可能留下 running，本日不恢复。

## 请求与返回

| 路径                                    | 请求/成功返回                                                                                                              |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| GET /api/projects/:id/outline           | `{outline, currentProposalId, currentProposalVersion, isOutdated}`                                                         |
| PUT /api/projects/:id/outline           | 明确 source 模式、expectedVersion、content；返回同上                                                                       |
| POST /api/projects/:id/outline/generate | chapterCount/additionalRequirements；返回候选、大纲内容、generationRunId、来源快照、provider/model、当前提案版本和过时状态 |

项目存在但无大纲：200，outline=null。没有正式提案：GET 仍可返回 currentProposalVersion=null；生成返回 409 PROPOSAL_REQUIRED。项目不存在：404 PROJECT_NOT_FOUND。existing 模式却无大纲：404 OUTLINE_NOT_FOUND。无效来源：400 OUTLINE_SOURCE_INVALID。字段/章数错误：400 VALIDATION_ERROR。大纲版本冲突：409 VERSION_CONFLICT。

模型结构、编号或章数不符：502 AI_OUTPUT_INVALID。配置错误：503 AI_CONFIG_ERROR。供应商错误：502 AI_PROVIDER_ERROR。超时：504 AI_TIMEOUT。生成记录错误：503 GENERATION_RECORD_ERROR。未知内部错误使用安全通用信息，不返回数据库/供应商原始错误、密钥或请求头。

读取大纲及当前提案版本使用一条联表 SQL，避免两次独立读取之间版本变化造成拼接状态。JSONB 都经 Schema 解析；已保存大纲结构损坏时返回安全 INTERNAL_ERROR，而非假装没有大纲。

## AI 能力与安全边界

`createProvider().generate(brief, signal)` 保留故事提案能力；`createOutlineProvider().generateOutline(source, signal)` 是明确的大纲能力。没有在一个通用 generate 方法里堆可选字段。内部共享身份/config、DeepSeek JSON 传输、错误映射和生成生命周期。

本次核对安装版 ai 6.0.332 的 Output.json、generateText、abortSignal、maxRetries 文档/源码；继续复用 @ai-sdk/openai 3.0.143 的兼容协议，实际请求 DeepSeek Chat Completions，不请求 OpenAI 服务。JSON 模式并不强制完整业务 Schema，返回后必须重新执行 Zod 校验。`maxRetries: 0`，超时 AbortController.signal 传入 SDK，不能以 Promise.race 冒充取消。

默认 Mock 不需要真实密钥，Mock 由正式提案内容、章节数和补充要求确定，界面明确标注模拟结果。Real 仍用服务端 DEEPSEEK_API_KEY/AI_MODEL，无新环境变量。本次不修改用户现有 `.env.local`，所以如果你本地已设为 real，手工验收 Mock 前请自行切换为 mock 并重启。

客户端不导入 Provider/数据库；生产装配和 Repository 保持 server-only。仍是单用户本地 MVP，没有认证与用户隔离，不应作为多用户公网服务发布。

## UI 状态与数据流

生成：进入大纲 → 读取当前正式提案版本 → 填参数并复制提交快照 → 服务端读取正式提案 → 记录可信来源 → Provider → 结构/章数校验 → 完成记录 → 显示候选 → 明确采用 → 编辑。

保存与重开：编辑内容 + source 模式 + expectedVersion → 共享校验 → 可信来源 → 事务条件保存 → 返回新版本和来源状态 → 更新客户端保存基线 → 重新进入读取持久化内容。

重新生成不覆盖候选之外的编辑稿或正式大纲。采用会在存在未保存编辑或将覆盖已改输入时确认。保存期间禁用编辑，失败或冲突时保留内容和来源请求。冲突后必须确认丢弃再重新加载。刷新、项目切换、区域切换保护未保存输入和编辑。生成/保存各有 ref 锁防止快速重复提交；忙碌时阻止跨区域/项目切换。

每个区域有独立挂载会话和读请求取消/过期标记，旧请求不能更新新区域或项目。切换后候选清理。候选本身不是持久化草稿，关闭/切换后不提供恢复。

## 三个重点学习文件

### 1. packages/ai/src/outline-schemas.ts

`NovelOutlineSchema`：输入模型或人工构造的未知值，输出 trim 后的 NovelOutline；拒绝空字段、超长内容、非法章数和非连续编号。`outlineForChapterCount(count)` 在基础 Schema 上加入请求章数约束。`SaveOutlineSchema` 用 discriminatedUnion 区分来源模式，拒绝自报快照和 existing 首次保存。

调用关系：Provider/Mock → 生成 Service；PUT → 保存 Service → Repository；Repository 读取 JSONB；浏览器 API 客户端。它们共享同一业务规则，不能只依赖前端校验。

### 2. apps/web/src/server/services/outline-generation-service.ts

`generate(projectId, unknown)` 输入项目 UUID 与章数/补充要求，输出 OutlineCandidate。

先校验再查项目和正式提案；项目不存在/无正式提案均不请求模型。用数据库内容组装并保存来源，随后交给 `runRecordedGeneration` 管理取消和结束状态。Provider 返回后执行章数与结构校验；生成期间提案更新也保留原来源，并在返回前重新读取版本标记过时。不会调用正式大纲保存。

失败分支：请求校验、项目/提案缺失、记录开始失败、模型配置/请求/超时/输出失败、最终记录失败。记录已成功完成后若额外读取当前版本失败，接口仍会报错，不能把候选当作已交付；记录可能已经是 succeeded，但正式大纲仍未保存。

### 3. apps/web/src/server/repositories/outline-repository.ts

`save(projectId, SaveOutline)` 输出 OutlineState。existing 分支从当前已保存大纲恢复来源；generation 分支通过 `sourceFromGenerationRun` 获取可信快照。两者都通过 SQL 检查来源提案归属，再校验固定章数，进入首次插入或版本条件更新分支，并在同一事务中更新项目时间。

关键失败分支：项目不存在、existing 无正式大纲、非法生成记录/JSONB、来源提案归属不符、内容非法、版本冲突、数据库异常。没有“失败后无条件保存”的兜底。

`read(projectId)` 使用一条联表读取，区分无作品、无提案、无大纲，保留已保存大纲并报告当前来源状态。

## 实际检查与限制

本日获用户授权的轻量检查均串行执行；无新依赖，不需要 pnpm install，原锁文件继续使用。

| 命令                         | 本次结果                                                      |
| ---------------------------- | ------------------------------------------------------------- |
| pnpm exec prettier --write . | 已统一格式                                                    |
| pnpm lint                    | 首次发现列表请求 effect 清理的 ref 警告，已最小修正；复查通过 |
| pnpm typecheck               | AI → DB → Web → 测试配置串行通过                              |
| pnpm test:unit               | 8 个文件、65 个测试通过，约 952ms，单 worker、无文件并行      |
| pnpm db:generate             | 生成 0001_chunky_mongu.sql 及 Drizzle 元数据；未执行迁移      |
| pnpm format:check            | 通过，所有匹配文件格式正确                                    |

测试覆盖：合法/非法 Schema、连续编号、精确章数、无提案不调用模型、拒绝客户端来源、Mock 确定性、成功仅返回候选、跨项目/错误 kind/失败记录被拒、沿用旧来源、更新 SQL 包含项目与版本参数、冲突不重试、来源过时、记录开始/结束失败、取消信号，以及 DeepSeek 协议离线请求。

Repository 测试执行真实保存分支并用 ORM 编译条件 SQL，但事务和返回数据使用替身，**不等于验证真实 PostgreSQL 锁、并发、唯一约束、事务回滚和外键**。原有 Day 1 测试继续通过。浏览器当前没有可用连接，本日也没有启动或重启任何服务器，因此没有声称 SSR、水合、实际 UI 交互或完整业务闭环通过。

没有执行 db:migrate、Docker/数据库/开发服务器启动、全量构建、watch、压力测试、E2E、真实 DeepSeek 请求或公网部署。没有读取或迁移旧项目，没有使用并行 Agent。

## 人工迁移、启动与验收

在你已准备好的 PostgreSQL 环境中：

1. 阅读 `packages/db/drizzle/0001_chunky_mongu.sql`，确认连接为 StoryForge 数据库，必要时自行备份。
2. 在项目根目录手动执行 `pnpm db:migrate`。此命令会修改 DATABASE_URL 指向的数据库；Day 1 已应用则只追加 Day 2 增量。
3. 若用 Mock 验收，手动设 `apps/web/.env.local` 的 AI_PROVIDER=mock，不需要模型密钥。
4. 手动运行/重启 `pnpm dev`，访问 http://127.0.0.1:3322。
5. 下列项目必须实际操作后才打勾，当前全部待验收。

- [ ] 先完成 Day 1：创建作品 → Mock 生成 → 采用 → 修改 → 保存 → 刷新 → 重开，确认正式提案 v1 内容正确。
- [ ] 无正式提案的作品进入小说大纲，生成按钮禁用，有返回提案区的引导；直接 API 生成返回 PROPOSAL_REQUIRED。
- [ ] 为提案 v1 生成 3～20 章之一，候选章数精确，Mock 标识明确；未采用前正式大纲不存在。
- [ ] 采用候选，修改梗概、一章摘要、冲突和悬念，点击保存出现大纲 v1。
- [ ] 切换项目或刷新后重开，内容、章数、补充要求和来源提案 v1 保持。
- [ ] 在故事提案区更新正式提案到 v2；重进大纲，旧大纲内容不变，来源仍为 v1，当前显示 v2，出现来源已更新提示。
- [ ] 在旧来源大纲继续修改并保存，大纲版本增加，来源仍为 v1，快照仍是原提案内容。
- [ ] 重新生成不会覆盖编辑稿/正式大纲；采用新候选需确认，再保存后来源变为 v2。
- [ ] 两个标签页读同一大纲版本，A 保存后 B 保存返回 409；B 编辑和来源保留，只有确认后重新加载才丢弃。
- [ ] 两标签页对尚无大纲的作品同时首次保存，只有一个成功；另一个 409。
- [ ] 模拟数据库断开再保存，错误明确且编辑内容保留，恢复后可重试。
- [ ] 修改内容或参数后切换区域、作品或刷新，都有未保存保护；生成期间不能重复提交或切换。
- [ ] 快速切换不同作品、重复读取失败重试，没有旧内容覆盖新项目；窄屏纵向排列。
- [ ] 错误记录、其他项目 generationRunId、story_proposal 记录和 forged 来源字段均无法用于保存。
- [ ] 真实 DeepSeek 只有另行授权后验收；不把 Mock 成功当作真实模型成功。

数据库集成验证：在专用测试库执行并发首次/更新保存，检查每项目只一份大纲；失败事务中大纲和项目时间不变；外键 RESTRICT、正版本检查生效；迁移后旧生成记录 kind=story_proposal 且 input_snapshot 保持 NULL。不要在真实创作数据上做破坏性约束试验。

## 学习练习：增加“本章目标”（未实现答案）

为每章新增 required 的 `goal` 字段，先设计合理长度上限，然后亲自修改：

- 大纲 Schema 与类型推导，以及目标相关的校验测试。
- Mock 生成内容和真实模型 Prompt/结构契约。
- 候选预览与编辑表单。
- 保存、读取 JSONB 的兼容方案：明确已有大纲是否需要数据迁移或过渡读取，不能直接让旧数据无法打开。
- 文档与手工验收。

验收：每章能编辑目标，空目标被服务端拒绝，Mock 和离线 Provider 测试通过，保存后重开保持，旧来源规则与版本冲突不变；已有数据有清晰兼容策略。不要只在 UI 添加字段，也不要为 JSONB 内容字段盲目新增关系表。

## 后续授权迁移记录（2026-11-15）

用户报告故事候选稿生成时无法创建运行记录。经授权只读检查，确认数据库尚未应用 Day 2 迁移：kind/input_snapshot 列和 novel_outlines 表均缺失。

随后用户明确授权执行迁移。`pnpm db:migrate` 已在 `localhost:5432/storyforge_ai` 成功执行；只读复查确认 kind/input_snapshot 两列及 novel_outlines 表均存在，生成记录中无空或非法 kind。本记录更新了上文交付时“尚未迁移”的状态，但不代表真实模型、生成完整流程或数据库并发验收已通过。本次没有调用模型。

## 后续真实模型错误排查（2026-11-15）

迁移后最近一次生成记录已成功写入 failed/AI_PROVIDER_ERROR，说明错误进入模型请求阶段。经授权仅使用现有密钥只读请求 DeepSeek 官方 `/models`，返回 HTTP 401；此后未继续查账户状态，不能判断余额，也未调用生成模型。当前官方 API 认证失败，需要用户替换有效官方密钥；如果使用第三方密钥，需要匹配对应供应商地址。

补齐安全错误分类：APICallError 的 HTTP 状态映射为 AI_AUTH_ERROR、AI_BALANCE_ERROR、AI_ACCESS_ERROR、AI_REQUEST_ERROR、AI_RATE_LIMIT 等；在 fetch 边界识别网络异常。生成生命周期只将这些白名单分类映射为固定中文反馈，生成记录保留分类码，不暴露原始消息、响应体或请求头。超时仍优先识别为 AI_TIMEOUT，maxRetries 仍为0。

串行检查结果：Lint、类型检查、格式检查通过；8个测试文件、80个测试通过。新增测试使用离线HTTP替身，覆盖供应商认证/余额/权限/请求/限流/不可用状态及网络失败，并验证记录与错误反馈。首次网络分类测试发现SDK会透传fetch的TypeError，已将分类移至fetch边界后复查通过。没有重新调用真实生成、没有修改用户密钥或切换模型。

## 后续交互调整：三个故事候选方案

按用户要求，故事提案生成由单份改为一次返回三个可比较的方案。接口响应为 `{brief, candidates:[{direction, content}, ...], provider, model}`；候选数组严格三项，每份 content 仍使用统一 StoryProposalSchema。方向标签最多50字且不能为空，方向和一句话故事不能重复；Prompt 要求核心冲突、人物动机和结局选择有实质区别，但字符串校验不能保证模型在语义上始终足够多样。

Mock 提供人物抉择、悬念推进、关系冲突三个方向，结果可重复；真实 Provider 通过同一次 generateText 请求生成整组三份，不循环调用三次，仍关闭自动重试。数量不对或任一份非法时整组失败，不发补充请求。每组仅创建一条生成记录，正式保存仍只写入用户选中并编辑的一份，数据库无需新增迁移。

界面先显示方向卡片和一句话故事，点击后查看完整提案，再明确采用；预览切换不改变编辑区，重新生成后需重新选择方案。采用新方案仍对未保存修改确认，保存与来源提案版本逻辑不变。本次调整针对故事提案，章节大纲流程继续使用已有单份候选。

串行验证：Lint、类型检查、格式检查通过；8个文件、86个测试通过。测试覆盖三份合法且可重复的Mock、精确数量、重复/非法候选拒绝、单次Provider请求、提交快照不受Provider修改影响，并保留既有大纲/来源/并发契约测试。没有调用真实模型，也没有运行浏览器验收。三份结果增加输出量，原有超时配置仍生效。

手工补充验收：完整刷新页面 → Mock生成三个方案 → 逐个预览 → 采用方案2并编辑 → 切到方案1预览，确认编辑区不变 → 再采用方案1时出现放弃修改确认 → 保存后重开只读取所选正式提案。真实模型只有用户另行授权后验收。

## 三候选生成超时调整

用户真实请求在30秒返回504，确认当前本地AI_TIMEOUT_MS为30000。将默认值、环境示例及当前本地30秒配置调整为90000（90秒），仍保留100～120000毫秒配置范围。自定义的其他超时不会被脚本覆盖。故事区增加等待提示。底层取消信号、超时分类、单次请求和不自动重试的行为不变；没有重新调用真实模型，90秒内是否完成仍需实际验收。修改环境变量后需重启应用。本节更新前文初始30秒默认值。
