import {
  BriefSchema,
  StoryProposalSchema,
  StoryProposalCandidatesSchema,
  type Brief,
} from './schemas';
export function mockProposal(raw: Brief) {
  const brief = BriefSchema.parse(raw);
  const idea = brief.storyIdea.slice(0, 180);
  return StoryProposalSchema.parse({
    title: `${brief.genre}：未完成的约定`.slice(0, 100),
    genre: brief.genre,
    logline: `围绕“${idea}”，一位普通人在关键选择中付出代价，最终重新理解自己的使命。`,
    theme: `以${brief.genre}的叙事方式探讨选择与责任。篇幅目标：${brief.targetLength}。${brief.styleRequirements ? `风格参考：${brief.styleRequirements.slice(0, 400)}` : '风格克制，重视人物行动。'}`,
    characters: [
      {
        name: '林舟',
        role: '主人公',
        motivation: `面对“${idea}”带来的变化，想守住与亲人的约定。`,
      },
      {
        name: '陈默',
        role: '同行者',
        motivation: '想修复一次错误的选择，但隐瞒了代价。',
      },
    ],
    acts: [
      {
        actNumber: 1,
        title: '打破日常',
        summary: `故事起点：${idea}。林舟收到一条意外消息，为守住约定离开熟悉的生活。`,
      },
      {
        actNumber: 2,
        title: '代价与真相',
        summary:
          '林舟与陈默合作，接连遇到阻碍。当陈默隐藏的事实曝光，两人关系破裂，林舟必须独自承担选择的后果。',
      },
      {
        actNumber: 3,
        title: '作出选择',
        summary:
          '林舟放弃最容易的退路，正面解决核心冲突。约定以出乎预料的方式完成，生活留下改变的痕迹。',
      },
    ],
  });
}

export function mockCandidates(raw: Brief) {
  const brief = BriefSchema.parse(raw);
  const proposal = mockProposal(brief);
  const [lin, chen] = proposal.characters;
  const characters = [
    {
      ...lin,
      portraitDescription: '成年男性，方脸，短发，戴圆框眼镜，神情沉静。',
      portrait: {
        presentation: 'masculine',
        age: 'adult',
        face: 'square',
        hair: 'cropped',
        eyewear: 'round',
        expression: 'calm',
      },
    },
    {
      ...chen,
      portraitDescription: '成年女性，椭圆脸，齐耳短发，不戴眼镜，神情严肃。',
      portrait: {
        presentation: 'feminine',
        age: 'adult',
        face: 'oval',
        hair: 'bob',
        eyewear: 'none',
        expression: 'serious',
      },
    },
  ];
  const base = { ...proposal, characters };
  const idea = brief.storyIdea.slice(0, 180);
  return StoryProposalCandidatesSchema.parse({
    candidates: [
      { direction: '人物抉择 · 责任与代价', content: base },
      {
        direction: '悬念推进 · 真相与信任',
        content: {
          ...base,
          title: `${brief.genre}：被隐瞒的真相`.slice(0, 100),
          logline: `围绕“${idea}”，一条互相矛盾的线索让林舟怀疑同行者，追查真相时却发现自己也是隐瞒者。`,
          theme: `真相值得付出什么代价？${base.theme}`.slice(0, 1000),
          characters: [
            {
              ...characters[0],
              role: '追查者',
              motivation:
                '查清一段被篡改的往事，证明自己曾经相信的人没有背叛。',
            },
            {
              ...characters[1],
              role: '知情者',
              motivation: '守住能保护他人、却可能伤害林舟的秘密。',
            },
          ],
          acts: [
            {
              actNumber: 1,
              title: '不该出现的线索',
              summary: `“${idea}”留下无法解释的矛盾，林舟开始追查陈默隐瞒的过去。`,
            },
            {
              actNumber: 2,
              title: '证据指向自己',
              summary:
                '证据反复推翻猜测。林舟发现关键线索出自自己失去的一段记忆，陈默保护的秘密也与自己有关。',
            },
            {
              actNumber: 3,
              title: '公开的代价',
              summary:
                '林舟公开完整证据，承认自己的过错，以失去名誉为代价终止一场持续多年的谎言。',
            },
          ],
        },
      },
      {
        direction: '关系冲突 · 重逢与和解',
        content: {
          ...base,
          title: `${brief.genre}：重逢之后`.slice(0, 100),
          logline: `面对“${idea}”，多年失联的两个人被迫合作；他们必须放弃各自对过去的解释，才能共同完成最后一次约定。`,
          theme: `和解不意味着遗忘，而是允许彼此改变。${base.theme}`.slice(
            0,
            1000,
          ),
          characters: [
            {
              ...characters[0],
              role: '归来者',
              motivation: '希望对方承认过去的伤害，却害怕再次失去联系。',
            },
            {
              ...characters[1],
              role: '留下的人',
              motivation: '想共同完成未竟之事，证明关系仍然值得修复。',
            },
          ],
          acts: [
            {
              actNumber: 1,
              title: '被迫重逢',
              summary: `因“${idea}”，林舟必须与陈默再度合作，两人约定只谈任务、不谈过去。`,
            },
            {
              actNumber: 2,
              title: '旧伤复发',
              summary:
                '合作让两人的价值冲突不断升级；在一次失败后，他们终于说出当年分开的真正原因，也失去继续合作的理由。',
            },
            {
              actNumber: 3,
              title: '新的约定',
              summary:
                '两人选择放弃独自获胜的机会，共同承担损失。他们不恢复原来的关系，而是建立一段更诚实的新关系。',
            },
          ],
        },
      },
    ],
  });
}
