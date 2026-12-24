import 'server-only';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { MAX_SHOT_PROMPT_LENGTH } from '@storyforge/ai/screenplay-schemas';
import {
  maxShotFrameBytes,
  maxCompiledVideoPromptLength,
  sampleShotFrame,
  shotVideoJobSchema,
  shotVideoDuration,
} from '../../features/screenplay/shot-video';
import { AppError } from './errors';
import {
  prepareH3,
  readH3Shot,
  startH3Shot,
  stopH3Shot,
  streamH3Shot,
} from './local-h3';
import { ltxRequest, prepareLtxModel } from './local-ltx';

const ltxMode = z.enum(['vbvr', 'text-to-image', 'text-to-video']);
const shotMode = z.enum([
  ...ltxMode.options,
  'h3-text-to-video',
  'h3-image-to-video',
]);
const upstreamJobSchema = shotVideoJobSchema.extend({
  feature: ltxMode,
  error_code: z.string().nullable(),
  outputs: z.array(z.object({ id: z.uuid(), media_kind: z.string() })),
});
const queueSchema = z.object({
  active: z.array(
    z.object({
      generation: z.object({ id: z.uuid() }),
      progress: z.object({ progress: z.number() }).nullable().optional(),
    }),
  ),
});
const promptSchema = z.string().trim().min(1);
const generationErrors: Record<string, string> = {
  INTERRUPTED: '本地渲染进程中断，请重新生成。',
  CUDA_OOM: '本机内存不足，无法完成生成。',
};

export function requireLocalShotRequest(request: Request, mutation = false) {
  const host = request.headers.get('host')?.toLowerCase() ?? '';
  const origin = request.headers.get('origin');
  if (
    !/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host) ||
    (mutation && origin !== `http://${host}` && origin !== `https://${host}`)
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      '请从本机 StoryForge 网页使用分镜生成。',
      403,
    );
  }
}

async function readLtx<T>(
  response: Response,
  schema: z.ZodType<T>,
  message: string,
) {
  const body = await response.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!response.ok || !parsed.success) {
    if (response.status >= 500)
      console.error('LTX request failed:', response.status);
    throw new AppError(
      'LTX_GENERATION_ERROR',
      message,
      response.status === 404 ? 404 : 502,
    );
  }
  return parsed.data;
}

function postLtx(path: string, body?: unknown) {
  return ltxRequest(path, {
    method: 'POST',
    ...(body === undefined
      ? {}
      : {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
  });
}

function frameExtension(bytes: Buffer, label = '首帧') {
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpg';
  if (
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'webp';
  throw new AppError(
    'VALIDATION_ERROR',
    `请选择 PNG、JPEG 或 WebP ${label}。`,
    400,
  );
}

async function addInputAsset(path: string) {
  return readLtx(
    await postLtx('/api/assets', { path }),
    z.object({ id: z.uuid(), media_kind: z.literal('image') }),
    '无法读取首帧，请换一张图片。',
  );
}

async function loadUploadedFrame(
  frame: FormDataEntryValue | null,
  label = '首帧',
) {
  if (
    !(frame instanceof File) ||
    frame.size === 0 ||
    frame.size > maxShotFrameBytes
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      `请选择一张不超过 10 MB 的${label}。`,
      400,
    );
  }
  const bytes = Buffer.from(await frame.arrayBuffer());
  return { bytes, extension: frameExtension(bytes, label) };
}

function sampleFramePath() {
  return join(process.cwd(), 'public', sampleShotFrame);
}

async function prepareInputAsset(
  frame: FormDataEntryValue | null,
  useSample: boolean,
) {
  if (frame === null && useSample) return addInputAsset(sampleFramePath());
  const { bytes, extension } = await loadUploadedFrame(frame);
  const folder = await mkdtemp(join(tmpdir(), 'storyforge-frame-'));
  const path = join(folder, `start.${extension}`);
  try {
    await writeFile(path, bytes);
    return await addInputAsset(path);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function loadH3Frame(form: FormData) {
  const imageJob = form.get('imageJob');
  if (imageJob) {
    const asset = await getOutput(z.uuid().parse(imageJob), 'image');
    const response = await ltxRequest(`/api/assets/${asset.id}/bytes`);
    if (!response.ok) {
      await response.body?.cancel();
      throw new AppError('LTX_GENERATION_ERROR', '无法读取已生成的首帧。', 502);
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    return { bytes, extension: frameExtension(bytes) };
  }
  const frame = form.get('frame');
  if (frame === null && form.get('sample') === 'true') {
    const bytes = await readFile(sampleFramePath());
    return { bytes, extension: frameExtension(bytes) };
  }
  return loadUploadedFrame(frame);
}

export async function createShotVideo(request: Request) {
  requireLocalShotRequest(request, true);
  const contentLength = Number(request.headers.get('content-length'));
  const multipartAllowance = 64 * 1024;
  if (contentLength > 2 * maxShotFrameBytes + multipartAllowance) {
    throw new AppError(
      'VALIDATION_ERROR',
      '首帧和人物参考图各不能超过 10 MB。',
      413,
    );
  }
  const form = await request.formData().catch(() => {
    throw new AppError('VALIDATION_ERROR', '无法读取提示词和图片。', 400);
  });
  const mode = shotMode.parse(form.get('mode') ?? 'vbvr');
  const isH3 = mode === 'h3-text-to-video' || mode === 'h3-image-to-video';
  const reference = isH3 ? form.get('characterReference') : null;
  if (
    reference === null &&
    contentLength > maxShotFrameBytes + multipartAllowance
  ) {
    throw new AppError('VALIDATION_ERROR', '首帧不能超过 10 MB。', 413);
  }
  const prompt = promptSchema
    .max(
      mode === 'text-to-image'
        ? MAX_SHOT_PROMPT_LENGTH
        : maxCompiledVideoPromptLength,
    )
    .parse(form.get('prompt'));
  if (isH3) {
    await prepareH3();
    const characterReference =
      reference === null
        ? undefined
        : await loadUploadedFrame(reference, '人物参考图');
    return startH3Shot(prompt, {
      firstFrame:
        mode === 'h3-image-to-video' ? await loadH3Frame(form) : undefined,
      characterReference,
      reuseFirstFrame: form.get('reuseFirstFrame') === 'true',
    });
  }
  await prepareLtxModel(mode);
  const videoParams = {
    model: 'ltx-2.5-fast',
    prompt,
    promptProvenance: 'enhanced',
    aspectRatio: '16:9',
    resolution: '270p',
    duration: shotVideoDuration,
    fps: 24,
  };
  let response: Response;
  if (mode === 'text-to-image') {
    response = await postLtx('/api/generations/text-to-image', {
      params: { prompt, provider: 'local', width: 768, height: 432 },
    });
  } else if (mode === 'text-to-video') {
    response = await postLtx('/api/generations/text-to-video', {
      params: videoParams,
    });
  } else {
    const imageJob = form.get('imageJob');
    const asset = imageJob
      ? await getOutput(z.uuid().parse(imageJob), 'image')
      : await prepareInputAsset(
          form.get('frame'),
          form.get('sample') === 'true',
        );
    response = await postLtx('/api/generations/recipes/vbvr', {
      params: { ...videoParams, catalogId: 'vbvr' },
      inputs: { startFrame: { assetId: asset.id } },
    });
  }
  const job = await readLtx(
    response,
    upstreamJobSchema,
    '无法提交生成任务，请检查本地模型和运行日志。',
  );
  return { id: job.id, status: job.status };
}

async function getUpstreamJob(id: string) {
  z.uuid().parse(id);
  return readLtx(
    await ltxRequest(`/api/generations/${id}`),
    upstreamJobSchema,
    '找不到这条分镜生成任务。',
  );
}

export async function readShotVideo(id: string) {
  const h3 = await readH3Shot(id);
  if (h3) return h3;
  const job = await getUpstreamJob(id);
  let progress: number | undefined;
  if (job.status === 'running') {
    const response = await ltxRequest('/api/generation-queue');
    const body = queueSchema.safeParse(await response.json().catch(() => null));
    const value =
      body.success &&
      body.data.active.find((entry) => entry.generation.id === id)?.progress
        ?.progress;
    if (typeof value === 'number') progress = Math.min(100, Math.max(0, value));
  }
  return {
    id: job.id,
    status: job.status,
    progress,
    error:
      job.status === 'failed'
        ? (generationErrors[job.error_code ?? ''] ??
          `本地生成失败（${job.error_code ?? '未知错误'}）。`)
        : undefined,
  };
}

export async function stopShotVideo(id: string) {
  const h3 = await readH3Shot(id);
  if (h3) return stopH3Shot(h3);
  const job = await getUpstreamJob(id);
  if (job.status !== 'queued' && job.status !== 'running')
    return { id, status: job.status };
  const cancelled = await readLtx(
    await postLtx(`/api/generations/${id}/cancel`),
    upstreamJobSchema,
    '无法取消试片。',
  );
  return { id, status: cancelled.status };
}

async function getOutput(id: string, kind: 'video' | 'image') {
  const job = await getUpstreamJob(id);
  const asset = job.outputs.find((output) => output.media_kind === kind);
  if (job.status !== 'succeeded' || !asset) {
    throw new AppError('LTX_GENERATION_ERROR', '分镜结果还未生成。', 404);
  }
  return asset;
}

export async function streamShotVideo(
  id: string,
  kind: 'video' | 'image',
  request: Request,
) {
  const h3 = await readH3Shot(id);
  if (h3) {
    if (kind === 'image')
      throw new AppError('H3_GENERATION_ERROR', '此任务生成的是视频。', 404);
    return streamH3Shot(h3, request);
  }
  const asset = await getOutput(id, kind);
  const range = request.headers.get('range');
  const response = await ltxRequest(`/api/assets/${asset.id}/bytes`, {
    method: request.method,
    headers: range ? { Range: range } : {},
    signal: request.signal,
  });
  if (!response.ok && response.status !== 416) {
    await response.body?.cancel();
    throw new AppError('LTX_GENERATION_ERROR', '无法读取分镜结果。', 502);
  }
  const headers = new Headers({ 'Cache-Control': 'private, no-store' });
  for (const name of [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
  ]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers });
}
