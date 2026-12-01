import { ProjectIdSchema } from '@storyforge/ai/schemas';
import { ManuscriptSelectionSchema } from '@storyforge/ai/manuscript-schemas';
import type { manuscriptRepository } from '../repositories/manuscript-repository';
export class ManuscriptService {
  constructor(
    private repository: Pick<
      typeof manuscriptRepository,
      'listVersions' | 'readSnapshot'
    >,
  ) {}
  listVersions(projectId: unknown) {
    return this.repository.listVersions(ProjectIdSchema.parse(projectId));
  }
  readSnapshot(selection: unknown) {
    return this.repository.readSnapshot(
      ManuscriptSelectionSchema.parse(selection),
    );
  }
}
