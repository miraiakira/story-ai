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
  bob: 'M36 46 Q49 43 62 30 Q70 44 84 44 L84 69 L92 72 Q102 55 93 34 Q84 15 61 15 Q36 15 27 36 Q20 52 29 73 L36 70 Z',
  tied: 'M31 49 Q27 24 47 18 Q66 10 81 25 Q94 32 89 49 L83 36 Q71 29 66 24 Q52 37 37 40 Z',
  curly:
    'M31 51 Q22 47 27 39 Q20 33 31 28 Q26 20 40 19 Q44 10 54 15 Q62 7 71 15 Q82 11 86 21 Q98 20 94 31 Q103 35 94 42 Q97 49 89 52 L82 40 Q75 44 70 37 Q63 44 57 38 Q49 45 43 39 L36 44 Z',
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
  if (portrait.hair === 'tied')
    line(
      'M79 26 Q86 13 99 27 Q112 42 98 69 Q92 73 91 65 Q99 43 84 40 Z',
      '#dce3d7',
    );
  line(
    'M17 115 Q20 101 45 98 L49 85 L71 85 L75 98 Q100 101 103 115 Z',
    '#faf8f0',
  );
  line('M45 98 Q60 109 75 98');
  line('M34 53 Q23 50 26 61 Q28 67 35 65 M86 53 Q97 50 94 61 Q92 67 85 65');
  line(faceLine[portrait.face], '#fffdf8');
  if (portrait.hair !== 'bald') line(hairLine[portrait.hair], '#dce3d7');
  const masculine = portrait.presentation === 'masculine';
  const feminine = portrait.presentation === 'feminine';
  ctx.lineWidth = masculine ? 2.9 : feminine ? 1.35 : 2;
  line(
    portrait.expression === 'serious'
      ? 'M41 50 L51 53 M69 53 L79 50'
      : 'M41 51 Q46 48 51 51 M69 51 Q74 48 79 51',
  );
  ctx.lineWidth = 2;
  if (feminine)
    line('M40 60 Q46 55 52 60 M68 60 Q74 55 80 60 M41 59 L39 56 M79 59 L81 56');
  ctx.fillStyle = '#27352e';
  for (const x of [46, 74]) {
    ctx.beginPath();
    ctx.arc(
      x,
      59,
      portrait.age === 'child' ? 2.8 : portrait.age === 'young' ? 2.25 : 1.8,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  if (portrait.age === 'child') line('M39 68 L44 68 M76 68 L81 68');
  if (portrait.age === 'adult') line('M43 67 L48 68 M72 68 L77 67');
  if (portrait.age === 'older')
    line(
      'M49 42 Q60 39 71 42 M48 46 Q60 44 72 46 M37 66 L41 68 M83 66 L79 68 M43 76 L46 80 M77 76 L74 80',
    );
  if (portrait.facialHair === 'beard') {
    line(
      'M35 66 Q40 78 50 79 Q60 85 70 79 Q80 78 85 66 Q84 82 72 91 Q60 99 48 91 Q36 82 35 66 Z',
      '#dce3d7',
    );
  }
  if (portrait.facialHair === 'stubble') {
    line(
      'M42 76 L43 78 M47 80 L48 82 M52 84 L53 86 M60 86 V88 M67 84 L66 86 M73 80 L72 82 M78 76 L77 78',
    );
  }
  if (portrait.facialHair === 'mustache') {
    line(
      'M60 74 Q55 70 50 74 Q47 76 44 74 Q47 80 53 78 Z M60 74 Q65 70 70 74 Q73 76 76 74 Q73 80 67 78 Z',
      '#dce3d7',
    );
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
