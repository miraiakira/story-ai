'use client';

import { useEffect, useRef, useState } from 'react';
import { Textarea } from '@ui-sdk/react/textarea';
import { Button, ChoiceSelect } from '../../components/ui/controls';
import { InlineAlert } from '../../components/ui/presentation';
import { StudioDialog } from '../../components/ui/dialog';
import {
  CharacterPortraitRequestSchema,
  CharacterPortraitResultSchema,
  type CharacterPortrait as Portrait,
  type StoryCharacter,
} from '@storyforge/ai/schemas';
import { api, errorMessage } from '../../components/api';
import { CharacterPortrait } from './character-portrait';

const defaultPortrait: Portrait = {
  face: 'oval',
  hair: 'sidePart',
  eyewear: 'none',
  expression: 'calm',
};
const optionalDefaults = {
  presentation: 'neutral',
  age: 'unspecified',
  facialHair: 'none',
} as const;
const fields = [
  {
    key: 'presentation',
    label: '性别呈现',
    choices: { neutral: '中性', feminine: '女性', masculine: '男性' },
  },
  {
    key: 'age',
    label: '年龄感',
    choices: {
      unspecified: '未指定',
      child: '儿童',
      young: '青少年',
      adult: '成年',
      older: '年长',
    },
  },
  {
    key: 'face',
    label: '脸型',
    choices: { round: '圆脸', oval: '鹅蛋脸', square: '方脸' },
  },
  {
    key: 'hair',
    label: '发型',
    choices: {
      cropped: '短发',
      sidePart: '侧分',
      fringe: '刘海',
      long: '长发',
      bald: '光头',
      bob: '齐耳短发',
      tied: '束发',
      curly: '卷发',
    },
  },
  {
    key: 'facialHair',
    label: '胡须',
    choices: {
      none: '无',
      mustache: '八字胡',
      beard: '络腮胡',
      stubble: '胡茬',
    },
  },
  {
    key: 'eyewear',
    label: '眼镜',
    choices: { none: '无', round: '圆框', square: '方框' },
  },
  {
    key: 'expression',
    label: '表情',
    choices: { calm: '平静', smile: '微笑', serious: '严肃' },
  },
] as const;

export function PortraitDialog({
  projectId,
  character,
  onApply,
  onClose,
}: {
  projectId: string;
  character: StoryCharacter;
  onApply: (portrait: Portrait | undefined, description?: string) => void;
  onClose: () => void;
}) {
  const [portrait, setPortrait] = useState(
    character.portrait ?? defaultPortrait,
  );
  const [loadingSource, setLoadingSource] = useState<
    'manuscript' | 'description' | null
  >(null);
  const loading = loadingSource !== null;
  const [description, setDescription] = useState(
    character.portraitDescription ?? '',
  );
  const [suggestionNote, setSuggestionNote] = useState('');
  const [suggestionError, setSuggestionError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const suggest = async (source: 'manuscript' | 'description') => {
    if (pending.current) return;
    const input = CharacterPortraitRequestSchema.safeParse(
      source === 'manuscript'
        ? { mode: 'manuscript', name: character.name, role: character.role }
        : { description },
    );
    if (!input.success) return;
    const controller = new AbortController();
    pending.current = controller;
    setSuggestionError('');
    setSuggestionNote('');
    setLoadingSource(source);
    try {
      const result = await api(
        `/api/projects/${projectId}/proposal/portrait`,
        CharacterPortraitResultSchema,
        {
          method: 'POST',
          body: JSON.stringify(input.data),
          signal: controller.signal,
        },
      );
      if (!controller.signal.aborted) {
        const matched = fields.filter(
          ({ key }) => result.suggestion[key] !== undefined,
        );
        const changed = matched.filter(
          ({ key }) =>
            result.suggestion[key] !==
            { ...optionalDefaults, ...portrait }[key],
        );
        const sourceLabel = result.chapterNumbers.length
          ? `已检查第 ${result.chapterNumbers.join('、')} 章的相关片段。`
          : '';
        const summary = changed.length
          ? `预览已更新（${changed.map(({ label }) => label).join('、')}）。`
          : matched.length
            ? `匹配到${matched.map(({ label }) => label).join('、')}，与当前预览相同。`
            : '没有匹配到可绘制的外貌特征，可以手动调整。';
        if (changed.length)
          setPortrait((current) => ({ ...current, ...result.suggestion }));
        setSuggestionNote(
          `${result.provider === 'mock' ? '本次为模拟匹配。' : 'DeepSeek 已完成匹配。'}${sourceLabel}${summary}`,
        );
      }
    } catch (error) {
      if (!controller.signal.aborted) setSuggestionError(errorMessage(error));
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setLoadingSource(null);
    }
  };

  return (
    <StudioDialog
      title={
        character.name.trim() ? `编辑 ${character.name} 的画像` : '编辑人物画像'
      }
      onClose={onClose}
      actions={
        <>
          {character.portrait && (
            <Button
              data-variant="danger"
              disabled={loading}
              onClick={() => onApply(undefined)}
            >
              移除画像
            </Button>
          )}
          <Button onClick={onClose}>取消</Button>
          <Button
            data-variant="primary"
            disabled={loading}
            onClick={() => onApply(portrait, description.trim() || undefined)}
          >
            应用画像
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 items-start gap-5 py-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-40">
          <CharacterPortrait name={character.name} portrait={portrait} />
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {fields.map(({ key, label, choices }) => (
              <div key={key} className="min-w-0">
                <div className="mb-1 text-sm">{label}</div>
                <ChoiceSelect
                  label={label}
                  className="w-full"
                  disabled={loading}
                  value={{ ...optionalDefaults, ...portrait }[key]}
                  items={Object.entries(choices).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                  onValueChange={(value) =>
                    setPortrait((current) => ({ ...current, [key]: value }))
                  }
                />
              </div>
            ))}
          </div>
          <p className="text-xs text-muted">
            应用后，保存正式提案即可保留画像。
          </p>
        </div>
      </div>
      <div className="space-y-3 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => void suggest('manuscript')}
            busy={loadingSource === 'manuscript'}
            disabled={!character.name.trim() || loadingSource === 'description'}
          >
            从正文提取外貌
          </Button>
          <span className="text-xs text-muted">
            {character.name.trim()
              ? '使用当前大纲版本的已保存章节。'
              : '填写人物姓名后可从正文提取。'}
          </span>
        </div>
        <label className="block space-y-1">
          <span>外貌描述（可选）</span>
          <Textarea
            rows={2}
            maxLength={300}
            placeholder="例如：年轻女性，齐耳短发，戴圆框眼镜，微笑。"
            value={description}
            disabled={loading}
            onValueChange={(text) => {
              setDescription(text);
              setSuggestionNote('');
              setSuggestionError('');
            }}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            onClick={() => void suggest('description')}
            busy={loadingSource === 'description'}
            disabled={!description.trim() || loadingSource === 'manuscript'}
          >
            按描述匹配外貌
          </Button>
          <span className="text-xs text-muted">
            AI 只匹配描述中提到的预设特征。
          </span>
        </div>
        {suggestionNote && (
          <p role="status" className="text-sm text-muted">
            {suggestionNote}
          </p>
        )}
        {suggestionError && (
          <InlineAlert
            type="error"
            title="画像建议生成失败"
            description={suggestionError}
          />
        )}
      </div>
    </StudioDialog>
  );
}
