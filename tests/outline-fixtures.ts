import { mockProposal } from '../packages/ai/src/mock';
import { mockOutline } from '../packages/ai/src/mock-outline';
import type { OutlineSource } from '../packages/ai/src/outline-schemas';
export const projectId = 'aef2ec27-884f-4c3e-9059-81f77e889160';
export const otherProjectId = 'aef2ec27-884f-4c3e-9059-81f77e889161';
export const proposalId = 'aef2ec27-884f-4c3e-9059-81f77e889162';
export const runId = 'aef2ec27-884f-4c3e-9059-81f77e889163';
export const outlineId = 'aef2ec27-884f-4c3e-9059-81f77e889164';
export const brief = {
  storyIdea: '一个修复旧钟表的人收到来自未来的信件',
  genre: '科幻',
  targetLength: '一万字',
  styleRequirements: '',
};
export const proposal = {
  id: proposalId,
  projectId,
  brief,
  content: mockProposal(brief),
  version: 1,
  createdAt: '2026-11-15T00:00:00.000Z',
  updatedAt: '2026-11-15T00:00:00.000Z',
};
export const parameters = {
  chapterCount: 5,
  additionalRequirements: '结尾保留悬念',
};
export const source: OutlineSource = {
  sourceProposalId: proposal.id,
  sourceProposalVersion: proposal.version,
  sourceProposalContent: proposal.content,
  generationInput: parameters,
};
export const outline = mockOutline(source);
