'use client';
import { useState } from 'react';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs';
import { Input } from '@ui-sdk/react/input';
import { Textarea } from '@ui-sdk/react/textarea';
import { Button, CountedTextarea } from '../../components/ui/controls';
import type { StoryProposal } from '@storyforge/ai/schemas';
import { CharacterPortrait } from './character-portrait';
import { PortraitDialog } from './portrait-dialog';
export function ProposalEditor({
  projectId,
  value,
  onChange,
  disabled,
}: {
  projectId: string;
  value: StoryProposal;
  onChange: (value: StoryProposal) => void;
  disabled: boolean;
}) {
  const [portraitIndex, setPortraitIndex] = useState<number | null>(null);
  const portraitCharacter =
    portraitIndex === null ? null : value.characters[portraitIndex];
  const field = (
    key: 'title' | 'genre' | 'logline' | 'theme',
    label: string,
    max: number,
    rows = 2,
  ) => {
    const input = {
      value: value[key],
      maxLength: max,
      disabled,
      onValueChange: (text: string) => onChange({ ...value, [key]: text }),
    };
    return (
      <label
        className={`block min-w-0 space-y-2 ${rows > 1 ? 'proposal-field-wide' : ''}`}
        key={key}
      >
        <span>{label}</span>
        {rows === 1 ? (
          <Input {...input} />
        ) : (
          <CountedTextarea {...input} rows={rows} />
        )}
      </label>
    );
  };
  const overview = (
    <div className="proposal-overview grid gap-x-4 gap-y-5 pb-2">
      {field('title', '提案标题', 100, 1)}
      {field('genre', '题材', 50, 1)}
      {field('logline', '一句话故事', 500)}
      {field('theme', '主题', 1000)}
    </div>
  );
  const characters = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted">
          {value.characters.length} / 12 人物
        </span>
        <Button
          disabled={disabled || value.characters.length >= 12}
          onClick={() =>
            onChange({
              ...value,
              characters: [
                ...value.characters,
                { name: '', role: '', motivation: '' },
              ],
            })
          }
        >
          新增人物
        </Button>
      </div>
      {value.characters.map((character, i) => (
        <section
          key={i}
          className="overflow-hidden rounded-xl border border-line"
        >
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper/60 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              {character.portrait && (
                <div className="w-14 shrink-0">
                  <CharacterPortrait
                    name={character.name}
                    portrait={character.portrait}
                  />
                </div>
              )}
              <h3 className="min-w-0 break-words font-medium">
                {character.name.trim() || `人物 ${i + 1}`}
              </h3>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={disabled}
                data-size="small"
                onClick={() => setPortraitIndex(i)}
              >
                {character.portrait ? '编辑画像' : '添加画像'}
              </Button>
              <Button
                disabled={disabled || value.characters.length <= 1}
                data-size="small"
                onClick={() =>
                  onChange({
                    ...value,
                    characters: value.characters.filter((_, n) => n !== i),
                  })
                }
              >
                删除人物
              </Button>
            </div>
          </header>
          <div className="proposal-character-fields grid gap-4 p-4">
            {(['name', 'role', 'motivation'] as const).map((key) => (
              <label
                key={key}
                className={`block min-w-0 space-y-1 ${key === 'motivation' ? 'proposal-field-wide' : ''}`}
              >
                <span>
                  {
                    { name: '姓名', role: '角色定位', motivation: '人物动机' }[
                      key
                    ]
                  }
                </span>
                <Textarea
                  rows={key === 'motivation' ? 2 : 1}
                  value={character[key]}
                  maxLength={key === 'motivation' ? 1000 : 100}
                  disabled={disabled}
                  onValueChange={(text) =>
                    onChange({
                      ...value,
                      characters: value.characters.map((c, n) =>
                        n === i ? { ...c, [key]: text } : c,
                      ),
                    })
                  }
                />
              </label>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
  const acts = (
    <div className="space-y-4">
      {value.acts.map((act, i) => (
        <section
          key={act.actNumber}
          className="space-y-3 rounded-xl bg-paper p-4"
        >
          <h3 className="font-editorial text-lg font-semibold">
            第 {act.actNumber} 幕
          </h3>
          {(['title', 'summary'] as const).map((key) => (
            <label key={key} className="block space-y-1">
              <span>{key === 'title' ? '幕标题' : '幕摘要'}</span>
              <Textarea
                value={act[key]}
                maxLength={key === 'title' ? 100 : 3000}
                rows={key === 'title' ? 1 : 4}
                disabled={disabled}
                onValueChange={(text) => {
                  const updatedActs = structuredClone(value.acts);
                  updatedActs[i][key] = text;
                  onChange({ ...value, acts: updatedActs });
                }}
              />
            </label>
          ))}
        </section>
      ))}
    </div>
  );
  return (
    <>
      <Tabs defaultValue="overview">
        <TabsList aria-label="提案编辑分区">
          <TabsTab value="overview">提案概览</TabsTab>
          <TabsTab value="characters">人物</TabsTab>
          <TabsTab value="acts">三幕结构</TabsTab>
        </TabsList>
        <TabsPanel value="overview">{overview}</TabsPanel>
        <TabsPanel value="characters">{characters}</TabsPanel>
        <TabsPanel value="acts">{acts}</TabsPanel>
      </Tabs>
      {portraitCharacter && (
        <PortraitDialog
          projectId={projectId}
          character={portraitCharacter}
          onClose={() => setPortraitIndex(null)}
          onApply={(portrait, portraitDescription) => {
            onChange({
              ...value,
              characters: value.characters.map((character, index) =>
                index === portraitIndex
                  ? { ...character, portrait, portraitDescription }
                  : character,
              ),
            });
            setPortraitIndex(null);
          }}
        />
      )}
    </>
  );
}
