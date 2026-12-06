'use client';

import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Input, InputNumber, Progress, Spin } from 'antd';
import type { ManuscriptSelection } from '@storyforge/ai/manuscript-schemas';
import { errorMessage } from '../../components/api';
import { useWorkspaceStatus, type WorkspaceProps } from '../workspace-status';
import {
  generateDraft,
  readDraftSetup,
  type DraftOptions,
  type DraftProgress,
  type DraftSetup,
} from './generate-draft';

export function DraftWorkspace(
  props: WorkspaceProps & {
    projectDescription: string;
    onOpenManuscript: (selection: ManuscriptSelection) => void;
    onOpenOutline: () => void;
  },
) {
  const {
    projectId,
    projectDescription,
    onSaved,
    onOpenManuscript,
    onOpenOutline,
  } = props;
  const [options, setOptions] = useState<DraftOptions>({
    storyIdea: projectDescription,
    genre: '中文小说',
    styleRequirements: '',
    chapterCount: 4,
    targetCharacters: 1500,
  });
  const [setup, setSetup] = useState<DraftSetup | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<DraftProgress | null>(null);
  const [readError, setReadError] = useState('');
  const [runError, setRunError] = useState('');
  const [revision, setRevision] = useState(0);
  const run = useRef<AbortController | null>(null);
  const pauseRequested = useRef(false);
  const outline = setup?.outline;
  const saved =
    setup?.chapters.filter(({ textId }) => textId !== null).length ?? 0;
  const complete = !!outline && saved === outline.content.chapters.length;
  const savedTarget = outline?.generationInput.targetChapterCharacters;
  const label = busy
    ? '正在成稿'
    : complete
      ? '整稿已生成'
      : saved
        ? `已保存 ${saved} 章`
        : '自动生成完整初稿';

  useWorkspaceStatus(props, {
    dirty:
      busy ||
      (!setup?.proposal &&
        (options.storyIdea !== projectDescription ||
          options.genre !== '中文小说' ||
          options.styleRequirements.length > 0)),
    busy: busy || loading,
    label,
  });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    readDraftSetup(projectId, signal)
      .then((result) => {
        if (!signal.aborted) {
          setSetup(result);
          setReadError('');
        }
      })
      .catch((error: unknown) => {
        if (!signal.aborted) setReadError(errorMessage(error));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, revision]);

  useEffect(() => () => run.current?.abort(), []);

  function reread() {
    setLoading(true);
    setRevision((value) => value + 1);
  }

  async function start() {
    if (!setup || run.current) return;
    if (outline && complete) {
      onOpenManuscript({
        projectId,
        outlineId: outline.id,
        outlineVersion: outline.version,
      });
      return;
    }
    const controller = new AbortController();
    run.current = controller;
    pauseRequested.current = false;
    setProgress(null);
    setRunError('');
    setPaused(false);
    setBusy(true);
    let finished = false;
    try {
      const selection = await generateDraft(projectId, options, {
        signal: controller.signal,
        onProgress: setProgress,
        shouldPause: () => pauseRequested.current,
      });
      if (controller.signal.aborted) return;
      if (selection) {
        finished = true;
        onOpenManuscript(selection);
      } else {
        setPaused(true);
      }
    } catch (error: unknown) {
      if (!controller.signal.aborted) setRunError(errorMessage(error));
    } finally {
      run.current = null;
      if (!controller.signal.aborted) {
        setBusy(false);
        setPausing(false);
        onSaved();
        if (!finished) reread();
      }
    }
  }

  if (loading)
    return (
      <div className="p-12 text-center">
        <Spin description="正在读取成稿进度…" />
      </div>
    );
  if (readError)
    return (
      <Alert
        type="error"
        title="读取成稿进度失败"
        description={readError}
        action={<Button onClick={reread}>重新读取</Button>}
      />
    );

  const isReady =
    !!setup &&
    (complete ||
      (!setup.outdated &&
        (setup.proposal !== null ||
          (options.storyIdea.trim().length >= 10 &&
            options.genre.trim().length > 0)) &&
        (outline !== null || options.chapterCount !== null) &&
        (savedTarget !== undefined || options.targetCharacters !== null)));

  return (
    <Card title="一键成稿" className="max-w-3xl">
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (isReady && !busy) void start();
        }}
      >
        {setup?.proposal ? (
          <p className="text-sm text-muted">
            采用已保存的提案《{setup.proposal.content.title}》
            {outline
              ? ` · 已保存 ${saved}/${outline.content.chapters.length} 章`
              : ' · 将自动生成大纲'}
          </p>
        ) : (
          <>
            <label className="block space-y-2">
              <span>故事创意</span>
              <Input.TextArea
                rows={5}
                showCount
                maxLength={2000}
                disabled={busy}
                placeholder="至少 10 字。写下你想看的主角、困境或转折。"
                value={options.storyIdea}
                onChange={(event) =>
                  setOptions({ ...options, storyIdea: event.target.value })
                }
              />
            </label>
            <label className="block space-y-2">
              <span>题材</span>
              <Input
                maxLength={50}
                disabled={busy}
                value={options.genre}
                onChange={(event) =>
                  setOptions({ ...options, genre: event.target.value })
                }
              />
            </label>
            <label className="block space-y-2">
              <span>风格要求（选填）</span>
              <Input.TextArea
                rows={2}
                maxLength={1000}
                disabled={busy}
                value={options.styleRequirements}
                onChange={(event) =>
                  setOptions({
                    ...options,
                    styleRequirements: event.target.value,
                  })
                }
              />
            </label>
          </>
        )}
        {!complete && (!outline || savedTarget === undefined) && (
          <div className="flex flex-wrap gap-4">
            {!outline && (
              <label className="space-y-2">
                <span className="block">章数</span>
                <InputNumber
                  min={3}
                  max={20}
                  precision={0}
                  disabled={busy}
                  value={options.chapterCount}
                  onChange={(chapterCount) =>
                    setOptions({ ...options, chapterCount })
                  }
                />
              </label>
            )}
            {savedTarget === undefined && (
              <label className="space-y-2">
                <span className="block">每章目标字符数</span>
                <InputNumber
                  min={500}
                  max={3000}
                  precision={0}
                  disabled={busy}
                  value={options.targetCharacters}
                  onChange={(targetCharacters) =>
                    setOptions({ ...options, targetCharacters })
                  }
                />
              </label>
            )}
          </div>
        )}
        {!setup?.proposal && (
          <p className="text-sm text-muted">
            自动采用首个故事提案并规划结局。每章写完即保存。
          </p>
        )}
        {busy && (
          <div role="status" aria-live="polite" className="space-y-1">
            <p>
              {pausing
                ? '正在保存当前步骤，完成后暂停'
                : (progress?.label ?? '正在检查已有进度')}
            </p>
            {progress && (
              <Progress
                percent={Math.floor((100 * progress.saved) / progress.total)}
                format={() => `${progress.saved}/${progress.total} 章`}
              />
            )}
          </div>
        )}
        {paused && !busy && !complete && (
          <Alert type="info" title="已暂停，已保存的章节可以继续接写" />
        )}
        {runError && !busy && (
          <Alert
            type="error"
            title="成稿已中断"
            description={`${runError} 再次开始会从已有进度继续。`}
          />
        )}
        {setup?.outdated && !complete && (
          <Alert
            type="warning"
            title="提案已更新，请先确认大纲"
            action={<Button onClick={onOpenOutline}>打开小说大纲</Button>}
          />
        )}
        <div className="flex flex-wrap gap-3">
          <Button
            type="primary"
            htmlType="submit"
            loading={busy}
            disabled={!isReady}
          >
            {complete
              ? '打开整稿'
              : setup?.proposal
                ? '继续成稿'
                : '生成完整初稿'}
          </Button>
          {busy && (
            <Button
              disabled={pausing}
              onClick={() => {
                pauseRequested.current = true;
                setPausing(true);
              }}
            >
              完成当前步骤后暂停
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
