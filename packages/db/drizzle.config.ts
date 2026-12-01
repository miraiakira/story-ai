import { config } from 'dotenv';
import { defineConfig } from 'drizzle-kit';
config({ path: '../../apps/web/.env.local', quiet: true });
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
});
