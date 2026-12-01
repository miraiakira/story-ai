'use client';

import { useMemo } from 'react';
import { Input } from 'antd';
import type { ChapterWritingConstraints } from '@storyforge/ai/chapter-schemas';
import type { StoryFact } from '@storyforge/ai/schemas';
import { ChapterReferenceInput } from './chapter-requirements-input';

const fields = [
  {
    key: 'requiredEvents',
    label: '本章必写事件',
    limit: 600,
    placeholder: '例如：她必须当面从父亲手中拿到原表。',
  },
  {
    key: 'continuityFacts',
    label: '必须保持的剧情事实',
    limit: 1000,
    placeholder: '例如：原表仍在父亲手里，护士只知道桥已封。',
  },
  {
    key: 'endingBeat',
    label: '结尾落点',
    limit: 300,
    placeholder: '例如：她打开广播，以自己的名字报告水位。',
  },
] as const satisfies ReadonlyArray<{
  key: keyof ChapterWritingConstraints;
  label: string;
  limit: number;
  placeholder: string;
}>;

export function ChapterWritingConstraintsFields({
  value,
  facts,
  disabled,
  onChange,
}: {
  value: ChapterWritingConstraints | undefined;
  facts: StoryFact[];
  disabled: boolean;
  onChange: (key: keyof ChapterWritingConstraints, text: string) => void;
}) {
  const count = fields.filter(({ key }) => value?.[key]?.trim()).length;
  const references = useMemo(
    () =>
      facts.map((fact) => ({
        id: fact.id,
        label: fact.title,
        description: fact.content,
        insertion: `${fact.content} `,
      })),
    [facts],
  );
  return (
    <details className="rounded-lg border border-line bg-paper/50 px-3 py-2.5">
      <summary className="cursor-pointer font-medium focus-visible:outline-2 focus-visible:outline-accent">
        写作约束{' '}
        <span className="ml-1 text-xs font-normal text-muted">
          {count ? `已设 ${count} 项` : '可选'}
        </span>
      </summary>
      <div className="mt-3 space-y-4">
        {fields.map(({ key, label, limit, placeholder }) =>
          key === 'continuityFacts' ? (
            <ChapterReferenceInput
              key={key}
              label={label}
              placeholder={
                references.length ? '输入 @ 搜索并插入剧情事实' : placeholder
              }
              references={references}
              maxLength={limit}
              disabled={disabled}
              value={value?.[key] ?? ''}
              onChange={(text) => onChange(key, text)}
            />
          ) : (
            <label key={key} className="block space-y-1.5">
              <span>{label}</span>
              <Input.TextArea
                value={value?.[key] ?? ''}
                onChange={(event) => onChange(key, event.target.value)}
                rows={2}
                maxLength={limit}
                showCount
                placeholder={placeholder}
                disabled={disabled}
              />
            </label>
          ),
        )}
      </div>
    </details>
  );
}

export function ChapterWritingConstraintsSummary({
  value,
}: {
  value: ChapterWritingConstraints;
}) {
  return (
    <dl className="space-y-2">
      {fields.map(({ key, label }) =>
        value[key] ? (
          <div key={key}>
            <dt className="text-xs font-semibold text-muted">{label}</dt>
            <dd className="whitespace-pre-wrap break-words">{value[key]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}
