'use client';

import { useEffect, useRef } from 'react';
import type { CharacterPortrait as Portrait } from '@storyforge/ai/schemas';

const faceLine: Record<Portrait['face'], string> = {
  round: 'M31 49 Q30 26 60 25 Q90 26 89 49 L88 61 Q86 86 60 90 Q34 86 32 61 Z',
  oval: 'M33 46 Q33 23 60 23 Q87 23 87 46 L85 65 Q81 89 60 94 Q39 89 35 65 Z',
  square:
    'M32 43 Q32 25 60 25 Q88 25 88 43 L87 67 Q86 79 74 86 Q60 91 46 86 Q34 79 33 67 Z',
};
const hairLine: Record<Portrait['hair'], string> = {
  cropped:
    'M32 50 Q27 32 39 24 L39 19 L46 22 L53 16 L57 21 L67 16 L70 22 L79 19 L81 25 Q94 31 88 50 L83 37 Q59 44 37 37 Z',
  sidePart:
    'M32 51 Q24 32 39 21 Q53 9 73 19 Q96 20 89 51 L83 35 Q72 34 67 24 Q55 39 37 39 Z',
  fringe:
    'M32 52 Q25 37 35 25 Q44 14 60 16 Q92 15 90 52 L83 40 Q72 46 64 38 L64 44 Q54 47 50 38 L47 44 Q40 46 36 43 Z',
  long: 'M32 62 Q22 33 36 22 Q47 11 63 16 Q84 12 92 32 Q96 47 91 70 L84 67 L84 43 Q74 40 62 25 Q48 41 36 44 L36 65 Z',
  bald: '',
};
const mouthLine: Record<Portrait['expression'], string> = {
  calm: 'M54 77 Q60 79 66 77',
  smile: 'M51 76 Q60 86 69 76',
  serious: 'M54 79 Q60 76 66 79',
};

function drawPortrait(ctx: CanvasRenderingContext2D, portrait: Portrait) {
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, 120, 120);
  ctx.strokeStyle = '#27352e';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const line = (path: string, fill?: string) => {
    const shape = new Path2D(path);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(shape);
    }
    ctx.stroke(shape);
  };
  if (portrait.hair === 'long') {
    line(
      'M35 42 Q26 54 25 74 L20 100 Q34 104 46 98 L75 98 Q90 105 100 98 L94 75 Q93 51 85 43 Z',
      '#dce3d7',
    );
  }
  line(
    'M17 115 Q20 101 45 98 L49 85 L71 85 L75 98 Q100 101 103 115 Z',
    '#faf8f0',
  );
  line('M45 98 Q60 109 75 98');
  line('M34 53 Q23 50 26 61 Q28 67 35 65 M86 53 Q97 50 94 61 Q92 67 85 65');
  line(faceLine[portrait.face], '#fffdf8');
  if (portrait.hair !== 'bald') line(hairLine[portrait.hair], '#dce3d7');
  line(
    portrait.expression === 'serious'
      ? 'M41 50 L51 53 M69 53 L79 50'
      : 'M41 51 Q46 48 51 51 M69 51 Q74 48 79 51',
  );
  ctx.fillStyle = '#27352e';
  for (const x of [46, 74]) {
    ctx.beginPath();
    ctx.arc(x, 59, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  if (portrait.eyewear === 'round') {
    for (const x of [46, 74]) {
      ctx.beginPath();
      ctx.arc(x, 59, 9, 0, Math.PI * 2);
      ctx.stroke();
    }
    line('M55 58 Q60 55 65 58 M37 57 L34 55 M83 57 L86 55');
  }
  if (portrait.eyewear === 'square') {
    line('M36 53 H56 L54 65 H38 Z M64 53 H84 L82 65 H66 Z M55 57 Q60 54 65 57');
  }
  line('M59 61 L56 70 Q59 72 62 70');
  line(mouthLine[portrait.expression]);
}

export function CharacterPortrait({
  portrait,
  name,
}: {
  portrait: Portrait;
  name: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (context) drawPortrait(context, portrait);
  }, [portrait]);
  return (
    <canvas
      ref={canvas}
      width={240}
      height={240}
      role="img"
      aria-label={`${name.trim() || '人物'}的简笔画头像`}
      className="aspect-square w-full rounded-xl border border-line bg-paper"
    />
  );
}
