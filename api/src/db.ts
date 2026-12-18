// DynamoDB (1 つのテーブル)。
// - イベント: PK = EVENT, SK = <id>
// - 見るリンクの鍵 → イベント: PK = KEY, SK = <key>
// - 編集用リンクの鍵 → イベント: PK = EDIT, SK = <editKey>
// - 合言葉・パスコードの間違いの回数: PK = FAIL, SK = <鍵>#<送り元のハッシュ> (ttl で自動的に消える)
import { createHash } from 'node:crypto';
import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { FAIL_WINDOW_SEC, hashSecret, newId, newKey } from './logic.js';
import type { EventInput, EventItem, HiddenPageInput, HiddenPageItem } from './types.js';

const TABLE = process.env.TABLE_NAME ?? 'eventor';
const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });

/** 保存している隠しページ (合言葉はハッシュだけ) */
export interface StoredPage extends Omit<HiddenPageInput, 'passphrase'> {
  passHash?: string;
}

/** 保存している形 */
export interface Stored extends Omit<EventItem, 'hasEditPasscode' | 'hiddenPages'> {
  hiddenPages: StoredPage[];
  editPassHash?: string;
}

/** 画面に返す形 (ハッシュは返さない) */
export function toItem(s: Stored): EventItem {
  const { editPassHash, hiddenPages, ...rest } = s;
  return {
    ...rest,
    hasEditPasscode: !!editPassHash,
    hiddenPages: hiddenPages.map(({ passHash, ...p }): HiddenPageItem => ({ ...p, hasPassphrase: !!passHash })),
  };
}

const strip = (item: Record<string, unknown>) => {
  const { PK: _pk, SK: _sk, createdBy: _c, ...rest } = item;
  return rest as unknown as Stored;
};

export async function listEvents(): Promise<Stored[]> {
  const out: Stored[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const res = await doc.send(
      new QueryCommand({ TableName: TABLE, KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': 'EVENT' }, ExclusiveStartKey: start }),
    );
    out.push(...(res.Items ?? []).map(strip));
    start = res.LastEvaluatedKey;
  } while (start);
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function getEvent(id: string): Promise<Stored | undefined> {
  const res = await doc.send(new GetCommand({ TableName: TABLE, Key: { PK: 'EVENT', SK: id } }));
  return res.Item ? strip(res.Item) : undefined;
}

/** リンクの鍵からイベントを引く。作り直す前の古い鍵は使えない */
export async function eventByLink(kind: 'KEY' | 'EDIT', key: string): Promise<Stored | undefined> {
  const link = await doc.send(new GetCommand({ TableName: TABLE, Key: { PK: kind, SK: key } }));
  const id = link.Item?.eventId as string | undefined;
  if (!id) return undefined;
  const s = await getEvent(id);
  if (!s) return undefined;
  return (kind === 'KEY' ? s.key : s.editKey) === key ? s : undefined;
}

/** 新しい隠しページの一覧に、合言葉のハッシュを付ける (合言葉を送らなかったページは、今の合言葉のまま) */
function withPassHashes(pages: HiddenPageInput[], current: StoredPage[]): StoredPage[] {
  return pages.map(({ passphrase, ...p }) => {
    const passHash = passphrase !== undefined ? hashSecret(passphrase) : current.find((c) => c.id === p.id)?.passHash;
    return { ...p, ...(passHash ? { passHash } : {}) };
  });
}

const put = (s: Stored) => ({ TableName: TABLE, Item: { PK: 'EVENT', SK: s.id, ...s } });

export async function createEvent(input: EventInput, by: string): Promise<Stored> {
  const now = new Date().toISOString();
  const s: Stored = {
    ...input,
    id: newId(),
    key: newKey(),
    editKey: newKey(),
    hiddenPages: withPassHashes(input.hiddenPages, []),
    createdAt: now,
    updatedAt: now,
  };
  await doc.send(
    new TransactWriteCommand({
      TransactItems: [
        { Put: { ...put(s), Item: { ...put(s).Item, createdBy: by }, ConditionExpression: 'attribute_not_exists(PK)' } },
        { Put: { TableName: TABLE, Item: { PK: 'KEY', SK: s.key, eventId: s.id }, ConditionExpression: 'attribute_not_exists(PK)' } },
        { Put: { TableName: TABLE, Item: { PK: 'EDIT', SK: s.editKey, eventId: s.id }, ConditionExpression: 'attribute_not_exists(PK)' } },
      ],
    }),
  );
  return s;
}

/**
 * 内容を直す。リンクの鍵と編集パスコードは変えない。
 * updatedAt が読んだときと同じときだけ書く (2 人が同時に直したとき、後から保存した人の変更で前の人の変更を消さないように)
 */
export async function updateEvent(cur: Stored, input: EventInput, expectedUpdatedAt?: string): Promise<Stored> {
  const next: Stored = { ...cur, ...input, hiddenPages: withPassHashes(input.hiddenPages, cur.hiddenPages), updatedAt: new Date().toISOString() };
  try {
    await doc.send(
      new PutCommand({
        ...put(next),
        ConditionExpression: 'attribute_exists(PK) AND updatedAt = :u',
        ExpressionAttributeValues: { ':u': expectedUpdatedAt ?? cur.updatedAt },
      }),
    );
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) throw new ConflictError();
    throw e;
  }
  return next;
}

export class ConflictError extends Error {
  constructor() {
    super('ほかの人が先に保存しました。画面を開き直してから、もう一度直してください');
  }
}

export async function setEditPasscode(cur: Stored, passcode: string | null): Promise<Stored> {
  const next: Stored = { ...cur, updatedAt: new Date().toISOString() };
  if (passcode) next.editPassHash = hashSecret(passcode);
  else delete next.editPassHash;
  await doc.send(new PutCommand({ ...put(next), ConditionExpression: 'attribute_exists(PK)' }));
  return next;
}

/** リンクを作り直す (古いリンクは開けなくなる) */
export async function renewLink(cur: Stored, kind: 'KEY' | 'EDIT'): Promise<Stored> {
  const key = newKey();
  const old = kind === 'KEY' ? cur.key : cur.editKey;
  const next: Stored = { ...cur, ...(kind === 'KEY' ? { key } : { editKey: key }), updatedAt: new Date().toISOString() };
  await doc.send(
    new TransactWriteCommand({
      TransactItems: [
        { Put: { ...put(next), ConditionExpression: 'attribute_exists(PK)' } },
        { Put: { TableName: TABLE, Item: { PK: kind, SK: key, eventId: cur.id }, ConditionExpression: 'attribute_not_exists(PK)' } },
        { Delete: { TableName: TABLE, Key: { PK: kind, SK: old } } },
      ],
    }),
  );
  return next;
}

export async function deleteEvent(cur: Stored): Promise<void> {
  await doc.send(
    new TransactWriteCommand({
      TransactItems: [
        { Delete: { TableName: TABLE, Key: { PK: 'EVENT', SK: cur.id } } },
        { Delete: { TableName: TABLE, Key: { PK: 'KEY', SK: cur.key } } },
        { Delete: { TableName: TABLE, Key: { PK: 'EDIT', SK: cur.editKey } } },
      ],
    }),
  );
}

// ---------- 合言葉・パスコードの間違いの回数 ----------

/** 送り元 (IP アドレス) はそのまま残さず、ハッシュにする */
const failSk = (scope: string, source: string) => `${scope}#${createHash('sha256').update(source).digest('base64url').slice(0, 16)}`;

export async function failCount(scope: string, source: string, now = Date.now()): Promise<number> {
  const res = await doc.send(new GetCommand({ TableName: TABLE, Key: { PK: 'FAIL', SK: failSk(scope, source) } }));
  const item = res.Item;
  if (!item || (item.ttl as number) * 1000 < now) return 0;
  return (item.count as number) ?? 0;
}

export async function recordFail(scope: string, source: string, now = Date.now()): Promise<void> {
  const nowSec = Math.floor(now / 1000);
  const Key = { PK: 'FAIL', SK: failSk(scope, source) };
  const cur = await doc.send(new GetCommand({ TableName: TABLE, Key }));
  const alive = cur.Item && (cur.Item.ttl as number) >= nowSec;
  // 期限が過ぎていたら (TTL で消えるのは遅れることがある) 1 回目から数え直す
  await doc.send(
    new PutCommand({
      TableName: TABLE,
      Item: { ...Key, count: alive ? (cur.Item!.count as number) + 1 : 1, ttl: alive ? (cur.Item!.ttl as number) : nowSec + FAIL_WINDOW_SEC },
    }),
  );
}

export const clearFails = (scope: string, source: string) =>
  doc.send(new DeleteCommand({ TableName: TABLE, Key: { PK: 'FAIL', SK: failSk(scope, source) } }));

export { newId };
