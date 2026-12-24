import 'server-only';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants, openAsBlob } from 'node:fs';
import {
  access,
  mkdir,
  open,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { z } from 'zod';
import {
  h3VideoSize,
  shotVideoDuration,
  shotVideoJobSchema,
  type ShotVideoJob,
} from '../../features/screenplay/shot-video';
import { AppError } from './errors';

const root = join(process.cwd(), '.storyforge-h3');
const python = join(root, 'engine', '.venv', 'bin', 'python');
const worker = join(process.cwd(), 'scripts', 'render-h3.py');
const stateSchema = shotVideoJobSchema.extend({
  pid: z.number().int().positive().optional(),
  reason: z.enum(['memory', 'reference', 'render']).optional(),
  need: z.number().nonnegative().optional(),
  available: z.number().nonnegative().optional(),
});
const activeStatuses = new Set(['queued', 'running', 'cancelling']);

function folderFor(id: string) {
  return join(root, 'jobs', z.uuid().parse(id));
}

export async function prepareH3() {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new AppError(
      'H3_UNAVAILABLE',
      '本地 MiniMax H3 需要 Apple 芯片 Mac。',
      503,
    );
  }
  try {
    await Promise.all([
      access(python, constants.X_OK),
      access(join(root, 'ready'), constants.R_OK),
    ]);
  } catch {
    throw new AppError(
      'H3_UNAVAILABLE',
      '本地 MiniMax H3 尚未安装完成。请在项目目录运行 bash scripts/setup-h3.sh。',
      503,
    );
  }
}

type ShotImage = { bytes: Buffer; extension: string };

export async function startH3Shot(
  prompt: string,
  {
    firstFrame,
    characterReference,
    reuseFirstFrame,
  }: {
    firstFrame?: ShotImage;
    characterReference?: ShotImage;
    reuseFirstFrame?: boolean;
  },
): Promise<ShotVideoJob> {
  const id = randomUUID();
  const folder = folderFor(id);
  const frame = firstFrame && `first-frame.${firstFrame.extension}`;
  const referenceFile =
    characterReference && `character-reference.${characterReference.extension}`;
  const state = { id, status: 'queued' } as const;
  await mkdir(folder, { recursive: true, mode: 0o700 });
  try {
    if (firstFrame && frame)
      await writeFile(join(folder, frame), firstFrame.bytes);
    if (characterReference && referenceFile)
      await writeFile(join(folder, referenceFile), characterReference.bytes);
    await writeFile(
      join(folder, 'input.json'),
      JSON.stringify({
        prompt,
        frame,
        reference: referenceFile ?? (reuseFirstFrame ? frame : undefined),
        duration: shotVideoDuration,
        ...h3VideoSize,
      }),
    );
    await writeFile(join(folder, 'state.json'), JSON.stringify(state));
    const log = await open(join(folder, 'worker.log'), 'a', 0o600);
    try {
      const child = spawn(python, ['-u', worker, root, folder], {
        detached: true,
        stdio: ['ignore', log.fd, log.fd],
        env: {
          NODE_ENV: process.env.NODE_ENV,
          PATH: ['/opt/homebrew/bin', process.env.PATH ?? ''].join(delimiter),
          HF_HUB_OFFLINE: '1',
          TRANSFORMERS_OFFLINE: '1',
        },
      });
      await new Promise<void>((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      child.unref();
    } finally {
      await log.close();
    }
    return state;
  } catch (error) {
    console.error('MiniMax H3 job start:', error);
    await rm(folder, { recursive: true, force: true });
    throw new AppError('H3_GENERATION_ERROR', '无法启动本地 MiniMax H3。', 502);
  }
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

export async function readH3Shot(
  id: string,
): Promise<ShotVideoJob | undefined> {
  const folder = folderFor(id);
  const path = join(folder, 'state.json');
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  const { pid, reason, need, available, ...state } = stateSchema.parse(
    JSON.parse(raw),
  );
  if (state.status === 'failed') {
    if (reason === 'reference') {
      return {
        ...state,
        error:
          '无法读取人物参考图。请换一张长宽比在 1:4 到 4:1 之间的 PNG、JPEG 或 WebP 图片。',
      };
    }
    const memoryMessage =
      need !== undefined && available !== undefined
        ? `试片约需 ${need.toFixed(1)} GB 可用内存，目前约有 ${available.toFixed(1)} GB。释放内存后重试。`
        : '本机可用内存不足，释放内存后重试。';
    return {
      ...state,
      error:
        reason === 'memory'
          ? memoryMessage
          : 'MiniMax H3 生成失败，请查看该任务的本地日志。',
    };
  }
  if (!activeStatuses.has(state.status)) return state;
  // An atomic write may have landed after we read a running state.
  if (pid ? !isAlive(pid) : Date.now() - (await stat(path)).mtimeMs > 10_000) {
    const fresh = await readFile(path, 'utf8');
    if (fresh !== raw) return readH3Shot(id);
    return { id, status: 'failed', error: 'MiniMax H3 进程中断，请重新生成。' };
  }
  if (
    await access(join(folder, 'cancel')).then(
      () => true,
      () => false,
    )
  ) {
    return { ...state, status: 'cancelling' };
  }
  return state;
}

export async function stopH3Shot(job: ShotVideoJob) {
  if (!activeStatuses.has(job.status)) return job;
  await writeFile(join(folderFor(job.id), 'cancel'), '');
  return readH3Shot(job.id);
}

export async function streamH3Shot(job: ShotVideoJob, request: Request) {
  if (job.status !== 'succeeded') {
    throw new AppError('H3_GENERATION_ERROR', '分镜结果还未生成。', 404);
  }
  const media = await openAsBlob(join(folderFor(job.id), 'video.mp4'), {
    type: 'video/mp4',
  }).catch(() => {
    throw new AppError('H3_GENERATION_ERROR', '找不到本地视频文件。', 404);
  });
  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store',
    'Content-Type': media.type,
  });
  const range = request.headers.get('range');
  let start = 0;
  let end = media.size - 1;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match?.[1]) {
      start = Number(match[1]);
      if (match[2]) end = Math.min(Number(match[2]), end);
    } else if (match?.[2]) {
      start = Math.max(0, media.size - Number(match[2]));
    } else {
      start = media.size;
    }
    if (!Number.isSafeInteger(start) || start > end) {
      headers.set('Content-Range', `bytes */${media.size}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${media.size}`);
  }
  headers.set('Content-Length', String(end - start + 1));
  const body =
    request.method === 'HEAD' ? null : media.slice(start, end + 1).stream();
  return new Response(body, { status: range ? 206 : 200, headers });
}
