import {
  suggestCharacterPortrait,
  timeoutConfig,
} from '@storyforge/ai/provider';
import {
  CharacterPortraitRequestSchema,
  ProjectIdSchema,
} from '@storyforge/ai/schemas';
import {
  projectService,
  readJson,
  respond,
  type ProjectContext,
} from '../../../../../../server/http';
import { AppError } from '../../../../../../server/services/errors';
import { classifyFailure } from '../../../../../../server/services/generation-lifecycle';
import { chapterRepository } from '../../../../../../server/repositories/chapter-repository';
import { findPortraitPassages } from '../../../../../../server/services/portrait-passages';

export const runtime = 'nodejs';

export function POST(request: Request, context: ProjectContext) {
  return respond(async () => {
    const input = CharacterPortraitRequestSchema.parse(await readJson(request));
    const { projectId } = await context.params;
    let source: Parameters<typeof suggestCharacterPortrait>[0];
    if ('description' in input) {
      await projectService.get(projectId);
      source = input.description;
    } else {
      const chapters = await chapterRepository.readCurrentBodies(
        ProjectIdSchema.parse(projectId),
      );
      const passages = findPortraitPassages(chapters, input.name);
      if (!passages.length)
        throw new AppError(
          'PORTRAIT_SOURCE_NOT_FOUND',
          chapters.length
            ? '当前大纲的已保存正文未提到这个姓名。可以手动填写外貌描述。'
            : '当前大纲还没有已保存正文。可以先手动填写外貌描述。',
          404,
        );
      source = {
        name: input.name,
        ...(input.role && { role: input.role }),
        passages,
      };
    }
    const timeout = AbortSignal.timeout(timeoutConfig());
    try {
      const suggestion = await suggestCharacterPortrait(
        source,
        AbortSignal.any([request.signal, timeout]),
      );
      return {
        suggestion,
        provider: process.env.AI_PROVIDER === 'real' ? 'deepseek' : 'mock',
        chapterNumbers:
          typeof source === 'string'
            ? []
            : [
                ...new Set(
                  source.passages.map(({ chapterNumber }) => chapterNumber),
                ),
              ],
      };
    } catch (error) {
      if (timeout.aborted)
        throw new AppError('AI_TIMEOUT', '画像建议生成超时，请稍后重试', 504);
      throw classifyFailure(error);
    }
  });
}
