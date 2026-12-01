import 'server-only';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { z } from 'zod';
import * as schema from './schema';

function createDb() {
  const url = z.url().parse(process.env.DATABASE_URL);
  if (!/^postgres(ql)?:/.test(url)) throw new Error('DATABASE_CONFIG_ERROR');
  return drizzle(
    postgres(url, { max: 3, connect_timeout: 5, idle_timeout: 20 }),
    { schema },
  );
}
const globalDb = globalThis as typeof globalThis & {
  storyforgeDb?: ReturnType<typeof createDb>;
};
export function getDb() {
  return (globalDb.storyforgeDb ??= createDb());
}
