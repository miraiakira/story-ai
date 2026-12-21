import 'server-only';
import { z, ZodError } from 'zod';
import { AppError } from './services/errors';
import { ProjectService } from './services/project-service';
import { StoryGenerationService } from './services/story-generation-service';
import { storyRepository } from './repositories/story-repository';
import {
  createProvider,
  createOutlineProvider,
  createChapterProvider,
  createChapterContinuationProvider,
  timeoutConfig,
} from '@storyforge/ai/provider';
import { outlineRepository } from './repositories/outline-repository';
import { OutlineService } from './services/outline-service';
import { OutlineGenerationService } from './services/outline-generation-service';
import { chapterRepository } from './repositories/chapter-repository';
import { ChapterService } from './services/chapter-service';
import { ChapterGenerationService } from './services/chapter-generation-service';
import { ChapterContinuationService } from './services/chapter-continuation-service';
import { manuscriptRepository } from './repositories/manuscript-repository';
import { ManuscriptService } from './services/manuscript-service';
export const manuscriptService = new ManuscriptService(manuscriptRepository);
export const chapterService = new ChapterService(chapterRepository);
export const chapterContinuationService = () =>
  new ChapterContinuationService(
    { ...chapterRepository, finishRun: storyRepository.finishRun },
    createChapterContinuationProvider(),
    timeoutConfig(),
  );
export const chapterGenerationService = () =>
  new ChapterGenerationService(
    {
      generationContext: chapterRepository.generationContext,
      startRun: chapterRepository.startRun,
      status: chapterRepository.status,
      finishRun: storyRepository.finishRun,
    },
    createChapterProvider(),
    timeoutConfig(),
  );
export const outlineService = new OutlineService(outlineRepository);
export const outlineGenerationService = () =>
  new OutlineGenerationService(
    {
      getProject: storyRepository.getProject,
      getProposal: storyRepository.getProposal,
      finishRun: storyRepository.finishRun,
      startRun: outlineRepository.startRun,
    },
    createOutlineProvider(),
    timeoutConfig(),
  );
export const projectService = new ProjectService(storyRepository);
export const generationService = () =>
  new StoryGenerationService(
    storyRepository,
    createProvider(),
    timeoutConfig(),
  );
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError('VALIDATION_ERROR', '请求体必须是有效 JSON', 400);
  }
}
export async function respond(action: () => Promise<unknown>, status = 200) {
  try {
    return Response.json(await action(), {
      status,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    if (error instanceof ZodError)
      return Response.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: '数据格式不正确，请检查输入',
            fieldErrors: z.flattenError(error).fieldErrors,
          },
        },
        { status: 400 },
      );
    if (error instanceof AppError)
      return Response.json(
        { error: { code: error.code, message: error.message } },
        { status: error.status },
      );
    return Response.json(
      {
        error: {
          code: 'INTERNAL_ERROR',
          message: '服务暂时不可用，请检查数据库配置或稍后重试',
        },
      },
      { status: 500 },
    );
  }
}
export type ProjectContext = { params: Promise<{ projectId: string }> };
export type ManuscriptContext = {
  params: Promise<{
    projectId: string;
    outlineId: string;
    outlineVersion: string;
  }>;
};
export type ChapterContext = {
  params: Promise<{
    projectId: string;
    outlineId: string;
    outlineVersion: string;
    chapterNumber: string;
  }>;
};
