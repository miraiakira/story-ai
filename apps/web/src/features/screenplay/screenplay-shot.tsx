'use client';

import Image from 'next/image';
import { type MouseEvent, useState } from 'react';
import { MAX_SHOT_PROMPT_LENGTH } from '@storyforge/ai/screenplay-schemas';
import { sampleScenes } from '@storyforge/ai/screenplay-sample';
import { downloadText } from '../../components/download-text';
import { Button, CountedTextarea } from '../../components/ui/controls';
import { ScreenplayShotVideo } from './screenplay-shot-video';
import {
  buildSceneVideoPrompt,
  h3VideoSize,
  sampleShotFrame,
  shotVideoDuration,
} from './shot-video';

const vbvrTool = 'ltxdesktop://fetcher/vbvr';
const samplePrompt =
  '0–5s: On the mountain trail, the village woman sets the closed wicker basket on the flat stone before Tang Sanzang. She says “长老，走了半天路吧？饭还热着。” 5–10s: Sun Wukong rushes into view, his gold staff sweeps past Tang Sanzang, and the basket tips over. The woman falls at the edge of the stone. Tang Sanzang calls “住手！” 10–15s: The woman lies motionless on the ground for the rest of the scene. Wukong points his staff toward the overturned basket. Tang Sanzang raises his own staff to block him. Cut close to the lid as a small toad pushes it open. 15–20s: The toad hops out and lands on Tang Sanzang’s shoe. He pulls his foot back and looks at the woman’s hand, still motionless on the ground. End on her hand. Wind, wicker scrape and the sound of the staffs carry the cuts.';
const sampleImagePrompt =
  '横幅电影剧照，中远景，白虎岭山道。质朴粗布衣村姑双手提着有盖的编织食篮，站在一块可放食篮的平石旁。身着旧袈裟的唐僧坐在石头另一侧，身旁斜立禅杖。山林薄雾，柔和自然光，写实布料和藤编纹理，无字幕。';

export function ScreenplayShot({
  sceneNumber,
  projectTitle,
  heading,
  beats,
  body,
  viewpoint,
  sample,
  prompt,
  disabled,
  onPrompt,
}: {
  sceneNumber: number;
  projectTitle: string;
  heading: string;
  beats: string;
  body: string;
  viewpoint: string;
  sample: boolean;
  prompt: string | undefined;
  disabled: boolean;
  onPrompt: (value: string) => void;
}) {
  const [feedback, setFeedback] = useState('');
  const sampleScene = sampleScenes[0];
  const useSampleFrame =
    sample &&
    heading.trim() === sampleScene.heading &&
    beats.trim() === sampleScene.beats &&
    body.trim() === sampleScene.body.trim();
  const direction = prompt ?? (useSampleFrame ? samplePrompt : '');
  const text = buildSceneVideoPrompt({
    heading,
    viewpoint,
    beats,
    body,
    direction,
  });
  const opening = body.trim().split(/\r?\n\s*\r?\n/, 1)[0] || beats.trim();
  const videoKey = JSON.stringify([projectTitle, sceneNumber, heading]);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback('已复制镜头提示词。');
    } catch {
      setFeedback('无法访问剪贴板，请下载提示词。');
    }
  }

  async function openVbvr(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    if (disabled || !text) return;

    event.preventDefault();
    await copyPrompt();
    window.location.assign(vbvrTool);
  }

  return (
    <details className="screenplay-shot">
      <summary>
        <strong>分镜试片</strong>
        <span>MiniMax H3 · 本地 {h3VideoSize.height}p</span>
      </summary>
      <div className="screenplay-shot-content">
        <p className="screenplay-help">
          每场生成 {shotVideoDuration}{' '}
          秒。提示词会带入本场剧本，可补充镜头节奏、运镜和声音。
        </p>
        {useSampleFrame && (
          <figure>
            <Image
              src={sampleShotFrame}
              alt="白虎岭山道上，村姑准备把食篮放在唐僧面前的石头上"
              width={1672}
              height={941}
              unoptimized
            />
            <figcaption>
              <a href={sampleShotFrame} download="三打白骨精-食篮-首帧.png">
                下载示例首帧
              </a>
            </figcaption>
          </figure>
        )}
        <label>
          镜头补充要求
          <CountedTextarea
            aria-label="镜头补充要求"
            rows={5}
            maxLength={MAX_SHOT_PROMPT_LENGTH}
            value={direction}
            disabled={disabled}
            placeholder="例如写明哪一秒切近景、观众在哪一刻听见对白。"
            onChange={(event) => {
              setFeedback('');
              onPrompt(event.target.value);
            }}
          />
        </label>
        <details>
          <summary>查看完整视频提示词</summary>
          <p className="whitespace-pre-wrap break-words">{text}</p>
        </details>
        <ScreenplayShotVideo
          key={videoKey}
          sceneKey={videoKey}
          prompt={text}
          imageStarter={
            useSampleFrame
              ? sampleImagePrompt
              : [heading, opening]
                  .filter(Boolean)
                  .join('\n')
                  .slice(0, MAX_SHOT_PROMPT_LENGTH)
          }
          sample={useSampleFrame}
          disabled={disabled}
        />
        <div className="screenplay-scene-actions">
          <Button
            data-size="small"
            disabled={disabled || !text}
            onClick={() => void copyPrompt()}
          >
            复制提示词
          </Button>
          <Button
            data-size="small"
            disabled={disabled || !text}
            onClick={() =>
              downloadText(text, `第${sceneNumber}场-镜头提示词.txt`)
            }
          >
            下载提示词
          </Button>
          <a
            className="screenplay-shot-launch"
            href={vbvrTool}
            onClick={openVbvr}
          >
            复制提示词并打开 VBVR ↗
          </a>
          <a className="screenplay-shot-launch" href="ltxdesktop://fetcher/i2v">
            打开普通图生视频 ↗
          </a>
        </div>
        {feedback && (
          <p className="screenplay-help" role="status">
            {feedback}
          </p>
        )}
      </div>
    </details>
  );
}
