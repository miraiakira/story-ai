'use client';

import { useId, useMemo, useState } from 'react';
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
  type TriggerDefinition,
  type TriggerMenuDataItem,
} from '@ui-sdk/react/trigger-menu';

type Reference = {
  id: string;
  label: string;
  insertion: string;
  description?: string;
};

export function ChapterRequirementsInput({
  references,
  disabled,
  value,
  onChange,
}: {
  references?: string[];
  disabled: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const choices = useMemo(
    () =>
      [...new Set(references)].map((label) => ({
        id: label,
        label,
        insertion: `@${label} `,
      })),
    [references],
  );
  return (
    <ChapterReferenceInput
      label="本次补充要求（最多1000字符）"
      placeholder={
        choices.length ? '输入 @ 引用人物、设定或前序章节大纲' : undefined
      }
      references={choices}
      maxLength={1000}
      disabled={disabled}
      value={value}
      onChange={onChange}
    />
  );
}

export function ChapterReferenceInput({
  label,
  placeholder,
  references,
  maxLength,
  disabled,
  value,
  onChange,
}: {
  label: string;
  placeholder?: string;
  references: Reference[];
  maxLength: number;
  disabled: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [limitReached, setLimitReached] = useState(false);
  const triggers = useMemo<TriggerDefinition[]>(() => {
    if (disabled || !references.length) return [];
    const items = references.map(({ id, label }) => ({ value: id, label }));
    return [
      { char: '@', boundary: 'anywhere', maxLength: 120, spaces: true, items },
    ];
  }, [disabled, references]);
  const referencesById = useMemo(
    () => new Map(references.map((reference) => [reference.id, reference])),
    [references],
  );

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block">
        {label}
      </label>
      <TriggerMenu
        triggers={triggers}
        onSelect={(id, details) => {
          const { start, end } = details.match;
          const insertion = referencesById.get(id)?.insertion;
          if (disabled || !insertion) {
            details.preventDefault();
            return;
          }
          const exceedsLimit =
            value.length - (end - start) + insertion.length > maxLength;
          setLimitReached(exceedsLimit);
          if (exceedsLimit) details.preventDefault();
          else details.insert(insertion);
        }}
      >
        <TriggerMenuInput
          id={id}
          aria-describedby={`${id}-count`}
          className="block w-full resize-y rounded-md border border-line bg-surface px-3 py-1.5 text-sm focus:border-accent focus:outline-2 focus:outline-selection disabled:cursor-not-allowed disabled:bg-paper disabled:text-muted"
          placeholder={placeholder}
          rows={3}
          maxLength={maxLength}
          disabled={disabled}
          value={value}
          onInput={(event) => {
            setLimitReached(false);
            onChange(event.currentTarget.value);
          }}
        />
        <TriggerMenuStatus className="sr-only">
          {({ count }) =>
            count ? `${count} 项引用，使用方向键选择` : '没有匹配的引用'
          }
        </TriggerMenuStatus>
        <TriggerMenuContent className="z-50 max-h-56 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-md border border-line bg-surface p-1 text-sm text-ink shadow-lg">
          <TriggerMenuEmpty className="px-3 py-2 text-muted">
            没有匹配的引用
          </TriggerMenuEmpty>
          <TriggerMenuList>
            {(state) =>
              (state.items as TriggerMenuDataItem[]).map(({ value, label }) => (
                <TriggerMenuItem
                  key={value}
                  value={value}
                  label={label}
                  className="cursor-pointer break-words rounded px-3 py-2 data-highlighted:bg-selection"
                >
                  {label}
                  {referencesById.get(value)?.description && (
                    <span className="mt-0.5 block max-w-80 truncate text-xs text-muted">
                      {referencesById.get(value)?.description}
                    </span>
                  )}
                </TriggerMenuItem>
              ))
            }
          </TriggerMenuList>
        </TriggerMenuContent>
      </TriggerMenu>
      <div id={`${id}-count`} className="text-right text-sm text-muted">
        {value.length} / {maxLength}
      </div>
      {limitReached && (
        <p role="status" className="text-sm text-red-700">
          插入这条引用会超过{maxLength}字符，请先缩短当前内容。
        </p>
      )}
    </div>
  );
}
