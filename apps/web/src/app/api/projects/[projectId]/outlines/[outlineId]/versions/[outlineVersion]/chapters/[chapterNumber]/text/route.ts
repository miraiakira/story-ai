import { ChapterPathSchema } from '@storyforge/ai/chapter-schemas';
import {
  chapterService,
  readJson,
  respond,
  type ChapterContext,
} from '../../../../../../../../../../../server/http';
export const runtime = 'nodejs';
export function GET(_request: Request, context: ChapterContext) {
  return respond(async () =>
    chapterService.read(ChapterPathSchema.parse(await context.params)),
  );
}
export function PUT(request: Request, context: ChapterContext) {
  return respond(async () =>
    chapterService.save(
      ChapterPathSchema.parse(await context.params),
      await readJson(request),
    ),
  );
}
