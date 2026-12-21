'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Input } from '@ui-sdk/react/input';
import { Textarea } from '@ui-sdk/react/textarea';
import { Toggle } from '@ui-sdk/react/toggle';
import {
  CHAPTER_BODY_LIMIT,
  CONTINUATION_AFTER_LIMIT,
  CONTINUATION_BEFORE_LIMIT,
  type ChapterContinuation,
} from '@storyforge/ai/chapter-schemas';
import { Button } from '../../components/ui/controls';
import { InlineAlert } from '../../components/ui/presentation';
import { errorMessage } from '../../components/api';
import { findChapterMatches, revealChapterMatch } from './chapter-text-search';

export function ChapterBodyEditor({
  body,
  readOnly,
  expanded,
  onChange,
  onExpandedChange,
  onContinue,
}: {
  body: string;
  readOnly: boolean;
  expanded: boolean;
  onChange: (body: string) => void;
  onExpandedChange: (expanded: boolean) => void;
  onContinue?: (
    before: string,
    after: string,
    signal: AbortSignal,
  ) => Promise<ChapterContinuation>;
}) {
  const fieldId = useId();
  const searchId = useId();
  const surfaceId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [matchIndex, setMatchIndex] = useState<number | null>(null);
  const [selectionLength, setSelectionLength] = useState(0);
  const [continuing, setContinuing] = useState(false);
  const [suggestion, setSuggestion] = useState<ChapterContinuation | null>(
    null,
  );
  const [continuationError, setContinuationError] = useState('');
  const continuation = useRef<AbortController | null>(null);
  const composing = useRef(false);
  const matches = useMemo(() => findChapterMatches(body, query), [body, query]);
  const activeIndex =
    matchIndex !== null && matchIndex < matches.length ? matchIndex : null;

  useEffect(() => {
    if (searchOpen) searchInput.current?.focus();
  }, [searchOpen]);
  useEffect(() => () => continuation.current?.abort(), []);

  const canContinue =
    onContinue && !preview && !readOnly && body.length < CHAPTER_BODY_LIMIT;
  const canInsert =
    suggestion &&
    !preview &&
    !readOnly &&
    body.length + suggestion.text.length <= CHAPTER_BODY_LIMIT;

  async function suggestContinuation() {
    const textarea = field.current;
    if (
      !textarea ||
      !onContinue ||
      !canContinue ||
      continuation.current ||
      composing.current
    )
      return;
    const cursor = textarea.selectionEnd;
    const before = textarea.value.slice(
      Math.max(0, cursor - CONTINUATION_BEFORE_LIMIT),
      cursor,
    );
    const after = textarea.value.slice(
      cursor,
      cursor + CONTINUATION_AFTER_LIMIT,
    );
    const controller = new AbortController();
    continuation.current = controller;
    setContinuing(true);
    setSuggestion(null);
    setContinuationError('');
    textarea.focus({ preventScroll: true });
    try {
      const result = await onContinue(before, after, controller.signal);
      if (!controller.signal.aborted) setSuggestion(result);
    } catch (error) {
      if (!controller.signal.aborted) setContinuationError(errorMessage(error));
    } finally {
      if (!controller.signal.aborted) {
        continuation.current = null;
        setContinuing(false);
      }
    }
  }

  function cancelContinuation() {
    continuation.current?.abort();
    continuation.current = null;
    setContinuing(false);
    field.current?.focus({ preventScroll: true });
  }

  function insertContinuation() {
    const textarea = field.current;
    if (!textarea || !suggestion || !canInsert || composing.current) return;
    const cursor = textarea.selectionEnd;
    const draft = textarea.value;
    textarea.focus();
    textarea.setSelectionRange(cursor, cursor);
    // A native text edit keeps Ctrl/⌘+Z available where insertText is supported.
    try {
      textarea.ownerDocument.execCommand?.(
        'insertText',
        false,
        suggestion.text,
      );
    } catch {
      // Some browsers reject insertText on a textarea and need the range fallback.
    }
    if (textarea.value === draft)
      textarea.setRangeText(suggestion.text, cursor, cursor, 'end');
    onChange(textarea.value);
    setSuggestion(null);
    setMatchIndex(null);
    setSelectionLength(0);
  }

  function goToMatch(direction: 1 | -1) {
    if (!field.current || !matches.length) return;
    const from = activeIndex ?? (direction === 1 ? -1 : 0);
    const index = (from + direction + matches.length) % matches.length;
    const match = matches[index];
    revealChapterMatch(field.current, match);
    setMatchIndex(index);
    setSelectionLength(match.end - match.start);
  }

  function closeSearch() {
    setSearchOpen(false);
    field.current?.focus({ preventScroll: true });
  }

  function handleSearchShortcut(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (
      event.target === field.current &&
      canContinue &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key === 'Enter'
    ) {
      event.preventDefault();
      if (!event.repeat) void suggestContinuation();
    } else if (
      !preview &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'f'
    ) {
      event.preventDefault();
      setSearchOpen(true);
      searchInput.current?.focus();
      searchInput.current?.select();
    } else if (searchOpen && event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
    } else if (searchOpen && event.key === 'F3' && matches.length) {
      event.preventDefault();
      goToMatch(event.shiftKey ? -1 : 1);
    }
  }

  return (
    <div className="space-y-2" onKeyDown={handleSearchShortcut}>
      <div className="chapter-body-toolbar">
        <label htmlFor={fieldId} className="text-sm font-medium text-muted">
          小说正文
        </label>
        <div className="chapter-body-actions">
          {onContinue && (
            <Button
              data-size="small"
              data-variant="primary"
              aria-keyshortcuts="Meta+Enter Control+Enter"
              disabled={!canContinue || continuing}
              onClick={() => void suggestContinuation()}
            >
              AI 续写
            </Button>
          )}
          <Button
            data-size="small"
            data-variant="text"
            aria-expanded={searchOpen}
            aria-controls={searchOpen ? searchId : undefined}
            aria-keyshortcuts="Meta+F Control+F"
            disabled={preview}
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
          >
            查找
          </Button>
          <Toggle
            className="chapter-body-toggle"
            aria-controls={surfaceId}
            pressed={preview}
            onPressedChange={(pressed) => {
              setPreview(pressed);
              setSearchOpen(false);
            }}
          >
            阅读预览
          </Toggle>
          <Toggle
            className="chapter-body-toggle"
            aria-controls={surfaceId}
            pressed={expanded}
            onPressedChange={onExpandedChange}
          >
            展开编辑区
          </Toggle>
        </div>
      </div>
      {continuing && (
        <div className="chapter-continuation flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm text-muted">
            正在生成续写，可以继续编辑正文。
          </p>
          <Button data-size="small" onClick={cancelContinuation}>
            取消生成
          </Button>
        </div>
      )}
      {continuationError && (
        <InlineAlert
          type="error"
          title="续写失败"
          description={continuationError}
        />
      )}
      {suggestion && (
        <section
          className="chapter-continuation space-y-2"
          aria-label="AI 续写建议"
        >
          <h3 className="text-sm font-medium">
            {suggestion.provider === 'mock' ? '模拟续写建议' : 'AI 续写建议'}
          </h3>
          <p className="chapter-continuation-text studio-prose whitespace-pre-wrap">
            {suggestion.text}
          </p>
          {body.length + suggestion.text.length > CHAPTER_BODY_LIMIT && (
            <p className="text-sm text-muted">插入后会超过本章字符上限。</p>
          )}
          <div className="chapter-body-actions">
            <Button
              data-size="small"
              data-variant="primary"
              disabled={!canInsert}
              onClick={insertContinuation}
            >
              插入到光标处
            </Button>
            <Button data-size="small" onClick={() => setSuggestion(null)}>
              舍弃建议
            </Button>
          </div>
        </section>
      )}
      {searchOpen && (
        <div id={searchId} className="chapter-body-search">
          <Input
            ref={searchInput}
            aria-label="查找正文"
            placeholder="查找正文"
            autoComplete="off"
            value={query}
            onValueChange={(value) => {
              setQuery(value);
              setMatchIndex(null);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (!event.nativeEvent.isComposing && event.keyCode !== 229)
                goToMatch(event.shiftKey ? -1 : 1);
            }}
          />
          <span className="chapter-body-search-count" role="status">
            {query &&
              (activeIndex === null
                ? `${matches.length} 处匹配`
                : `${activeIndex + 1} / ${matches.length}`)}
          </span>
          <div className="chapter-body-actions">
            <Button
              data-size="small"
              aria-keyshortcuts="Shift+F3"
              disabled={!matches.length}
              onClick={() => goToMatch(-1)}
            >
              上一处
            </Button>
            <Button
              data-size="small"
              aria-keyshortcuts="F3"
              disabled={!matches.length}
              onClick={() => goToMatch(1)}
            >
              下一处
            </Button>
          </div>
        </div>
      )}
      <div id={surfaceId}>
        <div
          hidden={preview}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onSelect={() => {
            const textarea = field.current;
            if (textarea)
              setSelectionLength(
                textarea.selectionEnd - textarea.selectionStart,
              );
          }}
        >
          <Textarea
            ref={field}
            id={fieldId}
            className="chapter-editor-body studio-prose"
            rows={16}
            maxLength={CHAPTER_BODY_LIMIT}
            placeholder="写下本章正文，或把光标放到需要续写的位置。"
            value={body}
            readOnly={readOnly}
            onValueChange={(value) => {
              setMatchIndex(null);
              setSelectionLength(0);
              onChange(value);
            }}
          />
        </div>
        {preview && (
          <section
            className="chapter-body-preview"
            aria-label="正文预览"
            tabIndex={0}
          >
            <p className="studio-prose whitespace-pre-wrap">
              {body.trim() ? body : '暂无正文可预览'}
            </p>
          </section>
        )}
      </div>
      {!preview && selectionLength > 0 && (
        <p className="text-xs text-muted">已选 {selectionLength} 字符</p>
      )}
    </div>
  );
}
