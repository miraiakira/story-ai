import { describe, expect, it } from 'vitest';
import {
  BriefSchema,
  StoryProposalSchema,
  StoryProposalCandidatesSchema,
} from '../packages/ai/src/schemas';
import { mockProposal, mockCandidates } from '../packages/ai/src/mock';
export const brief = {
  storyIdea: '一个修复旧钟表的人收到来自未来的信件',
  genre: '科幻',
  targetLength: '一万字短篇',
  styleRequirements: '',
};
describe('统一提案与输入校验', () => {
  it('一组恰好三个不同方向，Mock可重复且每份保持同一输入题材', () => {
    const batch = mockCandidates(brief);
    expect(batch.candidates).toHaveLength(3);
    expect(
      new Set(batch.candidates.map((candidate) => candidate.direction)).size,
    ).toBe(3);
    expect(
      new Set(batch.candidates.map((candidate) => candidate.content.logline))
        .size,
    ).toBe(3);
    for (const candidate of batch.candidates)
      expect(candidate.content.genre).toBe(brief.genre);
    expect(mockCandidates(brief)).toEqual(batch);
  });
  it('拒绝不足三个方案、重复方案或其中一份内容非法', () => {
    const batch = mockCandidates(brief);
    expect(
      StoryProposalCandidatesSchema.safeParse({
        candidates: batch.candidates.slice(0, 2),
      }).success,
    ).toBe(false);
    expect(
      StoryProposalCandidatesSchema.safeParse({
        candidates: [
          batch.candidates[0],
          batch.candidates[0],
          batch.candidates[2],
        ],
      }).success,
    ).toBe(false);
    expect(
      StoryProposalCandidatesSchema.safeParse({
        candidates: batch.candidates.map((candidate, index) =>
          index === 1
            ? { ...candidate, content: { ...candidate.content, theme: ' ' } }
            : candidate,
        ),
      }).success,
    ).toBe(false);
  });
  it('合法 Mock 通过并采用输入题材与创意', () => {
    const proposal = mockProposal(brief);
    expect(StoryProposalSchema.parse(proposal).genre).toBe('科幻');
    expect(proposal.logline).toContain(brief.storyIdea);
    expect(mockProposal(brief)).toEqual(proposal);
  });
  it.each([
    (p: ReturnType<typeof mockProposal>) => ({
      ...p,
      acts: p.acts.slice(0, 2),
    }),
    (p: ReturnType<typeof mockProposal>) => ({
      ...p,
      acts: [p.acts[1], p.acts[0], p.acts[2]],
    }),
    (p: ReturnType<typeof mockProposal>) => ({ ...p, theme: '   ' }),
    (p: ReturnType<typeof mockProposal>) => ({ ...p, characters: [] }),
    (p: ReturnType<typeof mockProposal>) => ({
      ...p,
      characters: Array(13).fill(p.characters[0]),
    }),
  ])('拒绝错误结构或空字段 %#', (mutate) => {
    expect(
      StoryProposalSchema.safeParse(mutate(mockProposal(brief))).success,
    ).toBe(false);
  });
  it('输入按去除首尾空白后的长度校验', () => {
    expect(
      BriefSchema.safeParse({ ...brief, storyIdea: '  不足十字  ' }).success,
    ).toBe(false);
    expect(BriefSchema.parse({ ...brief, genre: ' 科幻 ' }).genre).toBe('科幻');
  });
});
