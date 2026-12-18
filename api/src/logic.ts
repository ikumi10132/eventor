// 入力チェックと、合言葉・ページの鍵の扱い (AWS を使わない部分。テストしやすいように分けている)
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Block, EventInput, Team } from './types.js';

export class InputError extends Error {}

export const LIMITS = { blocks: 20, teams: 20, members: 30 } as const;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
/** 文字列を取り出し、前後の空白を除いて長さをそろえる */
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** 改行は残す (ルールの文章など) */
const longText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 地図などのリンク。https だけ許す (javascript: などで画面を乗っ取られないように) */
export function safeUrl(v: unknown): string {
  const s = text(v, 500);
  if (!s) return '';
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new InputError('地図の URL が正しくありません');
  }
  if (u.protocol !== 'https:') throw new InputError('地図の URL は https:// で始まるものにしてください');
  return u.toString();
}

export const newId = () => randomBytes(9).toString('base64url');
/** 公開ページの鍵。16 文字の乱数 (約 96 ビット) なので推測できない */
export const newKey = () => randomBytes(12).toString('base64url');
export const KEY_RE = /^[A-Za-z0-9_-]{16}$/;

function validateTeams(v: unknown): Team[] {
  if (!Array.isArray(v)) return [];
  if (v.length > LIMITS.teams) throw new InputError(`チームは ${LIMITS.teams} 個までです`);
  return v.map((t) => {
    const o = obj(t);
    const members = (Array.isArray(o.members) ? o.members : []).map((m) => text(m, 30)).filter(Boolean);
    if (members.length > LIMITS.members) throw new InputError(`1 チームのメンバーは ${LIMITS.members} 人までです`);
    return { name: text(o.name, 30) || 'チーム', members };
  });
}

export function validateBlocks(v: unknown): Block[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new InputError('項目の形が正しくありません');
  if (v.length > LIMITS.blocks) throw new InputError(`項目は ${LIMITS.blocks} 個までです`);
  return v.map((b) => {
    const o = obj(b);
    const id = typeof o.id === 'string' && /^[A-Za-z0-9_-]{1,24}$/.test(o.id) ? o.id : newId();
    const title = text(o.title, 60);
    if (o.type === 'teams') return { type: 'teams', id, title: title || 'チーム分け', teams: validateTeams(o.teams) };
    if (o.type === 'section') return { type: 'section', id, title, body: longText(o.body, 3000) };
    throw new InputError('項目の種類が正しくありません');
  });
}

export function validateEvent(v: unknown): EventInput {
  const o = obj(v);
  const title = text(o.title, 60);
  if (!title) throw new InputError('イベント名を入れてください');
  const date = text(o.date, 10);
  if (!DATE_RE.test(date)) throw new InputError('日付を入れてください');
  const meetTime = text(o.meetTime, 5);
  if (meetTime && !TIME_RE.test(meetTime)) throw new InputError('集合時刻は HH:MM の形にしてください');
  const input: EventInput = {
    title,
    date,
    meetTime,
    meetPlace: text(o.meetPlace, 60),
    mapUrl: safeUrl(o.mapUrl),
    blocks: validateBlocks(o.blocks),
    secretTitle: text(o.secretTitle, 60),
    secretBlocks: validateBlocks(o.secretBlocks),
  };
  if (o.passphrase !== undefined) {
    if (typeof o.passphrase !== 'string') throw new InputError('合言葉が正しくありません');
    const p = normalizePassphrase(o.passphrase);
    if (p && p.length < 4) throw new InputError('合言葉は 4 文字以上にしてください');
    if (p.length > 60) throw new InputError('合言葉は 60 文字までにしてください');
    input.passphrase = p;
  }
  return input;
}

// ---------- 合言葉 ----------

/** 全角・半角や大文字・小文字、前後の空白の違いは同じとみなす */
export const normalizePassphrase = (p: string) => p.normalize('NFKC').trim().toLowerCase();

/** 合言葉を保存する形 (scrypt のハッシュ)。合言葉そのものは保存しない */
export function hashPassphrase(passphrase: string, salt = randomBytes(16)): string {
  const hash = scryptSync(normalizePassphrase(passphrase), salt, 32);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function checkPassphrase(passphrase: string, stored: string | undefined): boolean {
  if (!stored) return false;
  const [kind, saltB64, hashB64] = stored.split('$');
  if (kind !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = scryptSync(normalizePassphrase(passphrase), Buffer.from(saltB64, 'base64url'), expected.length);
  return timingSafeEqual(actual, expected);
}

/** 合言葉の間違いの上限 (送り元ごと) */
export const MAX_FAILS = 5;
export const FAIL_WINDOW_SEC = 15 * 60;
