import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { LambdaClient } from '@aws-sdk/client-lambda';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

// 画像の署名付き POST は手元で計算できる (通信しない)。そのための仮の認証情報
process.env.AWS_REGION = 'ap-southeast-2';
process.env.AWS_ACCESS_KEY_ID = 'AKIATEST';
process.env.AWS_SECRET_ACCESS_KEY = 'test';
process.env.IMAGE_BUCKET = 'eventor-images-test';

const { handler } = await import('../src/handler.js');
const { runJob } = await import('../src/ai-worker.js');
const { AiError } = await import('../src/ai.js');
const { sanitizeDraft } = await import('../src/logic.js');
const { checkSecret, hashSecret, InputError, safeUrl, validateEvent } = await import('../src/logic.js');
import type { AiJobView, EventDraft, EventInput, EventItem, HiddenPageView, ImageUpload, PublicEvent } from '../src/types.js';

// ---- DynamoDB をメモリ上の簡易版に差し替える ----
type Item = Record<string, unknown> & { PK: string; SK: string };
const store = new Map<string, Item>();
const k = (key: { PK: unknown; SK: unknown }) => `${key.PK}|${key.SK}`;
const condFail = () => new ConditionalCheckFailedException({ message: 'x', $metadata: {} });

function checkPut(i: { Item: Item; ConditionExpression?: string; ExpressionAttributeValues?: Record<string, unknown> }) {
  const cur = store.get(k(i.Item));
  const c = i.ConditionExpression ?? '';
  if (c.includes('attribute_not_exists(PK)') && cur) throw condFail();
  if (c.includes('attribute_exists(PK)') && !cur) throw condFail();
  if (c.includes('updatedAt = :u') && cur?.updatedAt !== i.ExpressionAttributeValues?.[':u']) throw condFail();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(DynamoDBDocumentClient.prototype as any).send = async function (cmd: { constructor: { name: string }; input: any }) {
  const i = cmd.input;
  switch (cmd.constructor.name) {
    case 'GetCommand':
      return { Item: structuredClone(store.get(k(i.Key))) };
    case 'PutCommand':
      checkPut(i);
      store.set(k(i.Item), structuredClone(i.Item));
      return {};
    case 'UpdateCommand': {
      // AI の回数 (ADD) と、ジョブの終わり (SET ... REMOVE) だけに対応
      const cur = store.get(k(i.Key));
      const n = i.ExpressionAttributeNames ?? {};
      const v = i.ExpressionAttributeValues ?? {};
      if (i.UpdateExpression.startsWith('ADD')) {
        const count = (cur?.[n['#c']] as number | undefined) ?? 0;
        if (cur && count >= v[':limit']) throw condFail();
        store.set(k(i.Key), { ...i.Key, ...cur, [n['#c']]: count + v[':one'], [n['#t']]: v[':ttl'] });
      } else {
        if (!cur) throw new Error('no item');
        const next: Item = { ...cur, [n['#s']]: v[':s'], [n['#r']]: v[':r'], [n['#m']]: v[':m'] };
        delete next[n['#i']];
        store.set(k(i.Key), next);
      }
      return {};
    }
    case 'DeleteCommand':
      store.delete(k(i.Key));
      return {};
    case 'QueryCommand':
      return { Items: [...store.values()].filter((x) => x.PK === i.ExpressionAttributeValues[':pk']).map((x) => structuredClone(x)) };
    case 'TransactWriteCommand':
      try {
        for (const t of i.TransactItems) if (t.Put) checkPut(t.Put);
      } catch {
        throw new Error('TransactionCanceled');
      }
      for (const t of i.TransactItems) {
        if (t.Put) store.set(k(t.Put.Item), structuredClone(t.Put.Item));
        if (t.Delete) store.delete(k(t.Delete.Key));
      }
      return {};
    default:
      throw new Error(`未対応: ${cmd.constructor.name}`);
  }
};

// ---- ワーカー Lambda の起動は記録だけする ----
const invoked: string[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(LambdaClient.prototype as any).send = async (cmd: { input: { Payload: Uint8Array } }) => {
  invoked.push((JSON.parse(Buffer.from(cmd.input.Payload).toString()) as { jobId: string }).jobId);
  return {};
};

async function call<T>(routeKey: string, opts: { body?: unknown; id?: string; key?: string; groups?: string | null; ip?: string; sub?: string } = {}) {
  const res = (await handler({
    routeKey,
    headers: {},
    isBase64Encoded: false,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    pathParameters: { ...(opts.id && { id: opts.id }), ...(opts.key && { key: opts.key }) },
    requestContext: {
      http: { sourceIp: opts.ip ?? '203.0.113.1' },
      ...(opts.groups === null ? {} : { authorizer: { jwt: { claims: { sub: opts.sub ?? 'admin-1', 'cognito:groups': opts.groups ?? '[app-eventor]' } } } }),
    },
  } as unknown as APIGatewayProxyEventV2)) as APIGatewayProxyStructuredResultV2;
  return { status: res.statusCode!, body: JSON.parse(res.body as string) as T, headers: res.headers };
}

const sample: EventInput = {
  title: 'テストの会',
  date: '2026-12-30',
  meetTime: '16:30',
  meetPlace: '駅',
  mapUrl: 'https://maps.example.com/abc',
  theme: { color: 'blue', background: 'dots' },
  entranceTaps: 5,
  blocks: [
    { type: 'heading', id: 'h1', text: 'ようこそ', size: 'l' },
    { type: 'section', id: 's1', title: 'ゲーム1', body: 'ルール\n1 行目' },
    { type: 'teams', id: 't1', title: 'チーム分け', teams: [{ name: 'A', members: ['あ', ' い ', ''] }] },
    { type: 'timeline', id: 'tl', title: '予定', items: [{ time: '16:30', text: '集合' }, { time: '', text: '' }] },
    { type: 'checklist', id: 'c1', title: '持ち物', items: ['財布', ''] },
    { type: 'button', id: 'b1', label: 'アルバム', url: 'https://example.com/album' },
    { type: 'divider', id: 'd1' },
  ],
  hiddenPages: [
    { id: 'hp1', name: '主役以外', title: '内緒', blocks: [{ type: 'section', id: 'x1', title: 'サプライズ', body: 'ケーキ' }], passphrase: 'おめでとう' },
    { id: 'hp2', name: '幹事', title: '幹事メモ', blocks: [{ type: 'section', id: 'x2', title: '会計', body: '集金' }], passphrase: 'kanji-only' },
  ],
};
const create = async () => (await call<EventItem>('POST /api/events', { body: { event: sample } })).body;

beforeEach(() => {
  store.clear();
  invoked.length = 0;
});

test('入力チェック: 部品・テーマ・隠しページ。https 以外のリンクや、ほかの画像は使えない', () => {
  const e = validateEvent(sample, 'ev1');
  assert.deepEqual((e.blocks[2] as { teams: unknown }).teams, [{ name: 'A', members: ['あ', 'い'] }]);
  assert.deepEqual((e.blocks[3] as { items: unknown }).items, [{ time: '16:30', text: '集合' }]);
  assert.deepEqual((e.blocks[4] as { items: unknown }).items, ['財布']);
  assert.deepEqual(validateEvent({ ...sample, theme: { color: 'rainbow', background: 'x' } }).theme, { color: 'pink', background: 'soft' });
  assert.equal(validateEvent({ ...sample, entranceTaps: 99 }).entranceTaps, 5);
  assert.throws(() => validateEvent({ ...sample, title: ' ' }), InputError);
  assert.throws(() => validateEvent({ ...sample, date: '2026-13-01' }), InputError);
  assert.throws(() => validateEvent({ ...sample, blocks: [{ type: 'button', id: 'b', label: 'x', url: 'javascript:alert(1)' }] }), InputError);
  assert.throws(() => validateEvent({ ...sample, blocks: [{ type: 'script', id: 'b' }] }), InputError);
  const img = (src: string) => ({ ...sample, blocks: [{ type: 'image', id: 'i', src, alt: '', caption: '' }] });
  assert.equal(validateEvent(img('/img/ev1/AAAAAAAAAAAAAAAA.jpg'), 'ev1').blocks.length, 1);
  assert.throws(() => validateEvent(img('/img/other/AAAAAAAAAAAAAAAA.jpg'), 'ev1'), InputError); // ほかのイベントの画像
  assert.throws(() => validateEvent(img('https://tracker.example.com/a.jpg'), 'ev1'), InputError); // よそのサイトの画像
  assert.throws(() => validateEvent(img('/img/ev1/AAAAAAAAAAAAAAAA.jpg')), InputError); // 新しく作るときは画像なし
  assert.throws(() => validateEvent({ ...sample, hiddenPages: [{ ...sample.hiddenPages[0]!, passphrase: 'abc' }] }), InputError); // 短すぎる
  assert.throws(() => safeUrl('http://example.com'), InputError);
});

test('合言葉: ハッシュだけを保存し、全角・半角や大文字・小文字の違いは同じとみなす', () => {
  const h = hashSecret('Mei2026');
  assert.ok(!h.includes('Mei2026'));
  assert.equal(checkSecret('ｍｅｉ２０２６ ', h), true);
  assert.equal(checkSecret('mei2025', h), false);
  assert.equal(checkSecret(undefined, h), false);
});

test('管理画面は admin か app-eventor の人だけ。ハッシュは返さない', async () => {
  assert.equal((await call('GET /api/events', { groups: '[app-kakeibo]' })).status, 403);
  assert.equal((await call('GET /api/events', { groups: null })).status, 401);
  const ev = await create();
  assert.equal(ev.hiddenPages.length, 2);
  assert.equal(ev.hiddenPages[0]!.hasPassphrase, true);
  assert.equal(ev.hasEditPasscode, false);
  const list = await call<EventItem[]>('GET /api/events');
  assert.ok(!JSON.stringify(list.body).includes('scrypt'));
  assert.ok(!JSON.stringify(list.body).includes('おめでとう'));
});

test('見るページ: ログインなしで見られ、隠しページは中身もあるかどうかも返さない', async () => {
  const ev = await create();
  const page = await call<PublicEvent>('GET /api/p/{key}', { key: ev.key, groups: null });
  assert.equal(page.status, 200);
  assert.equal(page.headers?.['X-Robots-Tag'], 'noindex');
  assert.equal(page.body.theme.color, 'blue');
  const raw = JSON.stringify(page.body);
  for (const word of ['サプライズ', 'ケーキ', '内緒', '主役', '幹事', 'hidden', 'pass', 'edit', ev.id, ev.editKey]) assert.ok(!raw.includes(word), word);
  assert.equal((await call('GET /api/p/{key}', { key: ev.editKey, groups: null })).status, 404); // 編集用の鍵では見られない
  assert.equal((await call('GET /api/p/{key}', { key: '../events', groups: null })).status, 404);
});

test('隠しページ: 合った合言葉のページだけを返し、間違いは 5 回で止める (送り元ごと)', async () => {
  const ev = await create();
  const unlock = (passphrase: string, ip?: string) => call<{ pages: HiddenPageView[] }>('POST /api/p/{key}/unlock', { key: ev.key, groups: null, body: { passphrase }, ip });
  const a = await unlock(' おめでとう ');
  assert.deepEqual(a.body.pages.map((p) => p.title), ['内緒']);
  assert.ok(!JSON.stringify(a.body).includes('主役')); // 管理用の名前は返さない
  assert.deepEqual((await unlock('KANJI-ONLY')).body.pages.map((p) => p.title), ['幹事メモ']);
  for (let n = 0; n < 5; n++) assert.equal((await unlock('ちがう')).status, 403);
  assert.equal((await unlock('おめでとう')).status, 429);
  assert.equal((await unlock('おめでとう', '198.51.100.7')).status, 200);
});

test('編集用リンク: パスコードを決めるまで使えず、パスコードが合えば直せる。間違いは 5 回で止める', async () => {
  const ev = await create();
  const open = (passcode: string, ip?: string) => call<EventItem>('POST /api/edit/{key}/open', { key: ev.editKey, groups: null, body: { passcode }, ip });
  assert.equal((await open('anything')).status, 404); // まだパスコードがない
  assert.equal((await call('PUT /api/events/{id}/edit-passcode', { id: ev.id, body: { passcode: 'ab' } })).status, 400); // 短すぎる
  assert.equal((await call<EventItem>('PUT /api/events/{id}/edit-passcode', { id: ev.id, body: { passcode: 'kanji2026' } })).body.hasEditPasscode, true);
  assert.equal((await call('POST /api/edit/{key}/open', { key: ev.key, groups: null, body: { passcode: 'kanji2026' } })).status, 404); // 見る鍵では直せない

  const opened = await open('KANJI2026');
  assert.equal(opened.status, 200);
  assert.ok(!JSON.stringify(opened.body).includes('scrypt'));
  const saved = await call<EventItem>('PUT /api/edit/{key}', { key: ev.editKey, groups: null, body: { passcode: 'kanji2026', event: { ...sample, title: '直した会' }, updatedAt: opened.body.updatedAt } });
  assert.equal(saved.body.title, '直した会');
  assert.equal(saved.body.hasEditPasscode, true); // 編集用リンクからはパスコードを変えられない
  const up = await call<ImageUpload>('POST /api/edit/{key}/images', { key: ev.editKey, groups: null, body: { passcode: 'kanji2026' } });
  assert.match(up.body.src, new RegExp(`^/img/${ev.id}/[A-Za-z0-9_-]{16}\\.jpg$`));
  assert.equal(up.body.fields['Content-Type'], 'image/jpeg');

  assert.equal((await call('PUT /api/edit/{key}', { key: ev.editKey, groups: null, body: { passcode: 'ちがう', event: sample } })).status, 403);
  for (let n = 0; n < 4; n++) await open('ちがう');
  assert.equal((await open('kanji2026')).status, 429);

  // パスコードを消すと、編集用リンクは使えない
  await call('PUT /api/events/{id}/edit-passcode', { id: ev.id, body: { passcode: null } });
  assert.equal((await open('kanji2026', '198.51.100.9')).status, 404);
});

test('合言葉は送らなければそのまま。同時に直したときは後から保存した人が上書きしない', async () => {
  const ev = await create();
  const keepPass = { ...sample, hiddenPages: sample.hiddenPages.map(({ passphrase: _p, ...p }) => p) };
  const first = await call<EventItem>('PUT /api/events/{id}', { id: ev.id, body: { event: { ...keepPass, title: '1 人目' }, updatedAt: ev.updatedAt } });
  assert.equal(first.status, 200);
  assert.equal(first.body.hiddenPages[0]!.hasPassphrase, true);
  assert.equal((await call('POST /api/p/{key}/unlock', { key: ev.key, groups: null, body: { passphrase: 'おめでとう' } })).status, 200);
  // 2 人目は古い updatedAt のまま保存しようとする
  const second = await call<{ message: string }>('PUT /api/events/{id}', { id: ev.id, body: { event: { ...keepPass, title: '2 人目' }, updatedAt: ev.updatedAt } });
  assert.equal(second.status, 409);
  assert.equal((await call<EventItem>('GET /api/events/{id}', { id: ev.id })).body.title, '1 人目');
});

test('リンクを作り直すと古いリンクは開けない。削除するとどちらのリンクも開けない', async () => {
  const ev = await create();
  await call('PUT /api/events/{id}/edit-passcode', { id: ev.id, body: { passcode: 'kanji2026' } });
  const view = await call<EventItem>('POST /api/events/{id}/renew-link', { id: ev.id, body: { kind: 'view' } });
  assert.notEqual(view.body.key, ev.key);
  assert.equal(view.body.editKey, ev.editKey);
  assert.equal((await call('GET /api/p/{key}', { key: ev.key, groups: null })).status, 404);
  const edit = await call<EventItem>('POST /api/events/{id}/renew-link', { id: ev.id, body: { kind: 'edit' } });
  assert.notEqual(edit.body.editKey, ev.editKey);
  assert.equal((await call('POST /api/edit/{key}/open', { key: ev.editKey, groups: null, body: { passcode: 'kanji2026' } })).status, 404);
  assert.equal((await call('POST /api/edit/{key}/open', { key: edit.body.editKey, groups: null, body: { passcode: 'kanji2026' } })).status, 200);

  assert.equal((await call('DELETE /api/events/{id}', { id: ev.id })).status, 200);
  assert.equal((await call('GET /api/p/{key}', { key: view.body.key, groups: null })).status, 404);
  assert.equal((await call('POST /api/edit/{key}/open', { key: edit.body.editKey, groups: null, body: { passcode: 'kanji2026' } })).status, 404);
});

test('AI の下書き: 保存と同じ決まりで整え、画像・ボタンは入れない。崩れた日付・時刻は空にする', () => {
  const d = sanitizeDraft({
    title: '  忘れ物の会 ',
    date: '2026-13-01',
    meetTime: '9:05',
    meetPlace: '駅',
    theme: { color: 'nope', background: 'dots' },
    blocks: [
      { type: 'heading', id: 'evil id!', text: 'ようこそ', size: 'l' },
      { type: 'timeline', title: '予定', items: [{ time: '7:30', text: '集合' }, { time: '25:00', text: 'おわり' }] },
      { type: 'button', label: 'x', url: 'javascript:alert(1)' },
      { type: 'image', src: '/img/x/aaaaaaaaaaaaaaaa.jpg', alt: '', caption: '' },
    ],
    hiddenPages: [{ name: '内緒', title: 'サプライズ', blocks: [{ type: 'section', title: 'ケーキ', body: '買う' }], passphrase: 'x' }],
  });
  assert.equal(d.title, '忘れ物の会');
  assert.equal(d.date, '');
  assert.equal(d.meetTime, '09:05');
  assert.deepEqual(d.theme, { color: 'pink', background: 'dots' });
  assert.deepEqual(d.blocks.map((b) => b.type), ['heading', 'timeline']);
  assert.notEqual(d.blocks[0]!.id, 'evil id!');
  const tl = d.blocks[1] as Extract<EventDraft['blocks'][number], { type: 'timeline' }>;
  assert.deepEqual(tl.items, [{ time: '07:30', text: '集合' }, { time: '', text: 'おわり' }]);
  assert.equal(d.hiddenPages.length, 1);
  assert.equal('passphrase' in d.hiddenPages[0]!, false);
});

test('AI の下書き: W-SSO の人だけ。依頼は非同期で、結果は本人だけが見られる。1 日 20 回まで', async () => {
  // 編集用リンクやログインなしでは使えない
  assert.equal((await call('POST /api/ai/draft', { groups: null, body: { prompt: 'x' } })).status, 401);
  assert.equal((await call('POST /api/ai/draft', { groups: '[other]', body: { prompt: 'x' } })).status, 403);
  assert.equal((await call('POST /api/ai/draft', { body: { prompt: '  ' } })).status, 400);
  assert.equal((await call('POST /api/ai/draft', { body: { prompt: 'あ'.repeat(2001) } })).status, 400);

  const started = await call<AiJobView>('POST /api/ai/draft', { body: { prompt: '12/30 に忘年会。16:30 駅に集合' } });
  assert.equal(started.status, 202);
  assert.equal(started.body.status, 'pending');
  assert.deepEqual(invoked, [started.body.id]);
  // ほかの人には見えない
  assert.equal((await call('GET /api/ai/jobs/{id}', { id: started.body.id, sub: 'someone-else' })).status, 404);

  let asked = '';
  await runJob(started.body.id, async (input) => {
    asked = input.prompt;
    assert.ok(input.schema);
    return {
      text: JSON.stringify({ title: '忘年会', date: '2026-12-30', meetTime: '16:30', meetPlace: '駅', theme: { color: 'red', background: 'confetti' }, blocks: [{ type: 'divider' }], hiddenPages: [] }),
      model: 'test',
      inputTokens: 1,
      outputTokens: 1,
    };
  });
  assert.match(asked, /16:30 駅に集合/);
  const done = await call<AiJobView<EventDraft>>('GET /api/ai/jobs/{id}', { id: started.body.id });
  assert.equal(done.body.status, 'done');
  assert.equal(done.body.result?.title, '忘年会');
  assert.equal(done.body.result?.blocks[0]?.type, 'divider');
  // 終わったら入力は残さない
  assert.equal(store.get(`AIJOB|${started.body.id}`)?.input, undefined);

  // AI のエラーは画面に出せる文だけ返す
  const failed = await call<AiJobView>('POST /api/ai/draft', { body: { prompt: 'x' } });
  await runJob(failed.body.id, async () => {
    throw new AiError('AI がこの内容には答えられませんでした');
  });
  assert.deepEqual((await call<AiJobView>('GET /api/ai/jobs/{id}', { id: failed.body.id })).body.message, 'AI がこの内容には答えられませんでした');
  const crashed = await call<AiJobView>('POST /api/ai/draft', { body: { prompt: 'x' } });
  await runJob(crashed.body.id, async () => {
    throw new Error('secret internal detail');
  });
  assert.doesNotMatch((await call<AiJobView>('GET /api/ai/jobs/{id}', { id: crashed.body.id })).body.message ?? '', /secret/);

  for (let i = 3; i < 20; i++) assert.equal((await call('POST /api/ai/draft', { body: { prompt: 'x' } })).status, 202);
  const over = await call<{ message: string }>('POST /api/ai/draft', { body: { prompt: 'x' } });
  assert.equal(over.status, 429);
  assert.match(over.body.message, /1 日 20 回/);
  // 別の人は別に数える
  assert.equal((await call('POST /api/ai/draft', { sub: 'admin-2', body: { prompt: 'x' } })).status, 202);
});
