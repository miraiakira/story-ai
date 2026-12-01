import {
  outlineGenerationService,
  readJson,
  respond,
  type ProjectContext,
} from '../../../../../../server/http';
export const runtime = 'nodejs';
export function POST(request: Request, context: ProjectContext) {
  return respond(async () =>
    outlineGenerationService().generate(
      (await context.params).projectId,
      await readJson(request),
    ),
  );
}
