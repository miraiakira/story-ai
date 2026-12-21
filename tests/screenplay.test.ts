import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../packages/ai/node_modules/server-only/index.js', () => ({}));
import { generateScreenplay } from '../packages/ai/src/provider';
import {
  createScreenplaySample,
  screenplaySample,
} from '../packages/ai/src/screenplay-sample';
import { ScreenplayRequestSchema } from '../packages/ai/src/screenplay-schemas';

const signal = new AbortController().signal;
const sample = createScreenplaySample();

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('handles wrapped and blank source lines and rejects out-of-range scene references', async () => {
  vi.stubEnv('AI_PROVIDER', 'mock');
  const input = {
    ...screenplaySample,
    source: '船靠岸。\r\n\r\n乘客下船。',
    action: 'plan',
  };
  const result = await generateScreenplay(
    ScreenplayRequestSchema.parse(input),
    signal,
  );
  expect(result).toMatchObject({
    scenes: [{ paragraphNumbers: [1] }, { paragraphNumbers: [2] }],
  });
  const invalid = ScreenplayRequestSchema.safeParse({
    ...input,
    action: 'rewrite',
    sceneIndex: 2,
    currentBody: '',
    note: '',
    scenes: sample.scenes,
  });
  expect(invalid.success).toBe(false);
});

it('drafts only empty scenes and returns a separate draft for a single rewrite', async () => {
  vi.stubEnv('AI_PROVIDER', 'mock');
  const result = await generateScreenplay(
    ScreenplayRequestSchema.parse({
      ...sample,
      action: 'draft',
      existingBodies: ['手写第一场', '', '  ', '手写第四场'],
    }),
    signal,
  );
  expect(result).toEqual({
    scenes: [
      { number: 2, body: sample.scenes[1]!.body },
      { number: 3, body: sample.scenes[2]!.body },
    ],
  });

  const rewrite = await generateScreenplay(
    ScreenplayRequestSchema.parse({
      ...sample,
      action: 'rewrite',
      sceneIndex: 0,
      currentBody: '我还在修改的场景',
      note: '',
    }),
    signal,
  );
  expect(rewrite).toMatchObject({ body: expect.stringContaining('空水囊') });
});

it('rejects a structured model response that cites a nonexistent source paragraph', async () => {
  vi.stubEnv('AI_PROVIDER', 'real');
  vi.stubEnv('DEEPSEEK_API_KEY', 'offline-test-key');
  vi.stubEnv('AI_MODEL', 'offline-test-model');
  const message = JSON.stringify({
    scenes: [{ ...sample.scenes[0], paragraphNumbers: [12] }],
  });
  const fetchMock = vi.fn(async () =>
    Response.json({
      id: 'offline-completion',
      object: 'chat.completion',
      created: 1,
      model: 'offline-test-model',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: message },
          finish_reason: 'stop',
        },
      ],
    }),
  );
  vi.stubGlobal('fetch', fetchMock);

  await expect(
    generateScreenplay(
      ScreenplayRequestSchema.parse({
        ...screenplaySample,
        action: 'plan',
      }),
      signal,
    ),
  ).rejects.toThrow('AI_OUTPUT_INVALID');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
