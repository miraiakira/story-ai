'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, ChoiceSelect } from '../../components/ui/controls';
import {
  Badge,
  Card,
  EmptyState,
  InlineAlert,
  WorkspaceLoading,
} from '../../components/ui/presentation';
import {
  ChapterListSchema,
  chapterKey,
  type ChapterIdentity,
  type ChapterList,
  type ChapterSummary,
} from '@storyforge/ai/chapter-schemas';
import { StoryFactsSchema, type StoryFact } from '@storyforge/ai/schemas';
import { api, errorMessage } from '../../components/api';
import {
  cleanStatus,
  confirmDiscard,
  useWorkspaceStatus,
  type WorkspaceProps,
  type WorkspaceStatus,
} from '../workspace-status';
import { ChapterTextWorkspace } from './chapter-text-workspace';
import { StoryFactsLibrary } from './story-facts-library';
export function ChapterWorkspace(
  props: WorkspaceProps & {
    onOpenOutline: () => void;
    initialChapter?: ChapterIdentity | null;
  },
) {
  const { projectId, onSaved, onOpenOutline } = props;
  const [list, setList] = useState<ChapterList | null>(null);
  const [selected, setSelected] = useState<ChapterIdentity | null>(null);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [childSession, setChildSession] = useState(0);
  const [childStatus, setChildStatus] = useState<WorkspaceStatus>(cleanStatus);
  const [facts, setFacts] = useState<StoryFact[]>([]);
  const [factsLoading, setFactsLoading] = useState(true);
  const [factsError, setFactsError] = useState('');
  const [factsReloadKey, setFactsReloadKey] = useState(0);
  const [factsOpen, setFactsOpen] = useState(false);
  const [factEditorStatus, setFactEditorStatus] = useState({
    dirty: false,
    busy: false,
  });
  const childSessionRef = useRef(0);
  const listEpoch = useRef(0);
  const preferredSelection = useRef<ChapterIdentity | null>(
    props.initialChapter ?? null,
  );
  const lifetime = useRef({ active: false });
  useWorkspaceStatus(props, {
    ...childStatus,
    dirty: childStatus.dirty || factEditorStatus.dirty,
    busy: loading || childStatus.busy || factEditorStatus.busy,
    label: factEditorStatus.dirty
      ? '剧情事实有未保存修改'
      : loading
        ? '正在读取小说章节…'
        : selected
          ? childStatus.label
          : '尚无可选正文章节',
  });
  const reportStatus = useCallback((session: number, next: WorkspaceStatus) => {
    if (session !== childSessionRef.current) return;
    setChildStatus((previous) =>
      previous.dirty === next.dirty &&
      previous.busy === next.busy &&
      previous.label === next.label
        ? previous
        : next,
    );
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api(`/api/projects/${projectId}/facts`, StoryFactsSchema, {
      signal: controller.signal,
    })
      .then((entries) => {
        if (controller.signal.aborted) return;
        setFacts(entries);
        setFactsError('');
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFactsError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setFactsLoading(false);
      });
    return () => controller.abort();
  }, [projectId, factsReloadKey]);
  const reloadFacts = () => {
    setFactsLoading(true);
    setFactsReloadKey((value) => value + 1);
  };
  useEffect(() => {
    const current = { active: true };
    lifetime.current = current;
    const token = ++listEpoch.current;
    const controller = new AbortController();
    api(`/api/projects/${projectId}/chapters`, ChapterListSchema, {
      signal: controller.signal,
    })
      .then((result) => {
        if (!current.active || token !== listEpoch.current) return;
        const choices = [
          ...result.currentChapters,
          ...result.oldGroups.flatMap((group) => group.chapters),
        ];
        const desired = preferredSelection.current;
        const selection = desired
          ? choices.find(
              (item) => chapterKey(item.identity) === chapterKey(desired),
            )
          : null;
        setList(result);
        setSelected(
          desired
            ? (selection?.identity ?? null)
            : (choices[0]?.identity ?? null),
        );
        setReadError('');
      })
      .catch((error: unknown) => {
        if (current.active && token === listEpoch.current)
          setReadError(errorMessage(error));
      })
      .finally(() => {
        if (current.active && token === listEpoch.current) setLoading(false);
      });
    return () => {
      current.active = false;
      controller.abort();
    };
  }, [projectId, reloadKey]);
  const refreshAfterSave = useCallback(() => {
    onSaved();
    const current = lifetime.current;
    const token = ++listEpoch.current;
    void api(`/api/projects/${projectId}/chapters`, ChapterListSchema)
      .then((result) => {
        if (current.active && token === listEpoch.current) {
          setList(result);
          setReadError('');
        }
      })
      .catch((error: unknown) => {
        if (current.active && token === listEpoch.current)
          setReadError(errorMessage(error));
      });
  }, [projectId, onSaved]);
  const beginSelection = () => {
    const next = ++childSessionRef.current;
    setChildSession(next);
    setChildStatus(cleanStatus);
  };
  const select = async (identity: ChapterIdentity) => {
    if (
      loading ||
      childStatus.busy ||
      (selected && chapterKey(identity) === chapterKey(selected))
    )
      return;
    if (await confirmDiscard(childStatus.dirty)) {
      beginSelection();
      setSelected(identity);
    }
  };
  const reload = async () => {
    if (
      loading ||
      childStatus.busy ||
      !(await confirmDiscard(childStatus.dirty))
    )
      return;
    preferredSelection.current = selected;
    beginSelection();
    setSelected(null);
    setLoading(true);
    setReloadKey((value) => value + 1);
  };
  if (loading)
    return <WorkspaceLoading description="正在读取当前章节与旧正文列表…" />;
  const chapterChoices = [
    ...(list?.currentChapters.map((chapter) => ({ chapter, old: false })) ??
      []),
    ...(list?.oldGroups.flatMap((group) =>
      group.chapters.map((chapter) => ({ chapter, old: true })),
    ) ?? []),
  ];
  const choice = (item: ChapterSummary, old: boolean) => (
    <Button
      data-variant="plain"
      type="button"
      key={chapterKey(item.identity)}
      disabled={childStatus.busy}
      aria-pressed={
        selected !== null && chapterKey(item.identity) === chapterKey(selected)
      }
      onClick={() => void select(item.identity)}
      className="w-full space-y-1 rounded-md border border-transparent px-3 py-2.5 text-left hover:bg-paper focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50 aria-pressed:border-accent/30 aria-pressed:bg-selection"
    >
      <span className="block text-xs text-accent">
        {old ? '旧来源' : '当前大纲'} v{item.identity.outlineVersion} · 第
        {item.identity.chapterNumber}章
      </span>
      <span className="block wrap-anywhere font-medium">{item.title}</span>
      <span className="block text-xs text-muted">
        {item.textVersion === null
          ? '尚无正式正文'
          : `正文 v${item.textVersion}`}
        {item.status.isOutdated ? ' · 来源有更新' : ''}
      </span>
    </Button>
  );
  return (
    <div className="space-y-6">
      <div className="studio-panel-heading flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-editorial text-xl font-semibold">章节工作台</h2>
          {list && (
            <p className="mt-0.5 text-sm text-muted">
              已保存{' '}
              {
                list.currentChapters.filter(
                  (chapter) => chapter.textVersion !== null,
                ).length
              }{' '}
              / {list.currentChapters.length} 章
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setFactsOpen(true)}>剧情事实库</Button>
          <Button disabled={childStatus.busy} onClick={() => void reload()}>
            刷新章节列表
          </Button>
        </div>
      </div>
      {readError && (
        <InlineAlert
          type="error"
          title="章节列表读取失败"
          description={readError}
          action={
            <Button disabled={childStatus.busy} onClick={() => void reload()}>
              重试
            </Button>
          }
        />
      )}
      {list && !list.currentOutline && (
        <InlineAlert
          type="info"
          title="尚无正式小说大纲"
          description="请先生成并保存大纲；如已有旧来源正文，仍可在下方读取和编辑。"
          action={
            <Button disabled={childStatus.busy} onClick={onOpenOutline}>
              前往小说大纲
            </Button>
          }
        />
      )}
      {list && (
        <div className="studio-chapter-grid grid items-start gap-5">
          {chapterChoices.length > 0 && (
            <div className="chapter-picker">
              <ChoiceSelect
                label="切换章节"
                className="w-full"
                placeholder="选择章节"
                disabled={childStatus.busy}
                value={selected ? chapterKey(selected) : null}
                items={chapterChoices.map(({ chapter, old }) => ({
                  value: chapterKey(chapter.identity),
                  label: `${old ? `旧大纲 v${chapter.identity.outlineVersion} · ` : ''}第${chapter.identity.chapterNumber}章 ${chapter.title}`,
                }))}
                onValueChange={(key) => {
                  const item = chapterChoices.find(
                    ({ chapter }) => chapterKey(chapter.identity) === key,
                  );
                  if (item) void select(item.chapter.identity);
                }}
              />
            </div>
          )}
          <aside className="chapter-index space-y-4">
            <Card title="当前大纲章节" data-size="small">
              <nav className="space-y-2" aria-label="当前大纲章节">
                {list.currentChapters.length ? (
                  list.currentChapters.map((item) => choice(item, false))
                ) : (
                  <EmptyState description="请先保存正式大纲" />
                )}
              </nav>
            </Card>
            <Card title="旧大纲来源正文" data-size="small">
              {!list.oldGroups.length ? (
                <p className="text-sm text-muted">暂无已保存的旧来源正文</p>
              ) : (
                <div className="space-y-4">
                  {list.oldGroups.map((group) => (
                    <section
                      key={`${group.outlineId}:${group.outlineVersion}`}
                      className="space-y-2"
                    >
                      <Badge>来源大纲 v{group.outlineVersion}</Badge>
                      <nav
                        className="space-y-2"
                        aria-label={`旧大纲${group.outlineId}版本${group.outlineVersion}`}
                      >
                        {group.chapters.map((item) => choice(item, true))}
                      </nav>
                    </section>
                  ))}
                </div>
              )}
            </Card>
          </aside>
          <div className="min-w-0">
            {selected ? (
              <ChapterTextWorkspace
                key={`${chapterKey(selected)}:${childSession}`}
                identity={selected}
                facts={facts}
                projectId={projectId}
                session={childSession}
                reportStatus={reportStatus}
                onSaved={refreshAfterSave}
              />
            ) : (
              <EmptyState description="选择章节后开始正文创作" />
            )}
          </div>
        </div>
      )}
      {factsOpen && (
        <StoryFactsLibrary
          projectId={projectId}
          facts={facts}
          loading={factsLoading}
          readError={factsError}
          onReload={reloadFacts}
          reportStatus={setFactEditorStatus}
          onSaved={(fact) =>
            setFacts((entries) => [
              fact,
              ...entries.filter(({ id }) => id !== fact.id),
            ])
          }
          onClose={() => {
            setFactsOpen(false);
            setFactEditorStatus({ dirty: false, busy: false });
          }}
        />
      )}
    </div>
  );
}
