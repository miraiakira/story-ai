import {
  outlineService,
  readJson,
  respond,
  type ProjectContext,
} from '../../../../../server/http';
export const runtime = 'nodejs';
export function GET(_request: Request, context: ProjectContext) {
  return respond(async () =>
    outlineService.read((await context.params).projectId),
  );
}
export function PUT(request: Request, context: ProjectContext) {
  return respond(async () =>
    outlineService.save(
      (await context.params).projectId,
      await readJson(request),
    ),
  );
}
