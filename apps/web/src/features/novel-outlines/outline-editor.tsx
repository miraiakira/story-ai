'use client';
import { Input } from '@ui-sdk/react/input';
import { CountedTextarea } from '../../components/ui/controls';
import type { NovelOutline } from '@storyforge/ai/outline-schemas';

const chapterFields = [
  { key: 'title', label: '章节标题', rows: 1, limit: 100 },
  { key: 'summary', label: '章节摘要', rows: 4, limit: 2000 },
  { key: 'conflict', label: '核心冲突', rows: 2, limit: 1000 },
  { key: 'requiredEvents', label: '本章必写事件', rows: 2, limit: 600 },
  { key: 'continuityFacts', label: '章首需要延续的事实', rows: 2, limit: 1000 },
  { key: 'endingHook', label: '章节结尾', rows: 2, limit: 500 },
] as const;

export function OutlineEditor({
  value,
  onChange,
  disabled,
}: {
  value: NovelOutline;
  onChange: (outline: NovelOutline) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-6">
      <label className="block space-y-2">
        <span>大纲标题（最多100字）</span>
        <Input
          value={value.title}
          maxLength={100}
          disabled={disabled}
          onValueChange={(text) => onChange({ ...value, title: text })}
        />
      </label>
      <label className="block space-y-2">
        <span>整体梗概（最多3000字）</span>
        <CountedTextarea
          value={value.synopsis}
          rows={5}
          maxLength={3000}
          disabled={disabled}
          onValueChange={(text) => onChange({ ...value, synopsis: text })}
        />
      </label>
      {value.chapters.map((chapter, index) => (
        <section
          key={chapter.chapterNumber}
          className="space-y-4 rounded-xl border border-line bg-paper p-4"
        >
          <h3 className="font-semibold">第 {chapter.chapterNumber} 章</h3>
          {chapterFields.map(({ key, label, rows, limit }) => (
            <label key={key} className="block space-y-2">
              <span>{label}</span>
              <CountedTextarea
                rows={rows}
                maxLength={limit}
                value={chapter[key] ?? ''}
                disabled={disabled}
                onValueChange={(text) =>
                  onChange({
                    ...value,
                    chapters: value.chapters.map((item, n) =>
                      n === index ? { ...item, [key]: text } : item,
                    ),
                  })
                }
              />
            </label>
          ))}
        </section>
      ))}
    </div>
  );
}
