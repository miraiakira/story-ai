import type { Metadata } from 'next';
import { OverlayHost } from '@ui-sdk/react/overlays';
import './globals.css';
export const metadata: Metadata = {
  title: 'StoryForge · 小说改编工作台',
  description: '对照小说原文调整分场，再写成可围读的影视剧本。',
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>
        {children}
        <OverlayHost />
      </body>
    </html>
  );
}
