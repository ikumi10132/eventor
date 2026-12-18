// API と画面で共有する型

export interface Team {
  name: string;
  members: string[];
}

/** イベントのページに並べる項目 */
export type Block =
  /** 見出しと文章 (ゲームのルールなど) */
  | { type: 'section'; id: string; title: string; body: string }
  /** チーム分け */
  | { type: 'teams'; id: string; title: string; teams: Team[] };

/** 管理画面から送る内容 */
export interface EventInput {
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** 集合時刻 HH:MM (なければ空) */
  meetTime: string;
  /** 集合場所 */
  meetPlace: string;
  /** 場所の地図 (Google マップなど) の URL。https だけ */
  mapUrl: string;
  blocks: Block[];
  /** サプライズの見出し (例: ○○さんには内緒) */
  secretTitle: string;
  /** 合言葉が合ったときだけ見せる項目 */
  secretBlocks: Block[];
  /** 合言葉。undefined: 変えない / 空: なくす (サプライズは誰にも見えなくなる) */
  passphrase?: string;
}

/** 管理画面で見るイベント (合言葉そのものは返さない) */
export interface EventItem extends Omit<EventInput, 'passphrase'> {
  id: string;
  /** 公開ページの URL の一部 (/e/<key>)。推測できない乱数 */
  key: string;
  hasPassphrase: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 公開ページ (ログイン不要) に返す内容。サプライズがあるかどうかも含めない */
export interface PublicEvent {
  title: string;
  date: string;
  meetTime: string;
  meetPlace: string;
  mapUrl: string;
  blocks: Block[];
}

/** 合言葉が合ったときに返す内容 */
export interface SecretContent {
  secretTitle: string;
  secretBlocks: Block[];
}
