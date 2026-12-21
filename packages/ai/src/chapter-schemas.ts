import { z } from 'zod';
import { StoryProposalSchema } from './schemas';
import {
  NovelOutlineSchema,
  OutlineGenerationInputSchema,
} from './outline-schemas';

const version = z.number().int().min(1).max(2147483646);
const chapterNumber = z.number().int().min(1).max(20);
const required = (max: number) => z.string().trim().min(1, '不能为空').max(max);
export const CHAPTER_BODY_LIMIT = 12000;
const normalizedBody = z
  .string()
  .overwrite((value) => value.replace(/\r\n?/g, '\n'));
export const ChapterIdentitySchema = z.strictObject({
  projectId: z.uuid(),
  outlineId: z.uuid(),
  outlineVersion: version,
  chapterNumber,
});
const decimalPath = (max: number) =>
  z
    .string()
    .regex(/^[1-9]\d*$/, '必须为无前导零的正十进制整数')
    .transform(Number)
    .pipe(z.number().int().min(1).max(max));
export const ChapterPathSchema = z.strictObject({
  projectId: z.uuid(),
  outlineId: z.uuid(),
  outlineVersion: decimalPath(2147483646),
  chapterNumber: decimalPath(20),
});
const targetCharacters = z.number().int().min(500).max(3000);
const additionalRequirements = z.string().trim().max(1000);
const optionalConstraint = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || undefined)
    .optional();
export const ChapterWritingConstraintsSchema = z
  .strictObject({
    requiredEvents: optionalConstraint(600),
    continuityFacts: optionalConstraint(1000),
    endingBeat: optionalConstraint(300),
  })
  .transform((constraints) =>
    Object.values(constraints).some(Boolean) ? constraints : undefined,
  );
export type ChapterWritingConstraints = NonNullable<
  z.infer<typeof ChapterWritingConstraintsSchema>
>;
export const ChapterParametersSchema = z.strictObject({
  targetCharacters: targetCharacters.default(1500),
  additionalRequirements: additionalRequirements.default(''),
  writingConstraints: ChapterWritingConstraintsSchema.optional(),
});
const RecordedChapterParametersSchema = z.strictObject({
  targetCharacters,
  additionalRequirements,
  writingConstraints: ChapterWritingConstraintsSchema.optional(),
});
export const ContinuityRequestSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('none') }),
  z.strictObject({ mode: z.literal('previous_saved') }),
  z.strictObject({
    mode: z.literal('manual'),
    text: z.string().trim().min(10).max(4000),
  }),
]);
export const ChapterGenerationRequestSchema = ChapterParametersSchema.extend({
  continuity: ContinuityRequestSchema,
});
export const ChapterRevisionRequestSchema = z.strictObject({
  mode: z.literal('revision'),
  baseVersion: version,
  instructions: required(1000),
});
export const ChapterCandidateRequestSchema = z.union([
  ChapterRevisionRequestSchema,
  ChapterGenerationRequestSchema,
]);
export const CONTINUATION_BEFORE_LIMIT = 4000;
export const CONTINUATION_AFTER_LIMIT = 1600;
export const ChapterContinuationRequestSchema = ChapterParametersSchema.omit({
  targetCharacters: true,
}).extend({
  title: z.string().trim().max(100),
  before: normalizedBody.max(CONTINUATION_BEFORE_LIMIT),
  after: normalizedBody.max(CONTINUATION_AFTER_LIMIT),
  background: z.string().trim().max(4000).optional(),
});
export const ChapterContinuationContentSchema = z.strictObject({
  text: normalizedBody.max(600).refine((text) => text.trim().length > 0),
});
export const ChapterContinuationSchema =
  ChapterContinuationContentSchema.extend({
    provider: z.string().min(1),
  });
export type ChapterContinuationRequest = z.infer<
  typeof ChapterContinuationRequestSchema
>;
export type ChapterContinuation = z.infer<typeof ChapterContinuationSchema>;
export const ChapterContentSchema = z.strictObject({
  title: required(100),
  body: normalizedBody
    .max(CHAPTER_BODY_LIMIT)
    .refine((body) => body.trim().length > 0, '正文不能为空'),
});
export const GeneratedChapterContentSchema = ChapterContentSchema.extend({
  body: normalizedBody
    .trim()
    .min(200, '生成正文至少200字符')
    .max(CHAPTER_BODY_LIMIT),
});
export const ContinuitySnapshotSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('none') }),
  z.strictObject({ mode: z.literal('outline_only') }),
  z.strictObject({
    mode: z.literal('manual'),
    text: z.string().trim().min(10).max(4000),
  }),
  z.strictObject({
    mode: z.literal('previous_saved'),
    previousChapterNumber: z.number().int().min(1).max(19),
    previousTextId: z.uuid(),
    previousTextVersion: z.number().int().positive(),
    excerpt: z.string().min(1).max(CHAPTER_BODY_LIMIT),
    truncated: z.boolean(),
  }),
]);
export const ChapterSourceSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    projectId: z.uuid(),
    sourceOutlineId: z.uuid(),
    sourceOutlineVersion: version,
    chapterNumber,
    sourceOutlineContent: NovelOutlineSchema,
    sourceOutlineGenerationInput: OutlineGenerationInputSchema,
    sourceProposalId: z.uuid(),
    sourceProposalVersion: z.number().int().positive(),
    sourceProposalContent: StoryProposalSchema,
    generationInput: RecordedChapterParametersSchema,
    continuity: ContinuitySnapshotSchema,
    revision: ChapterRevisionRequestSchema.omit({ mode: true })
      .extend({ baseTextId: z.uuid() })
      .optional(),
  })
  .superRefine((source, context) => {
    if (
      source.sourceOutlineContent.chapters[source.chapterNumber - 1]
        ?.chapterNumber !== source.chapterNumber
    )
      context.addIssue({
        code: 'custom',
        path: ['chapterNumber'],
        message: '来源快照中不存在所选章节',
      });
    if (
      source.sourceOutlineContent.chapters.length !==
      source.sourceOutlineGenerationInput.chapterCount
    )
      context.addIssue({
        code: 'custom',
        path: ['sourceOutlineContent'],
        message: '大纲快照章数与来源参数不一致',
      });
    if (source.continuity.mode === 'none' && source.chapterNumber !== 1)
      context.addIssue({
        code: 'custom',
        path: ['continuity'],
        message: '仅第一章可以不提供前文',
      });
    if (source.continuity.mode === 'previous_saved') {
      if (
        source.chapterNumber === 1 ||
        source.continuity.previousChapterNumber !== source.chapterNumber - 1
      )
        context.addIssue({
          code: 'custom',
          path: ['continuity'],
          message: '前文必须是同版本的上一章',
        });
      if (
        source.continuity.truncated &&
        source.continuity.excerpt.length !== 4000
      )
        context.addIssue({
          code: 'custom',
          path: ['continuity', 'excerpt'],
          message: '截断的前文必须保留末尾4000字符',
        });
    }
  });
export const SavedChapterTextSchema = z
  .strictObject({
    id: z.uuid(),
    projectId: z.uuid(),
    sourceOutlineId: z.uuid(),
    sourceOutlineVersion: version,
    chapterNumber,
    sourceProposalId: z.uuid(),
    sourceProposalVersion: z.number().int().positive(),
    sourceSnapshot: ChapterSourceSchema,
    content: ChapterContentSchema,
    version: z.number().int().positive(),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .superRefine((text, context) => {
    for (const key of [
      'projectId',
      'sourceOutlineId',
      'sourceOutlineVersion',
      'chapterNumber',
      'sourceProposalId',
      'sourceProposalVersion',
    ] as const) {
      if (text[key] !== text.sourceSnapshot[key])
        context.addIssue({
          code: 'custom',
          path: ['sourceSnapshot', key],
          message: '正文列身份与来源快照不一致',
        });
    }
  });
export const SaveChapterTextSchema = z
  .strictObject({
    content: ChapterContentSchema,
    expectedVersion: z.number().int().min(1).max(2147483646).nullable(),
    source: z.discriminatedUnion('mode', [
      z.strictObject({ mode: z.literal('existing') }),
      z.strictObject({ mode: z.literal('manual') }),
      z.strictObject({
        mode: z.literal('generation'),
        generationRunId: z.uuid(),
      }),
    ]),
  })
  .refine(
    ({ source, expectedVersion }) =>
      source.mode === 'generation' ||
      (source.mode === 'manual'
        ? expectedVersion === null
        : expectedVersion !== null),
    { path: ['source'], message: '正文保存方式与编辑版本不一致' },
  );
export const ChapterStatusSchema = z.strictObject({
  currentOutlineId: z.uuid().nullable(),
  currentOutlineVersion: z.number().int().positive().nullable(),
  currentProposalId: z.uuid().nullable(),
  currentProposalVersion: z.number().int().positive().nullable(),
  currentPreviousTextId: z.uuid().nullable(),
  currentPreviousTextVersion: z.number().int().positive().nullable(),
  sourceOutlineId: z.uuid(),
  sourceOutlineVersion: version,
  sourceProposalId: z.uuid(),
  sourceProposalVersion: z.number().int().positive(),
  outlineOutdated: z.boolean(),
  proposalOutdated: z.boolean(),
  continuityOutdated: z.boolean(),
  isOutdated: z.boolean(),
  canGenerate: z.boolean(),
});
export const ChapterPlanSchema = NovelOutlineSchema.shape.chapters.element;
export const ChapterTextStateSchema = z
  .strictObject({
    identity: ChapterIdentitySchema,
    text: SavedChapterTextSchema.nullable(),
    chapter: ChapterPlanSchema,
    status: ChapterStatusSchema,
    requirementReferences: z.array(z.string()).optional(),
  })
  .superRefine((state, context) => {
    if (
      state.chapter.chapterNumber !== state.identity.chapterNumber ||
      (state.text &&
        chapterKey(identityFromSource(state.text.sourceSnapshot)) !==
          chapterKey(state.identity))
    )
      context.addIssue({
        code: 'custom',
        path: ['identity'],
        message: '正文读取结果与完整章节身份不一致',
      });
  });
export const ChapterCandidateSchema = z
  .strictObject({
    identity: ChapterIdentitySchema,
    source: ChapterSourceSchema,
    generationRunId: z.uuid(),
    content: GeneratedChapterContentSchema,
    provider: z.string().min(1),
    model: z.string().min(1),
    status: ChapterStatusSchema,
  })
  .superRefine((candidate, context) => {
    if (
      chapterKey(identityFromSource(candidate.source)) !==
      chapterKey(candidate.identity)
    )
      context.addIssue({
        code: 'custom',
        path: ['source'],
        message: '候选来源与完整章节身份不一致',
      });
  });
export const ChapterSummarySchema = z.strictObject({
  identity: ChapterIdentitySchema,
  title: required(100),
  summary: required(2000),
  textId: z.uuid().nullable(),
  textVersion: z.number().int().positive().nullable(),
  status: ChapterStatusSchema,
});
export const ChapterListSchema = z.strictObject({
  currentOutline: z.strictObject({ id: z.uuid(), version }).nullable(),
  currentChapters: z.array(ChapterSummarySchema).max(20),
  oldGroups: z.array(
    z.strictObject({
      outlineId: z.uuid(),
      outlineVersion: version,
      chapters: z.array(ChapterSummarySchema),
    }),
  ),
});
export type ChapterIdentity = z.infer<typeof ChapterIdentitySchema>;
export type ChapterParameters = z.infer<typeof ChapterParametersSchema>;
export type ChapterGenerationRequest = z.infer<
  typeof ChapterGenerationRequestSchema
>;
export type ChapterContent = z.infer<typeof ChapterContentSchema>;
export type ChapterSource = z.infer<typeof ChapterSourceSchema>;
export type SavedChapterText = z.infer<typeof SavedChapterTextSchema>;
export type SaveChapterText = z.infer<typeof SaveChapterTextSchema>;
export type ChapterStatus = z.infer<typeof ChapterStatusSchema>;
export type ChapterTextState = z.infer<typeof ChapterTextStateSchema>;
export type ChapterCandidate = z.infer<typeof ChapterCandidateSchema>;
export type ChapterList = z.infer<typeof ChapterListSchema>;
export type ChapterSummary = z.infer<typeof ChapterSummarySchema>;
export const chapterKey = (identity: ChapterIdentity) =>
  `${identity.projectId}:${identity.outlineId}:${identity.outlineVersion}:${identity.chapterNumber}`;
export const chapterUrl = (identity: ChapterIdentity) =>
  `/api/projects/${identity.projectId}/outlines/${identity.outlineId}/versions/${identity.outlineVersion}/chapters/${identity.chapterNumber}/text`;
export const identityFromSource = (source: ChapterSource): ChapterIdentity => ({
  projectId: source.projectId,
  outlineId: source.sourceOutlineId,
  outlineVersion: source.sourceOutlineVersion,
  chapterNumber: source.chapterNumber,
});

export function deriveChapterStatus(
  identity: ChapterIdentity,
  source: Pick<ChapterSource, 'sourceProposalId' | 'sourceProposalVersion'> &
    Partial<Pick<ChapterSource, 'continuity'>>,
  current: Pick<
    ChapterStatus,
    | 'currentOutlineId'
    | 'currentOutlineVersion'
    | 'currentProposalId'
    | 'currentProposalVersion'
    | 'currentPreviousTextId'
    | 'currentPreviousTextVersion'
    | 'canGenerate'
  >,
): ChapterStatus {
  const outlineOutdated = !current.canGenerate;
  const proposalOutdated =
    source.sourceProposalId !== current.currentProposalId ||
    source.sourceProposalVersion !== current.currentProposalVersion;
  const continuityOutdated =
    source.continuity?.mode === 'previous_saved' &&
    (source.continuity.previousTextId !== current.currentPreviousTextId ||
      source.continuity.previousTextVersion !==
        current.currentPreviousTextVersion);
  return {
    currentOutlineId: current.currentOutlineId,
    currentOutlineVersion: current.currentOutlineVersion,
    currentProposalId: current.currentProposalId,
    currentProposalVersion: current.currentProposalVersion,
    currentPreviousTextId: current.currentPreviousTextId,
    currentPreviousTextVersion: current.currentPreviousTextVersion,
    sourceOutlineId: identity.outlineId,
    sourceOutlineVersion: identity.outlineVersion,
    sourceProposalId: source.sourceProposalId,
    sourceProposalVersion: source.sourceProposalVersion,
    canGenerate: current.canGenerate,
    outlineOutdated,
    proposalOutdated,
    continuityOutdated,
    isOutdated: outlineOutdated || proposalOutdated || continuityOutdated,
  };
}
