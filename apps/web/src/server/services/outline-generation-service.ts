import { ProjectIdSchema } from '@storyforge/ai/schemas';
import {
  OutlineGenerationInputSchema,
  OutlineSourceSchema,
  OutlineCandidateSchema,
  generatedOutlineForChapterCount,
  type OutlineCandidate,
} from '@storyforge/ai/outline-schemas';
import type { OutlineProvider } from '@storyforge/ai/provider';
import type { storyRepository } from '../repositories/story-repository';
import type { outlineRepository } from '../repositories/outline-repository';
import { isOutlineOutdated } from '../repositories/outline-source';
import { AppError } from './errors';
import { runRecordedGeneration } from './generation-lifecycle';

type Dependencies = Pick<
  typeof storyRepository,
  'getProject' | 'getProposal' | 'finishRun'
> &
  Pick<typeof outlineRepository, 'startRun'>;
export class OutlineGenerationService {
  constructor(
    private repository: Dependencies,
    private provider: OutlineProvider,
    private timeoutMs: number,
  ) {}
  async generate(projectId: string, raw: unknown): Promise<OutlineCandidate> {
    ProjectIdSchema.parse(projectId);
    const generationInput = OutlineGenerationInputSchema.parse(raw);
    if (!(await this.repository.getProject(projectId)))
      throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
    const proposal = await this.repository.getProposal(projectId);
    if (!proposal)
      throw new AppError(
        'PROPOSAL_REQUIRED',
        '请先在故事提案工作区保存正式提案',
        409,
      );
    const source = OutlineSourceSchema.parse({
      sourceProposalId: proposal.id,
      sourceProposalVersion: proposal.version,
      sourceProposalContent: proposal.content,
      generationInput,
    });
    let generationRunId: string;
    try {
      generationRunId = await this.repository.startRun(
        projectId,
        this.provider.name,
        this.provider.model,
        source,
      );
    } catch {
      throw new AppError(
        'GENERATION_RECORD_ERROR',
        '无法创建大纲生成记录，未调用模型',
        503,
      );
    }
    const content = await runRecordedGeneration(
      this.repository,
      generationRunId,
      this.timeoutMs,
      async (signal) => {
        // Do not let a provider mutate the source used by the response and recorder.
        const output = await this.provider.generateOutline(
          structuredClone(source),
          signal,
        );
        const result = generatedOutlineForChapterCount(
          generationInput.chapterCount,
        ).safeParse(output);
        if (!result.success)
          throw new AppError(
            'AI_OUTPUT_INVALID',
            '大纲结构、章节数量、编号或写作计划不符合要求，请重试',
            502,
          );
        return result.data;
      },
    );
    const current = await this.repository.getProposal(projectId);
    return OutlineCandidateSchema.parse({
      ...source,
      generationRunId,
      content,
      provider: this.provider.name,
      model: this.provider.model,
      currentProposalVersion: current?.version ?? null,
      isOutdated: isOutlineOutdated(source, current),
    });
  }
}
