import {
  manuscriptService,
  respond,
  type ProjectContext,
} from '../../../../../server/http';
export const runtime = 'nodejs';
export function GET(_request: Request, context: ProjectContext) {
  return respond(async () =>
    manuscriptService.listVersions((await context.params).projectId),
  );
}
