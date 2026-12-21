'use client';
import {
  canDownloadManuscript,
  type ManuscriptSnapshot,
} from '@storyforge/ai/manuscript-schemas';
import { downloadText } from '../../components/download-text';

export function downloadManuscript(
  snapshot: ManuscriptSnapshot,
  confirmedPartial: boolean,
  confirmedWarnings: boolean,
) {
  if (!canDownloadManuscript(snapshot, confirmedPartial, confirmedWarnings))
    throw new Error('请先确认当前阅读快照的缺章和来源提示');
  downloadText(snapshot.exportText, snapshot.exportFilename);
}
