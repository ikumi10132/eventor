import type { EventInput, EventItem, PublicEvent, SecretContent } from '../../api/src/types';
import { getConfig } from './config';
import { getAccessToken } from './wsso-client';

export class AuthError extends Error {}
/** status: 403 (合言葉が違う) / 429 (間違えすぎ) などを見分けるため */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(`${getConfig().apiUrl}${path}`, {
    ...init,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' },
  });
  const body = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (res.status === 401 && token) throw new AuthError('ログインの有効期限が切れました');
  if (!res.ok) throw new ApiError(res.status, body.message ?? `エラーが発生しました (${res.status})`);
  return body;
}

/** 管理画面 (W-SSO のログインが必要) */
async function admin<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await getAccessToken();
  if (!token) throw new AuthError('ログインが必要です');
  return request<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }, token);
}

export const api = {
  events: () => admin<EventItem[]>('GET', '/events'),
  event: (id: string) => admin<EventItem>('GET', `/events/${encodeURIComponent(id)}`),
  createEvent: (input: EventInput) => admin<EventItem>('POST', '/events', input),
  updateEvent: (id: string, input: EventInput) => admin<EventItem>('PUT', `/events/${encodeURIComponent(id)}`, input),
  renewLink: (id: string) => admin<EventItem>('POST', `/events/${encodeURIComponent(id)}/renew-link`),
  deleteEvent: (id: string) => admin<{ ok: true }>('DELETE', `/events/${encodeURIComponent(id)}`),
};

/** イベントのページ (ログイン不要) */
export const publicApi = {
  event: (key: string) => request<PublicEvent>(`/p/${encodeURIComponent(key)}`),
  unlock: (key: string, passphrase: string) =>
    request<SecretContent>(`/p/${encodeURIComponent(key)}/unlock`, { method: 'POST', body: JSON.stringify({ passphrase }) }),
};
