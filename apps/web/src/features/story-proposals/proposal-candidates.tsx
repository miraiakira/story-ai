'use client';
import { Button } from '../../components/ui/controls';
import {
  Badge,
  Card,
  EmptyState,
  InlineAlert,
} from '../../components/ui/presentation';
import type { Candidate } from '@storyforge/ai/schemas';
export function ProposalCandidates({
  batch,
  selectedIndex,
  onSelect,
  onAdopt,
  disabled,
}: {
  batch: Candidate | null;
  selectedIndex: number | null;
  onSelect: (index: number) => void;
  onAdopt: () => void;
  disabled: boolean;
}) {
  const selected =
    selectedIndex === null ? null : batch?.candidates[selectedIndex];
  return (
    <Card title="故事方案">
      {!batch ? (
        <EmptyState description="一次生成三个方向，选择后再采用，不会自动保存" />
      ) : (
        <div className="space-y-5">
          <Badge color={batch.provider === 'mock' ? 'gold' : 'blue'}>
            {batch.provider === 'mock'
              ? 'Mock 模拟内容 · 非真实 AI'
              : `真实模型 · ${batch.model}`}
          </Badge>
          <p className="text-sm text-muted">
            先比较三个方向，点击查看完整提案。切换预览不会修改编辑区。
          </p>
          <div className="space-y-3" role="group" aria-label="故事候选方案">
            {batch.candidates.map((item, index) => (
              <Button
                data-variant="plain"
                type="button"
                key={index}
                aria-pressed={selectedIndex === index}
                disabled={disabled}
                onClick={() => onSelect(index)}
                className={`w-full space-y-2 rounded-xl border p-4 text-left disabled:opacity-50 ${selectedIndex === index ? 'border-accent bg-selection' : 'border-line hover:bg-paper'}`}
              >
                <div className="text-xs text-accent">
                  方案 {index + 1} · {item.direction}
                  {selectedIndex === index ? ' · 当前预览' : ''}
                </div>
                <h3 className="font-semibold">{item.content.title}</h3>
                <p className="whitespace-pre-wrap text-sm text-muted">
                  {item.content.logline}
                </p>
              </Button>
            ))}
          </div>
          {!selected ? (
            <InlineAlert type="info" title="请选择一个方案查看详情" />
          ) : (
            <section className="space-y-4 border-t border-line pt-5">
              <Badge>{selected.direction}</Badge>
              <h2 className="text-xl font-semibold">
                {selected.content.title}
              </h2>
              <p className="whitespace-pre-wrap">{selected.content.logline}</p>
              <p className="whitespace-pre-wrap">
                <strong>主题：</strong>
                {selected.content.theme}
              </p>
              <div className="space-y-2">
                {selected.content.characters.map((character, index) => (
                  <p key={index} className="whitespace-pre-wrap">
                    <strong>
                      {character.name} · {character.role}
                    </strong>
                    <br />
                    {character.motivation}
                  </p>
                ))}
              </div>
              {selected.content.acts.map((act) => (
                <section key={act.actNumber}>
                  <h3 className="font-medium">
                    第 {act.actNumber} 幕 · {act.title}
                  </h3>
                  <p className="whitespace-pre-wrap text-muted">
                    {act.summary}
                  </p>
                </section>
              ))}
            </section>
          )}
          <details className="text-xs text-muted">
            <summary>这组三个方案的输入快照</summary>
            <pre className="mt-2 whitespace-pre-wrap">
              {JSON.stringify(batch.brief, null, 2)}
            </pre>
          </details>
          <Button
            data-variant="primary"
            data-block="true"
            disabled={disabled || !selected}
            onClick={onAdopt}
          >
            {selectedIndex === null
              ? '选择方案后采用'
              : `采用方案 ${selectedIndex + 1} 到编辑区`}
          </Button>
        </div>
      )}
    </Card>
  );
}
