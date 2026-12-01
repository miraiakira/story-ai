import {
  ProjectIdSchema,
  ProjectInputSchema,
  SaveProposalSchema,
} from '@storyforge/ai/schemas';
import type { storyRepository } from '../repositories/story-repository';
import { AppError } from './errors';

export class ProjectService {
  constructor(
    private repository: Pick<
      typeof storyRepository,
      | 'listProjects'
      | 'createProject'
      | 'getProject'
      | 'updateProject'
      | 'getProposal'
      | 'saveProposal'
    >,
  ) {}
  list() {
    return this.repository.listProjects();
  }
  create(input: unknown) {
    return this.repository.createProject(ProjectInputSchema.parse(input));
  }
  async get(id: string) {
    ProjectIdSchema.parse(id);
    const project = await this.repository.getProject(id);
    if (!project) throw new AppError('PROJECT_NOT_FOUND', '作品不存在', 404);
    return project;
  }
  async update(id: string, input: unknown) {
    ProjectIdSchema.parse(id);
    return this.repository.updateProject(id, ProjectInputSchema.parse(input));
  }
  async proposal(id: string) {
    await this.get(id);
    return this.repository.getProposal(id);
  }
  async save(id: string, input: unknown) {
    ProjectIdSchema.parse(id);
    return this.repository.saveProposal(id, SaveProposalSchema.parse(input));
  }
}
