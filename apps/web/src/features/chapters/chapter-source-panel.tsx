'use client';
import { Badge, InlineAlert } from '../../components/ui/presentation';
import type {
  ChapterSource,
  ChapterStatus,
} from '@storyforge/ai/chapter-schemas';
import { ChapterWritingConstraintsSummary } from './chapter-writing-constraints';
export function ChapterSourcePanel({
  status,
  source,
}: {
  status: ChapterStatus;
  source: ChapterSource | null;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Badge>来源大纲 v{status.sourceOutlineVersion}</Badge>
        <Badge>
          当前大纲{' '}
          {status.currentOutlineVersion === null
            ? '不存在'
            : `v${status.currentOutlineVersion}`}
        </Badge>
        <Badge>继承提案 v{status.sourceProposalVersion}</Badge>
        <Badge>
          当前提案{' '}
          {status.currentProposalVersion === null
            ? '不存在'
            : `v${status.currentProposalVersion}`}
        </Badge>
      </div>
      {status.outlineOutdated && (
        <InlineAlert
          type="warning"
          title="这是旧大纲来源的章节"
          description="正文和来源快照保留，可以编辑保存；不能基于旧身份重新生成。新版本同号章节是独立的创作空间。"
        />
      )}
      {status.proposalOutdated && (
        <InlineAlert
          type="warning"
          title="来源提案已更新"
          description="本章仍使用大纲继承的原提案人物和主题，不混入最新提案内容。"
        />
      )}
      {status.continuityOutdated && (
        <InlineAlert
          type="warning"
          title="上一章正文已更新"
          description="本章保留写作时使用的前文及其版本。"
        />
      )}
      {source && (
        <details className="rounded-lg border border-line p-3 text-sm">
          <summary>查看编辑稿的来源与前文快照</summary>
          <div className="mt-3 space-y-3">
            <p className="break-all text-xs text-muted">
              大纲 {source.sourceOutlineId} / v{source.sourceOutlineVersion} /
              第{source.chapterNumber}章 · 提案 {source.sourceProposalId} / v
              {source.sourceProposalVersion}
            </p>
            <p>
              目标 {source.generationInput.targetCharacters} 字符；补充要求：
              {source.generationInput.additionalRequirements || '无'}
            </p>
            <p>
              大纲补充要求：
              {source.sourceOutlineGenerationInput.additionalRequirements ||
                '无'}
            </p>
            {source.revision && (
              <p className="whitespace-pre-wrap break-words">
                基于正文 v{source.revision.baseVersion} 改稿 ·{' '}
                {source.revision.instructions}
              </p>
            )}
            {source.generationInput.writingConstraints && (
              <ChapterWritingConstraintsSummary
                value={source.generationInput.writingConstraints}
              />
            )}
            {source.continuity.mode === 'none' ? (
              <p>第一章，无前文。</p>
            ) : source.continuity.mode === 'outline_only' ? (
              <p>依据章节大纲起稿，未关联上一章正文。</p>
            ) : source.continuity.mode === 'manual' ? (
              <>
                <p>用户提供的前文/背景（不是已保存正文）：</p>
                <p className="whitespace-pre-wrap">{source.continuity.text}</p>
              </>
            ) : (
              <>
                <p>
                  前章正文 v{source.continuity.previousTextVersion} ·{' '}
                  {source.continuity.truncated
                    ? '截取末尾4000字符'
                    : '完整正文'}
                </p>
                <p className="break-all text-xs text-muted">
                  前章正文 ID：{source.continuity.previousTextId}
                </p>
                <p className="whitespace-pre-wrap">
                  {source.continuity.excerpt}
                </p>
              </>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
