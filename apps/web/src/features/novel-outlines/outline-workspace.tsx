'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Empty,
  Input,
  InputNumber,
  Spin,
  Tag,
} from 'antd';
import {
  OutlineCandidateSchema,
  OutlineGenerationInputSchema,
  OutlineStateSchema,
  NovelOutlineSchema,
  type NovelOutline,
  type OutlineCandidate,
  type OutlineGenerationInput,
  type OutlineSource,
  type OutlineState,
  type SaveOutline,
} from '@storyforge/ai/outline-schemas';
import { api, ApiError, errorMessage } from '../../components/api';
import {
  useDiscardConfirmation,
  useWorkspaceStatus,
  type WorkspaceProps,
} from '../workspace-status';
import { OutlineEditor } from './outline-editor';
const emptyInput: OutlineGenerationInput = {
  chapterCount: 6,
  additionalRequirements: '',
};
const emptyState: OutlineState = {
  outline: null,
  currentProposalId: null,
  currentProposalVersion: null,
  isOutdated: false,
};
const fingerprint = (
  content: NovelOutline | null,
  source: SaveOutline['source'] | null,
) => JSON.stringify({ content, source });
export function OutlineWorkspace(
  props: WorkspaceProps & { onOpenProposal: () => void },
) {
  const { projectId, onSaved, onOpenProposal } = props;
  const { message } = App.useApp();
  const confirmDiscard = useDiscardConfirmation();
  const [state, setState] = useState<OutlineState>(emptyState);
  const [input, setInput] = useState<OutlineGenerationInput>(emptyInput);
  const [inputBaseline, setInputBaseline] = useState(
    JSON.stringify(emptyInput),
  );
  const [candidate, setCandidate] = useState<OutlineCandidate | null>(null);
  const [editor, setEditor] = useState<NovelOutline | null>(null);
  const [sourceRequest, setSourceRequest] = useState<
    SaveOutline['source'] | null
  >(null);
  const [editorSource, setEditorSource] = useState<OutlineSource | null>(null);
  const [baseline, setBaseline] = useState(fingerprint(null, null));
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState('');
  const [generateError, setGenerateError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const active = useRef(false);
  const generationLock = useRef(false);
  const saveLock = useRef(false);
  const editorDirty = fingerprint(editor, sourceRequest) !== baseline;
  const dirty = editorDirty || JSON.stringify(input) !== inputBaseline;
  const busy = generating || saving;
  useWorkspaceStatus(props, {
    dirty,
    busy: busy || loading,
    label: dirty
      ? '大纲有未保存修改'
      : state.outline
        ? `大纲已保存 · v${state.outline.version}`
        : '尚无正式大纲',
  });
  useEffect(() => {
    active.current = true;
    let cancelled = false;
    const controller = new AbortController();
    api(`/api/projects/${projectId}/outline`, OutlineStateSchema, {
      signal: controller.signal,
    })
      .then((result) => {
        if (cancelled) return;
        const content = result.outline?.content ?? null;
        const source = result.outline ? { mode: 'existing' as const } : null;
        const parameters = result.outline?.generationInput ?? emptyInput;
        setState(result);
        setEditor(content);
        setSourceRequest(source);
        setEditorSource(result.outline);
        setInput(parameters);
        setInputBaseline(JSON.stringify(parameters));
        setBaseline(fingerprint(content, source));
        setCandidate(null);
        setReadError('');
        setGenerateError('');
        setSaveError('');
        setConflict(false);
      })
      .catch((error: unknown) => {
        if (!cancelled) setReadError(errorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      active.current = false;
      controller.abort();
    };
  }, [projectId, reloadKey]);
  const reload = async () => {
    if (!busy && (await confirmDiscard(dirty))) {
      setLoading(true);
      setReloadKey((key) => key + 1);
    }
  };
  const generate = async () => {
    if (
      generationLock.current ||
      saving ||
      state.currentProposalVersion === null
    )
      return;
    const parameters = OutlineGenerationInputSchema.safeParse(input);
    if (!parameters.success) {
      setGenerateError(
        parameters.error.issues.map((issue) => issue.message).join('；'),
      );
      return;
    }
    generationLock.current = true;
    setGenerating(true);
    setGenerateError('');
    try {
      const result = await api(
        `/api/projects/${projectId}/outline/generate`,
        OutlineCandidateSchema,
        {
          method: 'POST',
          body: JSON.stringify(structuredClone(parameters.data)),
        },
      );
      if (!active.current) return;
      setCandidate(result);
      setState((previous) => ({
        ...previous,
        currentProposalVersion: result.currentProposalVersion,
        isOutdated:
          previous.outline !== null &&
          previous.outline.sourceProposalVersion !==
            result.currentProposalVersion,
      }));
    } catch (error) {
      if (active.current) setGenerateError(errorMessage(error));
    } finally {
      generationLock.current = false;
      if (active.current) setGenerating(false);
    }
  };
  const adopt = async () => {
    if (!candidate || busy) return;
    const replacesInput =
      JSON.stringify(input) !== JSON.stringify(candidate.generationInput);
    if (!(await confirmDiscard(editorDirty || replacesInput))) return;
    setEditor(structuredClone(candidate.content));
    setEditorSource(structuredClone(candidate));
    setSourceRequest({
      mode: 'generation',
      generationRunId: candidate.generationRunId,
    });
    setInput(structuredClone(candidate.generationInput));
    setSaveError('');
  };
  const save = async () => {
    if (saveLock.current || !editor || !sourceRequest || generating) return;
    const content = NovelOutlineSchema.safeParse(editor);
    if (!content.success) {
      setSaveError(
        content.error.issues
          .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
          .join('；'),
      );
      return;
    }
    saveLock.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const result = await api(
        `/api/projects/${projectId}/outline`,
        OutlineStateSchema,
        {
          method: 'PUT',
          body: JSON.stringify({
            content: content.data,
            source: sourceRequest,
            expectedVersion: state.outline?.version ?? null,
          }),
        },
      );
      if (!active.current || !result.outline) return;
      const source = { mode: 'existing' as const };
      setState(result);
      setEditor(result.outline.content);
      setEditorSource(result.outline);
      setSourceRequest(source);
      setBaseline(fingerprint(result.outline.content, source));
      setInputBaseline(JSON.stringify(result.outline.generationInput));
      setConflict(false);
      onSaved();
      message.success(`大纲已保存 · v${result.outline.version}`);
    } catch (error) {
      if (active.current) {
        setSaveError(errorMessage(error));
        setConflict(
          error instanceof ApiError && error.code === 'VERSION_CONFLICT',
        );
      }
    } finally {
      saveLock.current = false;
      if (active.current) setSaving(false);
    }
  };
  if (loading)
    return (
      <div className="p-12 text-center">
        <Spin description="正在读取大纲及来源版本…" />
      </div>
    );
  if (readError)
    return (
      <Alert
        type="error"
        title="读取大纲失败"
        description={readError}
        action={<Button onClick={() => void reload()}>重新加载</Button>}
      />
    );
  const sourceOutdated =
    editorSource !== null &&
    (editorSource.sourceProposalId !== state.currentProposalId ||
      editorSource.sourceProposalVersion !== state.currentProposalVersion);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          当前正式提案：
          <Tag>
            {state.currentProposalVersion === null
              ? '尚未保存'
              : `v${state.currentProposalVersion}`}
          </Tag>
          {state.outline && (
            <Tag>
              正式大纲 v{state.outline.version} · 来源提案 v
              {state.outline.sourceProposalVersion}
            </Tag>
          )}
        </div>
        <Button disabled={busy} onClick={() => void reload()}>
          重新加载大纲与来源状态
        </Button>
      </div>
      {state.currentProposalVersion === null && (
        <Alert
          type="info"
          title="请先保存正式故事提案"
          description="大纲只使用服务端已保存的提案，未保存的提案编辑不会参与生成。"
          action={<Button onClick={onOpenProposal}>前往故事提案</Button>}
        />
      )}
      {state.isOutdated && (
        <Alert
          type="warning"
          title="正式大纲的来源提案已更新"
          description={`大纲基于提案 v${state.outline?.sourceProposalVersion}，当前正式提案为 ${state.currentProposalVersion === null ? '不存在' : `v${state.currentProposalVersion}`}。旧大纲已保留，不会自动重新生成或覆盖。`}
        />
      )}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <Card title="章节规划">
            <div className="space-y-5">
              <label className="block space-y-2">
                <span>章节数（3～20，保存后编辑不增删章节）</span>
                <InputNumber
                  className="!w-full"
                  min={3}
                  max={20}
                  precision={0}
                  value={input.chapterCount}
                  disabled={saving}
                  onChange={(value) =>
                    setInput({ ...input, chapterCount: value ?? 0 })
                  }
                />
              </label>
              <label className="block space-y-2">
                <span>补充要求（选填，最多1000字）</span>
                <Input.TextArea
                  rows={4}
                  maxLength={1000}
                  showCount
                  value={input.additionalRequirements}
                  disabled={saving}
                  onChange={(event) =>
                    setInput({
                      ...input,
                      additionalRequirements: event.target.value,
                    })
                  }
                />
              </label>
              <p className="text-xs text-muted">
                生成时读取正式提案并固定来源快照。生成只返回候选稿；采用后才能编辑和保存。
              </p>
              {generateError && (
                <Alert
                  type="error"
                  title="大纲生成失败"
                  description={generateError}
                />
              )}
              <Button
                type="primary"
                block
                loading={generating}
                disabled={saving || state.currentProposalVersion === null}
                onClick={() => void generate()}
              >
                {candidate ? '重新生成大纲候选稿' : '生成章节大纲候选稿'}
              </Button>
            </div>
          </Card>
          <Card title="候选大纲">
            {!candidate ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="候选稿不会自动覆盖或保存"
              />
            ) : (
              <div className="space-y-4">
                <Tag color={candidate.provider === 'mock' ? 'gold' : 'blue'}>
                  {candidate.provider === 'mock'
                    ? 'Mock 模拟内容 · 非真实 AI'
                    : `真实模型 · ${candidate.provider} / ${candidate.model}`}
                </Tag>
                <Tag>
                  来源提案 v{candidate.sourceProposalVersion} ·{' '}
                  {candidate.generationInput.chapterCount} 章
                </Tag>
                {candidate.isOutdated && (
                  <Alert
                    type="warning"
                    title="生成期间正式提案已更新，本候选仍保留原来源"
                  />
                )}
                <h2 className="text-xl font-semibold">
                  {candidate.content.title}
                </h2>
                <p className="whitespace-pre-wrap">
                  {candidate.content.synopsis}
                </p>
                {candidate.content.chapters.map((chapter) => (
                  <section
                    key={chapter.chapterNumber}
                    className="space-y-2 rounded-lg border border-line p-3"
                  >
                    <h3 className="font-semibold">
                      第 {chapter.chapterNumber} 章 · {chapter.title}
                    </h3>
                    <p className="whitespace-pre-wrap">{chapter.summary}</p>
                    <p className="whitespace-pre-wrap text-muted">
                      冲突：{chapter.conflict}
                    </p>
                    <p className="whitespace-pre-wrap text-muted">
                      章节结尾：{chapter.endingHook}
                    </p>
                  </section>
                ))}
                <Button block disabled={busy} onClick={() => void adopt()}>
                  采用候选大纲到编辑区
                </Button>
              </div>
            )}
          </Card>
        </div>
        <Card
          title="大纲编辑"
          extra={state.outline && <Tag>v{state.outline.version}</Tag>}
        >
          {!editor ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无正式大纲，生成并采用候选稿后开始编辑"
            />
          ) : (
            <div className="space-y-5">
              <Alert
                type={sourceOutdated ? 'warning' : 'info'}
                title={`编辑稿来源：提案 v${editorSource?.sourceProposalVersion} · 当前正式提案 ${state.currentProposalVersion === null ? '未保存' : `v${state.currentProposalVersion}`}`}
                description={
                  sourceOutdated
                    ? '来源已更新。允许继续保存此大纲，保存后仍保持原来源版本与快照。'
                    : sourceRequest?.mode === 'generation'
                      ? '已采用新候选来源，点击保存后才成为正式大纲。'
                      : '修改现有大纲会沿用已保存的来源快照。'
                }
              />
              <OutlineEditor
                value={editor}
                onChange={setEditor}
                disabled={saving}
              />
              {saveError && (
                <Alert
                  type="error"
                  title={
                    conflict
                      ? '版本冲突 · 编辑内容已保留'
                      : '保存失败 · 编辑内容已保留'
                  }
                  description={saveError}
                />
              )}
              {conflict && (
                <Button disabled={busy} onClick={() => void reload()}>
                  重新加载最新大纲（将放弃未保存修改）
                </Button>
              )}
              <Button
                type="primary"
                block
                loading={saving}
                disabled={generating || conflict}
                onClick={() => void save()}
              >
                保存正式大纲
                {state.outline
                  ? ` · 当前 v${state.outline.version}`
                  : ' · 首次保存'}
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
