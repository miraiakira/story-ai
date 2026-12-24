import nextVitals from 'eslint-config-next/core-web-vitals';
import tseslint from 'typescript-eslint';
const config = [
  {
    ignores: [
      '**/node_modules/**',
      '**/.next/**',
      '**/.storyforge-h3/**',
      '**/drizzle/**',
      '**/next-env.d.ts',
    ],
  },
  ...nextVitals,
  { settings: { next: { rootDir: 'apps/web/' } } },
  ...tseslint.configs.recommended,
];

export default config;
