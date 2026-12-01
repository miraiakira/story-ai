import { config } from 'dotenv';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { z } from 'zod';
config({ path: '../../apps/web/.env.local', quiet: true });
const url = z
  .url()
  .refine((v) => /^postgres(ql)?:/.test(v))
  .parse(process.env.DATABASE_URL);
const target = new URL(url);
console.info(
  `将迁移数据库：${target.hostname}:${target.port || '5432'}${target.pathname}（不显示用户和密码）`,
);
const client = postgres(url, { max: 1, connect_timeout: 5 });
try {
  await migrate(drizzle(client), { migrationsFolder: './drizzle' });
  console.info('迁移完成');
} finally {
  await client.end();
}
