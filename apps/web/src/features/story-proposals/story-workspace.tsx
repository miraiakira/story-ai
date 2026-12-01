'use client';
import { useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Card, Empty, Input, Spin, Tag } from 'antd';
import { z } from 'zod';
import {
  BriefSchema,
  CandidateSchema,
  SavedProposalSchema,
  StoryProposalSchema,
  type Brief,
  type Candidate,
  type SavedProposal,
  type StoryProposal,
} from '@storyforge/ai/schemas';
import { api, ApiError, errorMessage } from '../../components/api';
import { ProposalEditor } from './proposal-editor';
import { ProposalCandidates } from './proposal-candidates';
import {
  useDiscardConfirmation,
  useWorkspaceStatus,
  type WorkspaceProps,
} from '../workspace-status';
const emptyBrief: Brief = {
  storyIdea: '',
  genre: '',
  targetLength: '',
  styleRequirements: '',
};
const proposalResponse = z.object({ proposal: SavedProposalSchema.nullable() });
const fingerprint = (content: StoryProposal | null, brief: Brief) =>
  JSON.stringify({ content, brief });
export function StoryWorkspace(props: WorkspaceProps) {
  const { projectId, onSaved } = props;
  const { message } = App.useApp();
  const askDiscard = useDiscardConfirmation();
  const [brief, setBrief] = useState<Brief>(emptyBrief);
  const [editor, setEditor] = useState<StoryProposal | null>(null);
  const [editorBrief, setEditorBrief] = useState<Brief>(emptyBrief);
  const [saved, setSaved] = useState<SavedProposal | null>(null);
  const [baseline, setBaseline] = useState(fingerprint(null, emptyBrief));
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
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
  const savingLock = useRef(false);
  const editorDirty = fingerprint(editor, editorBrief) !== baseline;
  const dirty =
    editorDirty || JSON.stringify(brief) !== JSON.stringify(editorBrief);
  const busy = generating || saving;
  useWorkspaceStatus(props, {
    dirty,
    busy: busy || loading,
    label: dirty
      ? '提案有未保存修改'
      : saved
        ? `提案已保存 · v${saved.version}`
        : '尚无正式提案',
  });
  const confirmDiscard = () => askDiscard(dirty);
  useEffect(() => {
    active.current = true;
    let cancelled = false;
    const controller = new AbortController();
    api(`/api/projects/${projectId}/proposal`, proposalResponse, {
      signal: controller.signal,
    })
      .then(({ proposal }) => {
        if (cancelled) return;
        const b = proposal?.brief ?? emptyBrief;
        const content = proposal?.content ?? null;
        setSaved(proposal);
        setBrief(b);
        setEditorBrief(b);
        setEditor(content);
        setBaseline(fingerprint(content, b));
        setCandidate(null);
        setSelectedIndex(null);
        setReadError('');
        setSaveError('');
        setGenerateError('');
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
  const generate = async () => {
    if (generationLock.current) return;
    const parsed = BriefSchema.safeParse(brief);
    if (!parsed.success) {
      setGenerateError(parsed.error.issues.map((i) => i.message).join('；'));
      return;
    }
    const snapshot = structuredClone(parsed.data);
    generationLock.current = true;
    setGenerating(true);
    setGenerateError('');
    try {
      const result = await api(
        `/api/projects/${projectId}/proposal/generate`,
        CandidateSchema,
        { method: 'POST', body: JSON.stringify(snapshot) },
      );
      if (active.current) {
        setCandidate(result);
        setSelectedIndex(null);
      }
    } catch (error) {
      if (active.current) setGenerateError(errorMessage(error));
    } finally {
      generationLock.current = false;
      setGenerating(false);
    }
  };
  const adopt = async () => {
    const selected =
      selectedIndex === null ? null : candidate?.candidates[selectedIndex];
    if (!candidate || !selected || busy) return;
    const replacesInput =
      JSON.stringify(brief) !== JSON.stringify(candidate.brief);
    if ((editorDirty || replacesInput) && !(await confirmDiscard())) return;
    setEditor(structuredClone(selected.content));
    setEditorBrief(structuredClone(candidate.brief));
    setBrief(structuredClone(candidate.brief));
    setSaveError('');
  };
  const save = async () => {
    if (!editor || savingLock.current) return;
    const parsed = StoryProposalSchema.safeParse(editor);
    if (!parsed.success) {
      setSaveError(
        parsed.error.issues
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('；'),
      );
      return;
    }
    savingLock.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const result = await api(
        `/api/projects/${projectId}/proposal`,
        SavedProposalSchema,
        {
          method: 'PUT',
          body: JSON.stringify({
            brief: editorBrief,
            content: parsed.data,
            expectedVersion: saved?.version ?? null,
          }),
        },
      );
      if (!active.current) return;
      setSaved(result);
      setEditor(result.content);
      setEditorBrief(result.brief);
      setBaseline(fingerprint(result.content, result.brief));
      setConflict(false);
      onSaved();
      message.success(`提案已保存 · v${result.version}`);
    } catch (error) {
      if (active.current) {
        setSaveError(errorMessage(error));
        setConflict(
          error instanceof ApiError && error.code === 'VERSION_CONFLICT',
        );
      }
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  };
  const reload = async () => {
    if (!busy && (await confirmDiscard())) {
      setLoading(true);
      setReloadKey((key) => key + 1);
    }
  };

  if (loading)
    return (
      <div className="p-12 text-center">
        <Spin description="正在读取正式提案…" />
      </div>
    );
  if (readError)
    return (
      <Alert
        type="error"
        title="读取提案失败"
        description={readError}
        action={<Button onClick={() => void reload()}>重新加载</Button>}
      />
    );
  return (
    <div className="proposal-workspace grid items-start gap-5">
      {editor && (
        <a
          href="#proposal-draft"
          className="proposal-draft-jump justify-self-start rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium text-accent hover:bg-selection focus-visible:outline-2 focus-visible:outline-accent"
        >
          跳到正式提案
        </a>
      )}
      <div className="min-w-0 space-y-5">
        <Card title="故事创意">
          <div className="space-y-5">
            {(
              [
                'storyIdea',
                'genre',
                'targetLength',
                'styleRequirements',
              ] as const
            ).map((key) => (
              <label key={key} className="block space-y-2">
                <span>
                  {
                    {
                      storyIdea: '故事创意（10～2000 字）',
                      genre: '题材（必填，最多 50 字）',
                      targetLength: '目标篇幅（必填，最多 100 字）',
                      styleRequirements: '风格要求（选填，最多 1000 字）',
                    }[key]
                  }
                </span>
                <Input.TextArea
                  value={brief[key]}
                  rows={
                    key === 'storyIdea'
                      ? 5
                      : key === 'styleRequirements'
                        ? 3
                        : 1
                  }
                  maxLength={
                    {
                      storyIdea: 2000,
                      genre: 50,
                      targetLength: 100,
                      styleRequirements: 1000,
                    }[key]
                  }
                  showCount
                  disabled={saving}
                  onChange={(e) =>
                    setBrief({ ...brief, [key]: e.target.value })
                  }
                />
              </label>
            ))}
            <p className="text-xs text-muted">
              提交时固定输入快照。生成后修改这里，不会改变候选稿对应的输入。
            </p>
            {generateError && (
              <Alert
                type="error"
                title="生成失败"
                description={generateError}
                showIcon
              />
            )}
            <Button
              type="primary"
              block
              loading={generating}
              disabled={saving}
              onClick={() => void generate()}
            >
              {candidate ? '重新生成三个方案' : '生成三个故事方案'}
            </Button>
            {generating && (
              <p role="status" className="text-sm text-muted">
                正在生成三个完整方案，可能需要一分钟以上，请勿重复提交。
              </p>
            )}
          </div>
        </Card>
        <ProposalCandidates
          batch={candidate}
          selectedIndex={selectedIndex}
          onSelect={setSelectedIndex}
          onAdopt={() => void adopt()}
          disabled={busy}
        />
      </div>
      <Card
        id="proposal-draft"
        tabIndex={-1}
        className="proposal-draft min-w-0"
        styles={{ body: { paddingTop: 12 } }}
        title={
          <h2 className="font-editorial text-xl font-semibold">正式提案</h2>
        }
        extra={
          saved ? (
            <Tag>v{saved.version}</Tag>
          ) : (
            <span className="text-sm text-muted">尚未保存</span>
          )
        }
      >
        {!editor ? (
          <Empty
            description="采用候选稿后开始编辑"
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        ) : (
          <div>
            <ProposalEditor
              projectId={projectId}
              value={editor}
              onChange={setEditor}
              disabled={saving}
            />
            <div className="proposal-save-bar space-y-3">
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
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="studio-status" data-dirty={editorDirty}>
                  {editorDirty
                    ? '有未保存的提案修改'
                    : saved
                      ? '提案已保存'
                      : '首次保存'}
                </span>
                {conflict ? (
                  <Button disabled={busy} onClick={() => void reload()}>
                    重新加载最新版本
                  </Button>
                ) : (
                  <Button
                    type="primary"
                    loading={saving}
                    disabled={generating}
                    onClick={() => void save()}
                  >
                    保存正式提案
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
