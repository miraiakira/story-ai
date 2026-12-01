import { ProjectIdSchema } from '@storyforge/ai/schemas';
import {
  ChapterIdentitySchema,
  SaveChapterTextSchema,
} from '@storyforge/ai/chapter-schemas';
import type { chapterRepository } from '../repositories/chapter-repository';
export class ChapterService {
  constructor(
    private repository: Pick<
      typeof chapterRepository,
      'list' | 'read' | 'save'
    >,
  ) {}
  list(projectId: unknown) {
    return this.repository.list(ProjectIdSchema.parse(projectId));
  }
  read(identity: unknown) {
    return this.repository.read(ChapterIdentitySchema.parse(identity));
  }
  save(identity: unknown, raw: unknown) {
    return this.repository.save(
      ChapterIdentitySchema.parse(identity),
      SaveChapterTextSchema.parse(raw),
    );
  }
}
