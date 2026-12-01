import {
  OutlineSourceSchema,
  type OutlineSource,
} from '@storyforge/ai/outline-schemas';
import { AppError } from '../services/errors';

// Deliberately accepts unknown JSONB; database typing alone is not validation.
export function sourceFromGenerationRun(
  projectId: string,
  run:
    | {
        projectId: string;
        kind: string;
        status: string;
        inputSnapshot: unknown;
      }
    | null
    | undefined,
): OutlineSource {
  if (
    !run ||
    run.projectId !== projectId ||
    run.kind !== 'novel_outline' ||
    run.status !== 'succeeded'
  )
    throw new AppError(
      'OUTLINE_SOURCE_INVALID',
      '生成记录不存在、未成功或不属于当前作品的大纲生成',
      400,
    );
  const parsed = OutlineSourceSchema.safeParse(run.inputSnapshot);
  if (!parsed.success)
    throw new AppError(
      'OUTLINE_SOURCE_INVALID',
      '生成记录缺少合法的来源快照，不能用于保存',
      400,
    );
  return parsed.data;
}
export function isOutlineOutdated(
  source: Pick<
    OutlineSource,
    'sourceProposalId' | 'sourceProposalVersion'
  > | null,
  proposal: { id: string; version: number } | null,
) {
  return (
    source !== null &&
    (proposal === null ||
      source.sourceProposalId !== proposal.id ||
      source.sourceProposalVersion !== proposal.version)
  );
}
