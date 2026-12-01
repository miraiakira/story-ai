import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  ChapterSourceSchema,
  GeneratedChapterContentSchema,
} from '../packages/ai/src/chapter-schemas';
import {
  createChapterProvider,
  timeoutConfig,
} from '../packages/ai/src/provider';
import { chapterQualityCases } from './chapter-quality-fixture';

vi.mock('../packages/ai/node_modules/server-only/index.js', () => ({}));

const runMode = process.env.STORYFORGE_QUALITY_RUN;
const enabled = runMode === 'mock' || runMode === 'real';

afterEach(() => vi.unstubAllEnvs());

it.skipIf(!enabled)(
  'Day 6 写作基线：逐章生成并保存可阅读样稿',
  async () => {
    if (runMode === 'mock') vi.stubEnv('AI_PROVIDER', 'mock');
    const provider = createChapterProvider();
    expect(provider.name).toBe(runMode === 'real' ? 'deepseek' : 'mock');
    const requestedCases = process.env.STORYFORGE_QUALITY_CASES?.split(',');
    const selectedCases = requestedCases
      ? requestedCases.map((id) => {
          const entry = chapterQualityCases.find((item) => item.id === id);
          if (!entry) throw new Error(`未知样稿：${id}`);
          return entry;
        })
      : chapterQualityCases;
    if (new Set(selectedCases).size !== selectedCases.length)
      throw new Error('样稿不能重复');
    const extraRequirements =
      process.env.STORYFORGE_QUALITY_EXTRA_REQUIREMENTS?.trim();
    const cases = selectedCases.map(({ id, source }) => ({
      id,
      source: extraRequirements
        ? ChapterSourceSchema.parse({
            ...source,
            generationInput: {
              ...source.generationInput,
              additionalRequirements: `${source.generationInput.additionalRequirements}\n${extraRequirements}`,
            },
          })
        : source,
    }));
    const phase = extraRequirements ? 'comparison' : 'baseline';
    const outputRoot = join(process.cwd(), '.quality-runs');
    await mkdir(outputRoot, { recursive: true });
    const output = await mkdtemp(join(outputRoot, `${runMode}-${phase}-`));
    console.info(`Day 6 样稿目录：${output}`);
    await writeFile(
      join(output, 'inputs.json'),
      JSON.stringify(
        {
          provider: provider.name,
          model: provider.model,
          cases,
        },
        null,
        2,
      ) + '\n',
    );

    for (const { id, source } of cases) {
      console.info(`开始生成 ${id}`);
      const draft = GeneratedChapterContentSchema.parse(
        await provider.generateChapter(
          source,
          AbortSignal.timeout(timeoutConfig()),
        ),
      );
      await writeFile(
        join(output, `${id}.md`),
        `# ${draft.title}\n\n${draft.body}\n`,
      );
      console.info(`${id} · ${draft.body.length} 字符`);
    }
  },
  370_000,
);
