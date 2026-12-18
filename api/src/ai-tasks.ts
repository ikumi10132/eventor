// eventor の AI の機能: イベントの説明から、ページの下書きを作る
import type { AskFn } from './ai.js';
import { AiError } from './ai.js';
import { DRAFT_BLOCK_TYPES, InputError, sanitizeDraft } from './logic.js';
import { THEME_BACKGROUNDS, THEME_COLORS, type EventDraft } from './types.js';

export interface DraftInput {
  /** 使う人が書いたイベントの説明 */
  prompt: string;
  /** 今日 (日本の日付)。「来週の土曜」などを日付にするため */
  today: string;
}

export const DRAFT_PROMPT_MAX = 2000;

const str = (description?: string) => ({ type: 'string', ...(description && { description }) });
const strings = { type: 'array', items: { type: 'string' } };
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
const block = (type: (typeof DRAFT_BLOCK_TYPES)[number], properties: Record<string, unknown>) =>
  object({ type: { type: 'string', enum: [type] }, ...properties });

const BLOCK = {
  anyOf: [
    block('heading', { text: str(), size: { type: 'string', enum: ['l', 'm'] } }),
    block('section', { title: str(), body: str('本文。改行してよい。箇条書きは「・」で') }),
    block('teams', { title: str(), teams: { type: 'array', items: object({ name: str(), members: strings }) } }),
    block('timeline', { title: str(), items: { type: 'array', items: object({ time: str('HH:MM (24 時間)。なければ空'), text: str() }) } }),
    block('checklist', { title: str(), items: strings }),
    block('divider', {}),
  ],
};

/** 構造化出力の形 (この形の JSON だけが返ってくる) */
export const DRAFT_SCHEMA = object({
  title: str('イベント名 (短く)'),
  date: str('YYYY-MM-DD。説明から決められなければ空'),
  meetTime: str('集合時刻 HH:MM。なければ空'),
  meetPlace: str('集合場所。なければ空'),
  theme: object({ color: { type: 'string', enum: [...THEME_COLORS] }, background: { type: 'string', enum: [...THEME_BACKGROUNDS] } }),
  blocks: { type: 'array', items: BLOCK },
  hiddenPages: {
    type: 'array',
    items: object({ name: str('管理用の短い名前'), title: str('ページの見出し'), blocks: { type: 'array', items: BLOCK } }),
  },
});

const SYSTEM = `あなたはイベントの案内ページを作る手伝いをします。参加者にリンクで送る、スマホで読むページです。
使う人が書いたイベントの説明から、ページの下書きを JSON で作ってください。

ページの部品:
- heading: 大きな見出し (size: l は大、m は中)
- section: 見出しと文章 (ゲームのルール、注意事項など)
- teams: チーム分け (チーム名とメンバー)
- timeline: タイムテーブル (時刻と予定)
- checklist: 持ち物などのチェックリスト
- divider: 区切り線

決まり:
- 説明に書かれていないこと (人の名前・場所・時刻・金額など) は作らない。足りないところは「(あとで入れる)」のように書いて、使う人が気づけるようにする
- 文章は日本語で、短く、やさしい言い回しで。絵文字は使わない
- 部品は内容に合うものだけを、読む順に並べる。多くても 15 個くらいまで
- 説明に「内緒」「サプライズ」「○○さんには見せない」など、一部の人にだけ見せたい内容があれば、それは hiddenPages (合言葉で開く隠しページ) に入れ、ふつうのページ (blocks) には書かない。なければ hiddenPages は空にする
- theme はイベントの雰囲気に合う色と背景 (plain: 無地、soft: やわらかい色、dots: 水玉、confetti: 紙吹雪) を選ぶ
- 日付は、今日の日付をもとに YYYY-MM-DD で。決められなければ空`;

export async function draftEvent(input: DraftInput, ask: AskFn): Promise<EventDraft> {
  const res = await ask({
    system: SYSTEM,
    prompt: `今日: ${input.today}\n\nイベントの説明:\n${input.prompt}`,
    schema: DRAFT_SCHEMA,
    maxTokens: 8000,
  });
  let data: unknown;
  try {
    data = JSON.parse(res.text);
  } catch {
    throw new AiError('AI の下書きを読み取れませんでした。もう一度お試しください');
  }
  try {
    return sanitizeDraft(data);
  } catch (e) {
    if (e instanceof InputError) throw new AiError('AI の下書きの形が正しくありませんでした。もう一度お試しください');
    throw e;
  }
}

/** ワーカーが kind で選ぶ */
export const AI_TASKS: Record<string, (input: unknown, ask: AskFn) => Promise<unknown>> = {
  draft: (input, ask) => draftEvent(input as DraftInput, ask),
};
