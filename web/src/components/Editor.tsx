import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  THEME_BACKGROUNDS,
  THEME_COLORS,
  type Block,
  type BlockType,
  type EventInput,
  type EventItem,
  type HiddenPageInput,
  type ImageUpload,
  type PublicEvent,
  type Team,
  type TimelineItem,
} from '../../../api/src/types';
import { uploadImage } from '../image';
import { BACKGROUND_LABELS, COLOR_LABELS, COLOR_SWATCH } from '../themes';
import { EventView } from './EventView';
import { IconLock, IconPlus } from './Icons';

const newId = () => Math.random().toString(36).slice(2, 12);

const BLOCK_LABELS: Record<BlockType, string> = {
  heading: '大きな見出し',
  section: '文章',
  teams: 'チーム分け',
  timeline: 'タイムテーブル',
  checklist: 'チェックリスト',
  button: 'ボタン',
  divider: '区切り線',
  image: '画像',
};

function newBlock(type: BlockType): Block {
  const id = newId();
  switch (type) {
    case 'heading':
      return { type, id, text: '', size: 'l' };
    case 'section':
      return { type, id, title: '', body: '' };
    case 'teams':
      return { type, id, title: 'チーム分け', teams: [{ name: 'A', members: [] }, { name: 'B', members: [] }] };
    case 'timeline':
      return { type, id, title: 'タイムテーブル', items: [{ time: '', text: '' }] };
    case 'checklist':
      return { type, id, title: '持ち物', items: [] };
    case 'button':
      return { type, id, label: '', url: '' };
    case 'divider':
      return { type, id };
    case 'image':
      return { type, id, src: '', alt: '', caption: '' };
  }
}

const empty = (): EventInput => ({
  title: '',
  date: '',
  meetTime: '',
  meetPlace: '',
  mapUrl: '',
  theme: { color: 'pink', background: 'soft' },
  blocks: [],
  hiddenPages: [],
  entranceTaps: 5,
});

/** 保存した内容から、編集する形にする (合言葉は送らない = 今のまま) */
const fromItem = (e: EventItem): EventInput => ({
  title: e.title,
  date: e.date,
  meetTime: e.meetTime,
  meetPlace: e.meetPlace,
  mapUrl: e.mapUrl,
  theme: e.theme,
  blocks: e.blocks,
  hiddenPages: e.hiddenPages.map(({ hasPassphrase: _h, ...p }) => p),
  entranceTaps: e.entranceTaps,
});

interface Props {
  /** 直すときのイベント (新しく作るときは undefined) */
  event?: EventItem;
  /** 保存。保存した内容を返す (続けて直せるように) */
  save: (input: EventInput, updatedAt?: string) => Promise<EventItem>;
  /** 画像のアップロード先をもらう (まだ保存していないイベントはなし) */
  getUpload?: () => Promise<ImageUpload>;
  onClose: () => void;
  onError: (e: unknown) => void;
  onSaved: (msg: string) => void;
  /** 見出しの横に出すもの (編集用リンクのときの説明など) */
  headExtra?: ReactNode;
}

/** イベントを作る・直す画面 (左で部品を組み立て、右でプレビュー) */
export function Editor({ event, save, getUpload, onClose, onError, onSaved, headExtra }: Props) {
  const [saved, setSaved] = useState<EventItem | undefined>(event);
  const [draft, setDraft] = useState<EventInput>(() => (event ? fromItem(event) : empty()));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pane, setPane] = useState<'edit' | 'preview'>('edit');
  /** プレビューで開く隠しページ (空なら、ふつうのページ) */
  const [previewPage, setPreviewPage] = useState('');
  const set = (patch: Partial<EventInput>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };
  const hasPass = useMemo(() => new Set(saved?.hiddenPages.filter((p) => p.hasPassphrase).map((p) => p.id)), [saved]);

  const problem =
    !draft.title.trim() ? 'イベント名を入れてください'
    : !draft.date ? '日付を入れてください'
    : draft.hiddenPages.find((p) => !hasPass.has(p.id) && !p.passphrase?.trim()) ? '隠しページに合言葉を入れてください'
    : draft.blocks.concat(draft.hiddenPages.flatMap((p) => p.blocks)).some((b) => b.type === 'image' && !b.src) ? '画像を選んでいない画像の部品があります'
    : '';

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (problem) return onError(new Error(problem));
    setSaving(true);
    try {
      const next = await save(draft, saved?.updatedAt);
      setSaved(next);
      setDraft(fromItem(next)); // 合言葉の入力欄を閉じる (「設定済み」にする)
      setDirty(false);
      onSaved('保存しました');
    } catch (err) {
      onError(err);
    } finally {
      setSaving(false);
    }
  };
  const close = () => {
    if (dirty && !confirm('保存していない変更があります。閉じてもよいですか?')) return;
    onClose();
  };

  const previewEvent: PublicEvent = { ...draft, entranceTaps: draft.entranceTaps };
  const previewHidden = draft.hiddenPages.filter((p) => p.id === previewPage).map(({ id, title, blocks }) => ({ id, title, blocks }));

  return (
    <form className="builder" onSubmit={submit}>
      <header className="builder-head">
        <div className="builder-title">
          <button type="button" className="btn btn-small" onClick={close}>← 戻る</button>
          <h1 className="page-title">{saved ? '編集' : 'イベントを作る'}</h1>
          {headExtra}
        </div>
        <div className="builder-actions">
          <div className="segmented small-seg phone-only" role="radiogroup" aria-label="表示">
            <button type="button" role="radio" aria-checked={pane === 'edit'} className={pane === 'edit' ? 'active' : ''} onClick={() => setPane('edit')}>編集</button>
            <button type="button" role="radio" aria-checked={pane === 'preview'} className={pane === 'preview' ? 'active' : ''} onClick={() => setPane('preview')}>プレビュー</button>
          </div>
          <button className="btn btn-primary" disabled={saving || !dirty}>{saving ? '保存中…' : dirty ? '保存' : '保存済み'}</button>
        </div>
      </header>

      <div className={`builder-body pane-${pane}`}>
        <div className="builder-edit">
          <section className="card">
            <h2 className="card-title">基本</h2>
            <label className="field">
              <span>イベント名</span>
              <input className="input" maxLength={60} value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="例: 2026 年末パーティー" />
            </label>
            <div className="field-row">
              <label className="field">
                <span>日付</span>
                <input className="input" type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} />
              </label>
              <label className="field">
                <span>集合時刻</span>
                <input className="input" type="time" value={draft.meetTime} onChange={(e) => set({ meetTime: e.target.value })} />
              </label>
            </div>
            <label className="field">
              <span>集合場所</span>
              <input className="input" maxLength={60} value={draft.meetPlace} onChange={(e) => set({ meetPlace: e.target.value })} placeholder="例: ○○駅 改札前" />
            </label>
            <label className="field">
              <span>場所の地図の URL</span>
              <input className="input" type="url" inputMode="url" maxLength={500} value={draft.mapUrl} onChange={(e) => set({ mapUrl: e.target.value })} placeholder="https://maps.app.goo.gl/..." />
            </label>
          </section>

          <section className="card">
            <h2 className="card-title">テーマ</h2>
            <div className="swatches" role="radiogroup" aria-label="色">
              {THEME_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={draft.theme.color === c}
                  aria-label={COLOR_LABELS[c]}
                  title={COLOR_LABELS[c]}
                  className={`swatch-btn${draft.theme.color === c ? ' active' : ''}`}
                  style={{ background: COLOR_SWATCH[c] }}
                  onClick={() => set({ theme: { ...draft.theme, color: c } })}
                />
              ))}
            </div>
            <div className="chips" role="radiogroup" aria-label="背景">
              {THEME_BACKGROUNDS.map((b) => (
                <button key={b} type="button" role="radio" aria-checked={draft.theme.background === b} className={`chip-button${draft.theme.background === b ? ' active' : ''}`} onClick={() => set({ theme: { ...draft.theme, background: b } })}>
                  {BACKGROUND_LABELS[b]}
                </button>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 className="card-title">ページ</h2>
            <BlocksEditor blocks={draft.blocks} onChange={(blocks) => set({ blocks })} getUpload={getUpload} onError={onError} />
          </section>

          <section className="card">
            <h2 className="card-title"><IconLock /> 隠しページ</h2>
            {draft.hiddenPages.map((p, i) => (
              <HiddenPageEditor
                key={p.id}
                page={p}
                hasPassphrase={hasPass.has(p.id)}
                onChange={(next) => set({ hiddenPages: draft.hiddenPages.map((x, j) => (j === i ? next : x)) })}
                onRemove={() => {
                  if (confirm(`隠しページ「${p.name}」を削除しますか?`)) set({ hiddenPages: draft.hiddenPages.filter((_, j) => j !== i) });
                }}
                onPreview={() => {
                  setPreviewPage(p.id);
                  setPane('preview');
                }}
                getUpload={getUpload}
                onError={onError}
              />
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={() => set({ hiddenPages: [...draft.hiddenPages, { id: newId(), name: `隠しページ ${draft.hiddenPages.length + 1}`, title: '', blocks: [], passphrase: '' }] })}
            >
              <IconPlus size={16} /> 隠しページを追加
            </button>
            {draft.hiddenPages.length > 0 && (
              <label className="field field-inline">
                <span>入口: イベント名を続けてタップする回数</span>
                <select className="input input-narrow" value={draft.entranceTaps} onChange={(e) => set({ entranceTaps: Number(e.target.value) })}>
                  {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>{n} 回</option>
                  ))}
                </select>
              </label>
            )}
          </section>
        </div>

        <aside className="builder-preview" aria-label="プレビュー">
          <div className="preview-bar">
            <select className="input" value={previewPage} onChange={(e) => setPreviewPage(e.target.value)} aria-label="プレビューするページ">
              <option value="">ふつうのページ</option>
              {draft.hiddenPages.map((p) => (
                <option key={p.id} value={p.id}>隠しページを開いたとき: {p.name}</option>
              ))}
            </select>
          </div>
          <div className="preview-frame">
            <EventView event={previewEvent} hidden={previewHidden} />
          </div>
        </aside>
      </div>
    </form>
  );
}

function HiddenPageEditor(props: {
  page: HiddenPageInput;
  hasPassphrase: boolean;
  onChange: (p: HiddenPageInput) => void;
  onRemove: () => void;
  onPreview: () => void;
  getUpload?: () => Promise<ImageUpload>;
  onError: (e: unknown) => void;
}) {
  const { page, hasPassphrase, onChange } = props;
  const changing = page.passphrase !== undefined;
  return (
    <div className="hidden-page">
      <div className="block-edit-head">
        <span className="chip">隠しページ</span>
        <span className="grow" />
        <button type="button" className="btn btn-small" onClick={props.onPreview}>プレビュー</button>
        <button type="button" className="btn btn-small btn-danger-text" onClick={props.onRemove}>削除</button>
      </div>
      <div className="field-row">
        <label className="field">
          <span>管理用の名前 (見る人には出ない)</span>
          <input className="input" maxLength={30} value={page.name} onChange={(e) => onChange({ ...page, name: e.target.value })} placeholder="例: 主役以外" />
        </label>
        <label className="field">
          <span>ページの見出し</span>
          <input className="input" maxLength={60} value={page.title} onChange={(e) => onChange({ ...page, title: e.target.value })} placeholder="例: ○○さんには内緒!" />
        </label>
      </div>
      {changing || !hasPassphrase ? (
        <label className="field">
          <span>合言葉 (4 文字以上)</span>
          <input className="input" value={page.passphrase ?? ''} onChange={(e) => onChange({ ...page, passphrase: e.target.value })} autoComplete="off" />
        </label>
      ) : (
        <div className="editor-pass">
          <span>合言葉: 設定済み</span>
          <button type="button" className="btn btn-small" onClick={() => onChange({ ...page, passphrase: '' })}>変える</button>
        </div>
      )}
      <BlocksEditor blocks={page.blocks} onChange={(blocks) => onChange({ ...page, blocks })} getUpload={props.getUpload} onError={props.onError} />
    </div>
  );
}

/** 部品の一覧。追加・並べ替え・削除 */
function BlocksEditor(props: { blocks: Block[]; onChange: (b: Block[]) => void; getUpload?: () => Promise<ImageUpload>; onError: (e: unknown) => void }) {
  const { blocks, onChange } = props;
  const [adding, setAdding] = useState(false);
  const update = (i: number, b: Block) => onChange(blocks.map((x, j) => (j === i ? b : x)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...blocks];
    const [b] = next.splice(i, 1);
    next.splice(i + d, 0, b!);
    onChange(next);
  };
  return (
    <div className="blocks-editor">
      <ol className="blocks">
        {blocks.map((b, i) => (
          <li key={b.id} className="block-edit">
            <div className="block-edit-head">
              <span className="chip">{BLOCK_LABELS[b.type]}</span>
              <span className="grow" />
              <button type="button" className="btn btn-small" aria-label="上へ" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="btn btn-small" aria-label="下へ" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="btn btn-small btn-danger-text" onClick={() => onChange(blocks.filter((_, j) => j !== i))}>削除</button>
            </div>
            <BlockFields block={b} onChange={(nb) => update(i, nb)} getUpload={props.getUpload} onError={props.onError} />
          </li>
        ))}
      </ol>
      {adding ? (
        <div className="palette" role="group" aria-label="追加する部品">
          {(Object.keys(BLOCK_LABELS) as BlockType[]).map((t) => (
            <button
              key={t}
              type="button"
              className="btn btn-small"
              onClick={() => {
                onChange([...blocks, newBlock(t)]);
                setAdding(false);
              }}
            >
              {BLOCK_LABELS[t]}
            </button>
          ))}
          <button type="button" className="btn btn-small btn-ghost" onClick={() => setAdding(false)}>やめる</button>
        </div>
      ) : (
        <button type="button" className="btn btn-small" onClick={() => setAdding(true)}>
          <IconPlus size={16} /> 部品を追加
        </button>
      )}
    </div>
  );
}

function BlockFields(props: { block: Block; onChange: (b: Block) => void; getUpload?: () => Promise<ImageUpload>; onError: (e: unknown) => void }) {
  const { block: b, onChange } = props;
  switch (b.type) {
    case 'heading':
      return (
        <div className="field-row field-row-wide">
          <label className="field">
            <span>文字</span>
            <input className="input" maxLength={80} value={b.text} onChange={(e) => onChange({ ...b, text: e.target.value })} />
          </label>
          <div className="segmented small-seg" role="radiogroup" aria-label="大きさ">
            <button type="button" role="radio" aria-checked={b.size === 'l'} className={b.size === 'l' ? 'active' : ''} onClick={() => onChange({ ...b, size: 'l' })}>大</button>
            <button type="button" role="radio" aria-checked={b.size === 'm'} className={b.size === 'm' ? 'active' : ''} onClick={() => onChange({ ...b, size: 'm' })}>中</button>
          </div>
        </div>
      );
    case 'section':
      return (
        <>
          <label className="field">
            <span>見出し</span>
            <input className="input" maxLength={60} value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value })} placeholder="例: ゲーム1" />
          </label>
          <label className="field">
            <span>文章</span>
            <textarea className="input" rows={5} maxLength={3000} value={b.body} onChange={(e) => onChange({ ...b, body: e.target.value })} />
          </label>
        </>
      );
    case 'teams':
      return (
        <>
          <label className="field">
            <span>見出し</span>
            <input className="input" maxLength={60} value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value })} />
          </label>
          <TeamsEditor teams={b.teams} onChange={(teams) => onChange({ ...b, teams })} />
        </>
      );
    case 'timeline':
      return (
        <>
          <label className="field">
            <span>見出し</span>
            <input className="input" maxLength={60} value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value })} />
          </label>
          <TimelineEditor items={b.items} onChange={(items) => onChange({ ...b, items })} />
        </>
      );
    case 'checklist':
      return (
        <>
          <label className="field">
            <span>見出し</span>
            <input className="input" maxLength={60} value={b.title} onChange={(e) => onChange({ ...b, title: e.target.value })} />
          </label>
          <label className="field">
            <span>項目 (1 行に 1 つ)</span>
            <textarea className="input" rows={Math.max(3, b.items.length + 1)} value={b.items.join('\n')} onChange={(e) => onChange({ ...b, items: e.target.value.split('\n') })} />
          </label>
        </>
      );
    case 'button':
      return (
        <div className="field-row">
          <label className="field">
            <span>ボタンの文字</span>
            <input className="input" maxLength={40} value={b.label} onChange={(e) => onChange({ ...b, label: e.target.value })} placeholder="例: 写真アルバム" />
          </label>
          <label className="field">
            <span>リンク先 (https://)</span>
            <input className="input" type="url" inputMode="url" maxLength={500} value={b.url} onChange={(e) => onChange({ ...b, url: e.target.value })} />
          </label>
        </div>
      );
    case 'divider':
      return null;
    case 'image':
      return <ImageFields block={b} onChange={onChange} getUpload={props.getUpload} onError={props.onError} />;
  }
}

function ImageFields(props: { block: Extract<Block, { type: 'image' }>; onChange: (b: Block) => void; getUpload?: () => Promise<ImageUpload>; onError: (e: unknown) => void }) {
  const { block: b, onChange, getUpload } = props;
  const [busy, setBusy] = useState(false);
  if (!getUpload) return <p className="muted small">画像は、一度保存してから追加できます</p>;
  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange({ ...b, src: await uploadImage(file, getUpload) });
    } catch (e) {
      props.onError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="image-edit">
      {b.src && <img className="image-thumb" src={b.src} alt="" />}
      <label className="btn btn-small file-btn">
        {busy ? 'アップロード中…' : b.src ? '画像を変える' : '画像を選ぶ'}
        <input type="file" accept="image/*" disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
      </label>
      <div className="field-row">
        <label className="field">
          <span>説明 (読み上げ用)</span>
          <input className="input" maxLength={100} value={b.alt} onChange={(e) => onChange({ ...b, alt: e.target.value })} />
        </label>
        <label className="field">
          <span>キャプション</span>
          <input className="input" maxLength={100} value={b.caption} onChange={(e) => onChange({ ...b, caption: e.target.value })} />
        </label>
      </div>
    </div>
  );
}

function TimelineEditor({ items, onChange }: { items: TimelineItem[]; onChange: (i: TimelineItem[]) => void }) {
  const update = (i: number, it: TimelineItem) => onChange(items.map((x, j) => (j === i ? it : x)));
  return (
    <div className="timeline-edit">
      {items.map((it, i) => (
        <div key={i} className="timeline-row">
          <input className="input input-time" type="time" aria-label="時刻" value={it.time} onChange={(e) => update(i, { ...it, time: e.target.value })} />
          <input className="input" aria-label="予定" maxLength={100} value={it.text} onChange={(e) => update(i, { ...it, text: e.target.value })} />
          <button type="button" className="btn btn-small btn-danger-text" aria-label="この行を削除" onClick={() => onChange(items.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button type="button" className="btn btn-small" onClick={() => onChange([...items, { time: '', text: '' }])}>
        <IconPlus size={16} /> 行を追加
      </button>
    </div>
  );
}

/** チーム分け。メンバーは 1 行に 1 人 (貼り付けやすいように) */
function TeamsEditor({ teams, onChange }: { teams: Team[]; onChange: (t: Team[]) => void }) {
  const update = (i: number, t: Team) => onChange(teams.map((x, j) => (j === i ? t : x)));
  const nextName = String.fromCharCode(65 + Math.min(teams.length, 25));
  return (
    <div className="teams-edit">
      {teams.map((t, i) => (
        <div key={i} className="team-edit">
          <div className="team-edit-head">
            <input className="input" aria-label="チーム名" maxLength={30} value={t.name} onChange={(e) => update(i, { ...t, name: e.target.value })} />
            <button type="button" className="btn btn-small btn-danger-text" aria-label={`${t.name} を削除`} onClick={() => onChange(teams.filter((_, j) => j !== i))}>✕</button>
          </div>
          <textarea
            className="input"
            rows={Math.max(3, t.members.length + 1)}
            aria-label={`${t.name} のメンバー (1 行に 1 人)`}
            placeholder="1 行に 1 人"
            value={t.members.join('\n')}
            onChange={(e) => update(i, { ...t, members: e.target.value.split('\n') })}
          />
        </div>
      ))}
      <button type="button" className="btn btn-small" onClick={() => onChange([...teams, { name: nextName, members: [] }])}>
        <IconPlus size={16} /> チームを追加
      </button>
    </div>
  );
}
