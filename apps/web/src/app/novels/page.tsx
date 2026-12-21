import type { Metadata } from 'next';
import { Workspace } from '../../components/workspace';

export const metadata: Metadata = { title: 'StoryForge · 小说创作工作台' };

export default function NovelsPage() {
  return <Workspace />;
}
