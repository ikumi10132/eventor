// DynamoDB (1 つのテーブル)。
// - イベント: PK = EVENT, SK = <id>
// - 公開ページの鍵 → イベント: PK = KEY, SK = <key>
// - 合言葉の間違いの回数: PK = FAIL, SK = <key>#<送り元のハッシュ> (ttl で自動的に消える)
import { createHash } from 'node:crypto';
import { ConditionalCheckFailedException, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DeleteCommand, DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { FAIL_WINDOW_SEC, hashPassphrase, newId, newKey } from './logic.js';
import type { EventInput, EventItem } from './types.js';

const TABLE = process.env.TABLE_NAME ?? 'eventor';
const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });

/** 保存している形 (合言葉はハッシュだけ) */
interface Stored extends Omit<EventItem, 'hasPassphrase'> {
  passHash?: string;
}

const toItem = (s: Stored): EventItem => {
  const { passHash, ...rest } = s;
  return { ...rest, hasPassphrase: !!passHash };
};

const strip = (item: Record<string, unknown>) => {
  const { PK: _pk, SK: _sk, ...rest } = item;
  return rest as unknown as Stored;
};

export async function listEvents(): Promise<EventItem[]> {
  const out: Stored[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const res = await doc.send(
      new QueryCommand({ TableName: TABLE, KeyConditionExpression: 'PK = :pk', ExpressionAttributeValues: { ':pk': 'EVENT' }, ExclusiveStartKey: start }),
    );
    out.push(...(res.Items ?? []).map(strip));
    start = res.LastEvaluatedKey;
  } while (start);
  return out.map(toItem).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

async function getStored(id: string): Promise<Stored | undefined> {
  const res = await doc.send(new GetCommand({ TableName: TABLE, Key: { PK: 'EVENT', SK: id } }));
  return res.Item ? strip(res.Item) : undefined;
}

export const getEvent = async (id: string) => {
  const s = await getStored(id);
  return s && toItem(s);
};

/** 公開ページの鍵からイベントを引く (合言葉のハッシュも含む。API の外には出さない) */
export async function eventByKey(key: string): Promise<Stored | undefined> {
  const link = await doc.send(new GetCommand({ TableName: TABLE, Key: { PK: 'KEY', SK: key } }));
  const id = link.Item?.eventId as string | undefined;
  if (!id) return undefined;
  const s = await getStored(id);
  return s?.key === key ? s : undefined; // 作り直す前の古い鍵は使えない
}

export async function createEvent(input: EventInput, by: string): Promise<EventItem> {
  const now = new Date().toISOString();
  const { passphrase, ...rest } = input;
  const s: Stored = { ...rest, id: newId(), key: newKey(), createdAt: now, updatedAt: now, ...(passphrase ? { passHash: hashPassphrase(passphrase) } : {}) };
  await doc.send(
    new TransactWriteCommand({
      TransactItems: [
        { Put: { TableName: TABLE, Item: { PK: 'EVENT', SK: s.id, ...s, createdBy: by }, ConditionExpression: 'attribute_not_exists(PK)' } },
        { Put: { TableName: TABLE, Item: { PK: 'KEY', SK: s.key, eventId: s.id }, ConditionExpression: 'attribute_not_exists(PK)' } },
      ],
    }),
  );
  return toItem(s);
}

export async function updateEvent(id: string, input: EventInput): Promise<EventItem | undefined> {
  const cur = await getStored(id);
  if (!cur) return undefined;
  const { passphrase, ...rest } = input;
  let passHash = cur.passHash;
  if (passphrase !== undefined) passHash = passphrase ? hashPassphrase(passphrase) : undefined;
  const next: Stored = { ...cur, ...rest, updatedAt: new Date().toISOString(), passHash };
  if (!passHash) delete next.passHash;
  await doc.send(
    new UpdateCommand({
      TableName: TABLE,
      Key: { PK: 'EVENT', SK: id },
      UpdateExpression:
        'SET title = :title, #date = :date, meetTime = :meetTime, meetPlace = :meetPlace, mapUrl = :mapUrl, blocks = :blocks, ' +
        'secretTitle = :secretTitle, secretBlocks = :secretBlocks, updatedAt = :updatedAt' +
        (passHash ? ', passHash = :passHash' : ' REMOVE passHash'),
      ConditionExpression: 'attribute_exists(PK)',
      ExpressionAttributeNames: { '#date': 'date' },
      ExpressionAttributeValues: {
        ':title': next.title,
        ':date': next.date,
        ':meetTime': next.meetTime,
        ':meetPlace': next.meetPlace,
        ':mapUrl': next.mapUrl,
        ':blocks': next.blocks,
        ':secretTitle': next.secretTitle,
        ':secretBlocks': next.secretBlocks,
        ':updatedAt': next.updatedAt,
        ...(passHash ? { ':passHash': passHash } : {}),
      },
    }),
  );
  return toItem(next);
}

/** 公開ページのリンクを作り直す (古いリンクは開けなくなる) */
export async function renewKey(id: string): Promise<EventItem | undefined> {
  const cur = await getStored(id);
  if (!cur) return undefined;
  const key = newKey();
  await doc.send(
    new TransactWriteCommand({
      TransactItems: [
        { Update: { TableName: TABLE, Key: { PK: 'EVENT', SK: id }, UpdateExpression: 'SET #k = :k', ExpressionAttributeNames: { '#k': 'key' }, ExpressionAttributeValues: { ':k': key } } },
        { Put: { TableName: TABLE, Item: { PK: 'KEY', SK: key, eventId: id }, ConditionExpression: 'attribute_not_exists(PK)' } },
        { Delete: { TableName: TABLE, Key: { PK: 'KEY', SK: cur.key } } },
      ],
    }),
  );
  return toItem({ ...cur, key });
}

export async function deleteEvent(id: string): Promise<void> {
  const cur = await getStored(id);
  if (!cur) return;
  await doc.send(
    new TransactWriteCommand({
      TransactItems: [
        { Delete: { TableName: TABLE, Key: { PK: 'EVENT', SK: id } } },
        { Delete: { TableName: TABLE, Key: { PK: 'KEY', SK: cur.key } } },
      ],
    }),
  );
}

// ---------- 合言葉の間違いの回数 ----------

/** 送り元 (IP アドレス) はそのまま残さず、ハッシュにする */
const failSk = (key: string, source: string) => `${key}#${createHash('sha256').update(source).digest('base64url').slice(0, 16)}`;

export async function failCount(key: string, source: string, now = Date.now()): Promise<number> {
  const res = await doc.send(new GetCommand({ TableName: TABLE, Key: { PK: 'FAIL', SK: failSk(key, source) } }));
  const item = res.Item;
  if (!item || (item.ttl as number) * 1000 < now) return 0;
  return (item.count as number) ?? 0;
}

export async function recordFail(key: string, source: string, now = Date.now()): Promise<void> {
  const nowSec = Math.floor(now / 1000);
  const Key = { PK: 'FAIL', SK: failSk(key, source) };
  try {
    // 期限内なら数を足す
    await doc.send(
      new UpdateCommand({
        TableName: TABLE,
        Key,
        UpdateExpression: 'SET #c = if_not_exists(#c, :zero) + :one, #ttl = if_not_exists(#ttl, :ttl)',
        ConditionExpression: 'attribute_not_exists(#ttl) OR #ttl >= :now',
        ExpressionAttributeNames: { '#c': 'count', '#ttl': 'ttl' },
        ExpressionAttributeValues: { ':zero': 0, ':one': 1, ':ttl': nowSec + FAIL_WINDOW_SEC, ':now': nowSec },
      }),
    );
  } catch (e) {
    if (!(e instanceof ConditionalCheckFailedException)) throw e;
    // 期限が過ぎていた (TTL で消えるのは遅れることがある) ので、1 回目から数え直す
    await doc.send(new PutCommand({ TableName: TABLE, Item: { ...Key, count: 1, ttl: nowSec + FAIL_WINDOW_SEC } }));
  }
}

export const clearFails = (key: string, source: string) =>
  doc.send(new DeleteCommand({ TableName: TABLE, Key: { PK: 'FAIL', SK: failSk(key, source) } }));
