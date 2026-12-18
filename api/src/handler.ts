import type { APIGatewayProxyEventV2, APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import * as db from './db.js';
import { AiLimitError, jobView, jstDate, startJob, useQuota } from './ai-jobs.js';
import { DRAFT_PROMPT_MAX, type DraftInput } from './ai-tasks.js';
import { imageUpload } from './images.js';
import { checkNewSecret, checkSecret, InputError, KEY_RE, MAX_FAILS, validateEvent } from './logic.js';
import type { HiddenPageView, PublicEvent } from './types.js';

/** W-SSO のグループ。このグループの人 (と管理者) は、すべてのイベントを作る・直す・消すことができる */
const APP_GROUP = 'app-eventor';
/** AI の下書きは 1 人 1 日この回数まで (使いすぎ・費用の上がりすぎを防ぐ) */
const AI_DAILY_LIMIT = 20;

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const json = (statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 => ({
  statusCode,
  // 直したらすぐ見えるようにキャッシュしない。検索エンジンにも出さない
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  body: JSON.stringify(body),
});

function parseBody(event: APIGatewayProxyEventV2): Record<string, unknown> {
  if (!event.body) return {};
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try {
    const v = JSON.parse(raw) as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* 下でエラーにする */
  }
  throw new HttpError(400, '本文は JSON オブジェクトで送ってください');
}

/** JWT の cognito:groups は ["a","b"] / "[a b]" / "[a, b]" などの形で届く */
export function groupsFromClaim(claim: unknown): string[] {
  if (Array.isArray(claim)) return claim.map(String);
  if (typeof claim !== 'string') return [];
  return claim
    .replace(/^\[|\]$/g, '')
    .split(/[\s,]+/)
    .map((s) => s.replace(/^"|"$/g, ''))
    .filter(Boolean);
}

const source = (event: APIGatewayProxyEventV2) => event.requestContext.http.sourceIp || 'unknown';

/** 合言葉・パスコードを確かめる。間違いは送り元ごとに 15 分に 5 回まで */
async function guard(scope: string, event: APIGatewayProxyEventV2, ok: () => boolean, wrong: string): Promise<void> {
  const src = source(event);
  if ((await db.failCount(scope, src)) >= MAX_FAILS) {
    throw new HttpError(429, '何度も間違えたので、しばらく試せません。15 分ほどしてからやり直してください');
  }
  if (!ok()) {
    await db.recordFail(scope, src);
    throw new HttpError(403, wrong);
  }
  await db.clearFails(scope, src);
}

const missing = () => new HttpError(404, 'イベントが見つかりません');
const keyOf = (event: APIGatewayProxyEventV2) => {
  const key = event.pathParameters?.key ?? '';
  if (!KEY_RE.test(key)) throw new HttpError(404, 'このページは見つかりません。リンクを確かめてください');
  return key;
};

/** 保存: 内容と、読んだときの updatedAt (同時に直したときに上書きしないため) */
async function save(cur: db.Stored, body: Record<string, unknown>) {
  const input = validateEvent(body.event, cur.id);
  const updatedAt = typeof body.updatedAt === 'string' ? body.updatedAt : undefined;
  try {
    return db.toItem(await db.updateEvent(cur, input, updatedAt));
  } catch (e) {
    if (e instanceof db.ConflictError) throw new HttpError(409, e.message);
    throw e;
  }
}

// ---------- 見るページ (ログイン不要) ----------

async function viewRoute(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const key = keyOf(event);
  const ev = await db.eventByLink('KEY', key);
  if (!ev) throw new HttpError(404, 'このイベントのページは見つかりません。リンクを確かめてください');

  if (event.routeKey === 'GET /api/p/{key}') {
    // 隠しページは、中身もあるかどうかも返さない
    const res: PublicEvent = {
      title: ev.title,
      date: ev.date,
      meetTime: ev.meetTime,
      meetPlace: ev.meetPlace,
      mapUrl: ev.mapUrl,
      theme: ev.theme,
      blocks: ev.blocks,
      entranceTaps: ev.entranceTaps,
    };
    return json(200, res);
  }

  // POST /api/p/{key}/unlock: 合言葉が合った隠しページだけを返す (同じ合言葉のページが複数あれば全部)
  const passphrase = parseBody(event).passphrase;
  let pages: HiddenPageView[] = [];
  // 隠しページがない・合言葉がないときも、間違いと同じ答えにする (あるかどうかを探れないように)
  await guard(`view:${key}`, event, () => {
    pages = ev.hiddenPages.filter((p) => checkSecret(passphrase, p.passHash)).map(({ id, title, blocks }) => ({ id, title, blocks }));
    return pages.length > 0;
  }, '合言葉が違います');
  return json(200, { pages });
}

// ---------- 編集用リンク (ログイン不要、編集パスコードが必要) ----------

async function editLinkRoute(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const key = keyOf(event);
  const ev = await db.eventByLink('EDIT', key);
  // パスコードを決めていないイベントの編集用リンクは使えない (見つからないのと同じ答えにする)
  if (!ev || !ev.editPassHash) throw new HttpError(404, 'この編集用リンクは使えません。作った人に確かめてください');
  const body = parseBody(event);
  await guard(`edit:${key}`, event, () => checkSecret(body.passcode, ev.editPassHash), '編集パスコードが違います');

  switch (event.routeKey) {
    case 'POST /api/edit/{key}/open':
      return json(200, db.toItem(ev));
    case 'PUT /api/edit/{key}':
      return json(200, await save(ev, body));
    case 'POST /api/edit/{key}/images':
      return json(200, await imageUpload(ev.id));
    default:
      throw new HttpError(404, 'Not Found');
  }
}

// ---------- 管理画面 (W-SSO) ----------

async function adminRoute(event: APIGatewayProxyEventV2WithJWTAuthorizer, sub: string): Promise<APIGatewayProxyStructuredResultV2> {
  // AI の下書き (W-SSO の人だけ。編集用リンクからは使えない)
  if (event.routeKey === 'POST /api/ai/draft') {
    const prompt = parseBody(event).prompt;
    if (typeof prompt !== 'string' || !prompt.trim()) throw new HttpError(400, 'どんなイベントかを書いてください');
    if (prompt.length > DRAFT_PROMPT_MAX) throw new HttpError(400, `説明は ${DRAFT_PROMPT_MAX} 文字までにしてください`);
    try {
      await useQuota(sub, AI_DAILY_LIMIT);
    } catch (e) {
      if (e instanceof AiLimitError) throw new HttpError(429, e.message);
      throw e;
    }
    const input: DraftInput = { prompt: prompt.trim(), today: jstDate() };
    return json(202, await startJob('draft', sub, input));
  }
  if (event.routeKey === 'GET /api/ai/jobs/{id}') {
    const job = await jobView(event.pathParameters?.id ?? '', sub);
    if (!job) throw new HttpError(404, 'AI の依頼が見つかりません');
    return json(200, job);
  }
  if (event.routeKey === 'GET /api/events') return json(200, (await db.listEvents()).map(db.toItem));
  if (event.routeKey === 'POST /api/events') {
    // 新しく作るときはまだイベントがないので、画像は保存してから足す
    return json(201, db.toItem(await db.createEvent(validateEvent(parseBody(event).event), sub)));
  }
  const cur = await db.getEvent(event.pathParameters?.id ?? '');
  if (!cur) throw missing();
  switch (event.routeKey) {
    case 'GET /api/events/{id}':
      return json(200, db.toItem(cur));
    case 'PUT /api/events/{id}':
      return json(200, await save(cur, parseBody(event)));
    case 'DELETE /api/events/{id}':
      await db.deleteEvent(cur);
      return json(200, { ok: true });
    case 'POST /api/events/{id}/images':
      return json(200, await imageUpload(cur.id));
    case 'PUT /api/events/{id}/edit-passcode': {
      // 空 (null) にすると、編集用リンクは使えなくなる
      const p = parseBody(event).passcode;
      const passcode = p === null || p === '' ? null : checkNewSecret(p, '編集パスコード');
      return json(200, db.toItem(await db.setEditPasscode(cur, passcode)));
    }
    case 'POST /api/events/{id}/renew-link': {
      const kind = parseBody(event).kind === 'edit' ? 'EDIT' : 'KEY';
      return json(200, db.toItem(await db.renewLink(cur, kind)));
    }
    default:
      throw new HttpError(404, 'Not Found');
  }
}

/** 画面に返してよいエラー文か (アプリが自分で投げた Error だけ。AWS の SDK のエラーなどは返さない) */
const publicMessage = (e: unknown) =>
  e instanceof Error && e.constructor === Error ? e.message : 'サーバーでエラーが発生しました。時間をおいてもう一度お試しください';

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    const path = event.routeKey.split(' ')[1] ?? '';
    if (path.startsWith('/api/p/')) return await viewRoute(event);
    if (path.startsWith('/api/edit/')) return await editLinkRoute(event);
    const claims = (event as APIGatewayProxyEventV2WithJWTAuthorizer).requestContext.authorizer?.jwt?.claims;
    const sub = typeof claims?.sub === 'string' ? claims.sub : '';
    if (!sub) throw new HttpError(401, 'ログインが必要です');
    const groups = groupsFromClaim(claims?.['cognito:groups']);
    if (!groups.includes('admin') && !groups.includes(APP_GROUP)) {
      throw new HttpError(403, 'イベントを作る権限がありません。ダッシュボード (apps.wakalabo.net) の管理者に追加してもらうか、編集用リンクを使ってください');
    }
    return await adminRoute(event as APIGatewayProxyEventV2WithJWTAuthorizer, sub);
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { message: e.message });
    if (e instanceof InputError) return json(400, { message: e.message });
    console.error(e);
    return json(500, { message: publicMessage(e) });
  }
}
