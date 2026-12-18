import type { APIGatewayProxyEventV2, APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import * as db from './db.js';
import { checkPassphrase, InputError, KEY_RE, MAX_FAILS, validateEvent } from './logic.js';
import type { PublicEvent, SecretContent } from './types.js';

/** W-SSO のグループ。このグループの人 (と管理者) だけがイベントを作れる */
const APP_GROUP = 'app-eventor';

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
  // 公開ページも、直したらすぐ見えるようにキャッシュしない。検索エンジンにも出さない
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

// ---------- 公開ページ (ログイン不要) ----------

async function publicRoute(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const key = event.pathParameters?.key ?? '';
  const notFound = new HttpError(404, 'このイベントのページは見つかりません。リンクを確かめてください');
  if (!KEY_RE.test(key)) throw notFound;
  const ev = await db.eventByKey(key);
  if (!ev) throw notFound;

  if (event.routeKey === 'GET /api/p/{key}') {
    // サプライズの中身も、あるかどうかも返さない
    const res: PublicEvent = { title: ev.title, date: ev.date, meetTime: ev.meetTime, meetPlace: ev.meetPlace, mapUrl: ev.mapUrl, blocks: ev.blocks };
    return json(200, res);
  }

  // POST /api/p/{key}/unlock: 合言葉が合ったときだけサプライズを返す
  const source = event.requestContext.http.sourceIp || 'unknown';
  if ((await db.failCount(key, source)) >= MAX_FAILS) {
    throw new HttpError(429, '何度も間違えたので、しばらく試せません。15 分ほどしてからやり直してください');
  }
  const passphrase = parseBody(event).passphrase;
  // サプライズがない・合言葉がないときも、間違いと同じ答えにする (あるかどうかを探れないように)
  if (typeof passphrase !== 'string' || !ev.secretBlocks.length || !checkPassphrase(passphrase, ev.passHash)) {
    await db.recordFail(key, source);
    throw new HttpError(403, '合言葉が違います');
  }
  await db.clearFails(key, source);
  const res: SecretContent = { secretTitle: ev.secretTitle, secretBlocks: ev.secretBlocks };
  return json(200, res);
}

// ---------- 管理画面 (W-SSO) ----------

async function adminRoute(event: APIGatewayProxyEventV2WithJWTAuthorizer, sub: string): Promise<APIGatewayProxyStructuredResultV2> {
  const id = event.pathParameters?.id ?? '';
  const missing = () => new HttpError(404, 'イベントが見つかりません');
  switch (event.routeKey) {
    case 'GET /api/events':
      return json(200, await db.listEvents());
    case 'POST /api/events':
      return json(201, await db.createEvent(validateEvent(parseBody(event)), sub));
    case 'GET /api/events/{id}': {
      const ev = await db.getEvent(id);
      if (!ev) throw missing();
      return json(200, ev);
    }
    case 'PUT /api/events/{id}': {
      const ev = await db.updateEvent(id, validateEvent(parseBody(event)));
      if (!ev) throw missing();
      return json(200, ev);
    }
    case 'POST /api/events/{id}/renew-link': {
      const ev = await db.renewKey(id);
      if (!ev) throw missing();
      return json(200, ev);
    }
    case 'DELETE /api/events/{id}':
      await db.deleteEvent(id);
      return json(200, { ok: true });
    default:
      throw new HttpError(404, 'Not Found');
  }
}

/** 画面に返してよいエラー文か (アプリが自分で投げた Error だけ。AWS の SDK のエラーなどは返さない) */
const publicMessage = (e: unknown) =>
  e instanceof Error && (e.constructor === Error || e instanceof InputError) ? e.message : 'サーバーでエラーが発生しました。時間をおいてもう一度お試しください';

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  try {
    if (event.routeKey.startsWith('GET /api/p/') || event.routeKey.startsWith('POST /api/p/')) return await publicRoute(event);
    const claims = (event as APIGatewayProxyEventV2WithJWTAuthorizer).requestContext.authorizer?.jwt?.claims;
    const sub = typeof claims?.sub === 'string' ? claims.sub : '';
    if (!sub) throw new HttpError(401, 'ログインが必要です');
    const groups = groupsFromClaim(claims?.['cognito:groups']);
    if (!groups.includes('admin') && !groups.includes(APP_GROUP)) {
      throw new HttpError(403, 'イベントを作る権限がありません。ダッシュボード (apps.wakalabo.net) の管理者に追加してもらってください');
    }
    return await adminRoute(event as APIGatewayProxyEventV2WithJWTAuthorizer, sub);
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { message: e.message });
    if (e instanceof InputError) return json(400, { message: e.message });
    console.error(e);
    return json(500, { message: publicMessage(e) });
  }
}
