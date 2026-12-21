'use client';

import { useEffect, useRef, useState } from 'react';
import { Input } from '@ui-sdk/react/input';
import { Button, CountedTextarea } from '../../components/ui/controls';
import { InlineAlert, Loading } from '../../components/ui/presentation';
import { StudioDialog } from '../../components/ui/dialog';
import {
  StoryFactInputSchema,
  StoryFactSchema,
  type StoryFact,
} from '@storyforge/ai/schemas';
import { ApiError, api, errorMessage } from '../../components/api';
import { confirmDiscard } from '../workspace-status';

export function StoryFactsLibrary({
  projectId,
  facts,
  loading,
  readError,
  onReload,
  reportStatus,
  onSaved,
  onClose,
}: {
  projectId: string;
  facts: StoryFact[];
  loading: boolean;
  readError: string;
  onReload: () => void;
  reportStatus: (status: { dirty: boolean; busy: boolean }) => void;
  onSaved: (fact: StoryFact) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<StoryFact | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflict] = useState(false);
  const saveLock = useRef(false);
  const dirty =
    title !== (selected?.title ?? '') || content !== (selected?.content ?? '');

  useEffect(() => {
    reportStatus({ dirty, busy: saving });
  }, [dirty, reportStatus, saving]);

  const select = async (fact: StoryFact | null) => {
    if (saveLock.current || !(await confirmDiscard(dirty))) return;
    setSelected(fact);
    setTitle(fact?.title ?? '');
    setContent(fact?.content ?? '');
    setSaveError('');
    setConflict(false);
  };

  const close = async () => {
    if (!saveLock.current && (await confirmDiscard(dirty))) onClose();
  };

  const save = async () => {
    if (saveLock.current || loading || readError || conflict || !dirty) return;
    const input = StoryFactInputSchema.safeParse({ title, content });
    if (!input.success) {
      setSaveError('请填写事实标题和正文。');
      return;
    }
    saveLock.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const fact = await api(
        `/api/projects/${projectId}/facts`,
        StoryFactSchema,
        {
          method: selected ? 'PATCH' : 'POST',
          body: JSON.stringify(
            selected
              ? {
                  ...input.data,
                  id: selected.id,
                  expectedVersion: selected.version,
                }
              : input.data,
          ),
        },
      );
      onSaved(fact);
      setSelected(fact);
      setTitle(fact.title);
      setContent(fact.content);
    } catch (error) {
      setSaveError(errorMessage(error));
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') {
        setConflict(true);
        onReload();
      }
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  return (
    <StudioDialog
      title="剧情事实库"
      wide
      onClose={() => void close()}
      closeDisabled={saving}
    >
      <div className="grid gap-4 pt-2 sm:grid-cols-[minmax(10rem,1fr)_minmax(0,1.6fr)]">
        <div className="space-y-3">
          <Button
            data-block="true"
            disabled={saving || loading || !!readError}
            onClick={() => void select(null)}
          >
            新增事实
          </Button>
          {loading && <Loading size="small" description="读取事实库…" />}
          {readError && (
            <InlineAlert
              type="error"
              title="事实库读取失败"
              description={readError}
              action={
                <Button data-size="small" onClick={onReload}>
                  重试
                </Button>
              }
            />
          )}
          {!loading && !readError && !facts.length && (
            <p className="text-sm text-muted">还没有剧情事实</p>
          )}
          <nav
            aria-label="剧情事实"
            className="max-h-72 space-y-1 overflow-y-auto"
          >
            {facts.map((fact) => (
              <Button
                data-variant="plain"
                key={fact.id}
                type="button"
                disabled={saving || loading}
                aria-pressed={selected?.id === fact.id}
                onClick={() => void select(fact)}
                className="block w-full rounded-md px-3 py-2 text-left hover:bg-paper focus-visible:outline-2 focus-visible:outline-accent aria-pressed:bg-selection"
              >
                <span className="block truncate font-medium">{fact.title}</span>
                <span className="block truncate text-xs text-muted">
                  {fact.content}
                </span>
              </Button>
            ))}
          </nav>
        </div>
        <form
          className="min-w-0 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="block space-y-1">
            <span>事实标题</span>
            <Input
              value={title}
              onValueChange={(text) => setTitle(text)}
              maxLength={80}
              disabled={saving}
              required
            />
          </label>
          <label className="block space-y-1">
            <span>事实内容</span>
            <CountedTextarea
              value={content}
              onValueChange={(text) => setContent(text)}
              rows={5}
              maxLength={600}
              disabled={saving}
              required
            />
          </label>
          {saveError && (
            <InlineAlert
              type="error"
              title="事实未保存"
              description={
                conflict
                  ? `${saveError}。选中列表中的条目可打开最新版本。`
                  : saveError
              }
            />
          )}
          <div className="flex justify-end gap-2">
            <Button disabled={saving} onClick={() => void close()}>
              关闭
            </Button>
            <Button
              data-variant="primary"
              type="submit"
              busy={saving}
              disabled={loading || !!readError || conflict || !dirty}
            >
              保存事实
            </Button>
          </div>
        </form>
      </div>
    </StudioDialog>
  );
}
