import { describe, expect, it, vi } from 'vitest';
import { ProjectService } from '../apps/web/src/server/services/project-service';
import { AppError } from '../apps/web/src/server/services/errors';
import { mockProposal } from '../packages/ai/src/mock';
const id = 'aef2ec27-884f-4c3e-9059-81f77e889160';
const brief = {
  storyIdea: '一个修复旧钟表的人收到来自未来的信件',
  genre: '科幻',
  targetLength: '一万字',
  styleRequirements: '',
};
const content = mockProposal(brief);
function setup() {
  const saveProposal = vi.fn();
  const repository = {
    listProjects: vi.fn(),
    createProject: vi.fn(),
    getProject: vi.fn(),
    updateProject: vi.fn(),
    getProposal: vi.fn(),
    saveProposal,
  };
  return { saveProposal, service: new ProjectService(repository) };
}
describe('提案保存服务契约（测试替身，不验证 SQL）', () => {
  it('首次创建必须显式传 null 版本', async () => {
    const { service, saveProposal } = setup();
    saveProposal.mockResolvedValue({ version: 1 });
    await expect(
      service.save(id, { brief, content, expectedVersion: null }),
    ).resolves.toEqual({ version: 1 });
    expect(saveProposal).toHaveBeenCalledWith(id, {
      brief,
      content,
      expectedVersion: null,
    });
  });
  it('正确版本被传入原子保存边界', async () => {
    const { service, saveProposal } = setup();
    saveProposal.mockResolvedValue({ version: 3 });
    await expect(
      service.save(id, { brief, content, expectedVersion: 2 }),
    ).resolves.toEqual({ version: 3 });
    expect(saveProposal).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ expectedVersion: 2 }),
    );
  });
  it('冲突传播，不能降级成无版本覆盖或重试', async () => {
    const { service, saveProposal } = setup();
    const original = structuredClone(content);
    saveProposal.mockImplementation(async () => {
      throw new AppError('VERSION_CONFLICT', '版本冲突', 409);
    });
    await expect(
      service.save(id, {
        brief,
        content: { ...content, theme: '旧页面内容' },
        expectedVersion: 1,
      }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', status: 409 });
    expect(saveProposal).toHaveBeenCalledTimes(1);
    expect(content).toEqual(original);
  });
  it('人工保存也校验同一 Schema，不合法内容不进入 Repository', async () => {
    const { service, saveProposal } = setup();
    await expect(
      service.save(id, {
        brief,
        content: { ...content, theme: '   ' },
        expectedVersion: null,
      }),
    ).rejects.toThrow();
    expect(saveProposal).not.toHaveBeenCalled();
  });
});
