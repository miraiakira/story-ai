import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../packages/ai/node_modules/server-only/index.js', () => ({}));
import { createChapterProvider } from '../packages/ai/src/provider';
import { source, content, savedText, makeSource } from './chapter-fixtures';
const revision = {
  ...source,
  revision: {
    baseTextId: savedText.id,
    baseVersion: 1,
    instructions: '缩短开场对白',
  },
};
const model = 'test-deepseek-model';
const reply = (text: string, finish = 'stop') =>
  new Response(
    JSON.stringify({
      id: 'offline',
      object: 'chat.completion',
      created: 1,
      model,
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: text },
          finish_reason: finish,
        },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(() => {
  vi.stubEnv('AI_PROVIDER', 'real');
  vi.stubEnv('DEEPSEEK_API_KEY', 'test-key-not-a-secret');
  vi.stubEnv('AI_MODEL', model);
  vi.stubEnv('AI_TIMEOUT_MS', '90000');
  fetchMock = vi
    .fn<typeof fetch>()
    .mockRejectedValue(new Error('No real network allowed'));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe('正文Provider：真实SDK和离线HTTP替身', () => {
  it('把已保存大纲的写作计划和完整前章送给模型，无需手填本章约束', async () => {
    fetchMock.mockResolvedValue(reply(JSON.stringify(content)));
    const lastChapter = source.sourceOutlineContent.chapters.length;
    const previousBody = '开头的底稿归属。' + '正文。'.repeat(1400);
    const input = makeSource(lastChapter, {
      mode: 'previous_saved',
      previousChapterNumber: lastChapter - 1,
      previousTextId: savedText.id,
      previousTextVersion: 2,
      excerpt: previousBody,
      truncated: false,
    });
    const plannedChapter = input.sourceOutlineContent.chapters[lastChapter - 1];
    expect(plannedChapter.requiredEvents).toBeTruthy();
    expect(plannedChapter.continuityFacts).toBeTruthy();
    await createChapterProvider().generateChapter(
      input,
      new AbortController().signal,
    );
    expect(fetchMock).toHaveBeenCalledOnce();
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(payload.messages[0].content).toContain('这是终章');
    expect(payload.messages[0].content).toContain('已保存前文或手工背景优先');
    expect(payload.messages[0].content).toContain('人物各自掌握的信息');
    const prompt: string = payload.messages[1].content;
    const modelInput = JSON.parse(prompt.slice(prompt.indexOf('\n') + 1));
    expect(modelInput).toMatchObject({
      continuity: { excerpt: previousBody, truncated: false },
    });
    expect(modelInput.generationInput.writingConstraints).toBeUndefined();
    expect(modelInput.sourceOutlineContent.chapters[lastChapter - 1]).toEqual(
      plannedChapter,
    );
  });
  it.each([false, true])(
    '新写和改稿均将写作约束传给模型（改稿=%s）',
    async (isRevision) => {
      fetchMock.mockResolvedValue(reply(JSON.stringify(content)));
      const writingConstraints = {
        requiredEvents: '核对实测数据',
        continuityFacts: '实测水位高于系统',
        endingBeat: '发现旧签名',
      };
      const input = isRevision ? revision : source;
      await createChapterProvider().generateChapter(
        {
          ...input,
          generationInput: { ...input.generationInput, writingConstraints },
        },
        new AbortController().signal,
        isRevision ? savedText.content : undefined,
      );
      expect(fetchMock).toHaveBeenCalledOnce();
      const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
      expect(payload.messages[0].content).toContain(
        'generationInput.writingConstraints',
      );
      const prompt: string = payload.messages[1].content;
      expect(JSON.parse(prompt.slice(prompt.indexOf('\n') + 1))).toMatchObject({
        generationInput: { writingConstraints },
      });
    },
  );
  it('改稿在同一请求中发送完整原稿和修改要求', async () => {
    fetchMock.mockResolvedValue(reply(JSON.stringify(content)));
    await expect(
      createChapterProvider().generateChapter(
        revision,
        new AbortController().signal,
        savedText.content,
      ),
    ).resolves.toEqual(content);
    expect(fetchMock).toHaveBeenCalledOnce();
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    const prompt: string = payload.messages[1].content;
    expect(JSON.parse(prompt.slice(prompt.indexOf('\n') + 1))).toMatchObject({
      original: savedText.content,
      revision: revision.revision,
    });
  });
  it('Mock 可从单字原稿生成符合长度约束的改稿', async () => {
    vi.stubEnv('AI_PROVIDER', 'mock');
    const result = await createChapterProvider().generateChapter(
      revision,
      new AbortController().signal,
      { title: '原稿', body: '雨' },
    );
    expect(result).toMatchObject({
      title: '原稿',
      body: expect.stringContaining('\n\n雨\n\n'),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('DeepSeek JSON模式一次请求发送正确快照，返回正文', async () => {
    fetchMock.mockResolvedValue(reply(JSON.stringify(content)));
    await expect(
      createChapterProvider().generateChapter(
        source,
        new AbortController().signal,
      ),
    ).resolves.toEqual(content);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://api.deepseek.com/v1/chat/completions');
    const body = JSON.parse(String(init?.body));
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].content).toContain('小说叙事正文');
    expect(body.messages[1].content).toContain(source.sourceOutlineId);
    expect(body.messages[1].content).toContain(
      source.sourceProposalContent.characters[0].name,
    );
  });
  it('Mock无需密钥，不访问网络，保持同一正文校验', async () => {
    vi.stubEnv('AI_PROVIDER', 'mock');
    vi.stubEnv('DEEPSEEK_API_KEY', '');
    vi.stubEnv('AI_MODEL', '');
    await expect(
      createChapterProvider().generateChapter(
        source,
        new AbortController().signal,
      ),
    ).resolves.toEqual(content);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([JSON.stringify(content), '{"title":"unfinished"'])(
    'length终止即使JSON合法也拒绝，不续写 %#',
    async (text) => {
      fetchMock.mockResolvedValue(reply(text, 'length'));
      await expect(
        createChapterProvider().generateChapter(
          source,
          new AbortController().signal,
        ),
      ).rejects.toThrow('AI_OUTPUT_TRUNCATED');
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );
  it('合法JSON但正文太短仍被拒绝', async () => {
    fetchMock.mockResolvedValue(
      reply(JSON.stringify({ title: '标题', body: '摘要而非正文' })),
    );
    await expect(
      createChapterProvider().generateChapter(
        source,
        new AbortController().signal,
      ),
    ).rejects.toThrow('AI_OUTPUT_INVALID');
  });
  it('供应商认证错误安全分类且不自动重试', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { message: 'secret-raw-error', type: 'invalid_request_error' },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await expect(
      createChapterProvider().generateChapter(
        source,
        new AbortController().signal,
      ),
    ).rejects.toThrow('AI_AUTH_ERROR');
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it('取消传到底层HTTP，旧请求不会继续等待', async () => {
    const controller = new AbortController();
    let notifyStarted!: () => void;
    let observed: AbortSignal | null | undefined;
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          observed = init?.signal;
          observed?.addEventListener(
            'abort',
            () => reject(new DOMException('cancelled', 'AbortError')),
            { once: true },
          );
          notifyStarted();
        }),
    );
    const assertion = expect(
      createChapterProvider().generateChapter(source, controller.signal),
    ).rejects.toThrow();
    await started;
    controller.abort();
    await assertion;
    expect(observed?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
