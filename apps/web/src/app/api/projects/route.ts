import { projectService, readJson, respond } from '../../../server/http';
export const runtime = 'nodejs';
export function GET() {
  return respond(() => projectService.list());
}
export function POST(request: Request) {
  return respond(
    async () => projectService.create(await readJson(request)),
    201,
  );
}
