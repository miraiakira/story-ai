import {
  chapterService,
  respond,
  type ProjectContext,
} from '../../../../../server/http';
export const runtime = 'nodejs';
export function GET(_request: Request, context: ProjectContext) {
  return respond(async () =>
    chapterService.list((await context.params).projectId),
  );
}
