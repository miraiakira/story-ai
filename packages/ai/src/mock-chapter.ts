import {
  ChapterSourceSchema,
  GeneratedChapterContentSchema,
  type ChapterSource,
} from './chapter-schemas';
export function mockChapter(raw: ChapterSource) {
  const source = ChapterSourceSchema.parse(raw);
  const chapter =
    source.sourceOutlineContent.chapters[source.chapterNumber - 1];
  const [main, companion] = source.sourceProposalContent.characters;
  const voice = companion?.name ?? '门外的人';
  const background =
    source.continuity.mode === 'none' ||
    source.continuity.mode === 'outline_only'
      ? '这是事情开始的那个夜晚。此前的日子仍安稳得近乎寻常，直到那阵敲门声响起。'
      : source.continuity.mode === 'manual'
        ? `来时，${main.name}还反复想着那段背景：“${source.continuity.text.slice(0, 120)}”那些话并未给出答案，却让眼前这扇门有了分量。`
        : `上一段经历留下的最后一幕又浮上心头：“${source.continuity.excerpt.slice(-120)}”${main.name}按住发凉的指尖，没有让自己继续停在回忆里。`;
  return GeneratedChapterContentSchema.parse({
    title: chapter.title,
    body: [
      `雨落在屋檐上，细密得像一串没有停顿的钟声。${main.name}站在门前，衣袖已经湿透。他把手伸向门把，又在碰到冰冷金属的一刻收了回来。屋里透出一线暖光，地上的水痕却一直延伸到光照不到的地方。`,
      background,
      `桌上摊着一张写满字的纸。最上面一行是“${chapter.title}”，下面记着这件事的来由：${chapter.summary.slice(0, 180)}。${main.name}看完没有说话，只把纸翻到背面。纸角有一道新的折痕，显然不止一个人读过它。`,
      `“你终于来了。”${voice}的声音从暗处传来。\n“我来拿一个答案。”${main.name}说。\n“如果答案和你希望的不一样呢？”\n他抬起头，听见自己的呼吸在安静的屋里变得格外清楚。`,
      `他曾把自己的愿望解释得很简单：${main.motivation.slice(0, 180)}。可当愿望真的摆到眼前，代价却藏在每一处细节里。他伸手拿起纸张，另一只手压住了旁边的信封，没有立刻拆开。`,
      `门外忽然响起脚步声，两人同时转向走廊。${voice}向前迈了一步，他却抢先挡在门口。“这次让我自己决定。”他说得很轻，身体却没有退开。脚步在门外停住，隔着一层薄薄的木板，有人缓缓吸了一口气。`,
      `他知道眼前的阻碍不会自行消失。${chapter.conflict.slice(0, 180)}。这一次，他没有再等待别人替自己解释。他把信封放入口袋，将桌上的灯调亮，第一次仔细看清了对方脸上的疲惫。`,
      `“开门吧。”${main.name}说。他握住把手，用力推开。冷风把桌上的纸吹得翻起一角，那道折痕下露出一行此前没人注意的小字。他看见它，原本已经准备好的话便停在了唇边。雨还在下，门外的人却先叫出了他的名字。`,
    ].join('\n\n'),
  });
}
