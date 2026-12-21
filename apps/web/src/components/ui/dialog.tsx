'use client';

import type { ReactNode } from 'react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog';

export function StudioDialog({
  title,
  onClose,
  closeDisabled = false,
  wide = false,
  actions,
  children,
}: {
  title: string;
  onClose: () => void;
  closeDisabled?: boolean;
  wide?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      dismissible={!closeDisabled}
      onOpenChange={(open) => {
        if (!open && !closeDisabled) onClose();
      }}
    >
      <DialogContent className={wide ? 'studio-dialog-wide' : undefined}>
        <header className="studio-dialog-header">
          <DialogTitle>{title}</DialogTitle>
          {!closeDisabled && <DialogClose aria-label="关闭">×</DialogClose>}
        </header>
        <div className="studio-dialog-body">{children}</div>
        {actions && (
          <footer className="studio-dialog-actions">{actions}</footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
