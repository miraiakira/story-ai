'use client';
import { useEffect } from 'react';
import { App } from 'antd';
export type WorkspaceStatus = { dirty: boolean; busy: boolean; label: string };
export type WorkspaceProps = {
  projectId: string;
  session: number;
  reportStatus: (session: number, status: WorkspaceStatus) => void;
  onSaved: () => void;
};
export const cleanStatus: WorkspaceStatus = {
  dirty: false,
  busy: false,
  label: '正在读取…',
};
export function useWorkspaceStatus(
  { session, reportStatus }: Pick<WorkspaceProps, 'session' | 'reportStatus'>,
  status: WorkspaceStatus,
) {
  const { dirty, busy, label } = status;
  useEffect(() => {
    reportStatus(session, { dirty, busy, label });
  }, [session, reportStatus, dirty, busy, label]);
}
export function useDiscardConfirmation() {
  const { modal } = App.useApp();
  return (dirty: boolean): Promise<boolean> =>
    !dirty
      ? Promise.resolve(true)
      : new Promise((resolve) => {
          modal.confirm({
            title: '放弃未保存的修改？',
            content: '输入和编辑区中的未保存修改将丢失，已保存内容不受影响。',
            okText: '放弃并继续',
            cancelText: '继续编辑',
            onOk: () => resolve(true),
            onCancel: () => resolve(false),
          });
        });
}
