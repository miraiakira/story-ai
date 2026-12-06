import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { chapterSource } from '../apps/web/src/server/repositories/chapter-source';
import { assembleManuscript } from '../apps/web/src/server/services/manuscript-assembly';
import {
  GeneratedChapterContentSchema,
  SavedChapterTextSchema,
  type SavedChapterText,
} from '../packages/ai/src/chapter-schemas';
import { SavedOutlineSchema } from '../packages/ai/src/outline-schemas';
import {
  createChapterProvider,
  timeoutConfig,
} from '../packages/ai/src/provider';
import { chapterQualityCases } from './chapter-quality-fixture';

vi.mock('../packages/ai/node_modules/server-only/index.js', () => ({}));

const runMode = process.env.STORYFORGE_MANUSCRIPT_RUN;
const base = chapterQualityCases[0].source;
const ending = {
  chapterNumber: 4,
  title: '回执',
  summary:
    '诊所经备用路线抵达高处。沈苇拿着底稿在新记录上签字，等父亲从下游撤回来。',
  conflict:
    '父亲可以把递交底稿交给女儿，也可以亲自说明当年为什么签了字。沈苇决定怎样把原表提交。',
  endingHook:
    '父亲在底稿旁签下自己的情况说明。沈苇将两份材料一同提交，收到记录已入档的回执。',
};
const writingConstraints = [
  {
    requiredEvents: '沈苇先复核仪器，确认偏差会影响撤离。',
    continuityFacts:
      '实测水位比系统读数高三十厘米。值班簿照片与签字底稿是两件物证。',
    endingBeat: '沈苇在值班簿末页认出父亲两年前的签名。',
  },
  {
    requiredEvents: '父亲起初持有签字底稿。父女谈崩后，他把实体底稿交给沈苇。',
    endingBeat: '许沅告知救护车仍在桥对面，诊所尚未撤离。',
  },
  {
    requiredEvents:
      '确认桥封后，沈苇当场确认备用路线可走，署名广播实际读数和路线。',
    endingBeat: '诊所开始撤离，沈苇得知父亲还在下游闸房。',
  },
  {
    requiredEvents:
      '明确交代诊所及父亲的处境。父亲亲自说明当年为何签字，沈苇提交两份材料。',
    endingBeat: ending.endingHook,
  },
];

it.skipIf(runMode !== 'mock' && runMode !== 'real')(
  '《潮位线以下》从开篇逐章接续到结局，并汇总完整稿',
  async () => {
    if (runMode === 'mock') vi.stubEnv('AI_PROVIDER', 'mock');
    try {
      const provider = createChapterProvider();
      expect(provider.name).toBe(runMode === 'real' ? 'deepseek' : 'mock');
      const readAt = new Date().toISOString();
      const outline = SavedOutlineSchema.parse({
        id: base.sourceOutlineId,
        version: base.sourceOutlineVersion,
        projectId: base.projectId,
        sourceProposalId: base.sourceProposalId,
        sourceProposalVersion: base.sourceProposalVersion,
        sourceProposalContent: base.sourceProposalContent,
        generationInput: {
          ...base.sourceOutlineGenerationInput,
          chapterCount: 4,
        },
        content: {
          ...base.sourceOutlineContent,
          synopsis:
            '用沈苇的第三人称限知视角，写她如何让下游诊所撤离，并与父亲一起提交当年的原始记录。',
          chapters: [...base.sourceOutlineContent.chapters, ending],
        },
        createdAt: readAt,
        updatedAt: readAt,
      });
      const outputRoot = join(process.cwd(), '.quality-runs');
      await mkdir(outputRoot, { recursive: true });
      const output = await mkdtemp(join(outputRoot, `manuscript-${runMode}-`));
      console.info(`《潮位线以下》四章样稿目录 ${output}`);
      await writeFile(
        join(output, 'inputs.json'),
        JSON.stringify(
          {
            provider: provider.name,
            model: provider.model,
            outline,
            writingConstraints,
          },
          null,
          2,
        ) + '\n',
      );

      const texts: SavedChapterText[] = [];
      for (const plan of outline.content.chapters) {
        const previous = texts.at(-1) ?? null;
        const source = chapterSource(
          {
            projectId: outline.projectId,
            outlineId: outline.id,
            outlineVersion: outline.version,
            chapterNumber: plan.chapterNumber,
          },
          outline,
          {
            targetCharacters: 1500,
            additionalRequirements:
              '用人物行动与对白推进。关键选择要有可见的后果。',
            writingConstraints: writingConstraints[plan.chapterNumber - 1],
            continuity: previous
              ? { mode: 'previous_saved' }
              : { mode: 'none' },
          },
          previous,
        );
        if (previous)
          expect(source.continuity).toMatchObject({
            previousTextId: previous.id,
            previousTextVersion: previous.version,
            excerpt: previous.content.body,
            truncated: false,
          });
        await writeFile(
          join(output, `source-${plan.chapterNumber}.json`),
          JSON.stringify(source, null, 2) + '\n',
        );
        const content = GeneratedChapterContentSchema.parse(
          await provider.generateChapter(
            source,
            AbortSignal.timeout(timeoutConfig()),
          ),
        );
        texts.push(
          SavedChapterTextSchema.parse({
            id: randomUUID(),
            projectId: source.projectId,
            chapterNumber: source.chapterNumber,
            sourceOutlineId: source.sourceOutlineId,
            sourceOutlineVersion: source.sourceOutlineVersion,
            sourceProposalId: source.sourceProposalId,
            sourceProposalVersion: source.sourceProposalVersion,
            sourceSnapshot: source,
            content,
            version: 1,
            createdAt: readAt,
            updatedAt: readAt,
          }),
        );
        await writeFile(
          join(output, `chapter-${plan.chapterNumber}.md`),
          `# ${content.title}\n\n${content.body}\n`,
        );
      }
      const manuscript = assembleManuscript({
        selection: {
          projectId: outline.projectId,
          outlineId: outline.id,
          outlineVersion: outline.version,
        },
        projectTitle: outline.content.title,
        currentOutline: outline,
        currentProposalId: outline.sourceProposalId,
        currentProposalVersion: outline.sourceProposalVersion,
        texts,
        readAt,
      });
      expect(manuscript).toMatchObject({
        savedChapters: 4,
        isComplete: true,
        continuityOutdatedChapterNumbers: [],
      });
      await writeFile(
        join(output, manuscript.exportFilename),
        manuscript.exportText,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  },
  500_000,
);
