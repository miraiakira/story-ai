import { describe, expect, it } from 'vitest';
import {
  sourceFromGenerationRun,
  isOutlineOutdated,
} from '../apps/web/src/server/repositories/outline-source';
import {
  projectId,
  otherProjectId,
  source,
  proposal,
} from './outline-fixtures';
const run = {
  projectId,
  kind: 'novel_outline',
  status: 'succeeded',
  inputSnapshot: source,
};
describe('可信大纲来源', () => {
  it('只接受同项目成功的大纲生成快照', () => {
    expect(sourceFromGenerationRun(projectId, run)).toEqual(source);
  });
  it.each([
    null,
    { ...run, projectId: otherProjectId },
    { ...run, kind: 'story_proposal' },
    { ...run, status: 'failed' },
    { ...run, status: 'running' },
    { ...run, inputSnapshot: null },
    { ...run, inputSnapshot: { ...source, sourceProposalContent: {} } },
  ])('拒绝不存在、跨项目、错误类型、失败、运行中或无效快照 %#', (record) => {
    expect(() => sourceFromGenerationRun(projectId, record)).toThrow();
  });
  it('来源版本独立于大纲版本，正确识别过时与空状态', () => {
    expect(isOutlineOutdated(source, proposal)).toBe(false);
    expect(isOutlineOutdated(source, { ...proposal, version: 2 })).toBe(true);
    expect(isOutlineOutdated(source, null)).toBe(true);
    expect(isOutlineOutdated(null, proposal)).toBe(false);
  });
});
