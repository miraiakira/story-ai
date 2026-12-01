import {
  projectService,
  readJson,
  respond,
  type ProjectContext,
} from '../../../../server/http';
export const runtime = 'nodejs';
export function GET(_request: Request, context: ProjectContext) {
  return respond(async () =>
    projectService.get((await context.params).projectId),
  );
}
export function PATCH(request: Request, context: ProjectContext) {
  return respond(async () =>
    projectService.update(
      (await context.params).projectId,
      await readJson(request),
    ),
  );
}
