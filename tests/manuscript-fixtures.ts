import type { SavedOutline } from '../packages/ai/src/outline-schemas';
import type { SavedChapterText } from '../packages/ai/src/chapter-schemas';
import type { ManuscriptSelection } from '../packages/ai/src/manuscript-schemas';
import { mockOutline } from '../packages/ai/src/mock-outline';
import {
  savedOutline,
  savedText,
  projectId,
  outlineId,
  proposal,
} from './chapter-fixtures';
export { projectId, outlineId, proposal };
export const selection: ManuscriptSelection = {
  projectId,
  outlineId,
  outlineVersion: 1,
};
export const readAt = '2026-11-17T12:00:00.000Z';
export function manuscriptOutline(
  count = 3,
  version = 1,
  title = '所选版本的小说标题',
): SavedOutline {
  const generationInput = {
    chapterCount: count,
    additionalRequirements: '保留章节悬念',
  };
  return {
    ...savedOutline,
    generationInput,
    content: { ...mockOutline({ ...savedOutline, generationInput }), title },
    version,
  };
}
export function manuscriptText(
  number: number,
  outline: SavedOutline = manuscriptOutline(),
  body = `第${number}章第一段。\n\n第${number}章第二段。`,
): SavedChapterText {
  return {
    ...savedText,
    id: `aef2ec27-884f-4c3e-9059-81f77e88${(outline.version * 100 + number).toString(16).padStart(4, '0')}`,
    sourceOutlineId: outline.id,
    sourceOutlineVersion: outline.version,
    chapterNumber: number,
    sourceProposalId: outline.sourceProposalId,
    sourceProposalVersion: outline.sourceProposalVersion,
    sourceSnapshot: {
      ...savedText.sourceSnapshot,
      sourceOutlineId: outline.id,
      sourceOutlineVersion: outline.version,
      chapterNumber: number,
      sourceOutlineContent: outline.content,
      sourceOutlineGenerationInput: outline.generationInput,
      sourceProposalId: outline.sourceProposalId,
      sourceProposalVersion: outline.sourceProposalVersion,
      sourceProposalContent: outline.sourceProposalContent,
      continuity:
        number === 1
          ? { mode: 'none' }
          : {
              mode: 'manual',
              text: '这是用户提供的合法前文背景，不是已保存正文。',
            },
    },
    content: { title: `人工正文标题${number}`, body },
  };
}
export const manuscriptInput = () => ({
  selection,
  projectTitle: '当前作品项目标题',
  currentOutline: manuscriptOutline(),
  currentProposalId: proposal.id,
  currentProposalVersion: 1,
  texts: [manuscriptText(1), manuscriptText(3)],
  readAt,
});
