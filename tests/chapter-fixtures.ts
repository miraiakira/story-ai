import {
  ChapterSourceSchema,
  deriveChapterStatus,
  type ChapterIdentity,
  type ChapterSource,
} from '../packages/ai/src/chapter-schemas';
import { mockChapter } from '../packages/ai/src/mock-chapter';
import {
  outline,
  source as outlineSource,
  projectId,
  outlineId,
  proposal,
} from './outline-fixtures';
export { projectId, outlineId, proposal };
export const identity: ChapterIdentity = {
  projectId,
  outlineId,
  outlineVersion: 1,
  chapterNumber: 1,
};
export const savedOutline = {
  ...outlineSource,
  id: outlineId,
  projectId,
  content: outline,
  version: 1,
  createdAt: proposal.createdAt,
  updatedAt: proposal.updatedAt,
};
export const request = {
  targetCharacters: 1500,
  additionalRequirements: '',
  continuity: { mode: 'none' as const },
};
export function makeSource(
  chapterNumber = 1,
  continuity?: ChapterSource['continuity'],
): ChapterSource {
  return ChapterSourceSchema.parse({
    schemaVersion: 1,
    projectId,
    sourceOutlineId: outlineId,
    sourceOutlineVersion: 1,
    chapterNumber,
    sourceOutlineContent: outline,
    sourceOutlineGenerationInput: outlineSource.generationInput,
    sourceProposalId: outlineSource.sourceProposalId,
    sourceProposalVersion: outlineSource.sourceProposalVersion,
    sourceProposalContent: outlineSource.sourceProposalContent,
    generationInput: { targetCharacters: 1500, additionalRequirements: '' },
    continuity:
      continuity ??
      (chapterNumber === 1
        ? { mode: 'none' }
        : {
            mode: 'manual',
            text: '这是一段用户明确提供的前文背景，并非已保存的上一章。',
          }),
  });
}
export const source = makeSource();
export const content = mockChapter(source);
export function makeSaved(chapterNumber = 1) {
  const snapshot = makeSource(chapterNumber);
  return {
    id: `aef2ec27-884f-4c3e-9059-${String(81_000_000_0160 + chapterNumber).padStart(12, '0')}`,
    projectId,
    sourceOutlineId: outlineId,
    sourceOutlineVersion: 1,
    chapterNumber,
    sourceProposalId: snapshot.sourceProposalId,
    sourceProposalVersion: snapshot.sourceProposalVersion,
    sourceSnapshot: snapshot,
    content: mockChapter(snapshot),
    version: 1,
    createdAt: proposal.createdAt,
    updatedAt: proposal.updatedAt,
  };
}
export const savedText = makeSaved();
export const runId = 'aef2ec27-884f-4c3e-9059-81f77e889167';
export const currentStatus = deriveChapterStatus(identity, source, {
  currentOutlineId: outlineId,
  currentOutlineVersion: 1,
  currentProposalId: proposal.id,
  currentProposalVersion: 1,
  currentPreviousTextId: null,
  currentPreviousTextVersion: null,
  canGenerate: true,
});
