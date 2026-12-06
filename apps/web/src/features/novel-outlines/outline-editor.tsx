'use client';
import { Input } from 'antd';
import type { NovelOutline } from '@storyforge/ai/outline-schemas';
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
          onChange={(event) =>
            onChange({ ...value, title: event.target.value })
          }
        />
      </label>
      <label className="block space-y-2">
        <span>整体梗概（最多3000字）</span>
        <Input.TextArea
          value={value.synopsis}
          rows={5}
          maxLength={3000}
          showCount
          disabled={disabled}
          onChange={(event) =>
            onChange({ ...value, synopsis: event.target.value })
          }
        />
      </label>
      {value.chapters.map((chapter, index) => (
        <section
          key={chapter.chapterNumber}
          className="space-y-4 rounded-xl border border-line bg-paper p-4"
        >
          <h3 className="font-semibold">第 {chapter.chapterNumber} 章</h3>
          {(['title', 'summary', 'conflict', 'endingHook'] as const).map(
            (field) => (
              <label key={field} className="block space-y-2">
                <span>
                  {
                    {
                      title: '章节标题',
                      summary: '章节摘要',
                      conflict: '核心冲突',
                      endingHook: '章节结尾',
                    }[field]
                  }
                </span>
                <Input.TextArea
                  rows={field === 'summary' ? 4 : field === 'title' ? 1 : 2}
                  maxLength={
                    {
                      title: 100,
                      summary: 2000,
                      conflict: 1000,
                      endingHook: 500,
                    }[field]
                  }
                  value={chapter[field]}
                  showCount
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({
                      ...value,
                      chapters: value.chapters.map((item, n) =>
                        n === index
                          ? { ...item, [field]: event.target.value }
                          : item,
                      ),
                    })
                  }
                />
              </label>
            ),
          )}
        </section>
      ))}
    </div>
  );
}
