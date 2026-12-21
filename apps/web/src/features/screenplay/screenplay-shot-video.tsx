'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { api, ApiError, errorMessage } from '../../components/api';
import { Button, CountedTextarea } from '../../components/ui/controls';
import { MAX_SHOT_PROMPT_LENGTH } from '@storyforge/ai/screenplay-schemas';
import {
  maxShotFrameBytes,
  shotVideoDuration,
  shotVideoJobSchema,
  shotVideoUrl,
  type ShotVideoJob,
} from './shot-video';

const activeStatuses = new Set(['queued', 'running', 'cancelling']);
function useShotJob(storageKey: string) {
  const [jobId, setJobId] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(storageKey);
    } catch {
      return null;
    }
  });
  const [job, setJob] = useState<ShotVideoJob>();
  const [sending, setSending] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState('');
  const active = Boolean(job && activeStatuses.has(job.status));
  const restoring = Boolean(jobId && !job && !error);

  useEffect(() => {
    if (!jobId) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const result = await api(
          `${shotVideoUrl}/${jobId}`,
          shotVideoJobSchema,
          { signal: abort.signal },
        );
        if (abort.signal.aborted) return;
        setJob(result);
        setError('');
        if (!activeStatuses.has(result.status)) return;
      } catch (failure) {
        if (abort.signal.aborted) return;
        setError(errorMessage(failure));
        if (
          failure instanceof ApiError &&
          failure.code === 'LTX_GENERATION_ERROR'
        )
          return;
      }
      timer = setTimeout(poll, 2500);
    };
    void poll();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [jobId]);

  async function generate(body: FormData) {
    setSending(true);
    setError('');
    try {
      const result = await api(shotVideoUrl, shotVideoJobSchema, {
        method: 'POST',
        body,
      });
      try {
        window.sessionStorage.setItem(storageKey, result.id);
      } catch {
        // The current view can still track this job without browser storage.
      }
      setJob(result);
      setJobId(result.id);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSending(false);
    }
  }

  async function cancel() {
    if (!jobId) return;
    setCancelling(true);
    try {
      const result = await api(`${shotVideoUrl}/${jobId}`, shotVideoJobSchema, {
        method: 'DELETE',
      });
      setJob(result);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setCancelling(false);
    }
  }

  return {
    job,
    error,
    setError,
    sending,
    cancelling,
    active,
    restoring,
    generate,
    cancel,
  };
}

function JobStatus({
  controller,
  label,
}: {
  controller: ReturnType<typeof useShotJob>;
  label: string;
}) {
  const { job, restoring, error, active, cancelling, cancel } = controller;
  const statusLabels: Record<ShotVideoJob['status'], string> = {
    queued: `${label}正在排队…`,
    running: `正在生成${label}…`,
    cancelling: `正在取消${label}…`,
    succeeded: `${label}已生成。`,
    failed: `${label}生成失败。`,
    cancelled: `已取消${label}。`,
  };
  return (
    <>
      {(restoring || job) && (
        <p role="status" className="screenplay-help">
          {job
            ? (job.error ?? statusLabels[job.status])
            : `正在读取${label}进度…`}
          {job?.progress !== undefined && ` ${job.progress}%`}
        </p>
      )}
      {error && (
        <p role="alert" className="screenplay-help">
          {error}
        </p>
      )}
      {active && (
        <Button
          data-size="small"
          busy={cancelling}
          disabled={job?.status === 'cancelling'}
          onClick={() => void cancel()}
        >
          取消{label}生成
        </Button>
      )}
    </>
  );
}

export function ScreenplayShotVideo({
  sceneKey,
  prompt,
  imageStarter,
  sample,
  disabled,
}: {
  sceneKey: string;
  prompt: string;
  imageStarter: string;
  sample: boolean;
  disabled: boolean;
}) {
  const video = useShotJob(`storyforge-vbvr:${sceneKey}`);
  const image = useShotJob(`storyforge-shot-image:${sceneKey}`);
  const [editedImagePrompt, setEditedImagePrompt] = useState<string>();
  const imagePrompt = editedImagePrompt ?? imageStarter;
  const [frame, setFrame] = useState<File>();
  const [generatedFrame, setGeneratedFrame] = useState<string>();
  const videoBusy =
    disabled || video.sending || video.active || video.restoring;
  const imageBusy =
    disabled || image.sending || image.active || image.restoring;

  function generateVideo(mode: 'text-to-video' | 'vbvr') {
    const body = new FormData();
    body.set('prompt', prompt);
    body.set('mode', mode);
    if (mode === 'vbvr') {
      if (generatedFrame) body.set('imageJob', generatedFrame);
      else if (frame) {
        if (frame.size > maxShotFrameBytes) {
          video.setError('首帧不能超过 10 MB。');
          return;
        }
        body.set('frame', frame);
      } else if (sample) body.set('sample', 'true');
    }
    void video.generate(body);
  }

  function generateImage() {
    const body = new FormData();
    body.set('prompt', imagePrompt.trim());
    body.set('mode', 'text-to-image');
    void image.generate(body);
  }

  const preview =
    image.job?.status === 'succeeded'
      ? `${shotVideoUrl}/${image.job.id}?image=1`
      : undefined;

  return (
    <div className="screenplay-video">
      <div className="screenplay-scene-actions">
        <Button
          data-size="small"
          disabled={videoBusy || !prompt}
          onClick={() => generateVideo('text-to-video')}
        >
          纯文字生成 {shotVideoDuration} 秒试片
        </Button>
      </div>
      <label>
        首帧提示词
        <CountedTextarea
          aria-label="首帧提示词"
          rows={3}
          maxLength={MAX_SHOT_PROMPT_LENGTH}
          value={imagePrompt}
          disabled={disabled}
          onChange={(event) => setEditedImagePrompt(event.target.value)}
        />
      </label>
      <div className="screenplay-scene-actions">
        <Button
          data-size="small"
          busy={image.sending}
          disabled={imageBusy || !imagePrompt.trim()}
          onClick={generateImage}
        >
          生成首帧图片
        </Button>
        <JobStatus controller={image} label="首帧" />
      </div>
      {preview && image.job && (
        <figure className="screenplay-video">
          <Image
            src={preview}
            alt="Z-Image-Turbo 生成的分镜首帧"
            width={768}
            height={432}
            unoptimized
          />
          <figcaption className="screenplay-scene-actions">
            <Button
              data-size="small"
              disabled={videoBusy}
              aria-pressed={generatedFrame === image.job.id}
              onClick={() => setGeneratedFrame(image.job?.id)}
            >
              {generatedFrame === image.job.id
                ? '已选为 VBVR 首帧'
                : '用作 VBVR 首帧'}
            </Button>
            <a href={preview} download="分镜首帧.png">
              下载首帧
            </a>
          </figcaption>
        </figure>
      )}
      <label>
        {generatedFrame
          ? '已选用生成的图片，可上传替换'
          : sample
            ? '上传首帧（默认使用上方示例）'
            : '上传首帧'}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={videoBusy}
          onChange={(event) => {
            setFrame(event.currentTarget.files?.[0]);
            setGeneratedFrame(undefined);
          }}
        />
      </label>
      <div className="screenplay-scene-actions">
        <Button
          data-size="small"
          disabled={
            videoBusy || !prompt || (!sample && !frame && !generatedFrame)
          }
          onClick={() => generateVideo('vbvr')}
        >
          用首帧生成 {shotVideoDuration} 秒 VBVR 试片
        </Button>
        <JobStatus controller={video} label="试片" />
      </div>
      {video.sending && (
        <p role="status" className="screenplay-help">
          正在提交试片任务…
        </p>
      )}
      {video.job?.status === 'succeeded' && (
        <div className="screenplay-video">
          <video
            aria-label="分镜试片"
            src={`${shotVideoUrl}/${video.job.id}?video=1`}
            controls
            playsInline
            preload="metadata"
          />
          <a
            href={`${shotVideoUrl}/${video.job.id}?video=1`}
            download="分镜试片.mp4"
          >
            下载试片
          </a>
        </div>
      )}
    </div>
  );
}
