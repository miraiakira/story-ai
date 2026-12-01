// Explicit local setup only; pnpm dev never starts Docker or runs migrations.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const require = createRequire(new URL('packages/db/package.json', root));
const { parse } = require('dotenv');
const env = parse(readFileSync(new URL('apps/web/.env.local', root)));
const target = new URL(env.DATABASE_URL);
if (
  !['postgres:', 'postgresql:'].includes(target.protocol) ||
  !['localhost', '127.0.0.1'].includes(target.hostname)
) {
  throw new Error('仅支持显式启动 localhost/127.0.0.1 的 PostgreSQL');
}
const user = decodeURIComponent(target.username);
const password = decodeURIComponent(target.password);
const database = decodeURIComponent(target.pathname.slice(1));
if (!user || !password || !database)
  throw new Error('DATABASE_URL 必须包含账号、密码和数据库名');
const literal = (value) => value.replaceAll('$', '$$');
const port = target.port || '5432';
const compose = {
  services: {
    postgres: {
      image: 'postgres:17-alpine',
      ports: [`127.0.0.1:${port}:5432`],
      environment: {
        POSTGRES_USER: literal(user),
        POSTGRES_PASSWORD: literal(password),
        POSTGRES_DB: literal(database),
      },
      volumes: ['postgres_data:/var/lib/postgresql/data'],
      healthcheck: {
        test: [
          'CMD-SHELL',
          'pg_isready -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"',
        ],
        interval: '2s',
        timeout: '3s',
        retries: 20,
      },
    },
  },
  volumes: { postgres_data: {} },
};
console.info(
  `启动 StoryForge 专用本地 PostgreSQL：127.0.0.1:${port}（不显示账号密码）`,
);
const result = spawnSync(
  'docker',
  [
    'compose',
    '--project-name',
    'storyforge-ai',
    '-f',
    '-',
    'up',
    '-d',
    '--wait',
    '--wait-timeout',
    '45',
    '--pull',
    'never',
  ],
  {
    cwd: fileURLToPath(root),
    input: JSON.stringify(compose),
    stdio: ['pipe', 'inherit', 'inherit'],
  },
);
if (result.error) {
  console.error('无法启动 Docker Compose，请检查 Docker 是否运行及权限。');
  process.exitCode = 1;
} else process.exitCode = result.status ?? 1;
