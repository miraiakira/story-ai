'use client';
import { useEffect, useRef, useState } from 'react';
import { Input } from '@ui-sdk/react/input';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs';
import {
  Button,
  ChoiceSelect,
  CountedTextarea,
  IntegerInput,
} from '../../components/ui/controls';
import {
  Badge,
  Card,
  InlineAlert,
  WorkspaceLoading,
} from '../../components/ui/presentation';
import { toast } from '@ui-sdk/react/toast';
import {
  CHAPTER_BODY_LIMIT,
  ChapterCandidateSchema,
  ChapterContentSchema,
  ChapterContinuationSchema,
  ChapterGenerationRequestSchema,
  ChapterRevisionRequestSchema,
  ChapterTextStateSchema,
  chapterKey,
  chapterUrl,
  deriveChapterStatus,
  type ChapterIdentity,
  type ChapterContent,
  type ChapterSource,
  type ChapterGenerationRequest,
  type ChapterTextState,
  type ChapterCandidate,
  type ChapterStatus,
  type SaveChapterText,
} from '@storyforge/ai/chapter-schemas';
import type { StoryFact } from '@storyforge/ai/schemas';
import { api, ApiError, errorMessage } from '../../components/api';
import {
  confirmDiscard,
  useWorkspaceStatus,
  type WorkspaceProps,
} from '../workspace-status';
import { ChapterSourcePanel } from './chapter-source-panel';
import { ChapterBodyEditor } from './chapter-body-editor';
import { ChapterRequirementsInput } from './chapter-requirements-input';
import {
  ChapterWritingConstraintsFields,
  ChapterWritingConstraintsSummary,
} from './chapter-writing-constraints';
const defaultContinuity = (chapterNumber: number) => ({
  mode: chapterNumber === 1 ? ('none' as const) : ('previous_saved' as const),
});
const requestFromSource = (
  source: ChapterSource,
): ChapterGenerationRequest => ({
  ...source.generationInput,
  continuity:
    source.continuity.mode === 'manual'
      ? { mode: 'manual', text: source.continuity.text }
      : source.continuity.mode === 'outline_only'
        ? defaultContinuity(source.chapterNumber)
        : { mode: source.continuity.mode },
});
const initialRequest = (
  identity: ChapterIdentity,
): ChapterGenerationRequest => ({
  targetCharacters: 1500,
  additionalRequirements: '',
  continuity: defaultContinuity(identity.chapterNumber),
});
const fingerprint = (
  editor: ChapterContent | null,
  source: SaveChapterText['source'] | null,
) => JSON.stringify({ editor, source });
const requestFingerprint = (request: ChapterGenerationRequest) => {
  const parsed = ChapterGenerationRequestSchema.safeParse(request);
  return JSON.stringify(parsed.success ? parsed.data : request);
};
type ChapterPanel = 'editor' | 'creation' | 'candidate' | 'reference';

export function ChapterTextWorkspace(
  props: WorkspaceProps & { identity: ChapterIdentity; facts: StoryFact[] },
) {
  const { identity, onSaved } = props;
  const [state, setState] = useState<ChapterTextState | null>(null);
  const [latestStatus, setLatestStatus] = useState<ChapterStatus | null>(null);
  const [request, setRequest] = useState<ChapterGenerationRequest>(() =>
    initialRequest(identity),
  );
  const [requestBaseline, setRequestBaseline] = useState(() =>
    requestFingerprint(initialRequest(identity)),
  );
  const [candidate, setCandidate] = useState<ChapterCandidate | null>(null);
  const [revisionInstructions, setRevisionInstructions] = useState('');
  const [editor, setEditor] = useState<ChapterContent | null>(null);
  const [editorSource, setEditorSource] = useState<ChapterSource | null>(null);
  const [sourceRequest, setSourceRequest] = useState<
    SaveChapterText['source'] | null
  >(null);
  const [baseline, setBaseline] = useState(fingerprint(null, null));
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState('');
  const [generateError, setGenerateError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [panel, setPanel] = useState<ChapterPanel>('editor');
  const [editorExpanded, setEditorExpanded] = useState(false);
  const [editorSession, setEditorSession] = useState(0);
  const panelTabs = useRef<HTMLDivElement>(null);
  const previousPanel = useRef(panel);
  const lifetime = useRef({ active: false });
  const generationLock = useRef(false);
  const saveLock = useRef(false);
  const key = chapterKey(identity);
  const url = chapterUrl(identity);
  const editorDirty = fingerprint(editor, sourceRequest) !== baseline;
  const dirty =
    editorDirty ||
    requestFingerprint(request) !== requestBaseline ||
    Boolean(revisionInstructions.trim() || candidate?.source.revision);
  const busy = generating || saving;
  const canSave = Boolean(
    editor &&
    sourceRequest &&
    editorDirty &&
    !busy &&
    !conflict &&
    (sourceRequest.mode !== 'manual' || editor.body.trim()),
  );
  useWorkspaceStatus(props, {
    dirty,
    busy: busy || loading,
    label: dirty
      ? `第${identity.chapterNumber}章有未保存修改`
      : state?.text
        ? `正文已保存 · v${state.text.version}`
        : '本章尚无正式正文',
  });
  useEffect(() => {
    if (previousPanel.current === panel) return;
    previousPanel.current = panel;
    panelTabs.current
      ?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
      ?.focus();
  }, [panel]);

  useEffect(() => {
    const current = { active: true };
    lifetime.current = current;
    const controller = new AbortController();
    api(url, ChapterTextStateSchema, { signal: controller.signal })
      .then((result) => {
        if (!current.active) return;
        const source = {
          mode: result.text ? ('existing' as const) : ('manual' as const),
        };
        const draft = result.text?.content ?? {
          title: result.chapter.title,
          body: '',
        };
        const form = result.text
          ? requestFromSource(result.text.sourceSnapshot)
          : initialRequest(result.identity);
        setState(result);
        setLatestStatus(result.status);
        setEditor(draft);
        setEditorSource(result.text?.sourceSnapshot ?? null);
        setSourceRequest(source);
        setBaseline(fingerprint(draft, source));
        setRequest(form);
        setRequestBaseline(requestFingerprint(form));
        setCandidate(null);
        setPanel('editor');
        setRevisionInstructions('');
        setReadError('');
        setGenerateError('');
        setSaveError('');
        setConflict(false);
      })
      .catch((error: unknown) => {
        if (current.active) setReadError(errorMessage(error));
      })
      .finally(() => {
        if (current.active) setLoading(false);
      });
    return () => {
      current.active = false;
      controller.abort();
    };
  }, [url, reloadKey]);
  const reload = async () => {
    if (!busy && (await confirmDiscard(dirty))) {
      setLoading(true);
      setReloadKey((value) => value + 1);
    }
  };
  const generate = async (revision = false) => {
    if (
      generationLock.current ||
      saveLock.current ||
      !latestStatus?.canGenerate
    )
      return;
    if (revision && !state?.text) return;
    const parsed = revision
      ? ChapterRevisionRequestSchema.safeParse({
          mode: 'revision',
          baseVersion: state?.text?.version,
          instructions: revisionInstructions,
        })
      : ChapterGenerationRequestSchema.safeParse(request);
    if (!parsed.success) {
      setGenerateError(
        parsed.error.issues.map((issue) => issue.message).join('；'),
      );
      return;
    }
    const current = lifetime.current;
    const snapshot = structuredClone(parsed.data);
    generationLock.current = true;
    setGenerating(true);
    setGenerateError('');
    try {
      const result = await api(`${url}/generate`, ChapterCandidateSchema, {
        method: 'POST',
        body: JSON.stringify(snapshot),
      });
      if (!current.active) return;
      if (chapterKey(result.identity) !== key)
        throw new ApiError('INTERNAL_ERROR', '候选章节身份与当前选择不一致');
      setCandidate(result);
      setLatestStatus(result.status);
      setPanel((current) => (current === 'creation' ? 'candidate' : current));
    } catch (error) {
      if (current.active) setGenerateError(errorMessage(error));
    } finally {
      if (current.active) {
        generationLock.current = false;
        setGenerating(false);
      }
    }
  };
  const adopt = async () => {
    if (!candidate || busy || chapterKey(candidate.identity) !== key) return;
    const form = requestFromSource(candidate.source);
    if (
      !(await confirmDiscard(
        editorDirty ||
          (!candidate.source.revision &&
            requestFingerprint(request) !== requestFingerprint(form)),
      ))
    )
      return;
    setEditor(structuredClone(candidate.content));
    setEditorSession((value) => value + 1);
    setEditorSource(structuredClone(candidate.source));
    setSourceRequest({
      mode: 'generation',
      generationRunId: candidate.generationRunId,
    });
    if (!candidate.source.revision) setRequest(form);
    setSaveError('');
    setPanel('editor');
  };
  const save = async () => {
    if (
      saveLock.current ||
      generationLock.current ||
      !canSave ||
      !editor ||
      !sourceRequest
    )
      return;
    const parsed = ChapterContentSchema.safeParse(editor);
    if (!parsed.success) {
      setSaveError(
        parsed.error.issues
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('；'),
      );
      return;
    }
    const current = lifetime.current;
    saveLock.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const result = await api(url, ChapterTextStateSchema, {
        method: 'PUT',
        body: JSON.stringify({
          content: parsed.data,
          expectedVersion: state?.text?.version ?? null,
          source: sourceRequest,
        }),
      });
      if (!current.active) return;
      if (!result.text || chapterKey(result.identity) !== key)
        throw new ApiError('INTERNAL_ERROR', '保存响应缺少匹配的正式正文');
      const source = { mode: 'existing' as const };
      setState(result);
      setLatestStatus(result.status);
      setEditor(result.text.content);
      setEditorSource(result.text.sourceSnapshot);
      setSourceRequest(source);
      setBaseline(fingerprint(result.text.content, source));
      setRequestBaseline(
        requestFingerprint(requestFromSource(result.text.sourceSnapshot)),
      );
      setConflict(false);
      if (candidate?.source.revision) {
        setCandidate(null);
        setPanel((current) => (current === 'candidate' ? 'editor' : current));
      }
      if (
        result.text.sourceSnapshot.revision &&
        sourceRequest.mode === 'generation'
      ) {
        setRevisionInstructions('');
      }
      onSaved();
      toast.success(
        `第${identity.chapterNumber}章正文已保存 · v${result.text.version}`,
      );
    } catch (error) {
      if (current.active) {
        setSaveError(errorMessage(error));
        setConflict(
          error instanceof ApiError &&
            ['VERSION_CONFLICT', 'OUTLINE_VERSION_CHANGED'].includes(
              error.code,
            ),
        );
      }
    } finally {
      if (current.active) {
        saveLock.current = false;
        setSaving(false);
      }
    }
  };
  if (loading)
    return <WorkspaceLoading description="正在读取章节正文及来源…" />;
  if (readError || !state || !latestStatus)
    return (
      <InlineAlert
        type="error"
        title="正文读取失败"
        description={readError || '读取结果为空'}
        action={<Button onClick={() => void reload()}>重试读取</Button>}
      />
    );
  const status = editorSource
    ? deriveChapterStatus(identity, editorSource, latestStatus)
    : latestStatus;
  const candidateStatus = candidate
    ? deriveChapterStatus(identity, candidate.source, latestStatus)
    : null;
  const continueDraft = (before: string, after: string, signal: AbortSignal) =>
    api(`${url}/continue`, ChapterContinuationSchema, {
      method: 'POST',
      signal,
      body: JSON.stringify({
        title: editor?.title ?? state.chapter.title,
        before,
        after,
        additionalRequirements: request.additionalRequirements,
        writingConstraints: request.writingConstraints,
        background:
          request.continuity.mode === 'manual'
            ? request.continuity.text
            : undefined,
      }),
    });
  const characterCount = editor?.body.length ?? 0;
  const saveStatus = editorDirty
    ? '有未保存修改'
    : state.text
      ? `已保存 · v${state.text.version}`
      : '待保存';
  return (
    <div className="chapter-writing-workspace">
      <header className="chapter-writing-heading">
        <p className="text-xs font-medium text-muted">
          大纲 v{identity.outlineVersion} · 第{identity.chapterNumber}章
        </p>
        <h2 className="mt-1 wrap-break-word font-editorial text-2xl font-semibold">
          {state.text?.content.title ?? state.chapter.title}
        </h2>
      </header>
      <Tabs<ChapterPanel>
        value={panel}
        onValueChange={(value) => {
          if (value) setPanel(value);
        }}
      >
        <TabsList
          ref={panelTabs}
          aria-label="章节工作区"
          className="chapter-writing-tabs"
        >
          <TabsTab value="editor">正文编辑</TabsTab>
          <TabsTab value="creation">创作要求</TabsTab>
          {candidate && <TabsTab value="candidate">候选稿</TabsTab>}
          <TabsTab value="reference">章节资料</TabsTab>
        </TabsList>
        {generating && (
          <p role="status" className="mb-4 text-sm text-muted">
            正在生成候选稿…
          </p>
        )}
        <TabsPanel value="editor" keepMounted>
          {status.isOutdated && (
            <div className="mb-4">
              <InlineAlert
                type="warning"
                title="本章写作来源有更新"
                action={
                  <Button
                    data-size="small"
                    onClick={() => setPanel('reference')}
                  >
                    查看来源
                  </Button>
                }
              />
            </div>
          )}
          {editor && (
            <form
              className="chapter-editor"
              data-expanded={
                panel === 'editor' && editorExpanded ? 'true' : undefined
              }
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
              onKeyDown={(event) => {
                if (
                  (event.metaKey || event.ctrlKey) &&
                  !event.altKey &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing &&
                  event.key.toLowerCase() === 's'
                ) {
                  event.preventDefault();
                  if (!event.repeat) void save();
                }
              }}
            >
              <div className="chapter-editor-fields">
                <label className="block space-y-2">
                  <span className="text-sm font-medium text-muted">
                    章节标题
                  </span>
                  <Input
                    className="chapter-editor-title"
                    value={editor.title}
                    maxLength={100}
                    readOnly={saving}
                    onValueChange={(title) =>
                      setEditor((current) => current && { ...current, title })
                    }
                  />
                </label>
                <ChapterBodyEditor
                  key={editorSession}
                  body={editor.body}
                  readOnly={saving}
                  expanded={editorExpanded}
                  onExpandedChange={setEditorExpanded}
                  onChange={(body) =>
                    setEditor((current) => current && { ...current, body })
                  }
                  onContinue={
                    status.canGenerate && !generating && !conflict
                      ? continueDraft
                      : undefined
                  }
                />
                {!state.text && !editor.body && status.canGenerate && (
                  <div>
                    <Button
                      data-variant="text"
                      data-size="small"
                      onClick={() =>
                        setPanel(candidate ? 'candidate' : 'creation')
                      }
                    >
                      {candidate ? '查看整章候选稿' : '生成整章候选稿'}
                    </Button>
                  </div>
                )}
                {saveError && (
                  <InlineAlert
                    type="error"
                    title={
                      conflict
                        ? '版本冲突 · 正文与来源已保留'
                        : '保存失败 · 编辑内容已保留'
                    }
                    description={saveError}
                  />
                )}
                {conflict && (
                  <Button disabled={busy} onClick={() => void reload()}>
                    重新加载最新正文（将放弃未保存修改）
                  </Button>
                )}
              </div>
              <div className="chapter-save-bar">
                <div className="min-w-0 text-xs text-muted">
                  <p
                    role="status"
                    data-dirty={editorDirty}
                    className="chapter-save-status"
                  >
                    {saving ? '正在保存…' : saveStatus}
                  </p>
                  <p>
                    {characterCount.toLocaleString('zh-CN')} /{' '}
                    {CHAPTER_BODY_LIMIT.toLocaleString('zh-CN')} 字符
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <kbd
                    className="chapter-save-shortcut text-xs text-muted"
                    aria-hidden="true"
                  >
                    ⌘ / Ctrl + S
                  </kbd>
                  <Button
                    type="submit"
                    data-variant="primary"
                    aria-keyshortcuts="Meta+S Control+S"
                    busy={saving}
                    disabled={!canSave}
                  >
                    保存正文
                  </Button>
                </div>
              </div>
            </form>
          )}
        </TabsPanel>
        <TabsPanel value="creation" keepMounted>
          <Card title="创作要求">
            <div className="space-y-5">
              <IntegerInput
                label="目标字符数（500～3000，期望值而非精确要求）"
                className="w-full"
                min={500}
                max={3000}
                value={request.targetCharacters}
                disabled={saving || !status.canGenerate}
                onValueChange={(value) =>
                  setRequest({ ...request, targetCharacters: value ?? 0 })
                }
              />
              <ChapterRequirementsInput
                references={state.requirementReferences}
                disabled={saving || !status.canGenerate}
                value={request.additionalRequirements}
                onChange={(additionalRequirements) =>
                  setRequest((current) => ({
                    ...current,
                    additionalRequirements,
                  }))
                }
              />
              <ChapterWritingConstraintsFields
                value={request.writingConstraints}
                facts={props.facts}
                disabled={busy || !status.canGenerate}
                onChange={(field, text) =>
                  setRequest((current) => {
                    const writingConstraints = {
                      ...current.writingConstraints,
                      [field]: text || undefined,
                    };
                    return {
                      ...current,
                      writingConstraints: Object.values(
                        writingConstraints,
                      ).some(Boolean)
                        ? writingConstraints
                        : undefined,
                    };
                  })
                }
              />
              <div className="space-y-2">
                <span>前文衔接方式</span>
                <ChoiceSelect<ChapterGenerationRequest['continuity']['mode']>
                  label="前文衔接方式"
                  className="w-full"
                  value={request.continuity.mode}
                  disabled={saving || !status.canGenerate}
                  items={[
                    ...(identity.chapterNumber === 1
                      ? [{ label: '第一章，无前文', value: 'none' as const }]
                      : [
                          {
                            label: '同版本上一章的完整正式正文',
                            value: 'previous_saved' as const,
                          },
                        ]),
                    { label: '用户提供的前文 / 背景', value: 'manual' },
                  ]}
                  onValueChange={(mode) =>
                    setRequest({
                      ...request,
                      continuity:
                        mode === 'manual' ? { mode, text: '' } : { mode },
                    })
                  }
                />
              </div>
              {request.continuity.mode === 'manual' && (
                <label className="block space-y-2">
                  <span>手工背景（10～4000字符，不冒充已保存正文）</span>
                  <CountedTextarea
                    rows={5}
                    maxLength={4000}
                    value={request.continuity.text}
                    disabled={saving || !status.canGenerate}
                    onValueChange={(text) =>
                      setRequest({
                        ...request,
                        continuity: {
                          mode: 'manual',
                          text,
                        },
                      })
                    }
                  />
                </label>
              )}
              {request.continuity.mode === 'previous_saved' && (
                <p className="text-sm text-muted">
                  读取同一大纲版本的上一章完整正文。若上一章尚未保存，请先保存它，或切换为手工背景。
                </p>
              )}
              {!status.canGenerate && (
                <InlineAlert
                  type="info"
                  title="旧来源正文可以编辑保存，不能重新生成"
                  description="如需基于当前大纲创作，请在章节列表选择当前版本的新章节。"
                />
              )}
              {generateError && (
                <InlineAlert
                  type="error"
                  title="正文生成失败"
                  description={generateError}
                />
              )}
              <Button
                data-variant="primary"
                data-block="true"
                busy={generating}
                disabled={saving || !status.canGenerate}
                onClick={() => void generate()}
              >
                生成本章正文候选
              </Button>
              {state.text && status.canGenerate && (
                <div className="space-y-2 border-t border-line pt-4">
                  {state.text.sourceSnapshot.generationInput
                    .writingConstraints && (
                    <p className="text-xs text-muted">
                      改稿沿用已保存原稿的写作约束。
                    </p>
                  )}
                  <label className="block space-y-2">
                    <span>
                      改稿要求（基于已保存正文 v{state.text.version}）
                    </span>
                    <CountedTextarea
                      rows={3}
                      maxLength={1000}
                      disabled={busy}
                      value={revisionInstructions}
                      onValueChange={(text) => setRevisionInstructions(text)}
                    />
                  </label>
                  <Button
                    data-block="true"
                    disabled={busy || !revisionInstructions.trim()}
                    onClick={() => void generate(true)}
                  >
                    生成单章改稿候选
                  </Button>
                </div>
              )}
            </div>
          </Card>
        </TabsPanel>
        <TabsPanel value="candidate">
          {candidate && (
            <Card title={candidate.source.revision ? '改稿对照' : '候选稿预览'}>
              <div className="space-y-4">
                <Badge color={candidate.provider === 'mock' ? 'gold' : 'blue'}>
                  {candidate.provider === 'mock'
                    ? 'Mock 模拟叙事 · 非真实 AI'
                    : `真实模型 · ${candidate.provider} / ${candidate.model}`}
                </Badge>
                {generateError && (
                  <InlineAlert
                    type="warning"
                    title="以下候选属于上一次成功生成，本次失败未替换它"
                  />
                )}
                {candidateStatus?.isOutdated && (
                  <InlineAlert
                    type="warning"
                    title="本候选的来源已有更新，采用保存仍保持原身份与快照"
                  />
                )}
                <p className="text-sm text-muted">
                  {candidate.source.revision
                    ? `基于正文 v${candidate.source.revision.baseVersion}`
                    : `目标 ${candidate.source.generationInput.targetCharacters} 字符`}{' '}
                  · 实际 {candidate.content.body.length} 字符 · 大纲 v
                  {candidate.source.sourceOutlineVersion} 第
                  {candidate.source.chapterNumber}章
                </p>
                {candidate.source.generationInput.writingConstraints && (
                  <details className="rounded-lg border border-line p-3 text-sm">
                    <summary className="cursor-pointer">
                      查看候选稿所用写作约束
                    </summary>
                    <div className="mt-2">
                      <ChapterWritingConstraintsSummary
                        value={
                          candidate.source.generationInput.writingConstraints
                        }
                      />
                    </div>
                  </details>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    data-variant="primary"
                    disabled={busy}
                    onClick={() => void adopt()}
                  >
                    采用候选稿到编辑区
                  </Button>
                  {candidate.source.revision && (
                    <Button
                      disabled={busy}
                      onClick={() => {
                        setCandidate(null);
                        setPanel('creation');
                      }}
                    >
                      {sourceRequest?.mode === 'generation' &&
                      sourceRequest.generationRunId ===
                        candidate.generationRunId
                        ? '关闭改稿对照'
                        : '放弃改稿候选'}
                    </Button>
                  )}
                </div>
                <div
                  className={
                    candidate.source.revision
                      ? 'chapter-draft-comparison'
                      : undefined
                  }
                >
                  {candidate.source.revision && state.text && (
                    <section className="chapter-draft-excerpt">
                      <h3 className="font-semibold">
                        原稿 v{candidate.source.revision.baseVersion} ·{' '}
                        {state.text.content.title}
                      </h3>
                      <p className="studio-prose whitespace-pre-wrap">
                        {state.text.content.body}
                      </p>
                    </section>
                  )}
                  <section className="chapter-draft-excerpt">
                    <h3 className="text-lg font-semibold">
                      {candidate.source.revision ? '改稿候选 · ' : ''}
                      {candidate.content.title}
                    </h3>
                    <p className="studio-prose whitespace-pre-wrap">
                      {candidate.content.body}
                    </p>
                  </section>
                </div>
              </div>
            </Card>
          )}
        </TabsPanel>
        <TabsPanel value="reference" keepMounted>
          <div className="space-y-4">
            <Card title="本章大纲">
              <div className="space-y-2 whitespace-pre-wrap break-words">
                <p>{state.chapter.summary}</p>
                <p>核心冲突：{state.chapter.conflict}</p>
                {state.chapter.requiredEvents && (
                  <p>本章必写事件：{state.chapter.requiredEvents}</p>
                )}
                {state.chapter.continuityFacts && (
                  <p>章首需要延续的事实：{state.chapter.continuityFacts}</p>
                )}
                <p>章节结尾：{state.chapter.endingHook}</p>
              </div>
            </Card>
            <Card
              title="写作来源"
              extra={
                <Button
                  data-size="small"
                  disabled={busy}
                  onClick={() => void reload()}
                >
                  重读正文
                </Button>
              }
            >
              <ChapterSourcePanel status={status} source={editorSource} />
            </Card>
          </div>
        </TabsPanel>
      </Tabs>
    </div>
  );
}
