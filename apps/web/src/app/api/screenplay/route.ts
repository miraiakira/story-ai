import { generateScreenplay, timeoutConfig } from '@storyforge/ai/provider';
import { ScreenplayRequestSchema } from '@storyforge/ai/screenplay-schemas';
import { readJson, respond } from '../../../server/http';
import { AppError } from '../../../server/services/errors';
import { classifyFailure } from '../../../server/services/generation-lifecycle';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  return respond(async () => {
    const input = ScreenplayRequestSchema.parse(await readJson(request));
    const timeout = AbortSignal.timeout(timeoutConfig());
    const signal = AbortSignal.any([timeout, request.signal]);
    try {
      const output = await generateScreenplay(input, signal);
      signal.throwIfAborted();
      return output;
    } catch (error) {
      if (request.signal.aborted)
        throw new AppError('GENERATION_CANCELLED', '已取消生成', 499);
      if (timeout.aborted)
        throw new AppError('AI_TIMEOUT', '生成超时，请稍后重试', 504);
      if (error instanceof Error && error.message === 'AI_OUTPUT_INVALID') {
        throw new AppError(
          'AI_OUTPUT_INVALID',
          '模型返回的场次或原文引用不符合要求，请重试',
          502,
        );
      }
      throw classifyFailure(error);
    }
  });
}
