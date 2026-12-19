// API と画面で共有する型

export interface Team {
  name: string;
  members: string[];
}

export interface TimelineItem {
  /** HH:MM (空でもよい) */
  time: string;
  text: string;
}

/** ページに並べる部品 */
export type Block =
  /** 大きな見出し */
  | { type: 'heading'; id: string; text: string; size: 'l' | 'm' }
  /** 見出しと文章 (ゲームのルールなど) */
  | { type: 'section'; id: string; title: string; body: string }
  /** チーム分け */
  | { type: 'teams'; id: string; title: string; teams: Team[] }
  /** タイムテーブル (時刻ごとの予定) */
  | { type: 'timeline'; id: string; title: string; items: TimelineItem[] }
  /** 持ち物などのチェックリスト (チェックは見る人の端末だけに残る) */
  | { type: 'checklist'; id: string; title: string; items: string[] }
  /** リンクのボタン */
  | { type: 'button'; id: string; label: string; url: string }
  /** チケットの予約 (W-ticket の予約ページへの目立つ入口) */
  | { type: 'ticket'; id: string; title: string; note: string; label: string; url: string }
  /** 区切り線 */
  | { type: 'divider'; id: string }
  /** 画像。src はこのアプリにアップロードしたもの (/img/<イベント>/<乱数>.jpg) だけ */
  | { type: 'image'; id: string; src: string; alt: string; caption: string };

export type BlockType = Block['type'];

export const THEME_COLORS = ['pink', 'red', 'orange', 'green', 'teal', 'blue', 'purple', 'navy'] as const;
export const THEME_BACKGROUNDS = ['plain', 'soft', 'dots', 'confetti'] as const;
export interface Theme {
  color: (typeof THEME_COLORS)[number];
  background: (typeof THEME_BACKGROUNDS)[number];
}

/** 隠しページ。合言葉が合った人にだけ見せる */
export interface HiddenPageInput {
  id: string;
  /** 管理用の名前 (例: 主役以外)。ページを見る人には出さない */
  name: string;
  /** ページの見出し (例: ○○さんには内緒!) */
  title: string;
  blocks: Block[];
  /** 合言葉。undefined: 変えない / それ以外: この合言葉にする */
  passphrase?: string;
}

/** 編集画面から送る内容 */
export interface EventInput {
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** 集合時刻 HH:MM (なければ空) */
  meetTime: string;
  meetPlace: string;
  /** 場所の地図 (Google マップなど) の URL。https だけ */
  mapUrl: string;
  theme: Theme;
  blocks: Block[];
  hiddenPages: HiddenPageInput[];
  /** 隠しページの入口: イベント名を続けてタップする回数 */
  entranceTaps: number;
}

/** 編集画面で見る隠しページ (合言葉そのものは返さない) */
export interface HiddenPageItem extends Omit<HiddenPageInput, 'passphrase'> {
  hasPassphrase: boolean;
}

/** 編集画面で見るイベント */
export interface EventItem extends Omit<EventInput, 'hiddenPages'> {
  id: string;
  /** 見るためのリンク (/e/<key>) */
  key: string;
  /** 編集用リンク (/edit/<editKey>)。編集パスコードを決めるまでは使えない */
  editKey: string;
  hasEditPasscode: boolean;
  hiddenPages: HiddenPageItem[];
  createdAt: string;
  updatedAt: string;
}

/** 見るページ (ログイン不要) に返す内容。隠しページがあるかどうかも含めない */
export interface PublicEvent {
  title: string;
  date: string;
  meetTime: string;
  meetPlace: string;
  mapUrl: string;
  theme: Theme;
  blocks: Block[];
  entranceTaps: number;
}

/** 合言葉が合ったときに返す隠しページ */
export interface HiddenPageView {
  id: string;
  title: string;
  blocks: Block[];
}

/** 画像のアップロード先 (S3 の署名付き POST) */
export interface ImageUpload {
  url: string;
  fields: Record<string, string>;
  /** アップロード後にページで使う場所 */
  src: string;
}

/** AI が作った下書き (保存はしない。編集画面に入れて、見て直してから保存する) */
export interface EventDraft {
  title: string;
  /** YYYY-MM-DD (説明に日付がなければ空) */
  date: string;
  meetTime: string;
  meetPlace: string;
  theme: Theme;
  blocks: Block[];
  /** 合言葉はなし (編集画面で決める) */
  hiddenPages: { id: string; name: string; title: string; blocks: Block[] }[];
}

/** AI の依頼の状態 */
export interface AiJobView<R = unknown> {
  id: string;
  status: 'pending' | 'done' | 'error';
  result?: R;
  message?: string;
}
