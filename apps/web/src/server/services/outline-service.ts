import { ProjectIdSchema } from '@storyforge/ai/schemas';
import { SaveOutlineSchema } from '@storyforge/ai/outline-schemas';
import type { outlineRepository } from '../repositories/outline-repository';
export class OutlineService {
  constructor(
    private repository: Pick<typeof outlineRepository, 'read' | 'save'>,
  ) {}
  read(projectId: string) {
    return this.repository.read(ProjectIdSchema.parse(projectId));
  }
  save(projectId: string, raw: unknown) {
    return this.repository.save(
      ProjectIdSchema.parse(projectId),
      SaveOutlineSchema.parse(raw),
    );
  }
}
