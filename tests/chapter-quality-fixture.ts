import { ChapterSourceSchema } from '../packages/ai/src/chapter-schemas';
import type { ChapterSource } from '../packages/ai/src/chapter-schemas';

const proposal: ChapterSource['sourceProposalContent'] = {
  title: '潮位线以下',
  genre: '现实悬疑',
  logline:
    '暴潮将至，一名港口水文员发现被删掉的旧潮位数据，必须在父亲和下游住户之间做出选择。',
  theme: '保护亲人是否意味着替他们隐瞒做过的选择。',
  characters: [
    {
      name: '沈苇',
      role: '港口水文员，负责闭闸预报',
      motivation:
        '她想在暴潮之前让下游住户撤离，同时弄清父亲为什么在旧报表上签了字。',
    },
    {
      name: '沈德平',
      role: '退休闸工，沈苇的父亲',
      motivation:
        '他曾为保住工友的岗位签下旧假表，现在想劝女儿用无须公开原始报表的办法疏散住户。',
    },
    {
      name: '许沅',
      role: '下游诊所的夜班护士',
      motivation: '她想拿到确切的撤离时间，调车转走不能自行走动的病人。',
    },
  ],
  acts: [
    {
      actNumber: 1,
      title: '红色刻度',
      summary: '沈苇发现正式报表和闸房手写记录相差三十厘米。',
    },
    {
      actNumber: 2,
      title: '原表',
      summary: '父女争夺一份有签名的底稿，诊所需要在道路断开前调到车辆。',
    },
    {
      actNumber: 3,
      title: '开麦',
      summary: '调车方案失效，沈苇经由港口广播读出实际水位与撤离路线。',
    },
  ],
};

const outline: ChapterSource['sourceOutlineContent'] = {
  title: '潮位线以下',
  synopsis:
    '一场暴潮前的三个场景。故事采用沈苇的第三人称限知视角。她在交班时发现异常，与父亲争执，最后在港口广播中承担发布真实数据的责任。',
  chapters: [
    {
      chapterNumber: 1,
      title: '低了三十厘米',
      summary:
        '交班前，沈苇在退墨的值班簿上核对实测水位，与正式系统相差三十厘米。她先检查仪器，再意识到这会改变下游撤离时间。',
      conflict:
        '交班人等她确认系统数据。她尚无证据说明差值来自哪里，但确认后数据会广播。',
      endingHook: '值班簿末页是父亲留下的旧签名，日期是两年前。',
    },
    {
      chapterNumber: 2,
      title: '交不出去的原表',
      summary:
        '沈苇在闸房见到父亲。他承认签过旧表，主张先私下联系车队。父女各自需要那份签了字的底稿。',
      conflict:
        '拿出原表能启动正式调度，也可能让父亲担责。父亲没收到车队的确认，仍试图争取等待时间。',
      endingHook: '许沅发来诊所语音，说唯一可以载轮椅的车还在桥的另一端。',
    },
    {
      chapterNumber: 3,
      title: '港口频道',
      summary:
        '车到之前桥先封了。沈苇验证备用路线仍可走，把原始读数与临时路线写在纸上，按下广播键。',
      conflict:
        '值班长拒绝在未复核时以值班室名义发布，但没有强制夺麦。沈苇必须署自己的名字，同时把路线讲清楚。',
      endingHook: '收到诊所出发的回音后，沈苇发现父亲还在下游闸房。',
    },
  ],
};

const cases = [
  { id: 'opening', chapterNumber: 1, continuity: { mode: 'none' } },
  {
    id: 'conflict',
    chapterNumber: 2,
    continuity: {
      mode: 'manual',
      text: '沈苇已核对仪器，实测水位比系统读数高三十厘米。两年前的值班簿末页签着沈德平的名字。她没有通知诊所，带着手机里的照片走向闸房。签字底稿还在父亲手里。',
    },
  },
  {
    id: 'turn',
    chapterNumber: 3,
    continuity: {
      mode: 'manual',
      text: '前章结束时，父亲承认签过旧表，并给沈苇看了签字底稿。她拿到了底稿，父亲留在下游闸房联系车队。许沅说唯一能载轮椅的车在桥对面，随后桥已封。诊所病人尚未出发。',
    },
  },
] as const;

export const chapterQualityCases = cases.map(
  ({ id, chapterNumber, continuity }) => ({
    id,
    source: ChapterSourceSchema.parse({
      schemaVersion: 1,
      projectId: '1c771f40-631b-45f4-affa-3199fc05fada',
      sourceOutlineId: '79b5265a-72e7-4fd2-a337-0682ee669a00',
      sourceOutlineVersion: 1,
      chapterNumber,
      sourceOutlineContent: outline,
      sourceOutlineGenerationInput: {
        chapterCount: 3,
        additionalRequirements: '第三人称限知，保持写实。',
      },
      sourceProposalId: '69ac17ab-067f-4949-8939-efabc953b6ff',
      sourceProposalVersion: 1,
      sourceProposalContent: proposal,
      generationInput: {
        targetCharacters: 1500,
        additionalRequirements: '按本章大纲写成可独立阅读的小说正文。',
      },
      continuity,
    }),
  }),
);
