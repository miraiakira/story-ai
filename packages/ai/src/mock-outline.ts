import {
  OutlineSourceSchema,
  generatedOutlineForChapterCount,
  type OutlineSource,
} from './outline-schemas';
export function mockOutline(raw: OutlineSource) {
  const source = OutlineSourceSchema.parse(raw);
  const { sourceProposalContent: proposal, generationInput: input } = source;
  const protagonist = proposal.characters[0];
  return generatedOutlineForChapterCount(input.chapterCount).parse({
    title: `${proposal.title}·章节大纲`.slice(0, 100),
    synopsis: `${proposal.logline}\n主题：${proposal.theme}`.slice(0, 3000),
    chapters: Array.from({ length: input.chapterCount }, (_, index) => {
      // Expanded middle act: opening and ending do not require equal chapter shares.
      const actIndex =
        index === 0 ? 0 : index === input.chapterCount - 1 ? 2 : 1;
      const act = proposal.acts[actIndex];
      return {
        chapterNumber: index + 1,
        title: `第${index + 1}步：${act.title}`.slice(0, 100),
        summary:
          `${protagonist.name}推进第${index + 1}个关键行动：${act.summary.slice(0, 1200)}${input.additionalRequirements ? `\n创作补充：${input.additionalRequirements.slice(0, 400)}` : ''}`.slice(
            0,
            2000,
          ),
        conflict: `${protagonist.name}的愿望“${protagonist.motivation.slice(0, 600)}”受到新的阻碍，必须作出改变。`,
        requiredEvents: act.summary.slice(0, 600),
        continuityFacts:
          `${protagonist.name}的动机：${protagonist.motivation}`.slice(0, 1000),
        endingHook:
          index === input.chapterCount - 1
            ? '核心选择落定，留下人物改变后的余韵。'
            : `一次选择揭示新的代价，引向第${index + 2}章。`,
      };
    }),
  });
}
