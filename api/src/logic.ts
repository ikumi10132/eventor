// 入力チェックと、合言葉・リンクの鍵の扱い (AWS を使わない部分。テストしやすいように分けている)
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { THEME_BACKGROUNDS, THEME_COLORS, type Block, type EventDraft, type EventInput, type HiddenPageInput, type Team, type Theme } from './types.js';

export class InputError extends Error {}

export const LIMITS = { blocks: 40, teams: 20, members: 30, items: 40, hiddenPages: 10 } as const;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** 文字列を取り出し、前後の空白を除いて長さをそろえる */
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** 改行は残す (ルールの文章など) */
const longText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_RE = /^[A-Za-z0-9_-]{1,24}$/;

/** リンク (地図・ボタン)。https だけ許す (javascript: などで画面を乗っ取られないように) */
export function safeUrl(v: unknown, label = 'リンク'): string {
  const s = text(v, 500);
  if (!s) return '';
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new InputError(`${label}の URL が正しくありません`);
  }
  if (u.protocol !== 'https:') throw new InputError(`${label}の URL は https:// で始まるものにしてください`);
  return u.toString();
}

export const newId = () => randomBytes(9).toString('base64url');
/** リンクの鍵。16 文字の乱数 (約 96 ビット) なので推測できない */
export const newKey = () => randomBytes(12).toString('base64url');
export const KEY_RE = /^[A-Za-z0-9_-]{16}$/;

/** このイベントにアップロードした画像の場所か */
export const imageSrcRe = (eventId: string) => new RegExp(`^/img/${eventId.replace(/[^A-Za-z0-9_-]/g, '')}/[A-Za-z0-9_-]{16}\\.jpg$`);

function teams(v: unknown): Team[] {
  const list = arr(v);
  if (list.length > LIMITS.teams) throw new InputError(`チームは ${LIMITS.teams} 個までです`);
  return list.map((t) => {
    const o = obj(t);
    const members = arr(o.members).map((m) => text(m, 30)).filter(Boolean);
    if (members.length > LIMITS.members) throw new InputError(`1 チームのメンバーは ${LIMITS.members} 人までです`);
    return { name: text(o.name, 30) || 'チーム', members };
  });
}

function items<T>(v: unknown, map: (x: unknown) => T | null): T[] {
  const list = arr(v);
  if (list.length > LIMITS.items) throw new InputError(`項目は 1 つの部品に ${LIMITS.items} 個までです`);
  return list.map(map).filter((x): x is T => x !== null);
}

/** 部品の一覧を確かめる。eventId: 画像の場所を確かめるため (新しく作るときはまだないので画像を置けない) */
export function validateBlocks(v: unknown, eventId?: string): Block[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new InputError('部品の形が正しくありません');
  if (v.length > LIMITS.blocks) throw new InputError(`部品は 1 ページに ${LIMITS.blocks} 個までです`);
  return v.map((b): Block => {
    const o = obj(b);
    const id = typeof o.id === 'string' && ID_RE.test(o.id) ? o.id : newId();
    switch (o.type) {
      case 'heading':
        return { type: 'heading', id, text: text(o.text, 80), size: o.size === 'm' ? 'm' : 'l' };
      case 'section':
        return { type: 'section', id, title: text(o.title, 60), body: longText(o.body, 3000) };
      case 'teams':
        return { type: 'teams', id, title: text(o.title, 60), teams: teams(o.teams) };
      case 'timeline':
        return {
          type: 'timeline',
          id,
          title: text(o.title, 60),
          items: items(o.items, (x) => {
            const i = obj(x);
            const time = text(i.time, 5);
            if (time && !TIME_RE.test(time)) throw new InputError('タイムテーブルの時刻は HH:MM の形にしてください');
            const t = text(i.text, 100);
            return t || time ? { time, text: t } : null;
          }),
        };
      case 'checklist':
        return { type: 'checklist', id, title: text(o.title, 60), items: items(o.items, (x) => text(x, 100) || null) };
      case 'button': {
        const url = safeUrl(o.url, 'ボタン');
        if (!url) throw new InputError('ボタンのリンク先を入れてください');
        return { type: 'button', id, label: text(o.label, 40) || '開く', url };
      }
      case 'ticket': {
        const url = safeUrl(o.url, 'チケットの予約');
        if (!url) throw new InputError('チケットの予約ページの URL を入れてください (W-ticket の「予約」タブの「URL をコピー」)');
        return { type: 'ticket', id, title: text(o.title, 60), note: longText(o.note, 300), label: text(o.label, 40) || 'チケットを予約する', url };
      }
      case 'divider':
        return { type: 'divider', id };
      case 'image': {
        const src = text(o.src, 200);
        if (!eventId || !imageSrcRe(eventId).test(src)) throw new InputError('画像はこのイベントでアップロードしたものだけ使えます');
        return { type: 'image', id, src, alt: text(o.alt, 100), caption: text(o.caption, 100) };
      }
      default:
        throw new InputError('部品の種類が正しくありません');
    }
  });
}

function theme(v: unknown): Theme {
  const o = obj(v);
  return {
    color: THEME_COLORS.find((c) => c === o.color) ?? 'pink',
    background: THEME_BACKGROUNDS.find((c) => c === o.background) ?? 'soft',
  };
}

function hiddenPages(v: unknown, eventId?: string): HiddenPageInput[] {
  const list = arr(v);
  if (list.length > LIMITS.hiddenPages) throw new InputError(`隠しページは ${LIMITS.hiddenPages} 個までです`);
  return list.map((p) => {
    const o = obj(p);
    const page: HiddenPageInput = {
      id: typeof o.id === 'string' && ID_RE.test(o.id) ? o.id : newId(),
      name: text(o.name, 30) || '隠しページ',
      title: text(o.title, 60),
      blocks: validateBlocks(o.blocks, eventId),
    };
    if (o.passphrase !== undefined) page.passphrase = checkNewSecret(o.passphrase, '合言葉');
    return page;
  });
}

/** 新しい合言葉・パスコード。4〜60 文字 */
export function checkNewSecret(v: unknown, label: string): string {
  if (typeof v !== 'string') throw new InputError(`${label}が正しくありません`);
  const p = normalizeSecret(v);
  if (p.length < 4) throw new InputError(`${label}は 4 文字以上にしてください`);
  if (p.length > 60) throw new InputError(`${label}は 60 文字までにしてください`);
  return p;
}

export function validateEvent(v: unknown, eventId?: string): EventInput {
  const o = obj(v);
  const title = text(o.title, 60);
  if (!title) throw new InputError('イベント名を入れてください');
  const date = text(o.date, 10);
  if (!DATE_RE.test(date)) throw new InputError('日付を入れてください');
  const meetTime = text(o.meetTime, 5);
  if (meetTime && !TIME_RE.test(meetTime)) throw new InputError('集合時刻は HH:MM の形にしてください');
  const taps = Number(o.entranceTaps ?? 5);
  return {
    title,
    date,
    meetTime,
    meetPlace: text(o.meetPlace, 60),
    mapUrl: safeUrl(o.mapUrl, '地図'),
    theme: theme(o.theme),
    blocks: validateBlocks(o.blocks, eventId),
    hiddenPages: hiddenPages(o.hiddenPages, eventId),
    entranceTaps: Number.isInteger(taps) && taps >= 3 && taps <= 10 ? taps : 5,
  };
}

/** AI の下書きで使ってよい部品 (画像・リンクのボタンは、AI がありもしない URL を作らないように除く) */
export const DRAFT_BLOCK_TYPES = ['heading', 'section', 'teams', 'timeline', 'checklist', 'divider'] as const;

/**
 * AI の下書きを、保存するときと同じ決まりで整える。
 * 形の小さな崩れ (時刻の書き方など) はエラーにせず直す。日付・時刻が正しくなければ空にする
 */
export function sanitizeDraft(v: unknown): EventDraft {
  const o = obj(v);
  const cleanBlocks = (bs: unknown): Block[] =>
    validateBlocks(
      arr(bs)
        .filter((b) => (DRAFT_BLOCK_TYPES as readonly unknown[]).includes(obj(b).type))
        .slice(0, LIMITS.blocks)
        .map((b) => {
          const x = { ...obj(b) };
          delete x.id; // id はこちらで付ける
          if (x.type === 'timeline') {
            x.items = arr(x.items)
              .slice(0, LIMITS.items)
              .map((i) => {
                const it = obj(i);
                const time = text(it.time, 5).replace(/^(\d):/, '0$1:');
                return { time: TIME_RE.test(time) ? time : '', text: it.text };
              });
          }
          if (x.type === 'checklist') x.items = arr(x.items).slice(0, LIMITS.items);
          if (x.type === 'teams') {
            x.teams = arr(x.teams)
              .slice(0, LIMITS.teams)
              .map((t) => ({ ...obj(t), members: arr(obj(t).members).slice(0, LIMITS.members) }));
          }
          return x;
        }),
    );
  const date = text(o.date, 10);
  const meetTime = text(o.meetTime, 5).replace(/^(\d):/, '0$1:');
  return {
    title: text(o.title, 60),
    date: DATE_RE.test(date) ? date : '',
    meetTime: TIME_RE.test(meetTime) ? meetTime : '',
    meetPlace: text(o.meetPlace, 60),
    theme: theme(o.theme),
    blocks: cleanBlocks(o.blocks),
    hiddenPages: arr(o.hiddenPages)
      .slice(0, LIMITS.hiddenPages)
      .map((p) => {
        const x = obj(p);
        return { id: newId(), name: text(x.name, 30) || '隠しページ', title: text(x.title, 60), blocks: cleanBlocks(x.blocks) };
      }),
  };
}

// ---------- 合言葉・パスコード ----------

/** 全角・半角や大文字・小文字、前後の空白の違いは同じとみなす */
export const normalizeSecret = (p: string) => p.normalize('NFKC').trim().toLowerCase();

/** 保存する形 (scrypt のハッシュ)。合言葉そのものは保存しない */
export function hashSecret(secret: string, salt = randomBytes(16)): string {
  const hash = scryptSync(normalizeSecret(secret), salt, 32);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function checkSecret(secret: unknown, stored: string | undefined): boolean {
  if (typeof secret !== 'string' || !stored) return false;
  const [kind, saltB64, hashB64] = stored.split('$');
  if (kind !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = scryptSync(normalizeSecret(secret), Buffer.from(saltB64, 'base64url'), expected.length);
  return timingSafeEqual(actual, expected);
}

/** 合言葉・パスコードの間違いの上限 (送り元ごと) */
export const MAX_FAILS = 5;
export const FAIL_WINDOW_SEC = 15 * 60;
