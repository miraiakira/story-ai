import {
  ChapterIdentitySchema,
  ChapterCandidateRequestSchema,
  GeneratedChapterContentSchema,
  ChapterCandidateSchema,
  type ChapterCandidate,
  type ChapterContent,
  type ChapterSource,
} from '@storyforge/ai/chapter-schemas';
import type { ChapterProvider } from '@storyforge/ai/provider';
import type { chapterRepository } from '../repositories/chapter-repository';
import type { storyRepository } from '../repositories/story-repository';
import { chapterSource } from '../repositories/chapter-source';
import { AppError } from './errors';
import { runRecordedGeneration } from './generation-lifecycle';
type Dependencies = Pick<
  typeof chapterRepository,
  'generationContext' | 'startRun' | 'status'
> &
  Pick<typeof storyRepository, 'finishRun'>;
export class ChapterGenerationService {
  constructor(
    private repository: Dependencies,
    private provider: ChapterProvider,
    private timeoutMs: number,
  ) {}
  async generate(
    rawIdentity: unknown,
    raw: unknown,
  ): Promise<ChapterCandidate> {
    const identity = ChapterIdentitySchema.parse(rawIdentity);
    const request = ChapterCandidateRequestSchema.parse(raw);
    let source: ChapterSource;
    let original: ChapterContent | undefined;
    if ('mode' in request) {
      const context = await this.repository.generationContext(
        identity,
        false,
        true,
      );
      if (
        context.outline?.id !== identity.outlineId ||
        context.outline.version !== identity.outlineVersion
      )
        throw new AppError(
          'OUTLINE_VERSION_CHANGED',
          '请选择当前大纲版本的章节改稿',
          409,
        );
      if (!context.original)
        throw new AppError(
          'CHAPTER_TEXT_NOT_FOUND',
          '请先保存正式正文再改稿',
          404,
        );
      if (context.original.version !== request.baseVersion)
        throw new AppError(
          'VERSION_CONFLICT',
          '原稿已更新，请重新加载后再改稿',
          409,
        );
      source = {
        ...context.original.sourceSnapshot,
        revision: {
          baseTextId: context.original.id,
          baseVersion: context.original.version,
          instructions: request.instructions,
        },
      };
      original = context.original.content;
    } else {
      const context = await this.repository.generationContext(
        identity,
        request.continuity.mode === 'previous_saved',
      );
      source = chapterSource(
        identity,
        context.outline,
        request,
        context.previous,
      );
    }
    let generationRunId: string;
    try {
      generationRunId = await this.repository.startRun(
        identity,
        this.provider.name,
        this.provider.model,
        source,
      );
    } catch {
      throw new AppError(
        'GENERATION_RECORD_ERROR',
        '无法创建正文生成记录，未调用模型，请检查迁移和数据库',
        503,
      );
    }
    const content = await runRecordedGeneration(
      this.repository,
      generationRunId,
      this.timeoutMs,
      async (signal) => {
        const output = await this.provider.generateChapter(
          structuredClone(source),
          signal,
          original ? structuredClone(original) : undefined,
        );
        const parsed = GeneratedChapterContentSchema.safeParse(output);
        if (!parsed.success)
          throw new AppError(
            'AI_OUTPUT_INVALID',
            '正文标题、长度或结构不符合要求，未返回成功候选',
            502,
          );
        return parsed.data;
      },
    );
    return ChapterCandidateSchema.parse({
      identity,
      source,
      generationRunId,
      content,
      provider: this.provider.name,
      model: this.provider.model,
      status: await this.repository.status(identity, source),
    });
  }
}
