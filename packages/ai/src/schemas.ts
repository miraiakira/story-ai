import { z } from 'zod';

const required = (max: number) => z.string().trim().min(1, '不能为空').max(max);
export const ProjectInputSchema = z.object({
  title: required(100),
  description: z.string().trim().max(1000).default(''),
});
export const BriefSchema = z.object({
  storyIdea: z.string().trim().min(10, '故事创意至少 10 字').max(2000),
  genre: required(50),
  targetLength: required(100),
  styleRequirements: z.string().trim().max(1000).default(''),
});
const ActSchema = z.object({
  actNumber: z.number().int().min(1).max(3),
  title: required(100),
  summary: required(3000),
});
export const CharacterPortraitSchema = z.strictObject({
  face: z.enum(['round', 'oval', 'square']),
  hair: z.enum([
    'cropped',
    'sidePart',
    'fringe',
    'long',
    'bald',
    'bob',
    'tied',
    'curly',
  ]),
  eyewear: z.enum(['none', 'round', 'square']),
  expression: z.enum(['calm', 'smile', 'serious']),
  presentation: z.enum(['neutral', 'feminine', 'masculine']).optional(),
  age: z.enum(['unspecified', 'child', 'young', 'adult', 'older']).optional(),
  facialHair: z.enum(['none', 'mustache', 'beard', 'stubble']).optional(),
});
export type CharacterPortrait = z.infer<typeof CharacterPortraitSchema>;
export const CharacterPortraitSuggestionSchema =
  CharacterPortraitSchema.partial();
export const CharacterPortraitResultSchema = z.strictObject({
  suggestion: CharacterPortraitSuggestionSchema,
  provider: z.enum(['mock', 'deepseek']),
  chapterNumbers: z.array(z.number().int().positive()).max(8),
});
const portraitDescription = required(300);
export const CharacterPortraitRequestSchema = z.union([
  z.strictObject({ description: portraitDescription }),
  z.strictObject({
    mode: z.literal('manuscript'),
    name: required(100),
    role: z.string().trim().max(100).optional(),
  }),
]);
export const StoryCharacterSchema = z.object({
  name: required(100),
  role: required(100),
  motivation: required(1000),
  portrait: CharacterPortraitSchema.optional(),
  portraitDescription: portraitDescription.optional(),
});
export type StoryCharacter = z.infer<typeof StoryCharacterSchema>;
export const StoryProposalSchema = z.object({
  title: required(100),
  genre: required(50),
  logline: required(500),
  theme: required(1000),
  characters: z.array(StoryCharacterSchema).min(1).max(12),
  acts: z
    .array(ActSchema)
    .length(3)
    .superRefine((acts, ctx) => {
      acts.forEach((act, index) => {
        if (act.actNumber !== index + 1)
          ctx.addIssue({
            code: 'custom',
            path: [index, 'actNumber'],
            message: '三幕编号必须依次为1、2、3',
          });
      });
    }),
});
export const StoryCandidateSchema = z.object({
  direction: required(50),
  content: StoryProposalSchema,
});
export const StoryProposalCandidatesSchema = z.object({
  candidates: z
    .array(StoryCandidateSchema)
    .length(3)
    .superRefine((items, context) => {
      const directions = new Set<string>();
      const loglines = new Set<string>();
      items.forEach((item, index) => {
        if (
          directions.has(item.direction) ||
          loglines.has(item.content.logline)
        )
          context.addIssue({
            code: 'custom',
            path: [index],
            message: '三个方案的方向标签和一句话故事不能重复',
          });
        directions.add(item.direction);
        loglines.add(item.content.logline);
      });
    }),
});
export const SaveProposalSchema = z.object({
  brief: BriefSchema,
  content: StoryProposalSchema,
  expectedVersion: z.number().int().positive().max(2147483646).nullable(),
});
export const ProjectIdSchema = z.uuid();
export const StoryFactInputSchema = z.strictObject({
  title: required(80),
  content: required(600),
});
export const UpdateStoryFactSchema = StoryFactInputSchema.extend({
  id: z.uuid(),
  expectedVersion: z.number().int().min(1).max(2147483646),
});
export const StoryFactSchema = StoryFactInputSchema.extend({
  id: z.uuid(),
  version: z.number().int().positive(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export const StoryFactsSchema = z.array(StoryFactSchema);
export type StoryFact = z.infer<typeof StoryFactSchema>;
export type StoryFactInput = z.infer<typeof StoryFactInputSchema>;
export const ProjectSchema = ProjectInputSchema.extend({
  id: ProjectIdSchema,
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export const SavedProposalSchema = z.object({
  id: z.uuid(),
  projectId: ProjectIdSchema,
  brief: BriefSchema,
  content: StoryProposalSchema,
  version: z.number().int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export const CandidateSchema = StoryProposalCandidatesSchema.extend({
  brief: BriefSchema,
  provider: z.string(),
  model: z.string(),
});
export type Brief = z.infer<typeof BriefSchema>;
export type StoryProposal = z.infer<typeof StoryProposalSchema>;
export type ProjectInput = z.infer<typeof ProjectInputSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type SavedProposal = z.infer<typeof SavedProposalSchema>;
export type Candidate = z.infer<typeof CandidateSchema>;
export type StoryCandidate = z.infer<typeof StoryCandidateSchema>;
export type SaveProposal = z.infer<typeof SaveProposalSchema>;
