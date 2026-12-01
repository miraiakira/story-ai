# Day 3：小说章节正文创作工作台

## 业务闭环与范围

本日新增能实际阅读、编辑和保存的小说章节正文：正式大纲 → 选择章节 → 单份正文候选 → 人工采用 → 编辑 → 明确保存 → 重开 → 来源更新提示。

用户在开始本日时已确认：创建作品、Mock 三个故事候选、采用编辑保存、生成并采用保存大纲、刷新重开的已有流程完整通过。这是用户手工确认；不等于本日浏览器验证，也不代替数据库集成和真实模型验收。

本日不做整本批量生成、自动续写链、后台任务、正文编辑历史版本库、自动合并、跨大纲迁移、富文本、流式输出、自动保存、离线草稿、剧本、分镜、发布或认证。只增加当前闭环需要的表、能力和界面，不重构整个项目。

## 实际基线与修改文件

继续使用 Node 24 / pnpm 9.15.7 工作区，Next.js App Router，strict TypeScript，Ant Design + Tailwind，PostgreSQL + Drizzle，Zod 与 Vitest。核对锁文件与安装包：ai 6.0.332、@ai-sdk/openai 3.0.143、Zod 4.6.7。没有升级或新增依赖，原 pnpm-lock.yaml 保留；packages/ai 只新增 chapter-schemas 导出路径。

```text
packages/ai/src/
  chapter-schemas.ts                    身份、输入、正文、快照、读写响应与来源状态
  mock-chapter.ts                       确定性模拟叙事段落
  provider.ts                          新增明确的 ChapterProvider；复用配置和JSON传输
packages/db/src/schema.ts               novel_chapter_texts、novel_chapter 类型
packages/db/drizzle/0002_amusing_red_ghost.sql
apps/web/src/server/
  services/chapter-generation-service.ts
  services/chapter-service.ts
  services/errors.ts                    新增正文领域与截断错误
  services/generation-lifecycle.ts       复用生命周期，扩展截断安全信息
  repositories/chapter-repository.ts    一致性读取、可信来源、条件事务保存
  repositories/chapter-source.ts        前文构建、快照/归属/身份校验
  http.ts                              依赖装配、复用安全响应
apps/web/src/app/api/projects/[projectId]/
  chapters/route.ts
  outlines/[outlineId]/versions/[outlineVersion]/chapters/[chapterNumber]/text/
    route.ts
    generate/route.ts
apps/web/src/features/chapters/
  chapter-workspace.tsx                 当前/旧来源列表与章节切换协调
  chapter-text-workspace.tsx            单章输入、候选、编辑、保存与会话保护
  chapter-source-panel.tsx              来源状态和前文快照展示
apps/web/src/components/workspace.tsx   新增“小说正文”区域
 tests/chapter-*.ts                     五类定向测试及共享静态夹具
README.md / docs/day3.md
```

页面继续暖纸白/墨蓝主题，开发端口3322。保留故事三候选、大纲单候选以及 ProjectDialog 按需挂载的水合修复。客户端只导入业务 Schema，不导入模型/数据库配置；Provider、Repository 和 HTTP 装配有 server-only 边界。

## 章节身份与三种版本

完整身份是 `(projectId, outlineId, outlineVersion, chapterNumber)`。

- 正文 `version`：人工保存的乐观锁计数。
- `sourceOutlineVersion`：创作依据的大纲正式版本，也是章节命名空间的一部分。
- `sourceProposalVersion`：该大纲继承的提案来源版本。

大纲每次成功保存，包括只改标题，都会递增版本，产生新的章节空间。新版本第1章不会自动拿到旧版本第1章的正文。这个保守方案避免错配，代价是未变化的章节也不自动复用，用户可能看到新章节为空。没有给大纲 JSONB 章节补 UUID，没有建立大纲历史表。

旧正文保留自身完整来源快照，可继续读取、编辑和保存。只有当前正式大纲的合法章节能发起生成；旧来源禁用重新生成。界面按大纲ID/版本分组列出实际保存过的旧正文，不假造历史空章节。章节数减少时，超出新章数的旧正文仍可访问。不会自动复制、删除、迁移、合并或重标正文。

## Schema 与篇幅边界

所有类型从 Zod 推导；请求是 strictObject，不接受客户端人物、大纲、提案或来源快照。路径版本/章号先用正十进制字符串正则校验，再转数字，拒绝空值、前导零、小数、指数、空格及超限值。

| 字段                   | 规则                                |
| ---------------------- | ----------------------------------- |
| projectId / outlineId  | UUID                                |
| outlineVersion         | 1～2147483646 整数                  |
| chapterNumber          | 1～20 整数                          |
| targetCharacters       | 500～3000 整数，生成请求默认1500    |
| additionalRequirements | trim后0～1000，请求省略默认空字符串 |
| title                  | trim后1～100                        |
| 人工保存 body          | CRLF统一为LF，外侧trim后1～12000    |
| 模型生成 body          | 同一正文结构，但至少200、最多12000  |
| manual.text            | trim后10～4000                      |
| previous_saved.excerpt | 实际上一章末尾，最多4000            |

长度按 JavaScript UTF-16 code unit 计算，不等同于汉字数、Unicode字素或Token数。保留正文内部空格和段落换行，不替换成HTML。目标字符数是期望值，界面显示目标和实际值，生成不要求精确命中。人工可以删成有效短稿，不被模型最短200的要求阻挡。

`ChapterSourceSchema` 严格保存 schemaVersion=1、项目和完整章节身份、大纲内容及原生成参数、提案ID/版本/人物内容快照、本次正文参数及实际前文。检查所选章存在、编号匹配、大纲章数和原请求一致、前文模式与章号一致。记录快照中的本次参数是必填，不用默认值补成看似可信的历史。

`SavedChapterTextSchema` 还比较列和 source_snapshot 的项目、大纲ID/版本、章号及提案ID/版本；不一致是损坏。候选和读取响应也校验身份，防止来源快照或正文被当成另一个版本同号章节采用。

普通字符串规则只能验证形状、长度与身份，不能证明文学质量、叙事完整性或全书一致性。

## 为什么沿用大纲的提案快照

当前大纲没有保存原始故事 Brief 的历史快照。因此正文不读取最新提案 brief 来冒充大纲当时的创作要求，而是使用：完整大纲与本章事件/冲突/悬念、大纲继承的提案人物和主题、大纲补充要求、本次正文要求、明确选定的前文。

大纲即使基于提案v1，而当前提案已经v2，仍允许基于当前正式大纲创作；页面提示来源已更新，人物和主题保持v1快照。没有把“新提案人物 + 旧大纲事件”悄悄混合。

## 前文连续性

1. none：仅第一章允许，Prompt不假设前文已经发生。
2. previous_saved：仅第2章及以后允许，服务端按同项目、同大纲ID/版本查询上一章正式正文。缺少则409 PREVIOUS_CHAPTER_REQUIRED，不寻找旧版本同号正文，也不退化为none。
3. manual：任意章可明确提供背景，标注“用户提供”，不声称来自数据库正文。

默认第一章none，其余previous_saved。previous_saved实际只取上一章正文末尾最多4000字符，快照记录前章ID、编辑版本、章号、节选及是否截断。这不是自动摘要，也不是全书记忆；没有额外模型请求。manual适合补充更早剧情或前章尚未保存的情况。

前章后来保存新版本，当前章不自动更新旧前文快照，只显示 continuityOutdated。可以展开查看当时采用的节选、前章ID和版本。同一版本前章本身也可能使用较早的背景，系统不递归保证全书状态。

## 数据模型与迁移

新增 novel_chapter_texts：id、project_id、source_outline_id/version、chapter_number、source_proposal_id/version、source_snapshot JSONB、content JSONB、正文version、带时区created_at/updated_at，共12列。

- 唯一约束为完整四项身份，已经提供按项目和大纲版本的主要索引前缀，不重复添加相同索引。
- 项目、大纲、提案三条外键均 ON DELETE RESTRICT。
- 来源版本和正文版本为正整数；章号CHECK 1～20。
- 来源版本不是指向当前大纲version或提案version的历史版本外键，允许旧来源保留。
- JSONB读写经共享Schema解析，列身份与快照身份必须一致。

ai_generation_runs.kind增加 novel_chapter，复用 input_snapshot 保存可信正文来源；不保存候选正文输出全文。story_proposal/novel_outline及历史NULL快照继续保留，不用正文Schema解析旧记录。

`0002_amusing_red_ghost.sql` 新增正文表和约束，并替换 generation_kind_valid 检查为三种允许值。0000、0001及其元数据不重写，不清库。`db:generate`只生成文件，**本日没有执行db:migrate**。

## 可信保存与事务

保存体仅有 content、expectedVersion、source：

- 新候选：`source:{mode:"generation",generationRunId}`，首次 expectedVersion=null，更新为当前正文版本。
- 仅编辑已有正文：`source:{mode:"existing"}`，必须带当前正文版本；不能用于首次保存。

generation分支验证记录存在、同项目、kind=novel_chapter、succeeded，解析可信input_snapshot并比较完整章节身份。从记录恢复来源，不使用客户端自报快照。再用SQL确认来源大纲与提案属于项目。

existing分支按完整身份读取已有正文，沿用原来源和前文；不读最新大纲/提案来覆盖快照，也不要求重新生成。

顺序为：锁定项目行 → 读取已有正文/生成记录 → 校验来源和归属 → 条件写正文 → 更新项目时间 → 返回正文及最新来源状态。模型请求不在事务中。

首次使用完整身份唯一约束和ON CONFLICT DO NOTHING；更新WHERE包含四项身份和expectedVersion，成功才编辑版本加1。未返回行即409，不自动重试或无条件覆盖，失败不会更新项目时间。保存结果还会经正文/快照Schema解析，错误会使事务回滚。

生成后大纲可以更新：旧候选仍只能保存进原章节命名空间，并立即标过时；不能把同一generationRunId提交到新版本同号章节。没有批量删除、复制或来源重标。

## 一致性读取和过时状态

列表、正文读取、生成上下文及生成后的来源状态读取，都使用短事务的 REPEATABLE READ / READ ONLY 快照。当前来源通过联表取项目、大纲、最新提案元信息，再在同一快照读取目标/前章。保存时锁定项目后读取，沿用其他写入路径同样的项目锁顺序。

状态放在响应的 status 对象中：当前大纲ID/版本、当前提案ID/版本、正文来源大纲ID/版本、继承提案ID/版本、当前同身份前章ID/版本，以及 outlineOutdated、proposalOutdated、continuityOutdated、isOutdated、canGenerate。

比较ID与版本，不只比较数字。outlineOutdated表示所选身份已不是当前正式大纲的合法章节；proposalOutdated比较继承提案与当前提案；continuityOutdated只对previous_saved比较同版本前章ID/编辑版本。任何一项为true即isOutdated。

GET当前合法但未保存章节返回text=null；非当前身份若无已存旧正文返回404，不伪造旧大纲空章节。存储损坏返回安全500 INTERNAL_ERROR，不能装成正文不存在或用户400。

列表只向客户端返回当前章节摘要、正文存在/版本、旧来源分组和状态，不返回所有正文或完整来源快照。Repository内部为验证来源读取快照，但不读取每章body；完整正文仅在选择后读取。本地规模暂未分页，旧版本大量累积时需要后续分页，不提前实现。

## API 与错误

路径缩写：`/api/projects/:projectId/outlines/:outlineId/versions/:outlineVersion/chapters/:chapterNumber/text`。

| 方法 | 路径                              | 含义                                                     |
| ---- | --------------------------------- | -------------------------------------------------------- |
| GET  | /api/projects/:projectId/chapters | 当前章节和已保存旧正文摘要分组                           |
| GET  | 上述text路径                      | 单章正文、只读大纲和来源状态                             |
| PUT  | 上述text路径                      | 校验来源、乐观锁保存，返回新版本和状态                   |
| POST | 上述text路径/generate             | 参数与continuity → 单份候选、generationRunId、来源及状态 |

错误沿用 `{error:{code,message,fieldErrors?}}`。

- 400：VALIDATION_ERROR、CHAPTER_SOURCE_INVALID。
- 404：PROJECT_NOT_FOUND、CHAPTER_NOT_FOUND、CHAPTER_TEXT_NOT_FOUND（existing无正文）。
- 409：OUTLINE_REQUIRED、OUTLINE_VERSION_CHANGED、PREVIOUS_CHAPTER_REQUIRED、VERSION_CONFLICT。
- 502：AI_OUTPUT_INVALID、AI_OUTPUT_TRUNCATED及既有上游安全分类。
- 504：AI_TIMEOUT。
- 503：AI_CONFIG_ERROR、GENERATION_RECORD_ERROR。
- 500：INTERNAL_ERROR，含已存快照、身份或正文损坏。

错误类型、上游原始消息、请求头和Secret不会直接透传。上游401仍是DeepSeek认证失败，不解释成本应用用户未登录。正文生成记录开始失败时不调用模型；完成记录失败不返回完整成功。进程中断可能留下running，不做恢复。

模型记录已写succeeded后，若额外读取当前来源状态失败，接口仍会报错而不交付候选；记录可能已经succeeded，正式正文仍未保存。这不应伪装为浏览器已收到成功结果。

## Provider 与正文质量边界

新增明确 `createChapterProvider().generateChapter(source, signal)`，复用现有generateJson传输、配置、安全错误和runRecordedGeneration，不复制整份Provider。没有通用可选字段generate、自动审核、摘要调用、三份正文候选或隐式补写。

Mock使用实际人物名、章标题、章节事件与冲突，返回包含场景、动作和对白的多段模拟叙事，不直接把summary作为body，不重复段落凑目标篇幅。它是功能演示，不代表真实模型质量；每次只返回一份候选，界面明确标注Mock。

真实请求仍发DeepSeek官方Chat Completions。核对安装版AI SDK源码：generateText结果的finishReason，以及NoObjectGeneratedError.finishReason都能表达length；Output.json在解析失败时保留该原因。因此正文专用路径会在合法JSON或非法截断JSON两种情况下都返回AI_OUTPUT_TRUNCATED，记录failed，不续写。没有为此升级SDK或盲目设置全业务Token上限。

Prompt要求body为正确转义换行的小说正文，场景、行动、感官与对白围绕所选章节展开，不返回摘要、策划或剧本，不提前写完整本书。素材和前文不作为系统指令。JSON与长度校验不能保证小说质量；目标长度、一次响应完成与90秒内成功都不是承诺。

保持默认90秒、100～120000毫秒配置范围、取消信号传至底层fetch、maxRetries:0；没有只有Promise.race的伪超时。没有修改真实.env，也没有调用付费模型。真实调用的账户权限、额度、网络、速度和输出质量仍需另行授权验收。

## UI 与状态保护

小说正文区域分为：当前章节/旧来源正文选择；来源版本和前文详情；本章只读大纲；本次篇幅/要求/前文模式；候选；正文编辑保存。

所有正文与背景使用React文本节点和white-space:pre-wrap，不使用dangerouslySetInnerHTML、Markdown依赖或富文本。输入框保留内部换行，显示实际字符数与目标值。旧来源可编辑保存，生成按钮禁用并解释新旧空间关系。没有Modal forceRender。

候选、编辑稿和正式正文分离：生成不写库、再生成不改编辑稿、采用才移入编辑区、保存才正式持久化。生成失败保留上一次成功候选，并明确标注它不是本次结果；在途输入有提交快照，后来修改不影响结果来源。

项目/区域复用现有WorkspaceStatus/session；正文区域再按完整章节身份和局部session隔离，读请求有AbortController，异步处理和finally均检查存活会话。切换章节、分组、区域、项目和重新加载保护未保存输入/编辑，忙碌时阻止切换；生成/保存有ref锁。保存期间禁用编辑，失败/409保留正文和source请求。保存成功后后台刷新章节摘要，不卸载编辑器或清掉尚未采用的新输入。

没有自动保存和离线草稿，确认放弃或关闭后，未保存内容不会自动恢复。来源状态在进入、重新加载、生成和保存返回时刷新，没有轮询或实时订阅。

## 两条完整数据流

1. 正式大纲/前文 → 路径与strict请求校验 → 一致性数据库快照 → 确认当前大纲身份与章号 → 从大纲继承提案快照 → 解析前文策略 → 保存running可信来源 → 深拷贝给Provider → 单次生成 → 正文/截断校验 → 标记succeeded → 读取当前来源状态 → 候选 → 明确采用。
2. 编辑稿 → 共享正文校验 → 明确generation/existing请求 → 锁定项目 → 从成功记录/已有正文恢复来源 → 比较完整身份和归属 → 条件事务保存及更新时间 → 返回新正文版本/来源状态 → 更新保存基线 → 重开按完整身份读取并比较大纲、提案和前文状态。

任何生成失败都不调用正式正文、大纲或提案保存。已有正文只是同一章节身份的一份当前稿，人工保存递增编辑版本，不提供编辑历史回滚。

## 三个关键文件教学

### chapter-schemas.ts

`ChapterPathSchema`输入原始URL字符串，输出明确的数字身份；`ChapterGenerationRequestSchema`接收用户参数，提供1500默认目标、校验continuity且拒绝额外快照字段。

`ChapterContentSchema`用于人工保存与读取，规范CRLF但保留段落，允许短稿；`GeneratedChapterContentSchema`增加200字符下限。`ChapterSourceSchema`校验实际使用的完整来源、前文和所选章，`SavedChapterTextSchema`额外比较列身份。

`deriveChapterStatus(identity, source, current)`是纯计算，把服务器一致性快照里的当前引用与已记录来源比较，也供客户端在预览/编辑候选时更新展示。失败分支包括非法路径、缺字段、超长、空正文、非法前文、来源章不存在及快照身份不一致。

### chapter-generation-service.ts

`generate(rawIdentity, raw)`输入未知身份/请求，输出ChapterCandidate。先校验，再调用Repository读取短一致性上下文，交给chapterSource确认当前大纲并构造可信来源。创建running后，通过runRecordedGeneration管理一次Provider调用、取消与最终记录；传深拷贝避免Provider污染可信来源。

无大纲、旧身份、无章、无前章、非法请求都会在模型前拒绝；开始记录失败不请求模型。输出非法、截断、超时、供应商错误记failed；完成记录失败不返回成功。它没有正式正文保存依赖。

### chapter-repository.ts

`list(projectId)`输出当前/旧来源摘要，完整正文仅由`read(identity)`按需返回。`generationContext(identity, includePrevious)`读取当前大纲及必要的同版本前章，不能借用旧大纲正文；这些读取使用REPEATABLE READ短快照。

`save(identity, SaveChapterText)`返回ChapterTextState：按generation/existing恢复可信来源，验证记录和完整身份，SQL查归属，首次唯一插入或带五项条件（四项身份+正文版本）更新，并在同事务更新项目时间。版本冲突只尝试一次；损坏的已有快照或返回正文是500，而不是空值/400。

`chapter-source.ts`中的sourceFromChapterRun/chapterSource承担可定向测试的来源和前文分支，不是通用Repository框架。

## 实际检查记录

用户授权了现有轻量命令，无新依赖。全部检查串行执行，类型检查限制工作区并发为1，Vitest单worker、无文件并行、单次运行。

本次先通过代码Lint/类型检查，再通过13个测试文件、153个测试，随后生成0002迁移。最终复核增加候选身份一致性保护及快照必填约束；最终结果在交付回复和文末补充记录中列出，不将历史153当作最终数量。

重点测试覆盖路径/正文/换行、模型与人工最小长度差异、前文策略/节选、可信提案继承、禁止伪造、无大纲不请求、当前身份与旧身份、生成不保存、Provider输入深拷贝、跨项目/类型/状态记录、existing保留、SQL完整条件、冲突无重试/项目时间不更新、旧章保留、少章大纲下旧章仍可读、一致性读取配置、取消/开始结束记录失败，以及真实SDK配离线HTTP的DeepSeek JSON、截断和错误。

Repository/HTTP/内存替身不证明真实PostgreSQL唯一约束、锁、隔离级别、外键或事务回滚已通过。本项目没有现成DOM测试栈，本日没有为UI引入新测试框架；UI失败保留、切换和水合行为列为手工验收。原故事三个候选和大纲单候选测试继续保留。

## 未执行与人工启动

本日未启动或重启Docker、数据库、开发服务器；未执行db:migrate、全量构建、压力测试、watch、E2E或真实模型调用；未读取真实.env；没有公网部署，也没有读取旧项目或使用并行Agent。

在你准备好的环境中手动执行：

```sh
cd storyforge-ai
# 先确认自己的DATABASE_URL和审核0002迁移
pnpm db:migrate
# 若要Mock验收，由你自行设置apps/web/.env.local中的AI_PROVIDER=mock
pnpm dev
```

访问 http://127.0.0.1:3322。Next.js仍在apps/web读取.env.local，迁移脚本仍显式加载同一文件。不要用示例覆盖已经配置好的真实.env，也不要把Secret贴到聊天。Mock不需要模型密钥，但持久化及运行记录仍需要数据库。

## 手工验收清单（Day 3均待实际操作）

- [ ] 审核并人工执行0002，旧提案、大纲和历史运行记录仍可读。
- [ ] 回归三个故事候选选择、编辑、保存和重开；已有用户确认不能代替本次回归。
- [ ] 保存至少3章正式大纲，进入小说正文，看到当前章节和来源。
- [ ] 第1章none生成一份Mock叙事正文，有场景、动作、对白且标注Mock。
- [ ] 未采用不保存，采用后修改段落并明确保存；刷新重开版本和换行保持。
- [ ] 第2章previous_saved使用同版本第1章，显示前章ID/版本、实际节选和截断标记。
- [ ] 无前章明确提示；切换manual填写背景可继续，不冒充正式前文。
- [ ] 修改第1章保存后重开第2章，continuityOutdated出现，旧正文/前文快照不变。
- [ ] 编辑后再生成不覆盖；采用新候选需要确认，生成失败仍显示上次成功候选的归属提示。
- [ ] 修改输入不改变在途快照；切换章节/当前旧分组/区域/项目/刷新和重载保护未保存内容。
- [ ] 同身份双标签页冲突409，内容和来源保留，不自动覆盖/重试；保存失败恢复后可手动重试。
- [ ] 保存大纲为新版本，即使只改标题，当前同号章正文为空，旧正文在旧来源分组。
- [ ] 新大纲减少章数，旧版本多出的章节仍可读取编辑；旧正文禁用生成。
- [ ] 旧候选保存到新版本同号章被拒，保存到原身份成功并标记过时。
- [ ] 最新提案更新后，正文仍继承大纲原人物快照，proposalOutdated出现。
- [ ] 快速切换/读取/重试不串稿；读取失败有重试，不伪造空正文；窄屏合理排列。
- [ ] 原提案和大纲工作区、作品弹窗水合与表单交互正常。
- [ ] 真实DeepSeek仅在用户另行授权后：单次生成实际小说正文 → 采用编辑 → 保存 → 重开。未执行就保持未验证，不能以Mock替代。

数据库集成验收仅在可丢弃测试库：并发首次唯一插入、五条件版本更新、失败时正文与项目时间一起回滚、外键RESTRICT、旧记录/NULL快照兼容，以及大纲改版和减章后的旧正文保留。不要在正式创作数据上做破坏性试验。

## 练习：独立作者备注（未实现答案）

为已保存的章节正文增加“作者备注”。先由学习者选定规则：备注是否参与下一次生成？若参与，以哪个保存版本为准，是否应写入生成来源快照？未保存备注是否有离开保护？

根据选定规则修改Schema、保存和读取、编辑UI、必要的数据库兼容方案与测试。验收：备注保存重开保持；空值/长度规则明确；已有数据能打开；是否进入Prompt符合所选规则且来源可说明；旧来源、版本冲突及失败保留行为不回归。这里不提供或实现答案。

## 最终执行结果

- `pnpm exec prettier --write .`：退出码0，已统一全部新代码和文档格式。
- `pnpm lint`：最终退出码0，零警告。
- `pnpm typecheck`：最终退出码0，工作区并发1，依次检查AI、DB、Web，再检查测试与配置。
- `pnpm test:unit`：最终退出码0，13个文件、154个测试通过，约1.63秒；没有真实数据库/模型请求。
- `pnpm db:generate`：退出码0，生成0002_amusing_red_ghost.sql及Drizzle元数据；总计5张表，新增正文表12列、3条RESTRICT外键和完整身份唯一约束；没有执行迁移。
- `pnpm format:check`：首次指出3份新路由尚未格式化；统一格式后最终退出码0，所有匹配文件符合格式。

以上是本次实际检查结果，不是浏览器交互、真实SQL并发或DeepSeek正文验收。没有新增依赖，没有运行全量构建或启动任何服务。

## 后续授权迁移记录（2026-11-16）

用户报告小说正文区域的章节列表读取失败。只读检查确认数据库连通，但 novel_chapter_texts 表不存在，generation_kind_valid 也尚未支持 novel_chapter。

用户随后明确授权迁移与复查。`pnpm db:migrate` 已在 localhost:5432/storyforge_ai 成功执行；只读复查确认正文表存在、类型约束支持 novel_chapter，并用 LIMIT 0 验证正文全部字段可查询，没有读取正文记录。本记录更新了本日代码交付时“迁移未执行”的状态，不代表浏览器完整闭环、真实SQL并发或付费模型验收通过。本次未调用模型。

## 用户手工闭环确认（2026-11-17）

用户明确确认：选择章节 → 生成正文 → 采用编辑 → 保存 → 刷新重开，并验证第二章前文和旧来源正文保留，已完整通过。该确认更新了上述手工闭环“待验收”的状态，但不代表真实SQL并发/回滚、全量浏览器测试或特定真实模型模式已经单独验证。后续可进入Day 4规划，不重复要求确认同一流程。
