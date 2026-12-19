import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  THEME_BACKGROUNDS,
  THEME_COLORS,
  type Block,
  type BlockType,
  type EventDraft,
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
import {
  IconBack,
  IconButtonBlock,
  IconTicket,
  IconCalendar,
  IconCheck,
  IconChecklist,
  IconClose,
  IconDivider,
  IconDown,
  IconEye,
  IconHeading,
  IconImage,
  IconLock,
  IconPalette,
  IconPlus,
  IconSparkle,
  IconTeams,
  IconText,
  IconTimeline,
  IconTrash,
  IconUp,
} from './Icons';
import { Dialog, IconButton, Segmented, TextField } from './md';

const newId = () => Math.random().toString(36).slice(2, 12);

const BLOCK_INFO: Record<BlockType, { label: string; icon: (size?: number) => ReactNode; hint: string }> = {
  heading: { label: '大きな見出し', icon: (s) => <IconHeading size={s} />, hint: 'ページの区切りに' },
  section: { label: '文章', icon: (s) => <IconText size={s} />, hint: 'ルールやお知らせ' },
  teams: { label: 'チーム分け', icon: (s) => <IconTeams size={s} />, hint: 'チームとメンバー' },
  timeline: { label: 'タイムテーブル', icon: (s) => <IconTimeline size={s} />, hint: '時刻ごとの予定' },
  checklist: { label: 'チェックリスト', icon: (s) => <IconChecklist size={s} />, hint: '持ち物など' },
  button: { label: 'ボタン', icon: (s) => <IconButtonBlock size={s} />, hint: 'リンクを開く' },
  ticket: { label: 'チケット予約', icon: (s) => <IconTicket size={s} />, hint: 'W-ticket の予約ページへ' },
  divider: { label: '区切り線', icon: (s) => <IconDivider size={s} />, hint: '' },
  image: { label: '画像', icon: (s) => <IconImage size={s} />, hint: '写真やイラスト' },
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
    case 'ticket':
      return { type, id, title: 'チケットの予約', note: '', label: 'チケットを予約する', url: '' };
    case 'divider':
      return { type, id };
    case 'image':
      return { type, id, src: '', alt: '', caption: '' };
  }
}

/** 折りたたんだ部品に出す一言 */
function summary(b: Block): string {
  switch (b.type) {
    case 'heading':
      return b.text || '(文字なし)';
    case 'section':
      return b.title || b.body.split('\n')[0] || '(空)';
    case 'teams':
      return `${b.title || 'チーム分け'} · ${b.teams.length} チーム`;
    case 'timeline':
      return `${b.title || 'タイムテーブル'} · ${b.items.filter((i) => i.text || i.time).length} 件`;
    case 'checklist':
      return `${b.title || 'チェックリスト'} · ${b.items.filter(Boolean).length} 件`;
    case 'button':
      return b.label || '(文字なし)';
    case 'ticket':
      return b.url ? b.title || b.label : '(予約ページの URL が未入力)';
    case 'divider':
      return '';
    case 'image':
      return b.caption || (b.src ? '画像' : '(未選択)');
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
  /** 上のバーに出す目印 (編集用リンクのときなど) */
  badge?: string;
  /** AI で下書き (W-SSO の人だけ。編集用リンクではなし) */
  aiDraft?: (prompt: string) => Promise<EventDraft>;
}

type AiMode = 'replace' | 'append';

/** AI の下書きを、今の内容に入れる */
function applyDraft(cur: EventInput, d: EventDraft, mode: AiMode): EventInput {
  const pages: HiddenPageInput[] = d.hiddenPages.map((p) => ({ ...p, passphrase: '' }));
  if (mode === 'replace') {
    return {
      ...cur,
      title: d.title || cur.title,
      date: d.date || cur.date,
      meetTime: d.meetTime || cur.meetTime,
      meetPlace: d.meetPlace || cur.meetPlace,
      theme: d.theme,
      blocks: d.blocks,
      hiddenPages: [...cur.hiddenPages, ...pages],
    };
  }
  // 下に足す: 基本の項目は空のところだけ埋める
  return {
    ...cur,
    title: cur.title || d.title,
    date: cur.date || d.date,
    meetTime: cur.meetTime || d.meetTime,
    meetPlace: cur.meetPlace || d.meetPlace,
    blocks: [...cur.blocks, ...d.blocks],
    hiddenPages: [...cur.hiddenPages, ...pages],
  };
}

/** イベントを作る・直す画面 (左で部品を組み立て、右でプレビュー) */
export function Editor({ event, save, getUpload, onClose, onError, onSaved, badge, aiDraft }: Props) {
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
  const [aiOpen, setAiOpen] = useState(false);
  /** AI の下書きを入れる前の内容 (元に戻すため) */
  const [beforeAi, setBeforeAi] = useState<{ draft: EventInput; dirty: boolean } | null>(null);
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
      setBeforeAi(null);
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

  const previewHidden = draft.hiddenPages.filter((p) => p.id === previewPage).map(({ id, title, blocks }) => ({ id, title, blocks }));
  const previewEvent: PublicEvent = { ...draft };

  return (
    <form className="builder" onSubmit={submit}>
      {aiOpen && aiDraft && (
        <AiDraftDialog
          hasContent={draft.blocks.length > 0}
          run={aiDraft}
          onClose={() => setAiOpen(false)}
          onError={onError}
          onDone={(d, mode) => {
            setBeforeAi({ draft, dirty });
            setDraft(applyDraft(draft, d, mode));
            setDirty(true);
            setAiOpen(false);
            setPane('preview');
          }}
        />
      )}
      <header className="md-top-bar builder-bar">
        <IconButton label="戻る" onClick={close}><IconBack /></IconButton>
        <div className="md-top-title">
          <span className="md-top-headline">{draft.title || (saved ? '編集' : '新しいイベント')}</span>
          {badge && <span className="md-badge-chip">{badge}</span>}
        </div>
        <div className="builder-pane-switch">
          <Segmented label="表示" value={pane} onChange={setPane} options={[{ value: 'edit', label: '編集' }, { value: 'preview', label: 'プレビュー' }]} />
        </div>
        <button className="md-btn md-filled" disabled={saving || !dirty}>
          {saving ? '保存中…' : dirty ? '保存' : <><IconCheck size={18} /> 保存済み</>}
        </button>
      </header>

      <div className={`builder-body pane-${pane}`}>
        <div className="builder-edit">
          {aiDraft && !beforeAi && (
            <button type="button" className="ai-cta" onClick={() => setAiOpen(true)}>
              <span className="ai-cta-icon"><IconSparkle size={22} /></span>
              <span className="ai-cta-text">
                <strong>AI で下書き</strong>
                <span>どんなイベントかを書くと、ページの下書きを作ります</span>
              </span>
            </button>
          )}
          {beforeAi && (
            <div className="ai-banner" role="status">
              <IconSparkle size={20} />
              <span>AI の下書きを入れました。内容を確かめて、直してから保存してください。{draft.hiddenPages.some((p) => !hasPass.has(p.id) && !p.passphrase?.trim()) && '隠しページには合言葉を入れてください。'}</span>
              <button
                type="button"
                className="md-btn md-text"
                onClick={() => {
                  setDraft(beforeAi.draft);
                  setDirty(beforeAi.dirty);
                  setBeforeAi(null);
                }}
              >
                元に戻す
              </button>
            </div>
          )}
          <Panel icon={<IconCalendar />} title="基本">
            <TextField label="イベント名" value={draft.title} maxLength={60} onChange={(title) => set({ title })} />
            <div className="md-row">
              <TextField label="日付" type="date" value={draft.date} onChange={(date) => set({ date })} />
              <TextField label="集合時刻" type="time" value={draft.meetTime} onChange={(meetTime) => set({ meetTime })} />
            </div>
            <TextField label="集合場所" value={draft.meetPlace} maxLength={60} onChange={(meetPlace) => set({ meetPlace })} />
            <TextField label="場所の地図の URL" type="url" inputMode="url" value={draft.mapUrl} maxLength={500} onChange={(mapUrl) => set({ mapUrl })} />
          </Panel>

          <Panel icon={<IconPalette />} title="テーマ">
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
                >
                  {draft.theme.color === c && <IconCheck size={20} />}
                </button>
              ))}
            </div>
            <div className="md-chips" role="radiogroup" aria-label="背景">
              {THEME_BACKGROUNDS.map((b) => (
                <button key={b} type="button" role="radio" aria-checked={draft.theme.background === b} className={`md-chip${draft.theme.background === b ? ' selected' : ''}`} onClick={() => set({ theme: { ...draft.theme, background: b } })}>
                  {draft.theme.background === b && <IconCheck size={16} />}
                  {BACKGROUND_LABELS[b]}
                </button>
              ))}
            </div>
          </Panel>

          <Panel icon={<IconText />} title="ページ">
            <BlocksEditor blocks={draft.blocks} onChange={(blocks) => set({ blocks })} getUpload={getUpload} onError={onError} />
          </Panel>

          <Panel icon={<IconLock />} title="隠しページ" tone="secret">
            {draft.hiddenPages.length === 0 && <p className="md-body-muted">合言葉を入れた人だけが見られるページです。サプライズや幹事用のメモに。</p>}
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
            <div className="md-actions-row">
              <button
                type="button"
                className="md-btn md-tonal"
                onClick={() => set({ hiddenPages: [...draft.hiddenPages, { id: newId(), name: `隠しページ ${draft.hiddenPages.length + 1}`, title: '', blocks: [], passphrase: '' }] })}
              >
                <IconPlus size={18} /> 隠しページを追加
              </button>
            </div>
            {draft.hiddenPages.length > 0 && (
              <div className="md-list-item">
                <span className="md-list-text">
                  <span>入口</span>
                  <span className="md-body-muted">イベント名を続けてタップする回数</span>
                </span>
                <select className="md-select" value={draft.entranceTaps} onChange={(e) => set({ entranceTaps: Number(e.target.value) })} aria-label="タップする回数">
                  {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>{n} 回</option>
                  ))}
                </select>
              </div>
            )}
          </Panel>
        </div>

        <aside className="builder-preview" aria-label="プレビュー">
          <div className="preview-bar">
            <IconEye />
            <select className="md-select" value={previewPage} onChange={(e) => setPreviewPage(e.target.value)} aria-label="プレビューするページ">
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

/** AI に、どんなイベントかを伝えるダイアログ */
function AiDraftDialog(props: { hasContent: boolean; run: (prompt: string) => Promise<EventDraft>; onClose: () => void; onError: (e: unknown) => void; onDone: (d: EventDraft, mode: AiMode) => void }) {
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<AiMode>(props.hasContent ? 'append' : 'replace');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      props.onDone(await props.run(prompt.trim()), mode);
    } catch (e) {
      props.onError(e);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="AI で下書き"
      icon={<IconSparkle size={24} />}
      onClose={() => !busy && props.onClose()}
      actions={
        <>
          <button type="button" className="md-btn md-text" onClick={props.onClose} disabled={busy}>やめる</button>
          <button type="button" className="md-btn md-filled" onClick={go} disabled={busy || !prompt.trim()}>
            {busy ? '作っています…' : '下書きを作る'}
          </button>
        </>
      }
    >
      <p className="md-body-muted">日時・集合場所・やること・チーム分け・持ち物などを、思いつくまま書いてください。内緒にしたいことは「〜には内緒」と書くと、隠しページに分けます。</p>
      <TextField
        label="どんなイベント?"
        value={prompt}
        onChange={setPrompt}
        multiline
        rows={7}
        maxLength={2000}
        autoFocus
        support="例: 春のお花見。11 時に公園の入口に集合。持ち物はレジャーシートと飲み物。2 チームに分かれてクイズ大会"
      />
      {props.hasContent && (
        <Segmented label="今のページ" value={mode} onChange={setMode} options={[{ value: 'append', label: '下に足す' }, { value: 'replace', label: '置き換える' }]} />
      )}
      <p className="md-caption">書いた内容は AI (Amazon Bedrock の Claude) に送られます。1 日 20 回まで。保存はされないので、見て直してから保存してください。</p>
      {busy && <div className="ai-progress" role="progressbar" aria-label="AI が下書きを作っています" />}
    </Dialog>
  );
}

function Panel({ icon, title, tone, children }: { icon: ReactNode; title: string; tone?: 'secret'; children: ReactNode }) {
  return (
    <section className={`md-panel${tone ? ` md-panel-${tone}` : ''}`}>
      <h2 className="md-panel-title">
        <span className="md-panel-icon">{icon}</span>
        {title}
      </h2>
      {children}
    </section>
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
      <div className="hidden-page-head">
        <span className="md-avatar md-avatar-secret"><IconLock size={18} /></span>
        <span className="hidden-page-name">{page.name || '隠しページ'}</span>
        <IconButton label="プレビュー" onClick={props.onPreview}><IconEye /></IconButton>
        <IconButton label="この隠しページを削除" tone="danger" onClick={props.onRemove}><IconTrash /></IconButton>
      </div>
      <div className="md-row">
        <TextField label="管理用の名前 (見る人には出ない)" value={page.name} maxLength={30} onChange={(name) => onChange({ ...page, name })} />
        <TextField label="ページの見出し" value={page.title} maxLength={60} onChange={(title) => onChange({ ...page, title })} />
      </div>
      {changing || !hasPassphrase ? (
        <TextField label="合言葉 (4 文字以上)" value={page.passphrase ?? ''} autoComplete="off" onChange={(passphrase) => onChange({ ...page, passphrase })} />
      ) : (
        <div className="md-list-item md-list-tonal">
          <span className="md-list-text">
            <span>合言葉</span>
            <span className="md-body-muted">設定済み</span>
          </span>
          <button type="button" className="md-btn md-text" onClick={() => onChange({ ...page, passphrase: '' })}>変える</button>
        </div>
      )}
      <BlocksEditor blocks={page.blocks} onChange={(blocks) => onChange({ ...page, blocks })} getUpload={props.getUpload} onError={props.onError} />
    </div>
  );
}

/** 部品の一覧。押すと開いて直せる。追加・並べ替え・削除 */
function BlocksEditor(props: { blocks: Block[]; onChange: (b: Block[]) => void; getUpload?: () => Promise<ImageUpload>; onError: (e: unknown) => void }) {
  const { blocks, onChange } = props;
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const update = (i: number, b: Block) => onChange(blocks.map((x, j) => (j === i ? b : x)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...blocks];
    const [b] = next.splice(i, 1);
    next.splice(i + d, 0, b!);
    onChange(next);
  };
  return (
    <div className="blocks-editor">
      {blocks.length === 0 && <p className="md-body-muted">「部品を追加」から、文章やチーム分けを並べていきます。</p>}
      <ol className="blocks">
        {blocks.map((b, i) => {
          const open = openId === b.id;
          const info = BLOCK_INFO[b.type];
          return (
            <li key={b.id} className={`block-item${open ? ' is-open' : ''}`}>
              <div className="block-row">
                <button type="button" className="block-toggle" aria-expanded={open} onClick={() => setOpenId(open ? null : b.id)} disabled={b.type === 'divider'}>
                  <span className="md-avatar">{info.icon(18)}</span>
                  <span className="md-list-text">
                    <span className="block-type">{info.label}</span>
                    {summary(b) && <span className="md-body-muted block-summary">{summary(b)}</span>}
                  </span>
                </button>
                <IconButton label="上へ" disabled={i === 0} onClick={() => move(i, -1)}><IconUp /></IconButton>
                <IconButton label="下へ" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}><IconDown /></IconButton>
                <IconButton label="この部品を削除" tone="danger" onClick={() => onChange(blocks.filter((_, j) => j !== i))}><IconTrash /></IconButton>
              </div>
              {open && (
                <div className="block-fields">
                  <BlockFields block={b} onChange={(nb) => update(i, nb)} getUpload={props.getUpload} onError={props.onError} />
                  <div className="md-actions-row">
                    <button type="button" className="md-btn md-text" onClick={() => setOpenId(null)}>閉じる</button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="md-actions-row md-actions-start">
        <button type="button" className="md-btn md-tonal" onClick={() => setAdding(true)}>
          <IconPlus size={18} /> 部品を追加
        </button>
      </div>
      {adding && (
        <Dialog
          title="部品を追加"
          onClose={() => setAdding(false)}
          actions={<button type="button" className="md-btn md-text" onClick={() => setAdding(false)}>やめる</button>}
        >
          <div className="block-palette">
            {(Object.keys(BLOCK_INFO) as BlockType[]).map((t) => (
              <button
                key={t}
                type="button"
                className="palette-tile"
                onClick={() => {
                  const nb = newBlock(t);
                  onChange([...blocks, nb]);
                  if (t !== 'divider') setOpenId(nb.id);
                  setAdding(false);
                }}
              >
                <span className="palette-icon">{BLOCK_INFO[t].icon(24)}</span>
                <span className="palette-label">{BLOCK_INFO[t].label}</span>
                {BLOCK_INFO[t].hint && <span className="palette-hint">{BLOCK_INFO[t].hint}</span>}
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </div>
  );
}

function BlockFields(props: { block: Block; onChange: (b: Block) => void; getUpload?: () => Promise<ImageUpload>; onError: (e: unknown) => void }) {
  const { block: b, onChange } = props;
  switch (b.type) {
    case 'heading':
      return (
        <>
          <TextField label="文字" value={b.text} maxLength={80} onChange={(text) => onChange({ ...b, text })} />
          <Segmented label="大きさ" value={b.size} onChange={(size) => onChange({ ...b, size })} options={[{ value: 'l', label: '大' }, { value: 'm', label: '中' }]} />
        </>
      );
    case 'section':
      return (
        <>
          <TextField label="見出し" value={b.title} maxLength={60} onChange={(title) => onChange({ ...b, title })} />
          <TextField label="文章" multiline rows={5} value={b.body} maxLength={3000} onChange={(body) => onChange({ ...b, body })} />
        </>
      );
    case 'teams':
      return (
        <>
          <TextField label="見出し" value={b.title} maxLength={60} onChange={(title) => onChange({ ...b, title })} />
          <TeamsEditor teams={b.teams} onChange={(teams) => onChange({ ...b, teams })} />
        </>
      );
    case 'timeline':
      return (
        <>
          <TextField label="見出し" value={b.title} maxLength={60} onChange={(title) => onChange({ ...b, title })} />
          <TimelineEditor items={b.items} onChange={(items) => onChange({ ...b, items })} />
        </>
      );
    case 'checklist':
      return (
        <>
          <TextField label="見出し" value={b.title} maxLength={60} onChange={(title) => onChange({ ...b, title })} />
          <TextField label="項目 (1 行に 1 つ)" multiline rows={Math.max(3, b.items.length + 1)} value={b.items.join('\n')} onChange={(v) => onChange({ ...b, items: v.split('\n') })} />
        </>
      );
    case 'button':
      return (
        <div className="md-row">
          <TextField label="ボタンの文字" value={b.label} maxLength={40} onChange={(label) => onChange({ ...b, label })} />
          <TextField label="リンク先 (https://)" type="url" inputMode="url" value={b.url} maxLength={500} onChange={(url) => onChange({ ...b, url })} />
        </div>
      );
    case 'ticket':
      return (
        <>
          <TextField label="予約ページの URL (W-ticket の「予約」タブの「URL をコピー」で貼る)" type="url" inputMode="url" value={b.url} maxLength={500} onChange={(url) => onChange({ ...b, url })} />
          <div className="md-row">
            <TextField label="見出し" value={b.title} maxLength={60} onChange={(title) => onChange({ ...b, title })} />
            <TextField label="ボタンの文字" value={b.label} maxLength={40} onChange={(label) => onChange({ ...b, label })} />
          </div>
          <TextField label="ひとこと (任意。料金・注意など)" multiline rows={2} value={b.note} maxLength={300} onChange={(note) => onChange({ ...b, note })} />
        </>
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
  if (!getUpload) return <p className="md-body-muted">画像は、一度保存してから追加できます</p>;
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
    <>
      <div className="image-edit">
        {b.src ? <img className="image-thumb" src={b.src} alt="" /> : <span className="image-empty"><IconImage size={32} /></span>}
        <label className="md-btn md-outlined file-btn">
          {busy ? 'アップロード中…' : b.src ? '画像を変える' : '画像を選ぶ'}
          <input type="file" accept="image/*" disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
        </label>
      </div>
      <div className="md-row">
        <TextField label="説明 (読み上げ用)" value={b.alt} maxLength={100} onChange={(alt) => onChange({ ...b, alt })} />
        <TextField label="キャプション" value={b.caption} maxLength={100} onChange={(caption) => onChange({ ...b, caption })} />
      </div>
    </>
  );
}

function TimelineEditor({ items, onChange }: { items: TimelineItem[]; onChange: (i: TimelineItem[]) => void }) {
  const update = (i: number, it: TimelineItem) => onChange(items.map((x, j) => (j === i ? it : x)));
  return (
    <div className="timeline-edit">
      {items.map((it, i) => (
        <div key={i} className="timeline-row">
          <div className="timeline-time"><TextField label="時刻" type="time" value={it.time} onChange={(time) => update(i, { ...it, time })} /></div>
          <TextField label="予定" value={it.text} maxLength={100} onChange={(text) => update(i, { ...it, text })} />
          <IconButton label="この行を削除" tone="danger" onClick={() => onChange(items.filter((_, j) => j !== i))}><IconClose /></IconButton>
        </div>
      ))}
      <div className="md-actions-row md-actions-start">
        <button type="button" className="md-btn md-text" onClick={() => onChange([...items, { time: '', text: '' }])}>
          <IconPlus size={18} /> 行を追加
        </button>
      </div>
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
            <TextField label="チーム名" value={t.name} maxLength={30} onChange={(name) => update(i, { ...t, name })} />
            <IconButton label={`${t.name} を削除`} tone="danger" onClick={() => onChange(teams.filter((_, j) => j !== i))}><IconClose /></IconButton>
          </div>
          <TextField label="メンバー (1 行に 1 人)" multiline rows={Math.max(3, t.members.length + 1)} value={t.members.join('\n')} onChange={(v) => update(i, { ...t, members: v.split('\n') })} />
        </div>
      ))}
      <button type="button" className="md-btn md-text team-add" onClick={() => onChange([...teams, { name: nextName, members: [] }])}>
        <IconPlus size={18} /> チームを追加
      </button>
    </div>
  );
}
