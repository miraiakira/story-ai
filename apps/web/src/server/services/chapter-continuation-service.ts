import {
  ChapterContinuationContentSchema,
  ChapterContinuationRequestSchema,
  ChapterIdentitySchema,
} from '@storyforge/ai/chapter-schemas';
import type { ChapterContinuationProvider } from '@storyforge/ai/provider';
import type { chapterRepository } from '../repositories/chapter-repository';
import type { storyRepository } from '../repositories/story-repository';
import { chapterSource } from '../repositories/chapter-source';
import { AppError } from './errors';
import { runRecordedGeneration } from './generation-lifecycle';

type Dependencies = Pick<
  typeof chapterRepository,
  'generationContext' | 'startRun'
> &
  Pick<typeof storyRepository, 'finishRun'>;

export class ChapterContinuationService {
  constructor(
    private repository: Dependencies,
    private provider: ChapterContinuationProvider,
    private timeoutMs: number,
  ) {}

  async generate(
    rawIdentity: unknown,
    rawDraft: unknown,
    requestSignal?: AbortSignal,
  ) {
    const identity = ChapterIdentitySchema.parse(rawIdentity);
    const draft = ChapterContinuationRequestSchema.parse(rawDraft);
    const { outline, previous } = await this.repository.generationContext(
      identity,
      !draft.background || draft.background.length < 10,
    );
    const source = chapterSource(
      identity,
      outline,
      {
        targetCharacters:
          outline?.generationInput.targetChapterCharacters ?? 1500,
        additionalRequirements: draft.additionalRequirements,
        writingConstraints: draft.writingConstraints,
        continuity:
          draft.background && draft.background.length >= 10
            ? { mode: 'manual', text: draft.background }
            : { mode: previous ? 'previous_saved' : 'outline_only' },
      },
      previous,
    );

    let runId: string;
    try {
      runId = await this.repository.startRun(
        identity,
        this.provider.name,
        this.provider.model,
        source,
        'continuation',
      );
    } catch {
      throw new AppError(
        'GENERATION_RECORD_ERROR',
        '无法记录本次续写，请检查数据库',
        503,
      );
    }
    const result = await runRecordedGeneration(
      this.repository,
      runId,
      this.timeoutMs,
      async (signal) => {
        const output = await this.provider.continueChapter(
          source,
          draft,
          signal,
        );
        const parsed = ChapterContinuationContentSchema.safeParse(output);
        if (!parsed.success)
          throw new AppError(
            'AI_OUTPUT_INVALID',
            'AI 未返回可插入的正文片段，请重试',
            502,
          );
        return parsed.data;
      },
      requestSignal,
    );
    return { ...result, provider: this.provider.name };
  }
}
