import type { ScreenplayScenePlan } from './screenplay-schemas';
import { sampleScenes, screenplaySample } from './screenplay-sample';

export function mockScreenplayPlan(source: string, paragraphs: string[]) {
  const count = Math.min(4, paragraphs.length);
  const scenes =
    source === screenplaySample.source
      ? sampleScenes.map(({ title, heading, viewpoint, beats }, index) => ({
          title,
          heading,
          viewpoint,
          beats,
          paragraphNumbers: [index + 1],
        }))
      : Array.from({ length: count }, (_, index) => {
          const start = Math.floor((index * paragraphs.length) / count);
          const end = Math.floor(((index + 1) * paragraphs.length) / count);
          return {
            title: `第 ${index + 1} 场`,
            heading: '待定 · 地点 · 时间',
            viewpoint: '从本段的主要人物出发，补充观众可见的线索。',
            beats: paragraphs[start]!.slice(0, 240),
            paragraphNumbers: paragraphs
              .slice(start, end)
              .map((_, offset) => start + offset + 1),
          };
        });
  return { scenes };
}

export function mockScreenplayBody(
  source: string,
  scene: ScreenplayScenePlan,
  rewrite = false,
) {
  const preset =
    source === screenplaySample.source
      ? sampleScenes.find(({ title }) => title === scene.title)
      : undefined;
  if (preset && rewrite) {
    const [, ...rest] = preset.body.split('\n\n');
    return { body: [preset.opening, ...rest].join('\n\n') };
  }
  if (preset) return { body: preset.body };
  return {
    body: `[动作占位] ${scene.beats}\n\n[视角提示] ${scene.viewpoint}\n\n[对白待写] 在这里写下人物当场试图说服对方的一句话。`,
  };
}
