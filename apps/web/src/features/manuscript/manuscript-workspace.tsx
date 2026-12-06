'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Empty,
  Select,
  Spin,
  Tag,
} from 'antd';
import { z } from 'zod';
import type { ChapterIdentity } from '@storyforge/ai/chapter-schemas';
import {
  ManuscriptSnapshotSchema,
  ManuscriptVersionOptionSchema,
  canDownloadManuscript,
  hasManuscriptWarnings,
  manuscriptVersionKey,
  type ManuscriptSelection,
  type ManuscriptSnapshot,
  type ManuscriptVersionOption,
} from '@storyforge/ai/manuscript-schemas';
import { api, errorMessage } from '../../components/api';
import { useWorkspaceStatus, type WorkspaceProps } from '../workspace-status';
import { downloadManuscript } from './download-manuscript';

export function ManuscriptWorkspace(
  props: WorkspaceProps & {
    onOpenChapter: (identity: ChapterIdentity) => void;
    initialSelection?: ManuscriptSelection | null;
  },
) {
  const { projectId, initialSelection } = props;
  const { message } = App.useApp();
  const [versions, setVersions] = useState<ManuscriptVersionOption[]>([]);
  const [selection, setSelection] = useState<ManuscriptVersionOption | null>(
    null,
  );
  const [snapshot, setSnapshot] = useState<ManuscriptSnapshot | null>(null);
  const [listing, setListing] = useState(true);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [readError, setReadError] = useState('');
  const [confirmedPartial, setConfirmedPartial] = useState(false);
  const [confirmedWarnings, setConfirmedWarnings] = useState(false);
  const lifetime = useRef<{
    active: boolean;
    controller: AbortController | null;
    versionController: AbortController | null;
  }>({ active: false, controller: null, versionController: null });
  const readSequence = useRef(0);
  const versionSequence = useRef(0);
  useWorkspaceStatus(props, {
    dirty: false,
    busy: false,
    label:
      loading || listing
        ? '正在读取整稿…'
        : snapshot
          ? `${snapshot.isComplete ? '章节齐全稿' : '部分稿'} · 只读快照`
          : '整稿阅读 · 只读',
  });
  const loadSnapshot = useCallback(
    async (option: ManuscriptVersionOption) => {
      const current = lifetime.current;
      const token = ++readSequence.current;
      current.controller?.abort();
      const controller = new AbortController();
      current.controller = controller;
      setSelection(option);
      setSnapshot(null);
      setReadError('');
      setConfirmedPartial(false);
      setConfirmedWarnings(false);
      setLoading(true);
      try {
        const result = await api(
          `/api/projects/${projectId}/outlines/${option.outlineId}/versions/${option.outlineVersion}/manuscript`,
          ManuscriptSnapshotSchema,
          { signal: controller.signal },
        );
        if (!current.active || token !== readSequence.current) return;
        if (
          result.selection.projectId !== projectId ||
          manuscriptVersionKey(result.selection) !==
            manuscriptVersionKey(option)
        )
          throw new Error('整稿响应与当前所选项目或版本不一致');
        setSnapshot(result);
        setVersions((previous) =>
          previous.map((version) => ({
            ...version,
            isCurrent:
              version.outlineId === result.currentOutlineId &&
              version.outlineVersion === result.currentOutlineVersion,
            ...(manuscriptVersionKey(version) ===
            manuscriptVersionKey(result.selection)
              ? {
                  title: result.manuscriptTitle,
                  savedChapters: result.savedChapters,
                  totalChapters: result.totalChapters,
                }
              : {}),
          })),
        );
      } catch (error) {
        if (current.active && token === readSequence.current)
          setReadError(errorMessage(error));
      } finally {
        if (current.active && token === readSequence.current) setLoading(false);
      }
    },
    [projectId],
  );
  useEffect(() => {
    const current = {
      active: true,
      controller: null as AbortController | null,
      versionController: new AbortController(),
    };
    lifetime.current = current;
    const token = ++versionSequence.current;
    const controller = current.versionController;
    api(
      `/api/projects/${projectId}/manuscript-versions`,
      z.array(ManuscriptVersionOptionSchema),
      { signal: controller.signal },
    )
      .then((options) => {
        if (!current.active || token !== versionSequence.current) return;
        setVersions(options);
        setListError('');
        const option = initialSelection
          ? options.find(
              (item) =>
                manuscriptVersionKey(item) ===
                manuscriptVersionKey(initialSelection),
            )
          : options[0];
        if (option) void loadSnapshot(option);
      })
      .catch((error: unknown) => {
        if (current.active && token === versionSequence.current)
          setListError(errorMessage(error));
      })
      .finally(() => {
        if (current.active && token === versionSequence.current)
          setListing(false);
      });
    return () => {
      current.active = false;
      current.versionController?.abort();
      current.controller?.abort();
    };
  }, [projectId, initialSelection, loadSnapshot]);
  const refreshVersions = async () => {
    const current = lifetime.current;
    const token = ++versionSequence.current;
    ++readSequence.current;
    current.controller?.abort();
    current.versionController?.abort();
    const controller = new AbortController();
    current.versionController = controller;
    setListing(true);
    setLoading(false);
    setSnapshot(null);
    setReadError('');
    setListError('');
    setConfirmedPartial(false);
    setConfirmedWarnings(false);
    try {
      const options = await api(
        `/api/projects/${projectId}/manuscript-versions`,
        z.array(ManuscriptVersionOptionSchema),
        { signal: controller.signal },
      );
      if (!current.active || token !== versionSequence.current) return;
      setVersions(options);
      const next =
        options.find(
          (option) =>
            selection &&
            manuscriptVersionKey(option) === manuscriptVersionKey(selection),
        ) ?? options[0];
      setSelection(next ?? null);
      if (next) void loadSnapshot(next);
    } catch (error) {
      if (current.active && token === versionSequence.current)
        setListError(errorMessage(error));
    } finally {
      if (current.active && token === versionSequence.current)
        setListing(false);
    }
  };
  const download = () => {
    if (!snapshot || loading || listing) return;
    try {
      downloadManuscript(snapshot, confirmedPartial, confirmedWarnings);
    } catch (error) {
      message.error(errorMessage(error));
    }
  };
  const downloadable =
    !loading &&
    !listing &&
    canDownloadManuscript(snapshot, confirmedPartial, confirmedWarnings);
  return (
    <div className="space-y-6">
      <Card title="阅读版本">
        <div className="space-y-4">
          <p className="text-sm text-muted">
            只汇总该版本已保存正文，不含候选或未保存编辑，不从其他版本补章。选择版本即重新读取并清空上次确认。
          </p>
          <div className="flex flex-wrap gap-3">
            <Select
              aria-label="整稿大纲版本"
              className="min-w-0 flex-1"
              style={{ minWidth: 220 }}
              disabled={listing || versions.length === 0 || !!listError}
              value={selection ? manuscriptVersionKey(selection) : undefined}
              placeholder="请选择大纲版本"
              options={versions.map((option) => ({
                value: manuscriptVersionKey(option),
                label: `${option.isCurrent ? '当前' : '旧来源'} · v${option.outlineVersion} · ${option.title} · ${option.savedChapters}/${option.totalChapters}章 · ${option.outlineId.slice(-8)}`,
              }))}
              onChange={(key) => {
                const option = versions.find(
                  (value) => manuscriptVersionKey(value) === key,
                );
                if (option) void loadSnapshot(option);
              }}
            />
            <Button
              disabled={listing || loading || !selection || !!listError}
              onClick={() => selection && void loadSnapshot(selection)}
            >
              重新读取整稿
            </Button>
            <Button disabled={listing} onClick={() => void refreshVersions()}>
              刷新版本列表并读取
            </Button>
          </div>
          {selection && (
            <p className="break-all text-xs text-muted">
              所选大纲 ID：{selection.outlineId} / v{selection.outlineVersion}
            </p>
          )}
          {listError && (
            <Alert
              type="error"
              title="大纲版本列表读取失败"
              description={listError}
              action={
                <Button
                  disabled={listing}
                  onClick={() => void refreshVersions()}
                >
                  重试版本列表
                </Button>
              }
            />
          )}
          {!listing && !listError && versions.length === 0 && (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="尚无正式大纲或已保存正文来源，请先在创作区保存大纲"
            />
          )}
        </div>
      </Card>
      {(listing || loading) && (
        <div className="p-10 text-center">
          <Spin
            description={
              listing
                ? '正在读取可选来源版本…'
                : '正在读取同一数据库快照中的整稿…'
            }
          />
        </div>
      )}
      {readError && (
        <Alert
          type="error"
          title="整稿读取失败"
          description={`${readError}。本次未生成可下载快照，请重试。`}
          action={
            <Button
              disabled={loading || listing}
              onClick={() => selection && void loadSnapshot(selection)}
            >
              重试读取
            </Button>
          }
        />
      )}
      {snapshot && !loading && !listing && (
        <>
          <Card
            title={
              snapshot.isComplete
                ? '章节齐全稿 · 阅读快照'
                : '部分稿 · 阅读快照'
            }
            extra={
              <Tag color={snapshot.isComplete ? 'green' : 'orange'}>
                {snapshot.savedChapters}/{snapshot.totalChapters}章
              </Tag>
            }
          >
            <div className="space-y-4">
              <h2 className="break-words font-editorial text-3xl font-semibold">
                {snapshot.manuscriptTitle}
              </h2>
              <p>作品项目：{snapshot.projectTitle}</p>
              <p className="break-all text-sm text-muted">
                来源大纲：{snapshot.selection.outlineId} / v
                {snapshot.selection.outlineVersion}
              </p>
              <p className="text-sm text-muted">
                本次阅读快照生成于{' '}
                <time dateTime={snapshot.readAt}>{snapshot.readAt}</time>
                ；后续保存不会自动更新此快照，重新加载后才读取最新内容。这是读取时间标签，不是精确数据库提交时间或持久化出版版本。
              </p>
              <p>
                已保存 {snapshot.savedChapters}/{snapshot.totalChapters} 章 ·
                正文共 {snapshot.totalBodyCharacters} 字符（UTF-16，仅统计正文）
              </p>
              {!snapshot.isComplete && (
                <Alert
                  type="warning"
                  title={`部分稿：缺少第 ${snapshot.missingChapterNumbers.join('、')} 章`}
                  description="缺章只显示标记，不生成虚构正文，也不从其他大纲版本寻找同号章节。"
                />
              )}
              {snapshot.outlineOutdated && (
                <Alert
                  type="warning"
                  title="旧大纲来源"
                  description="所选大纲已不是当前正式大纲；旧稿内容按其来源快照保留。"
                />
              )}
              {snapshot.proposalOutdatedChapterNumbers.length > 0 && (
                <Alert
                  type="warning"
                  title={`提案来源已更新：第 ${snapshot.proposalOutdatedChapterNumbers.join('、')} 章`}
                />
              )}
              {snapshot.continuityOutdatedChapterNumbers.length > 0 && (
                <Alert
                  type="warning"
                  title={`前文来源已更新：第 ${snapshot.continuityOutdatedChapterNumbers.join('、')} 章`}
                />
              )}
              <p className="text-sm text-muted">
                章节齐全只表示各章都有合法已保存正文，不代表文学质量或剧情连续性通过审核。
              </p>
            </div>
          </Card>
          <Card title="导出 TXT">
            <div className="space-y-4">
              {snapshot.savedChapters === 0 && (
                <Alert
                  type="info"
                  title="至少保存一章正文后才能下载"
                  description="当前可以阅读章节清单，但没有已保存正文可导出。"
                />
              )}
              {!snapshot.isComplete && (
                <Checkbox
                  checked={confirmedPartial}
                  onChange={(event) =>
                    setConfirmedPartial(event.target.checked)
                  }
                >
                  我确认导出包含缺章标记的部分稿
                </Checkbox>
              )}
              {hasManuscriptWarnings(snapshot) && (
                <div>
                  <Checkbox
                    checked={confirmedWarnings}
                    onChange={(event) =>
                      setConfirmedWarnings(event.target.checked)
                    }
                  >
                    我已查看并确认本快照的大纲、提案或前文来源警告，导出中保留说明
                  </Checkbox>
                </div>
              )}
              <p className="break-all text-sm text-muted">
                文件名：{snapshot.exportFilename}
              </p>
              <Button
                type="primary"
                disabled={!downloadable}
                onClick={download}
              >
                {snapshot.isComplete ? '导出 TXT' : '导出部分稿 TXT'}
              </Button>
              <p className="text-xs text-muted">
                UTF-8
                纯文本，下载使用本页已展示快照，不重新请求最新正文，不写入数据库。
              </p>
              <details>
                <summary className="text-sm">
                  查看将被下载的完整 TXT 内容
                </summary>
                <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-paper p-4 text-sm">
                  {snapshot.exportText}
                </pre>
              </details>
            </div>
          </Card>
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
            <Card title="章节目录" size="small" className="lg:sticky lg:top-5">
              <nav
                aria-label="整稿章节目录"
                className="max-h-[70vh] space-y-1 overflow-y-auto"
              >
                {snapshot.chapters.map((chapter) => (
                  <a
                    key={chapter.chapterNumber}
                    className="block rounded-md px-2 py-1.5 text-sm text-accent hover:bg-selection focus-visible:outline-2 focus-visible:outline-accent"
                    href={`#manuscript-chapter-${chapter.chapterNumber}`}
                  >
                    第{chapter.chapterNumber}章{' '}
                    {chapter.text?.title ?? chapter.outlineTitle}
                    {chapter.text ? '' : '（缺章）'}
                  </a>
                ))}
              </nav>
            </Card>
            <div className="min-w-0 space-y-6">
              {snapshot.chapters.map((chapter) => (
                <article
                  key={chapter.chapterNumber}
                  id={`manuscript-chapter-${chapter.chapterNumber}`}
                  className="scroll-mt-6 rounded-xl border border-line bg-surface px-5 py-8 md:px-10 md:py-12"
                >
                  <h3 className="mx-auto mb-3 max-w-[42rem] break-words font-editorial text-2xl font-semibold">
                    第{chapter.chapterNumber}章{' '}
                    {chapter.text?.title ?? chapter.outlineTitle}
                  </h3>
                  {chapter.text ? (
                    <div className="mx-auto max-w-[42rem]">
                      <p className="mb-3 text-xs text-muted">
                        正文编辑版本 v{chapter.text.version} · 保存于{' '}
                        {chapter.text.updatedAt}
                      </p>
                      <Button
                        className="mb-6"
                        size="small"
                        onClick={() =>
                          props.onOpenChapter({
                            ...snapshot.selection,
                            projectId: props.projectId,
                            chapterNumber: chapter.chapterNumber,
                          })
                        }
                      >
                        打开第{chapter.chapterNumber}章正文
                      </Button>
                      <p className="studio-prose border-t border-line pt-6 whitespace-pre-wrap">
                        {chapter.text.body}
                      </p>
                    </div>
                  ) : (
                    <p className="mx-auto max-w-[42rem] text-muted">
                      本章尚无已保存正文
                    </p>
                  )}
                </article>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
