import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Only the server-only marker is replaced; the real SDK/adapter execute against fake fetch.
vi.mock('../packages/ai/node_modules/server-only/index.js', () => ({}));
import {
  createProvider,
  createOutlineProvider,
  suggestCharacterPortrait,
  timeoutConfig,
} from '../packages/ai/src/provider';
import { SavedProposalSchema } from '../packages/ai/src/schemas';
import { source, outline } from './outline-fixtures';
import { proposal } from './outline-fixtures';
import { mockCandidates } from '../packages/ai/src/mock';

const brief = {
  storyIdea: '一个修复旧钟表的人收到来自未来的信件',
  genre: '科幻',
  targetLength: '一万字',
  styleRequirements: '',
};
const model = 'test-deepseek-model';
function response(content: string) {
  return new Response(
    JSON.stringify({
      id: 'test-completion',
      object: 'chat.completion',
      created: 1,
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
}
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(() => {
  vi.stubEnv('AI_PROVIDER', 'real');
  vi.stubEnv('DEEPSEEK_API_KEY', 'test-key-not-a-secret');
  vi.stubEnv('AI_MODEL', model);
  vi.stubEnv('AI_TIMEOUT_MS', '30000');
  fetchMock = vi.fn<typeof fetch>();
  // An unstubbed request fails locally, so no test can accidentally call a model.
  fetchMock.mockRejectedValue(new Error('Unconfigured test response'));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('DeepSeek Provider（真实 SDK + 离线 HTTP 替身）', () => {
  const description = '短发，戴圆框眼镜';
  const portrait = {
    face: 'oval',
    hair: 'cropped',
    eyewear: 'round',
    expression: 'serious',
  };
  it('正文画像请求携带目标人物和章节片段，允许无明确外貌时返回空对象', async () => {
    const source = {
      name: '沈苇',
      passages: [{ chapterNumber: 2, text: '沈苇留着短发。许沅摘下了眼镜。' }],
    };
    fetchMock.mockResolvedValueOnce(response('{}'));
    await expect(
      suggestCharacterPortrait(source, new AbortController().signal),
    ).resolves.toEqual({});
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(payload.messages[0].content).toContain('区分同场其他人');
    expect(payload.messages[1].content.split('\n').at(-1)).toBe(
      JSON.stringify(source),
    );
  });
  it('DeepSeek 可组合性别呈现、年龄、发型和胡须，也可省略未知字段', async () => {
    const suggestion = {
      presentation: 'masculine',
      age: 'older',
      hair: 'curly',
      facialHair: 'beard',
    };
    fetchMock.mockResolvedValueOnce(response(JSON.stringify(suggestion)));
    await expect(
      suggestCharacterPortrait(
        {
          name: '老陈',
          role: '年长男性',
          passages: [
            { chapterNumber: 1, text: '老陈头发自然卷，留着络腮胡。' },
          ],
        },
        new AbortController().signal,
      ),
    ).resolves.toEqual(suggestion);
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(payload.messages[1].content).toContain('年长男性');
  });
  it('画像建议使用现有 JSON 接口，只接受预设外貌选项', async () => {
    const partial = { hair: 'cropped', eyewear: 'round' };
    fetchMock.mockResolvedValueOnce(response(JSON.stringify(partial)));
    await expect(
      suggestCharacterPortrait(description, new AbortController().signal),
    ).resolves.toEqual(partial);
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(payload.response_format).toEqual({ type: 'json_object' });
    expect(payload.messages[1].content.split('\n').at(-1)).toBe(
      JSON.stringify({ description }),
    );
    fetchMock.mockResolvedValueOnce(
      response(JSON.stringify({ ...portrait, hair: 'custom' })),
    );
    await expect(
      suggestCharacterPortrait(description, new AbortController().signal),
    ).rejects.toThrow('AI_OUTPUT_INVALID');
  });
  it('Mock 画像稳定，旧提案和保存了画像的提案均能读取', async () => {
    vi.stubEnv('AI_PROVIDER', 'mock');
    const signal = new AbortController().signal;
    await expect(
      suggestCharacterPortrait(description, signal),
    ).resolves.toEqual({
      hair: 'cropped',
      eyewear: 'round',
    });
    await expect(
      suggestCharacterPortrait('琥珀色眼睛', signal),
    ).resolves.toEqual({});
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      SavedProposalSchema.parse(proposal).content.characters[0].portrait,
    ).toBeUndefined();
    const content = {
      ...proposal.content,
      characters: proposal.content.characters.map((character, index) =>
        index === 0
          ? { ...character, portrait, portraitDescription: description }
          : character,
      ),
    };
    expect(
      SavedProposalSchema.parse({ ...proposal, content }).content.characters[0],
    ).toMatchObject({ portrait, portraitDescription: description });
  });
  it('Mock 从多种正文写法识别目标人物，略过其他人物外貌', async () => {
    vi.stubEnv('AI_PROVIDER', 'mock');
    await expect(
      suggestCharacterPortrait(
        {
          name: '沈苇',
          passages: [
            {
              chapterNumber: 2,
              text: '许沅留着长发。沈苇的头发剪得很短，沈苇戴着一副圆框眼镜。',
            },
          ],
        },
        new AbortController().signal,
      ),
    ).resolves.toEqual({ hair: 'cropped', eyewear: 'round' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('未配置超时时默认90秒，超过120秒的配置仍被拒绝', async () => {
    vi.stubEnv('AI_TIMEOUT_MS', undefined);
    expect(timeoutConfig()).toBe(90000);
    vi.stubEnv('AI_TIMEOUT_MS', '120001');
    await expect(
      createProvider().generate(brief, new AbortController().signal),
    ).rejects.toThrow('AI_CONFIG_ERROR');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([
    [401, 'AI_AUTH_ERROR'],
    [402, 'AI_BALANCE_ERROR'],
    [403, 'AI_ACCESS_ERROR'],
    [400, 'AI_REQUEST_ERROR'],
    [404, 'AI_REQUEST_ERROR'],
    [422, 'AI_REQUEST_ERROR'],
    [429, 'AI_RATE_LIMIT'],
    [503, 'AI_PROVIDER_ERROR'],
  ])(
    '供应商HTTP %s映射安全错误%s，不泄漏原始信息或重试',
    async (status, code) => {
      fetchMock.mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              message: 'secret-raw-response',
              type: 'invalid_request_error',
            },
          }),
          {
            status: Number(status),
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
      await expect(
        createProvider().generate(brief, new AbortController().signal),
      ).rejects.toThrow(String(code));
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );
  it('网络错误被安全分类，不输出原始错误', async () => {
    fetchMock.mockRejectedValue(new TypeError('secret-network-details'));
    await expect(
      createProvider().generate(brief, new AbortController().signal),
    ).rejects.toThrow('AI_NETWORK_ERROR');
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it('大纲能力复用DeepSeek JSON传输，并发送正式来源和章节参数', async () => {
    fetchMock.mockResolvedValue(response(JSON.stringify(outline)));
    await expect(
      createOutlineProvider().generateOutline(
        source,
        new AbortController().signal,
      ),
    ).resolves.toEqual(outline);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://api.deepseek.com/v1/chat/completions');
    const body = JSON.parse(String(init?.body));
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toContain('endingHook');
    expect(body.messages[0].content).toContain('requiredEvents');
    expect(body.messages[0].content).toContain('continuityFacts');
    expect(body.messages[1].content).toContain(source.sourceProposalId);
    expect(body.messages[1].content).toContain('chapterCount');
  });
  it.each([
    outline.chapters.slice(0, 3),
    outline.chapters.map((chapter) => ({ ...chapter, requiredEvents: '' })),
  ])('真实适配器拒绝章数错误或缺少必写事件的大纲 %#', async (chapters) => {
    fetchMock.mockResolvedValue(
      response(JSON.stringify({ ...outline, chapters })),
    );
    await expect(
      createOutlineProvider().generateOutline(
        source,
        new AbortController().signal,
      ),
    ).rejects.toThrow('AI_OUTPUT_INVALID');
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it('Mock大纲无需密钥，且不发网络请求', async () => {
    vi.stubEnv('AI_PROVIDER', 'mock');
    vi.stubEnv('DEEPSEEK_API_KEY', '');
    vi.stubEnv('AI_MODEL', '');
    await expect(
      createOutlineProvider().generateOutline(
        source,
        new AbortController().signal,
      ),
    ).resolves.toEqual(outline);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('调用 DeepSeek Chat Completions，发送 JSON 模式和配置模型，校验返回提案', async () => {
    const content = mockCandidates(brief);
    fetchMock.mockResolvedValue(response(JSON.stringify(content)));
    const provider = createProvider();
    expect(provider.name).toBe('deepseek');
    await expect(
      provider.generate(brief, new AbortController().signal),
    ).resolves.toEqual(content);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://api.deepseek.com/v1/chat/completions');
    const body = JSON.parse(String(init?.body));
    expect(body.model).toBe(model);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toContain('characters');
    expect(body.messages[0].content).toContain('candidates');
    expect(body.messages[0].content).toContain('JSON');
  });
  it('新生成的提案必须给每位人物提供画像和外貌设定', async () => {
    const batch = mockCandidates(brief);
    batch.candidates[0].content.characters[0].portrait = undefined;
    fetchMock.mockResolvedValueOnce(response(JSON.stringify(batch)));
    await expect(
      createProvider().generate(brief, new AbortController().signal),
    ).rejects.toThrow('AI_OUTPUT_INVALID');
  });
  it.each(['not-json', JSON.stringify({ title: '缺少字段' })])(
    '拒绝非法输出：%s',
    async (content) => {
      fetchMock.mockResolvedValue(response(content));
      await expect(
        createProvider().generate(brief, new AbortController().signal),
      ).rejects.toThrow('AI_OUTPUT_INVALID');
    },
  );
  it.each(['DEEPSEEK_API_KEY', 'AI_MODEL'])(
    '缺少 %s 时不发送请求',
    async (key) => {
      vi.stubEnv(key, '');
      await expect(
        createProvider().generate(brief, new AbortController().signal),
      ).rejects.toThrow('AI_CONFIG_ERROR');
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it('供应商失败不自动重试', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 503 }));
    await expect(
      createProvider().generate(brief, new AbortController().signal),
    ).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('把取消信号传到 HTTP 请求', async () => {
    const controller = new AbortController();
    let notifyStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    let signal: AbortSignal | null | undefined;
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          signal = init?.signal;
          signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
          notifyStarted();
        }),
    );
    const result = createProvider().generate(brief, controller.signal);
    const assertion = expect(result).rejects.toThrow();
    await started;
    controller.abort();
    await assertion;
    expect(signal?.aborted).toBe(true);
  });
  it('Mock 模式不需要 DeepSeek 配置且不请求网络', async () => {
    vi.stubEnv('AI_PROVIDER', 'mock');
    vi.stubEnv('DEEPSEEK_API_KEY', '');
    vi.stubEnv('AI_MODEL', '');
    const provider = createProvider();
    expect(provider.name).toBe('mock');
    await expect(
      provider.generate(brief, new AbortController().signal),
    ).resolves.toEqual(mockCandidates(brief));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
