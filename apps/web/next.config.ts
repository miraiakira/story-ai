import type { NextConfig } from 'next';
const config: NextConfig = {
  transpilePackages: ['@storyforge/ai', '@storyforge/db'],
};
export default config;
