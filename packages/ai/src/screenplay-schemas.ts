import { z } from 'zod';

export const MAX_SOURCE_LENGTH = 15000;
export const MAX_SOURCE_PARAGRAPHS = 200;
export const MAX_SCREENPLAY_SCENES = 6;
export const MAX_SCENE_BODY_LENGTH = 3200;
export const MAX_SHOT_PROMPT_LENGTH = 1800;

export function sourceParagraphs(source: string) {
  return source
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

const title = z.string().trim().min(1).max(100);
const source = z
  .string()
  .trim()
  .min(1)
  .max(MAX_SOURCE_LENGTH)
  .refine(
    (text) => sourceParagraphs(text).length <= MAX_SOURCE_PARAGRAPHS,
    `原文最多 ${MAX_SOURCE_PARAGRAPHS} 段`,
  );
const direction = z.string().trim().max(500);
const body = z.string().max(MAX_SCENE_BODY_LENGTH);
const paragraphNumbers = z
  .array(z.number().int().min(1).max(MAX_SOURCE_PARAGRAPHS))
  .min(1)
  .max(MAX_SOURCE_PARAGRAPHS)
  .refine(
    (numbers) => new Set(numbers).size === numbers.length,
    '原文段落编号不能重复',
  );

export const ScreenplayScenePlanSchema = z.object({
  title: z.string().trim().min(1).max(60),
  heading: z.string().trim().min(1).max(100),
  viewpoint: z.string().trim().min(1).max(120),
  beats: z.string().trim().min(1).max(600),
  paragraphNumbers,
});

export const ScreenplayPlanSchema = z.object({
  scenes: z.array(ScreenplayScenePlanSchema).min(1).max(MAX_SCREENPLAY_SCENES),
});

export const ScreenplaySceneBodySchema = z.object({ body: body.trim().min(1) });
export const ScreenplayBodiesSchema = z.object({
  scenes: z
    .array(
      ScreenplaySceneBodySchema.extend({
        number: z.number().int().min(1).max(MAX_SCREENPLAY_SCENES),
      }),
    )
    .min(1)
    .max(MAX_SCREENPLAY_SCENES),
});

const sourceFields = { title, source, direction };
const sceneIndex = z
  .number()
  .int()
  .min(0)
  .max(MAX_SCREENPLAY_SCENES - 1);

export function referencesFit(
  scenes: { paragraphNumbers: number[] }[],
  paragraphCount: number,
) {
  return scenes.every((scene) =>
    scene.paragraphNumbers.every((number) => number <= paragraphCount),
  );
}

export const ScreenplayRequestSchema = z
  .discriminatedUnion('action', [
    z.object({ ...sourceFields, action: z.literal('plan') }),
    z.object({
      ...sourceFields,
      action: z.literal('draft'),
      ...ScreenplayPlanSchema.shape,
      existingBodies: z.array(body).min(1).max(MAX_SCREENPLAY_SCENES),
    }),
    z.object({
      ...sourceFields,
      action: z.literal('rewrite'),
      ...ScreenplayPlanSchema.shape,
      sceneIndex,
      currentBody: body,
      note: direction,
    }),
  ])
  .superRefine((input, ctx) => {
    if (input.action === 'plan') return;
    if (!referencesFit(input.scenes, sourceParagraphs(input.source).length)) {
      ctx.addIssue({
        code: 'custom',
        path: ['scenes'],
        message: '引用的段落不在原文中',
      });
    }
    if (
      input.action === 'draft' &&
      (input.existingBodies.length !== input.scenes.length ||
        input.existingBodies.every((text) => text.trim()))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['existingBodies'],
        message: '请至少留出一场待生成的剧本',
      });
    }
    if (input.action === 'rewrite' && input.sceneIndex >= input.scenes.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['sceneIndex'],
        message: '找不到要重写的场次',
      });
    }
  });

export const ScreenplayDraftSchema = z.object({
  title: z.string().max(100),
  source: z.string().max(MAX_SOURCE_LENGTH),
  direction: z.string().max(500),
  scenes: z
    .array(
      ScreenplayScenePlanSchema.extend({
        title: z.string().max(60),
        heading: z.string().max(100),
        viewpoint: z.string().max(120),
        beats: z.string().max(600),
        paragraphNumbers: z
          .array(z.number().int().min(1).max(MAX_SOURCE_PARAGRAPHS))
          .max(MAX_SOURCE_PARAGRAPHS),
        body,
        shotPrompt: z.string().max(MAX_SHOT_PROMPT_LENGTH).optional(),
      }),
    )
    .max(MAX_SCREENPLAY_SCENES),
});

export type ScreenplayDraft = z.infer<typeof ScreenplayDraftSchema>;
export type ScreenplayScenePlan = z.infer<typeof ScreenplayScenePlanSchema>;
export type ScreenplayRequest = z.infer<typeof ScreenplayRequestSchema>;
