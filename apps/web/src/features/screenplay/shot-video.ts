import { z } from 'zod';

export const sampleShotFrame =
  '/screenplay-samples/white-tiger-ridge-first-frame.png';
export const shotVideoUrl = '/api/screenplay/shot-video';
export const maxShotFrameBytes = 10 * 1024 * 1024;
export const shotVideoDuration = 20;
export const h3VideoSize = { width: 640, height: 360 };
export const maxCompiledVideoPromptLength = 6600;

export function buildSceneVideoPrompt({
  heading,
  viewpoint,
  beats,
  body,
  direction,
}: {
  heading: string;
  viewpoint: string;
  beats: string;
  body: string;
  direction: string;
}) {
  if (![heading, beats, body, direction].some((value) => value.trim()))
    return '';

  return [
    `A ${shotVideoDuration}-second filmed scene. Follow the script's event order, character roles, prop state and ending. Show each scripted event once. Keep the consequences of each action visible in later beats until the script changes them. Keep faces, wardrobe and setting consistent across cuts. Use the original dialogue with its original speaker, prioritizing the lines that carry the action.`,
    `Setting: ${heading.trim()}`,
    viewpoint.trim() && `Point of view: ${viewpoint.trim()}`,
    'Pacing: establish the opening situation in 0–5 seconds, play the main action and response in 5–15 seconds, and show the scripted outcome in the last five seconds.',
    direction.trim() &&
      `Staging and camera notes, where consistent with the script: ${direction.trim()}`,
    beats.trim() && `Scene beats: ${beats.trim()}`,
    body.trim() && `Scene script (source of truth):\n${body.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export const shotVideoJobSchema = z.object({
  id: z.uuid(),
  status: z.enum([
    'queued',
    'running',
    'cancelling',
    'succeeded',
    'failed',
    'cancelled',
  ]),
  progress: z.number().min(0).max(100).optional(),
  error: z.string().optional(),
});

export type ShotVideoJob = z.infer<typeof shotVideoJobSchema>;
