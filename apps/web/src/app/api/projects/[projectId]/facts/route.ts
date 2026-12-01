import {
  StoryFactInputSchema,
  UpdateStoryFactSchema,
} from '@storyforge/ai/schemas';
import {
  projectService,
  readJson,
  respond,
  type ProjectContext,
} from '../../../../../server/http';
import { storyFactRepository } from '../../../../../server/repositories/story-fact-repository';

export const runtime = 'nodejs';

export function GET(_request: Request, context: ProjectContext) {
  return respond(async () => {
    const { projectId } = await context.params;
    await projectService.get(projectId);
    return storyFactRepository.list(projectId);
  });
}

export function POST(request: Request, context: ProjectContext) {
  return respond(async () => {
    const { projectId } = await context.params;
    const input = StoryFactInputSchema.parse(await readJson(request));
    await projectService.get(projectId);
    return storyFactRepository.create(projectId, input);
  }, 201);
}

export function PATCH(request: Request, context: ProjectContext) {
  return respond(async () => {
    const { projectId } = await context.params;
    const { id, expectedVersion, ...input } = UpdateStoryFactSchema.parse(
      await readJson(request),
    );
    await projectService.get(projectId);
    return storyFactRepository.update(projectId, id, expectedVersion, input);
  });
}
