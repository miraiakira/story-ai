'use client';
import {
  canDownloadManuscript,
  type ManuscriptSnapshot,
} from '@storyforge/ai/manuscript-schemas';

export function downloadManuscript(
  snapshot: ManuscriptSnapshot,
  confirmedPartial: boolean,
  confirmedWarnings: boolean,
) {
  if (!canDownloadManuscript(snapshot, confirmedPartial, confirmedWarnings))
    throw new Error('请先确认当前阅读快照的缺章和来源提示');
  const blob = new Blob([snapshot.exportText], {
    type: 'text/plain;charset=utf-8',
  });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  try {
    anchor.href = objectUrl;
    anchor.download = snapshot.exportFilename;
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // Keep the URL alive after click so the browser can start consuming the download.
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
  }
}
