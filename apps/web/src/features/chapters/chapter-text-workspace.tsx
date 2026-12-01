'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Input,
  InputNumber,
  Select,
  Spin,
  Tag,
} from 'antd';
import {
  ChapterCandidateSchema,
  ChapterContentSchema,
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
  useDiscardConfirmation,
  useWorkspaceStatus,
  type WorkspaceProps,
} from '../workspace-status';
import { ChapterSourcePanel } from './chapter-source-panel';
import { ChapterRequirementsInput } from './chapter-requirements-input';
import {
  ChapterWritingConstraintsFields,
  ChapterWritingConstraintsSummary,
} from './chapter-writing-constraints';
const requestFromSource = (
  source: ChapterSource,
): ChapterGenerationRequest => ({
  ...source.generationInput,
  continuity:
    source.continuity.mode === 'manual'
      ? { mode: 'manual', text: source.continuity.text }
      : { mode: source.continuity.mode },
});
const initialRequest = (
  identity: ChapterIdentity,
): ChapterGenerationRequest => ({
  targetCharacters: 1500,
  additionalRequirements: '',
  continuity: {
    mode: identity.chapterNumber === 1 ? 'none' : 'previous_saved',
  },
});
const fingerprint = (
  editor: ChapterContent | null,
  source: SaveChapterText['source'] | null,
) => JSON.stringify({ editor, source });
const requestFingerprint = (request: ChapterGenerationRequest) => {
  const parsed = ChapterGenerationRequestSchema.safeParse(request);
  return JSON.stringify(parsed.success ? parsed.data : request);
};
export function ChapterTextWorkspace(
  props: WorkspaceProps & { identity: ChapterIdentity; facts: StoryFact[] },
) {
  const { identity, onSaved } = props;
  const { message } = App.useApp();
  const confirmDiscard = useDiscardConfirmation();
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
    const current = { active: true };
    lifetime.current = current;
    const controller = new AbortController();
    api(url, ChapterTextStateSchema, { signal: controller.signal })
      .then((result) => {
        if (!current.active) return;
        const source = result.text ? { mode: 'existing' as const } : null;
        const form = result.text
          ? requestFromSource(result.text.sourceSnapshot)
          : initialRequest(result.identity);
        setState(result);
        setLatestStatus(result.status);
        setEditor(result.text?.content ?? null);
        setEditorSource(result.text?.sourceSnapshot ?? null);
        setSourceRequest(source);
        setBaseline(fingerprint(result.text?.content ?? null, source));
        setRequest(form);
        setRequestBaseline(requestFingerprint(form));
        setCandidate(null);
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
    if (generationLock.current || saving || !latestStatus?.canGenerate) return;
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
    setEditorSource(structuredClone(candidate.source));
    setSourceRequest({
      mode: 'generation',
      generationRunId: candidate.generationRunId,
    });
    if (!candidate.source.revision) setRequest(form);
    setSaveError('');
  };
  const save = async () => {
    if (saveLock.current || generating || !editor || !sourceRequest) return;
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
      if (candidate?.source.revision) setCandidate(null);
      if (
        result.text.sourceSnapshot.revision &&
        sourceRequest.mode === 'generation'
      ) {
        setRevisionInstructions('');
      }
      onSaved();
      message.success(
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
    return (
      <div className="p-12 text-center">
        <Spin description="正在读取章节正文及来源…" />
      </div>
    );
  if (readError || !state || !latestStatus)
    return (
      <Alert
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
  const actualLength = editor?.body.replace(/\r\n/g, '\n').trim().length ?? 0;
  return (
    <div className="space-y-6">
      <div className="studio-panel-heading flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted">
            大纲 v{identity.outlineVersion} · 第{identity.chapterNumber}章
          </p>
          <h2 className="mt-1 break-words font-editorial text-2xl font-semibold">
            {state.text?.content.title ?? state.chapter.title}
          </h2>
        </div>
        <Button disabled={busy} onClick={() => void reload()}>
          重读正文
        </Button>
      </div>
      <ChapterSourcePanel status={status} source={editorSource} />
      <details className="rounded-xl border border-line bg-surface p-4">
        <summary>本章大纲 · {state.chapter.title}</summary>
        <div className="mt-3 space-y-2 whitespace-pre-wrap">
          <p>{state.chapter.summary}</p>
          <p>核心冲突：{state.chapter.conflict}</p>
          <p>结尾悬念：{state.chapter.endingHook}</p>
        </div>
      </details>
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(15.5rem,0.72fr)_minmax(0,1.28fr)]">
        <Card title="创作要求">
          <div className="space-y-5">
            <label className="block space-y-2">
              <span>目标字符数（500～3000，期望值而非精确要求）</span>
              <InputNumber
                className="!w-full"
                min={500}
                max={3000}
                precision={0}
                value={request.targetCharacters}
                disabled={saving || !status.canGenerate}
                onChange={(value) =>
                  setRequest({ ...request, targetCharacters: value ?? 0 })
                }
              />
            </label>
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
                    writingConstraints: Object.values(writingConstraints).some(
                      Boolean,
                    )
                      ? writingConstraints
                      : undefined,
                  };
                })
              }
            />
            <label className="block space-y-2">
              <span>前文衔接方式</span>
              <Select
                className="w-full"
                value={request.continuity.mode}
                disabled={saving || !status.canGenerate}
                options={[
                  ...(identity.chapterNumber === 1
                    ? [{ label: '第一章，无前文', value: 'none' }]
                    : [
                        {
                          label: '同版本上一章正式正文的末尾节选',
                          value: 'previous_saved',
                        },
                      ]),
                  { label: '用户提供的前文 / 背景', value: 'manual' },
                ]}
                onChange={(mode) =>
                  setRequest({
                    ...request,
                    continuity:
                      mode === 'manual' ? { mode, text: '' } : { mode },
                  })
                }
              />
            </label>
            {request.continuity.mode === 'manual' && (
              <label className="block space-y-2">
                <span>手工背景（10～4000字符，不冒充已保存正文）</span>
                <Input.TextArea
                  rows={5}
                  maxLength={4000}
                  showCount
                  value={request.continuity.text}
                  disabled={saving || !status.canGenerate}
                  onChange={(event) =>
                    setRequest({
                      ...request,
                      continuity: {
                        mode: 'manual',
                        text: event.target.value,
                      },
                    })
                  }
                />
              </label>
            )}
            {request.continuity.mode === 'previous_saved' && (
              <p className="text-sm text-muted">
                只读取同一大纲版本上一章的末尾最多4000字符，不是全书记忆。若上一章尚未保存，请先保存它，或切换手工背景。
              </p>
            )}
            {!status.canGenerate && (
              <Alert
                type="info"
                title="旧来源正文可以编辑保存，不能重新生成"
                description="如需基于当前大纲创作，请在章节列表选择当前版本的新章节。"
              />
            )}
            {generateError && (
              <Alert
                type="error"
                title="正文生成失败"
                description={generateError}
              />
            )}
            <Button
              type="primary"
              block
              loading={generating}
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
                  <span>改稿要求（基于已保存正文 v{state.text.version}）</span>
                  <Input.TextArea
                    rows={3}
                    maxLength={1000}
                    showCount
                    disabled={busy}
                    value={revisionInstructions}
                    onChange={(event) =>
                      setRevisionInstructions(event.target.value)
                    }
                  />
                </label>
                <Button
                  block
                  disabled={busy || !revisionInstructions.trim()}
                  onClick={() => void generate(true)}
                >
                  生成单章改稿候选
                </Button>
              </div>
            )}
            {generating && (
              <p role="status" className="text-sm text-muted">
                正在展开场景、动作与对白，请稍候。不会自动续写或重复请求。
              </p>
            )}
          </div>
        </Card>
        <Card title="候选稿" className="min-w-0 xl:col-span-2 xl:row-start-2">
          {!candidate ? (
            <p className="text-muted">
              生成结果只进入候选区，采用后才能编辑和保存。
            </p>
          ) : (
            <div className="space-y-4">
              <Tag color={candidate.provider === 'mock' ? 'gold' : 'blue'}>
                {candidate.provider === 'mock'
                  ? 'Mock 模拟叙事 · 非真实 AI'
                  : `真实模型 · ${candidate.provider} / ${candidate.model}`}
              </Tag>
              {generateError && (
                <Alert
                  type="warning"
                  title="以下候选属于上一次成功生成，本次失败未替换它"
                />
              )}
              {candidateStatus?.isOutdated && (
                <Alert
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
              <div
                className={
                  candidate.source.revision
                    ? 'grid gap-5 md:grid-cols-2'
                    : undefined
                }
              >
                {candidate.source.revision && state.text && (
                  <section className="min-w-0 rounded-md border border-line p-3">
                    <h3 className="font-semibold">
                      原稿 v{candidate.source.revision.baseVersion} ·{' '}
                      {state.text.content.title}
                    </h3>
                    <p className="studio-prose whitespace-pre-wrap">
                      {state.text.content.body}
                    </p>
                  </section>
                )}
                <section className="min-w-0">
                  <h3 className="text-lg font-semibold">
                    {candidate.source.revision ? '改稿候选 · ' : ''}
                    {candidate.content.title}
                  </h3>
                  <p className="studio-prose whitespace-pre-wrap">
                    {candidate.content.body}
                  </p>
                </section>
              </div>
              <Button block disabled={busy} onClick={() => void adopt()}>
                采用候选稿到编辑区
              </Button>
              {candidate.source.revision && (
                <Button
                  block
                  disabled={busy}
                  onClick={() => setCandidate(null)}
                >
                  {sourceRequest?.mode === 'generation' &&
                  sourceRequest.generationRunId === candidate.generationRunId
                    ? '关闭改稿对照'
                    : '放弃改稿候选'}
                </Button>
              )}
            </div>
          )}
        </Card>
        <Card
          title="正文编辑"
          className="min-w-0 xl:col-start-2 xl:row-start-1"
          extra={state.text ? <Tag>正文 v{state.text.version}</Tag> : null}
        >
          {!editor ? (
            <p className="text-muted">
              当前完整章节身份尚无正式正文。生成并采用后开始编辑，不会填充旧版本同号正文。
            </p>
          ) : (
            <div className="space-y-5">
              <label className="block space-y-2">
                <span>章节标题</span>
                <Input
                  value={editor.title}
                  maxLength={100}
                  disabled={saving}
                  onChange={(event) =>
                    setEditor({ ...editor, title: event.target.value })
                  }
                />
              </label>
              <label className="block space-y-2">
                <span>小说正文（保留段落换行，最多12000字符）</span>
                <Input.TextArea
                  className="studio-prose"
                  rows={24}
                  maxLength={12000}
                  value={editor.body}
                  disabled={saving}
                  onChange={(event) =>
                    setEditor({ ...editor, body: event.target.value })
                  }
                />
              </label>
              <p className="text-sm text-muted">
                实际 {actualLength} 字符 · 来源目标{' '}
                {editorSource?.generationInput.targetCharacters}{' '}
                字符。人工短稿也可保存，长度按 UTF-16 计数。
              </p>
              {saveError && (
                <Alert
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
              <Button
                type="primary"
                block
                loading={saving}
                disabled={generating || conflict}
                onClick={() => void save()}
              >
                保存本章正式正文
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
