import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { handler } from '../src/handler.js';
import { checkPassphrase, hashPassphrase, InputError, safeUrl, validateEvent } from '../src/logic.js';
import type { EventItem, PublicEvent, SecretContent } from '../src/types.js';

// ---- DynamoDB をメモリ上の簡易版に差し替える ----
type Item = Record<string, unknown> & { PK: string; SK: string };
const store = new Map<string, Item>();
const k = (key: { PK: unknown; SK: unknown }) => `${key.PK}|${key.SK}`;
const fail = () => new ConditionalCheckFailedException({ message: 'x', $metadata: {} });

function applyUpdate(i: { Key: Item; UpdateExpression: string; ConditionExpression?: string; ExpressionAttributeNames?: Record<string, string>; ExpressionAttributeValues?: Record<string, unknown> }) {
  const cur = store.get(k(i.Key));
  const names = i.ExpressionAttributeNames ?? {};
  const vals = i.ExpressionAttributeValues ?? {};
  const name = (n: string) => names[n] ?? n;
  if (i.ConditionExpression === 'attribute_exists(PK)' && !cur) throw fail();
  if (i.ConditionExpression?.includes('#ttl >= :now') && cur && (cur.ttl as number) < (vals[':now'] as number)) throw fail();
  const item: Item = cur ? { ...cur } : { ...i.Key };
  const [setPart, removePart] = i.UpdateExpression.replace(/^SET /, '').split(' REMOVE ');
  for (const assign of setPart!.split(/,\s*(?![^()]*\))/)) {
    const [lhs, rhs] = assign.split(' = ').map((x) => x.trim()) as [string, string];
    const m = rhs.match(/^if_not_exists\((\S+), (\S+)\)(?: \+ (\S+))?$/);
    if (m) {
      const base = item[name(m[1]!)] ?? vals[m[2]!];
      item[name(lhs)] = m[3] ? (base as number) + (vals[m[3]] as number) : base;
    } else item[name(lhs)] = vals[rhs];
  }
  for (const r of removePart?.split(',') ?? []) delete item[name(r.trim())];
  store.set(k(i.Key), item);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(DynamoDBDocumentClient.prototype as any).send = async function (cmd: { constructor: { name: string }; input: any }) {
  const i = cmd.input;
  switch (cmd.constructor.name) {
    case 'GetCommand':
      return { Item: structuredClone(store.get(k(i.Key))) };
    case 'PutCommand':
      store.set(k(i.Item), structuredClone(i.Item));
      return {};
    case 'DeleteCommand':
      store.delete(k(i.Key));
      return {};
    case 'QueryCommand':
      return { Items: [...store.values()].filter((x) => x.PK === i.ExpressionAttributeValues[':pk']).map((x) => structuredClone(x)) };
    case 'UpdateCommand':
      applyUpdate(i);
      return {};
    case 'TransactWriteCommand':
      for (const t of i.TransactItems) if (t.Put?.ConditionExpression && store.has(k(t.Put.Item))) throw new Error('TransactionCanceled');
      for (const t of i.TransactItems) {
        if (t.Put) store.set(k(t.Put.Item), structuredClone(t.Put.Item));
        if (t.Delete) store.delete(k(t.Delete.Key));
        if (t.Update) applyUpdate(t.Update);
      }
      return {};
    default:
      throw new Error(`未対応: ${cmd.constructor.name}`);
  }
};

async function call<T>(routeKey: string, opts: { body?: unknown; id?: string; key?: string; groups?: string | null; ip?: string } = {}) {
  const res = (await handler({
    routeKey,
    headers: {},
    isBase64Encoded: false,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    pathParameters: { ...(opts.id && { id: opts.id }), ...(opts.key && { key: opts.key }) },
    requestContext: {
      http: { sourceIp: opts.ip ?? '203.0.113.1' },
      ...(opts.groups === null ? {} : { authorizer: { jwt: { claims: { sub: 'admin-1', 'cognito:groups': opts.groups ?? '[app-eventor]' } } } }),
    },
  } as unknown as APIGatewayProxyEventV2)) as APIGatewayProxyStructuredResultV2;
  return { status: res.statusCode!, body: JSON.parse(res.body as string) as T, headers: res.headers };
}

const sample = {
  title: 'テストの会',
  date: '2026-12-30',
  meetTime: '16:30',
  meetPlace: '駅',
  mapUrl: 'https://maps.example.com/abc',
  blocks: [
    { type: 'section', title: 'ゲーム1', body: 'ルール\n1 行目' },
    { type: 'teams', title: 'チーム分け', teams: [{ name: 'A', members: ['あ', ' い ', ''] }] },
  ],
  secretTitle: '内緒',
  secretBlocks: [{ type: 'section', title: 'サプライズ', body: 'ケーキ' }],
  passphrase: 'おめでとう',
};

beforeEach(() => store.clear());

test('入力チェック: 名前・日付・時刻、https 以外のリンクは受け付けない', () => {
  const e = validateEvent(sample);
  assert.deepEqual((e.blocks[1] as { teams: unknown }).teams, [{ name: 'A', members: ['あ', 'い'] }]);
  assert.throws(() => validateEvent({ ...sample, title: ' ' }), InputError);
  assert.throws(() => validateEvent({ ...sample, date: '2026-13-01' }), InputError);
  assert.throws(() => validateEvent({ ...sample, meetTime: '25:00' }), InputError);
  assert.throws(() => validateEvent({ ...sample, passphrase: 'abc' }), InputError); // 短すぎる
  assert.throws(() => safeUrl('javascript:alert(1)'), InputError);
  assert.throws(() => safeUrl('http://example.com'), InputError);
  assert.equal(safeUrl(''), '');
  assert.equal(validateEvent({ ...sample, passphrase: undefined }).passphrase, undefined);
});

test('合言葉: ハッシュだけを保存し、全角・半角や大文字・小文字の違いは同じとみなす', () => {
  const h = hashPassphrase('Mei2026');
  assert.ok(!h.includes('Mei2026'));
  assert.equal(checkPassphrase('ｍｅｉ２０２６ ', h), true);
  assert.equal(checkPassphrase('mei2025', h), false);
  assert.equal(checkPassphrase('mei2026', undefined), false);
});

test('作る・直すのは admin か app-eventor の人だけ', async () => {
  assert.equal((await call('GET /api/events', { groups: '[app-kakeibo]' })).status, 403);
  assert.equal((await call('GET /api/events', { groups: null })).status, 401);
  assert.equal((await call('POST /api/events', { body: sample, groups: '[admin]' })).status, 201);
  const list = await call<EventItem[]>('GET /api/events');
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0]!.hasPassphrase, true);
  assert.ok(!JSON.stringify(list.body).includes('passHash')); // 合言葉のハッシュも返さない
});

test('公開ページ: ログインなしで見られ、サプライズは中身もあるかどうかも返さない', async () => {
  const ev = (await call<EventItem>('POST /api/events', { body: sample })).body;
  const page = await call<PublicEvent>('GET /api/p/{key}', { key: ev.key, groups: null });
  assert.equal(page.status, 200);
  assert.equal(page.body.title, 'テストの会');
  assert.equal(page.headers?.['X-Robots-Tag'], 'noindex');
  const raw = JSON.stringify(page.body);
  for (const word of ['サプライズ', 'ケーキ', '内緒', 'secret', 'pass', 'createdBy', 'updatedAt', ev.id]) assert.ok(!raw.includes(word), word);
  assert.equal((await call('GET /api/p/{key}', { key: 'AAAAAAAAAAAAAAAA', groups: null })).status, 404);
  assert.equal((await call('GET /api/p/{key}', { key: '../events', groups: null })).status, 404);
});

test('合言葉: 合えばサプライズを返し、間違いは 5 回で止める (送り元ごと)', async () => {
  const ev = (await call<EventItem>('POST /api/events', { body: sample })).body;
  const unlock = (passphrase: string, ip?: string) => call<SecretContent>('POST /api/p/{key}/unlock', { key: ev.key, groups: null, body: { passphrase }, ip });
  const ok = await unlock(' おめでとう ');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.secretTitle, '内緒');
  assert.equal(ok.body.secretBlocks[0]!.type, 'section');
  for (let n = 0; n < 5; n++) assert.equal((await unlock('ちがう')).status, 403);
  assert.equal((await unlock('おめでとう')).status, 429); // 合っていても、しばらくは試せない
  assert.equal((await unlock('おめでとう', '198.51.100.7')).status, 200); // ほかの送り元は試せる
});

test('サプライズや合言葉がないときも、間違いと同じ答えにする', async () => {
  const ev = (await call<EventItem>('POST /api/events', { body: { ...sample, secretBlocks: [], passphrase: undefined } })).body;
  const r = await call<{ message: string }>('POST /api/p/{key}/unlock', { key: ev.key, groups: null, body: { passphrase: 'おめでとう' } });
  assert.equal(r.status, 403);
  assert.equal(r.body.message, '合言葉が違います');
});

test('直す: 合言葉は送らなければそのまま、空にすると消える。リンクを作り直すと古いリンクは開けない', async () => {
  const ev = (await call<EventItem>('POST /api/events', { body: sample })).body;
  const { passphrase: _p, ...withoutPass } = sample;
  const edited = await call<EventItem>('PUT /api/events/{id}', { id: ev.id, body: { ...withoutPass, title: '直した会' } });
  assert.equal(edited.body.title, '直した会');
  assert.equal(edited.body.hasPassphrase, true);
  assert.equal((await call('POST /api/p/{key}/unlock', { key: ev.key, groups: null, body: { passphrase: 'おめでとう' } })).status, 200);
  const cleared = await call<EventItem>('PUT /api/events/{id}', { id: ev.id, body: { ...withoutPass, passphrase: '' } });
  assert.equal(cleared.body.hasPassphrase, false);
  assert.equal((await call('POST /api/p/{key}/unlock', { key: ev.key, groups: null, body: { passphrase: 'おめでとう' }, ip: '198.51.100.9' })).status, 403);

  const renewed = await call<EventItem>('POST /api/events/{id}/renew-link', { id: ev.id });
  assert.notEqual(renewed.body.key, ev.key);
  assert.equal((await call('GET /api/p/{key}', { key: ev.key, groups: null })).status, 404);
  assert.equal((await call('GET /api/p/{key}', { key: renewed.body.key, groups: null })).status, 200);

  assert.equal((await call('DELETE /api/events/{id}', { id: ev.id })).status, 200);
  assert.equal((await call('GET /api/p/{key}', { key: renewed.body.key, groups: null })).status, 404);
  assert.equal((await call('PUT /api/events/{id}', { id: ev.id, body: withoutPass })).status, 404);
});
