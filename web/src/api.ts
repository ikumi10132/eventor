import type { AiJobView, EventDraft, EventInput, EventItem, HiddenPageView, ImageUpload, PublicEvent } from '../../api/src/types';
import { getConfig } from './config';
import { getAccessToken } from './wsso-client';

export class AuthError extends Error {}
/** status: 403 (合言葉が違う) / 409 (ほかの人が先に保存) / 429 (間違えすぎ) などを見分けるため */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const res = await fetch(`${getConfig().apiUrl}${path}`, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (res.status === 401 && token) throw new AuthError('ログインの有効期限が切れました');
  if (!res.ok) throw new ApiError(res.status, data.message ?? `エラーが発生しました (${res.status})`);
  return data;
}

/** 管理画面 (W-SSO のログインが必要) */
async function admin<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new AuthError('ログインが必要です');
  return request<T>(method, path, body, token);
}
const enc = encodeURIComponent;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** AI の依頼が終わるまで、数秒ごとに結果を取りに行く (AI は 30 秒以上かかることがあるため) */
async function waitJob<R>(job: AiJobView): Promise<R> {
  const started = Date.now();
  let cur = job;
  while (cur.status === 'pending') {
    if (Date.now() - started > 3 * 60_000) throw new Error('AI の答えが返ってきませんでした。もう一度お試しください');
    await sleep(2500);
    cur = await admin<AiJobView>('GET', `/ai/jobs/${enc(job.id)}`);
  }
  if (cur.status === 'error') throw new Error(cur.message ?? 'AI でエラーが発生しました');
  return cur.result as R;
}

export const api = {
  events: () => admin<EventItem[]>('GET', '/events'),
  createEvent: (event: EventInput) => admin<EventItem>('POST', '/events', { event }),
  saveEvent: (id: string, event: EventInput, updatedAt: string) => admin<EventItem>('PUT', `/events/${enc(id)}`, { event, updatedAt }),
  imageUpload: (id: string) => admin<ImageUpload>('POST', `/events/${enc(id)}/images`),
  setEditPasscode: (id: string, passcode: string | null) => admin<EventItem>('PUT', `/events/${enc(id)}/edit-passcode`, { passcode }),
  renewLink: (id: string, kind: 'view' | 'edit') => admin<EventItem>('POST', `/events/${enc(id)}/renew-link`, { kind }),
  deleteEvent: (id: string) => admin<{ ok: true }>('DELETE', `/events/${enc(id)}`),
  /** AI で下書き (保存はしない) */
  aiDraft: async (prompt: string) => waitJob<EventDraft>(await admin<AiJobView>('POST', '/ai/draft', { prompt })),
};

/** 編集用リンク (ログイン不要、編集パスコードが必要) */
export const editApi = {
  open: (key: string, passcode: string) => request<EventItem>('POST', `/edit/${enc(key)}/open`, { passcode }),
  save: (key: string, passcode: string, event: EventInput, updatedAt: string) => request<EventItem>('PUT', `/edit/${enc(key)}`, { passcode, event, updatedAt }),
  imageUpload: (key: string, passcode: string) => request<ImageUpload>('POST', `/edit/${enc(key)}/images`, { passcode }),
};

/** 見るページ (ログイン不要) */
export const publicApi = {
  event: (key: string) => request<PublicEvent>('GET', `/p/${enc(key)}`),
  unlock: (key: string, passphrase: string) => request<{ pages: HiddenPageView[] }>('POST', `/p/${enc(key)}/unlock`, { passphrase }),
};
