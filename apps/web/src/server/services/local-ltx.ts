import 'server-only';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import {
  access,
  copyFile,
  link,
  mkdir,
  open,
  readFile,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { AppError } from './errors';

const ltxVersion = 'ltx-2.5';
const data = join(process.cwd(), '.storyforge-ltx');
const checkpointFiles = [
  `${ltxVersion}/ltx-2.5-22b-distilled-transformer-bf16.safetensors`,
  `${ltxVersion}/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors`,
  `${ltxVersion}/ltx-2.5-video-vae-conv-bf16.safetensors`,
  `${ltxVersion}/ltx-2.5-audio-vae-bf16.safetensors`,
  `${ltxVersion}/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors`,
];
const vbvrCheckpoint = 'loras/vbvr/Ltx2.3-Licon-VBVR-I2V-390K-R32.safetensors';

// Hold one worker per data directory. Its authenticated endpoint lets a
// restarted Next.js process reconnect without interrupting the generation queue.
const launcher = `
import fcntl, json, os, socket, sys, time
from pathlib import Path

data = Path(os.environ['LTX_APP_DATA_DIR'])
record = data / 'worker.json'
lock = (data / 'worker.lock').open('a')
try:
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    sys.exit(0)
record.unlink(missing_ok=True)

listener = socket.socket()
listener.bind(('127.0.0.1', 0))
port = listener.getsockname()[1]
os.environ['LTX_PORT'] = str(port)
sys.path.insert(0, os.getcwd())
from ltx2_server import app, handler
import uvicorn

# The writer already receives CPU video frames. Copy Metal audio here too,
# while the producer still owns the device, before PyAV's separate thread runs.
try:
    from ltx_pipelines.utils.media_io.threaded_writer import ThreadedContainerWriter
except ImportError:
    pass
else:
    write_audio = ThreadedContainerWriter.write_audio

    def write_host_audio(writer, audio):
        if audio.waveform.device.type == 'mps':
            audio = audio.to(device='cpu')
        return write_audio(writer, audio)

    ThreadedContainerWriter.write_audio = write_host_audio
    print('StoryForge LTX: audio handed to the media writer on CPU', flush=True)

last_request = time.monotonic()

@app.middleware('http')
async def note_activity(request, call_next):
    global last_request
    last_request = time.monotonic()
    return await call_next(request)

class Server(uvicorn.Server):
    async def startup(self, sockets=None):
        await super().startup(sockets=sockets)
        if self.started:
            temporary = record.with_suffix('.tmp')
            with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as stream:
                json.dump(dict(port=port, token=os.environ['LTX_AUTH_TOKEN']), stream)
            temporary.replace(record)

    async def on_tick(self, counter):
        if counter % 100 == 0 and time.monotonic() - last_request > 900:
            queue = handler.queued_generations.get_queue_snapshot()
            if not queue.queued and not queue.active:
                self.should_exit = True
        return await super().on_tick(counter)

try:
    Server(uvicorn.Config(app, access_log=False)).run(sockets=[listener])
finally:
    record.unlink(missing_ok=True)
`;

type LtxWorker = { url: string; token: string };
const workers = globalThis as typeof globalThis & {
  storyforgeLtx?: Promise<LtxWorker>;
};

function unavailable(message: string) {
  return new AppError('LTX_UNAVAILABLE', message, 503);
}

export async function prepareLtxModel(
  mode: 'text-to-image' | 'text-to-video' | 'vbvr',
) {
  const source =
    process.env.STORYFORGE_LTX_MODELS_DIR ??
    join(homedir(), 'Library', 'Application Support', 'LTXDesktop', 'models');
  await mkdir(data, { recursive: true, mode: 0o700 });
  if (mode === 'text-to-image') {
    const imageModel = join(source, 'Z-Image-Turbo');
    try {
      await access(join(imageModel, 'model_index.json'), constants.R_OK);
    } catch {
      throw unavailable('请先在 LTX Desktop 下载 Z-Image-Turbo 图片模型。');
    }
    await mkdir(join(data, 'models'), { recursive: true });
    try {
      await symlink(imageModel, join(data, 'models', 'Z-Image-Turbo'), 'dir');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    return;
  }

  const files =
    mode === 'vbvr' ? [...checkpointFiles, vbvrCheckpoint] : checkpointFiles;
  const paths = files.map((name) => ({
    source: join(source, name),
    target: join(data, 'models', name),
  }));
  try {
    await Promise.all(paths.map((path) => access(path.source, constants.R_OK)));
  } catch {
    throw unavailable(
      mode === 'vbvr'
        ? '请先在 LTX Desktop 下载 LTX 2.5 Fast、文本编码器和 VBVR。'
        : '请先在 LTX Desktop 下载 LTX 2.5 Fast 和本地文本编码器。',
    );
  }
  for (const path of paths) {
    await mkdir(dirname(path.target), { recursive: true });
    try {
      // A file link keeps LTX's catalog paths inside the worker's models folder.
      await link(path.source, path.target);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EEXIST') continue;
      if (code !== 'EXDEV') throw error;
      await copyFile(path.source, path.target, constants.COPYFILE_EXCL);
    }
  }
}

async function findWorker(): Promise<LtxWorker | undefined> {
  try {
    const record = JSON.parse(
      await readFile(join(data, 'worker.json'), 'utf8'),
    );
    if (
      !Number.isInteger(record.port) ||
      record.port < 1 ||
      record.port > 65535 ||
      typeof record.token !== 'string'
    )
      return;
    const url = `http://127.0.0.1:${record.port}`;
    const response = await fetch(`${url}/health`, {
      headers: { Authorization: `Bearer ${record.token}` },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    });
    await response.body?.cancel();
    if (response.ok) return { url, token: record.token };
  } catch {
    // The old worker may have stopped or a new one may still be starting.
  }
}

async function startWorker(): Promise<LtxWorker> {
  const existing = await findWorker();
  if (existing) return existing;
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw unavailable(
      '网页试片需要在安装了 LTX Desktop 的 Apple 芯片 Mac 上运行。',
    );
  }

  const app = 'LTX Desktop.app/Contents/Resources';
  const candidates = process.env.STORYFORGE_LTX_RESOURCES
    ? [process.env.STORYFORGE_LTX_RESOURCES]
    : [join(homedir(), 'Applications', app), join('/Applications', app)];
  let resources: string | undefined;
  for (const candidate of candidates) {
    const server = await stat(
      join(candidate, 'backend', 'ltx2_server.py'),
    ).catch(() => null);
    if (server?.isFile()) {
      resources = candidate;
      break;
    }
  }
  if (!resources) throw unavailable('请先在这台 Mac 上安装 LTX Desktop。');

  await mkdir(data, { recursive: true, mode: 0o700 });
  await writeFile(
    join(data, 'settings.json'),
    JSON.stringify({
      use_local_text_encoder: true,
      explore_auto_enhance_prompts: false,
    }),
    { mode: 0o600 },
  );

  const pythonBin = join(resources, 'python', 'bin');
  const log = await open(join(data, 'engine.log'), 'a', 0o600);
  let spawnError: Error | undefined;
  try {
    const child = spawn(join(pythonBin, 'python3'), ['-IBu', '-c', launcher], {
      cwd: join(resources, 'backend'),
      env: {
        ...process.env,
        PATH: [pythonBin, process.env.PATH ?? ''].join(delimiter),
        LTX_APP_DATA_DIR: data,
        LTX_ASSETS_DIR: '',
        LTX_AUTH_TOKEN: randomUUID(),
        LTX_ADMIN_TOKEN: randomUUID(),
        LTX_ANALYTICS_SINK_URL: '',
        LTX_ANALYTICS_TOKEN: '',
        LTX_MPS_EXT_PREBUILT_DIR: join(
          resources,
          'python',
          'mps-ext-prebuilt',
          'mps_sdpa_zc_ext',
        ),
      },
      detached: true,
      stdio: ['ignore', log.fd, log.fd],
    });
    child.once('error', (error) => {
      spawnError = error;
    });
    child.unref();
    const deadline = Date.now() + 75_000;
    while (
      !spawnError &&
      (child.exitCode === null || child.exitCode === 0) &&
      Date.now() < deadline
    ) {
      const ready = await findWorker();
      if (ready) return ready;
      await delay(500);
    }
    if (spawnError) console.error('LTX worker:', spawnError);
    throw unavailable(
      '本地 LTX 未能启动，请查看项目的 .storyforge-ltx/engine.log。',
    );
  } finally {
    await log.close();
  }
}

function getWorker() {
  if (workers.storyforgeLtx) return workers.storyforgeLtx;
  const reset = () => {
    if (workers.storyforgeLtx === pending) workers.storyforgeLtx = undefined;
  };
  const pending = startWorker().catch((error) => {
    reset();
    if (error instanceof AppError) throw error;
    console.error('LTX startup:', error);
    throw unavailable('无法准备本地 LTX 模型文件，请检查模型目录。');
  });
  workers.storyforgeLtx = pending;
  return pending;
}

export async function ltxRequest(path: string, init: RequestInit = {}) {
  const pending = getWorker();
  const worker = await pending;
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${worker.token}`);
  try {
    return await fetch(`${worker.url}${path}`, {
      ...init,
      headers,
      cache: 'no-store',
      redirect: 'error',
      signal: init.signal ?? AbortSignal.timeout(15_000),
    });
  } catch {
    if (workers.storyforgeLtx === pending) workers.storyforgeLtx = undefined;
    throw unavailable('暂时无法连接本地 LTX，请重试。');
  }
}
