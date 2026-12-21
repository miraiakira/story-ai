import { z } from 'zod';
import { ProjectIdSchema, StoryProposalSchema } from './schemas';

const required = (max: number) => z.string().trim().min(1, '不能为空').max(max);
export const OutlineGenerationInputSchema = z.strictObject({
  chapterCount: z.number().int().min(3).max(20),
  additionalRequirements: z.string().trim().max(1000).default(''),
  targetChapterCharacters: z.number().int().min(500).max(3000).optional(),
});
const chapterPlan = {
  requiredEvents: required(600),
  continuityFacts: required(1000),
};
const outlineChapter = z.object({
  chapterNumber: z.number().int().min(1).max(20),
  title: required(100),
  summary: required(2000),
  conflict: required(1000),
  endingHook: required(500),
  requiredEvents: z.string().trim().max(600).optional(),
  continuityFacts: z.string().trim().max(1000).optional(),
});
const orderedChapters = <Chapter extends z.ZodType<{ chapterNumber: number }>>(
  chapter: Chapter,
) =>
  z
    .array(chapter)
    .min(3)
    .max(20)
    .superRefine((chapters, context) => {
      chapters.forEach((chapter, index) => {
        if (chapter.chapterNumber !== index + 1)
          context.addIssue({
            code: 'custom',
            path: [index, 'chapterNumber'],
            message: '章节编号必须从1开始连续递增',
          });
      });
    });
export const NovelOutlineSchema = z.object({
  title: required(100),
  synopsis: required(3000),
  chapters: orderedChapters(outlineChapter),
});
export const generatedOutlineForChapterCount = (count: number) =>
  NovelOutlineSchema.extend({
    chapters: orderedChapters(outlineChapter.extend(chapterPlan)).length(count),
  });
export const outlineForChapterCount = (count: number) =>
  NovelOutlineSchema.refine((outline) => outline.chapters.length === count, {
    path: ['chapters'],
    message: `章节数必须等于请求的${count}章`,
  });
export const OutlineSourceSchema = z.object({
  sourceProposalId: z.uuid(),
  sourceProposalVersion: z.number().int().positive(),
  sourceProposalContent: StoryProposalSchema,
  generationInput: OutlineGenerationInputSchema,
});
export const SavedOutlineSchema = OutlineSourceSchema.extend({
  id: z.uuid(),
  projectId: ProjectIdSchema,
  content: NovelOutlineSchema,
  version: z.number().int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
}).refine(
  (outline) =>
    outline.content.chapters.length === outline.generationInput.chapterCount,
  { path: ['content', 'chapters'], message: '保存的章节数与生成参数不一致' },
);
export const OutlineStateSchema = z.object({
  outline: SavedOutlineSchema.nullable(),
  currentProposalId: z.uuid().nullable(),
  currentProposalVersion: z.number().int().positive().nullable(),
  isOutdated: z.boolean(),
});
export const OutlineCandidateSchema = OutlineSourceSchema.extend({
  generationRunId: z.uuid(),
  content: NovelOutlineSchema,
  provider: z.string().min(1),
  model: z.string().min(1),
  currentProposalVersion: z.number().int().positive().nullable(),
  isOutdated: z.boolean(),
}).refine(
  (candidate) =>
    candidate.content.chapters.length ===
    candidate.generationInput.chapterCount,
  { path: ['content', 'chapters'], message: '候选章节数与生成参数不一致' },
);
export const SaveOutlineSchema = z
  .strictObject({
    content: NovelOutlineSchema,
    expectedVersion: z.number().int().positive().max(2147483646).nullable(),
    source: z.discriminatedUnion('mode', [
      z.strictObject({ mode: z.literal('existing') }),
      z.strictObject({
        mode: z.literal('generation'),
        generationRunId: z.uuid(),
      }),
    ]),
  })
  .refine(
    (input) =>
      input.source.mode !== 'existing' || input.expectedVersion !== null,
    { path: ['source'], message: '首次保存必须采用成功生成的来源' },
  );
export type NovelOutline = z.infer<typeof NovelOutlineSchema>;
export type OutlineGenerationInput = z.infer<
  typeof OutlineGenerationInputSchema
>;
export type OutlineSource = z.infer<typeof OutlineSourceSchema>;
export type SavedOutline = z.infer<typeof SavedOutlineSchema>;
export type OutlineState = z.infer<typeof OutlineStateSchema>;
export type OutlineCandidate = z.infer<typeof OutlineCandidateSchema>;
export type SaveOutline = z.infer<typeof SaveOutlineSchema>;
