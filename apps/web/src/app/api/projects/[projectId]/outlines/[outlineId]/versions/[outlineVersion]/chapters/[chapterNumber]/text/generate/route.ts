import { ChapterPathSchema } from '@storyforge/ai/chapter-schemas';
import {
  chapterGenerationService,
  readJson,
  respond,
  type ChapterContext,
} from '../../../../../../../../../../../../server/http';
export const runtime = 'nodejs';
export function POST(request: Request, context: ChapterContext) {
  return respond(async () =>
    chapterGenerationService().generate(
      ChapterPathSchema.parse(await context.params),
      await readJson(request),
    ),
  );
}
