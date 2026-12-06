import { z } from 'zod';
import {
  BriefSchema,
  CandidateSchema,
  SavedProposalSchema,
  type Brief,
} from '@storyforge/ai/schemas';
import {
  OutlineCandidateSchema,
  OutlineGenerationInputSchema,
  OutlineStateSchema,
  type SavedOutline,
} from '@storyforge/ai/outline-schemas';
import {
  ChapterCandidateSchema,
  ChapterListSchema,
  ChapterParametersSchema,
  ChapterTextStateSchema,
  chapterKey,
  chapterUrl,
} from '@storyforge/ai/chapter-schemas';
import {
  ManuscriptSnapshotSchema,
  manuscriptVersionKey,
} from '@storyforge/ai/manuscript-schemas';
import { api } from '../../components/api';

const proposalResponse = z.object({ proposal: SavedProposalSchema.nullable() });
const projectUrl = (projectId: string) => `/api/projects/${projectId}`;

async function readChapters(outline: SavedOutline, signal?: AbortSignal) {
  const result = await api(
    `${projectUrl(outline.projectId)}/chapters`,
    ChapterListSchema,
    { signal },
  );
  if (
    result.currentOutline?.id !== outline.id ||
    result.currentOutline.version !== outline.version ||
    result.currentChapters.length !== outline.content.chapters.length ||
    result.currentChapters.some(
      ({ identity }, index) =>
        identity.projectId !== outline.projectId ||
        identity.outlineId !== outline.id ||
        identity.outlineVersion !== outline.version ||
        identity.chapterNumber !== index + 1,
    )
  )
    throw new Error('正式大纲已变化，请重新读取进度后继续。');
  return result.currentChapters;
}

export async function readDraftSetup(projectId: string, signal?: AbortSignal) {
  const base = projectUrl(projectId);
  const [{ proposal }, outlineState] = await Promise.all([
    api(`${base}/proposal`, proposalResponse, { signal }),
    api(`${base}/outline`, OutlineStateSchema, { signal }),
  ]);
  if (
    (proposal?.id ?? null) !== outlineState.currentProposalId ||
    (proposal?.version ?? null) !== outlineState.currentProposalVersion
  )
    throw new Error('正式提案已变化，请重新读取进度后继续。');
  const chapters = outlineState.outline
    ? await readChapters(outlineState.outline, signal)
    : [];
  return {
    proposal,
    outline: outlineState.outline,
    outdated: outlineState.isOutdated,
    chapters,
  };
}

export type DraftSetup = Awaited<ReturnType<typeof readDraftSetup>>;
export type DraftOptions = {
  storyIdea: string;
  genre: string;
  styleRequirements: string;
  chapterCount: number | null;
  targetCharacters: number | null;
};
export type DraftProgress = { label: string; saved: number; total: number };

export async function generateDraft(
  projectId: string,
  options: DraftOptions,
  {
    onProgress,
    shouldPause,
    signal,
  }: {
    onProgress: (progress: DraftProgress) => void;
    shouldPause: () => boolean;
    signal: AbortSignal;
  },
) {
  const base = projectUrl(projectId);
  const setup = await readDraftSetup(projectId, signal);
  if (shouldPause()) return null;
  if (setup.outdated)
    throw new Error(
      '提案已更新。请在小说大纲中确认并采用新版大纲，再继续成稿。',
    );

  let { proposal, outline, chapters } = setup;
  const chapterCount = outline?.content.chapters.length ?? options.chapterCount;
  const targetCharacters = ChapterParametersSchema.shape.targetCharacters.parse(
    outline?.generationInput.targetChapterCharacters ??
      options.targetCharacters,
  );
  let saved = chapters.filter(({ textId }) => textId !== null).length;
  const generationInput = OutlineGenerationInputSchema.parse({
    chapterCount,
    targetChapterCharacters: targetCharacters,
    additionalRequirements:
      proposal?.brief.styleRequirements ?? options.styleRequirements,
  });
  const total = generationInput.chapterCount;
  const progress = (label: string) => onProgress({ label, saved, total });

  if (!proposal) {
    const brief: Brief = BriefSchema.parse({
      storyIdea: options.storyIdea,
      genre: options.genre,
      styleRequirements: options.styleRequirements,
      targetLength: `${total} 章，每章约 ${targetCharacters} 字符`,
    });
    progress('正在构思故事提案');
    const candidate = await api(`${base}/proposal/generate`, CandidateSchema, {
      method: 'POST',
      body: JSON.stringify(brief),
      signal,
    });
    proposal = await api(`${base}/proposal`, SavedProposalSchema, {
      method: 'PUT',
      body: JSON.stringify({
        brief: candidate.brief,
        content: candidate.candidates[0].content,
        expectedVersion: null,
      }),
      signal,
    });
    progress('故事提案已保存');
    if (shouldPause()) return null;
  }

  if (!outline) {
    progress('正在规划章节和结局');
    const candidate = await api(
      `${base}/outline/generate`,
      OutlineCandidateSchema,
      {
        method: 'POST',
        body: JSON.stringify(generationInput),
        signal,
      },
    );
    if (
      candidate.isOutdated ||
      candidate.sourceProposalId !== proposal.id ||
      candidate.sourceProposalVersion !== proposal.version
    )
      throw new Error('生成大纲时提案已更新，请重新读取进度后继续。');
    const state = await api(`${base}/outline`, OutlineStateSchema, {
      method: 'PUT',
      body: JSON.stringify({
        content: candidate.content,
        source: {
          mode: 'generation',
          generationRunId: candidate.generationRunId,
        },
        expectedVersion: null,
      }),
      signal,
    });
    if (!state.outline || state.isOutdated)
      throw new Error('生成大纲时提案已更新，请重新读取进度后继续。');
    outline = state.outline;
    progress('大纲已保存');
    if (shouldPause()) return null;
    chapters = await readChapters(outline, signal);
  }

  for (const chapter of chapters) {
    if (shouldPause()) return null;
    if (chapter.textId !== null) continue;
    const identity = chapter.identity;
    const url = chapterUrl(identity);
    progress(`正在写第 ${identity.chapterNumber} 章《${chapter.title}》`);
    const candidate = await api(`${url}/generate`, ChapterCandidateSchema, {
      method: 'POST',
      body: JSON.stringify({
        targetCharacters,
        additionalRequirements: proposal.brief.styleRequirements,
        continuity: {
          mode: identity.chapterNumber === 1 ? 'none' : 'previous_saved',
        },
      }),
      signal,
    });
    if (
      chapterKey(candidate.identity) !== chapterKey(identity) ||
      candidate.status.isOutdated
    )
      throw new Error('生成时来源已改变，请重新读取进度后继续。');
    const result = await api(url, ChapterTextStateSchema, {
      method: 'PUT',
      body: JSON.stringify({
        content: candidate.content,
        source: {
          mode: 'generation',
          generationRunId: candidate.generationRunId,
        },
        expectedVersion: null,
      }),
      signal,
    });
    if (!result.text || chapterKey(result.identity) !== chapterKey(identity))
      throw new Error('正文保存结果与当前章节不一致，请重新读取进度。');
    saved += 1;
    progress(`第 ${identity.chapterNumber} 章已保存`);
    if (result.status.isOutdated)
      throw new Error('已保存本章，但写作时采用的来源有更新，请核对后续写。');
  }
  progress('正在汇总整稿');
  const result = await api(
    `${base}/outlines/${outline.id}/versions/${outline.version}/manuscript`,
    ManuscriptSnapshotSchema,
    { signal },
  );
  if (
    !result.isComplete ||
    result.selection.projectId !== projectId ||
    manuscriptVersionKey(result.selection) !==
      manuscriptVersionKey({
        outlineId: outline.id,
        outlineVersion: outline.version,
      })
  )
    throw new Error('整稿校验未通过，已保存的正文可在小说正文工作区查看。');
  return result.selection;
}
