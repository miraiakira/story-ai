'use client';
import { App, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#285749',
          colorPrimaryBg: '#e7efe5',
          colorBgLayout: '#f4f1e9',
          colorBgContainer: '#fffdf8',
          colorBgElevated: '#fffdf8',
          colorText: '#242b26',
          colorTextSecondary: '#64695f',
          colorBorder: '#d9d2c3',
          colorBorderSecondary: '#e4ded0',
          lineHeight: 1.65,
          borderRadius: 9,
          controlHeight: 36,
          fontSize: 14,
          fontFamily: 'var(--font-sans, system-ui), sans-serif',
        },
        components: {
          Card: {
            headerFontSize: 15,
            headerHeight: 52,
          },
          Segmented: {
            trackBg: '#eae6da',
            itemSelectedBg: '#fffdf8',
            itemSelectedColor: '#204d3e',
          },
        },
      }}
    >
      <App>{children}</App>
    </ConfigProvider>
  );
}
