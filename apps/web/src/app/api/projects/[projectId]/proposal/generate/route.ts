import {
  generationService,
  readJson,
  respond,
  type ProjectContext,
} from '../../../../../../server/http';
export const runtime = 'nodejs';
export function POST(request: Request, context: ProjectContext) {
  return respond(async () =>
    generationService().generate(
      (await context.params).projectId,
      await readJson(request),
    ),
  );
}
