import type { CharacterPortrait } from './schemas';

const attributes = {
  face: {
    round: /圆脸|脸庞圆润|圆圆的脸/,
    oval: /鹅蛋脸|椭圆脸/,
    square: /方脸|国字脸|方下巴/,
  },
  hair: {
    cropped: /短发|寸头|头发.{0,4}(?:很短|剪短|剪得很短)/,
    sidePart: /侧分|偏分/,
    fringe: /刘海/,
    long: /长发|披肩发|头发.{0,4}(?:及肩|很长|垂到肩)/,
    bald: /光头|剃光了头发/,
  },
  eyewear: {
    none: /(?:不戴|没戴|没有戴|未戴)(?:任何)?眼镜/,
    round: /(?:圆框|圆边|圆形镜框).{0,4}眼镜|圆形的眼镜/,
    square: /(?:方框|矩形镜框).{0,4}眼镜|方形的眼镜/,
  },
  expression: {
    calm: /神情平静|表情平静|面色平静/,
    smile: /微笑|露出笑容|嘴角.{0,4}上扬/,
    serious: /表情严肃|神情严肃|板着脸/,
  },
} satisfies {
  [Key in keyof CharacterPortrait]: Record<CharacterPortrait[Key], RegExp>;
};

function matchAttribute<T extends string>(
  text: string,
  options: Record<T, RegExp>,
) {
  const matches = (Object.keys(options) as T[]).filter((option) =>
    options[option].test(text),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function mockPortrait(description: string): Partial<CharacterPortrait> {
  const face = matchAttribute(description, attributes.face);
  const hair = matchAttribute(description, attributes.hair);
  const eyewear = matchAttribute(description, attributes.eyewear);
  const expression = matchAttribute(description, attributes.expression);
  return {
    ...(face && { face }),
    ...(hair && { hair }),
    ...(eyewear && { eyewear }),
    ...(expression && { expression }),
  };
}

export function mockPortraitFromPassages(
  name: string,
  passages: ReadonlyArray<{ text: string }>,
) {
  const descriptions = passages.flatMap(({ text }) =>
    text.split(/[，、。！？；,;\n]/).flatMap((clause) => {
      const start = clause.indexOf(name);
      if (start < 0) return [];
      return [clause.slice(start + name.length).replace(/[“"].*$/, '')];
    }),
  );
  return mockPortrait(descriptions.join('\n'));
}
