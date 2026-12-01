import type { Metadata } from 'next';
import { AntdRegistry } from '@ant-design/nextjs-registry';
import { Providers } from '../components/providers';
import './globals.css';
export const metadata: Metadata = {
  title: 'StoryForge · 小说创作工作台',
  description: '从故事提案、章节大纲到小说正文与整稿阅读。',
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>
        <AntdRegistry>
          <Providers>{children}</Providers>
        </AntdRegistry>
      </body>
    </html>
  );
}
