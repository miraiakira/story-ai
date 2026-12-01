import {
  BriefSchema,
  ProjectIdSchema,
  StoryProposalCandidatesSchema,
  type Candidate,
} from '@storyforge/ai/schemas';
import type { StoryProvider } from '@storyforge/ai/provider';
import type { storyRepository } from '../repositories/story-repository';
import { AppError } from './errors';
import { runRecordedGeneration } from './generation-lifecycle';
type GenerationRepository = Pick<
  typeof storyRepository,
  'getProject' | 'startRun' | 'finishRun'
>;
export class StoryGenerationService {
  constructor(
    private repository: GenerationRepository,
    private provider: StoryProvider,
    private timeoutMs: number,
  ) {}
  async generate(projectId: string, raw: unknown): Promise<Candidate> {
    ProjectIdSchema.parse(projectId);
    const brief = BriefSchema.parse(raw);
    if (!(await this.repository.getProject(projectId)))
      throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
    let runId: string;
    try {
      runId = await this.repository.startRun(
        projectId,
        this.provider.name,
        this.provider.model,
      );
    } catch {
      throw new AppError(
        'GENERATION_RECORD_ERROR',
        '无法创建生成记录，未调用模型',
        503,
      );
    }
    const batch = await runRecordedGeneration(
      this.repository,
      runId,
      this.timeoutMs,
      async (signal) => {
        const output = await this.provider.generate(
          structuredClone(brief),
          signal,
        );
        const parsed = StoryProposalCandidatesSchema.safeParse(output);
        if (!parsed.success)
          throw new AppError(
            'AI_OUTPUT_INVALID',
            '模型须返回三个合法且方向不同的提案，请重试',
            502,
          );
        return parsed.data;
      },
    );
    return {
      brief,
      candidates: batch.candidates,
      provider: this.provider.name,
      model: this.provider.model,
    };
  }
}
