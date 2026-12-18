import { useState, type FormEvent } from 'react';
import type { Block, EventInput, EventItem, Team } from '../../../api/src/types';
import { IconLock, IconPlus } from './Icons';

const newBlockId = () => Math.random().toString(36).slice(2, 12);

const empty = (): EventInput => ({
  title: '',
  date: '',
  meetTime: '',
  meetPlace: '',
  mapUrl: '',
  blocks: [],
  secretTitle: '',
  secretBlocks: [],
});

const fromItem = (e: EventItem): EventInput => ({
  title: e.title,
  date: e.date,
  meetTime: e.meetTime,
  meetPlace: e.meetPlace,
  mapUrl: e.mapUrl,
  blocks: e.blocks,
  secretTitle: e.secretTitle,
  secretBlocks: e.secretBlocks,
});

interface Props {
  /** 直すときのイベント (新しく作るときは undefined) */
  event?: EventItem;
  onCancel: () => void;
  onSave: (input: EventInput) => Promise<void>;
}

/** イベントを作る・直す画面 */
export function Editor({ event, onCancel, onSave }: Props) {
  const [draft, setDraft] = useState<EventInput>(() => (event ? fromItem(event) : empty()));
  // 合言葉: 直すときは、変えると決めたときだけ送る (送らなければ今のまま)
  const [changePass, setChangePass] = useState(!event?.hasPassphrase);
  const [pass, setPass] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<EventInput>) => setDraft((d) => ({ ...d, ...patch }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ ...draft, ...(changePass ? { passphrase: pass } : {}) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="editor" onSubmit={submit}>
      <header className="page-head">
        <h1 className="page-title">{event ? 'イベントを直す' : 'イベントを作る'}</h1>
        <div className="head-actions">
          <button type="button" className="btn" onClick={onCancel}>やめる</button>
          <button className="btn btn-primary" disabled={saving}>{saving ? '保存中…' : '保存'}</button>
        </div>
      </header>

      <section className="card">
        <h2 className="card-title">基本</h2>
        <label className="field">
          <span>イベント名</span>
          <input className="input" required maxLength={60} value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="例: 2026 年末パーティー" />
        </label>
        <div className="field-row">
          <label className="field">
            <span>日付</span>
            <input className="input" type="date" required value={draft.date} onChange={(e) => set({ date: e.target.value })} />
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

      <BlocksEditor title="ページに出す内容" blocks={draft.blocks} onChange={(blocks) => set({ blocks })} />

      <section className="card editor-secret">
        <h2 className="card-title">
          <IconLock /> サプライズ
        </h2>
        <p className="muted small">
          合言葉を入れた人だけに見せる内容です。入口はイベント名を 5 回続けてタップ。ふつうに開いた人には、サプライズがあることも分かりません。
        </p>
        <label className="field">
          <span>見出し</span>
          <input className="input" maxLength={60} value={draft.secretTitle} onChange={(e) => set({ secretTitle: e.target.value })} placeholder="例: ○○さんには内緒!" />
        </label>
        {changePass ? (
          <label className="field">
            <span>合言葉 (4 文字以上。空にするとサプライズは誰にも見えない)</span>
            <input className="input" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" />
          </label>
        ) : (
          <div className="editor-pass">
            <span>合言葉: 設定済み</span>
            <button type="button" className="btn btn-small" onClick={() => setChangePass(true)}>変える</button>
          </div>
        )}
        <BlocksEditor blocks={draft.secretBlocks} onChange={(secretBlocks) => set({ secretBlocks })} />
      </section>

      <div className="editor-foot">
        <button type="button" className="btn" onClick={onCancel}>やめる</button>
        <button className="btn btn-primary" disabled={saving}>{saving ? '保存中…' : '保存'}</button>
      </div>
    </form>
  );
}

/** 項目 (文章・チーム分け) の一覧を作る。並べ替え・削除できる */
function BlocksEditor({ title, blocks, onChange }: { title?: string; blocks: Block[]; onChange: (b: Block[]) => void }) {
  const update = (i: number, b: Block) => onChange(blocks.map((x, j) => (j === i ? b : x)));
  const move = (i: number, d: -1 | 1) => {
    const next = [...blocks];
    const [b] = next.splice(i, 1);
    next.splice(i + d, 0, b!);
    onChange(next);
  };
  const add = (type: Block['type']) =>
    onChange([
      ...blocks,
      type === 'teams'
        ? { type: 'teams', id: newBlockId(), title: 'チーム分け', teams: [{ name: 'A', members: [] }] }
        : { type: 'section', id: newBlockId(), title: '', body: '' },
    ]);

  const list = (
    <>
      <ol className="blocks">
        {blocks.map((b, i) => (
          <li key={b.id} className="block-edit">
            <div className="block-edit-head">
              <span className="chip">{b.type === 'teams' ? 'チーム分け' : '文章'}</span>
              <span className="grow" />
              <button type="button" className="btn btn-small" aria-label="上へ" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="btn btn-small" aria-label="下へ" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="btn btn-small btn-danger-text" onClick={() => onChange(blocks.filter((_, j) => j !== i))}>削除</button>
            </div>
            <label className="field">
              <span>見出し</span>
              <input className="input" maxLength={60} value={b.title} onChange={(e) => update(i, { ...b, title: e.target.value })} placeholder={b.type === 'teams' ? 'チーム分け' : '例: ゲーム1: 買い出しゲーム'} />
            </label>
            {b.type === 'section' ? (
              <label className="field">
                <span>文章</span>
                <textarea className="input" rows={5} maxLength={3000} value={b.body} onChange={(e) => update(i, { ...b, body: e.target.value })} />
              </label>
            ) : (
              <TeamsEditor teams={b.teams} onChange={(teams) => update(i, { ...b, teams })} />
            )}
          </li>
        ))}
      </ol>
      <div className="block-add">
        <button type="button" className="btn btn-small" onClick={() => add('section')}><IconPlus size={16} /> 文章</button>
        <button type="button" className="btn btn-small" onClick={() => add('teams')}><IconPlus size={16} /> チーム分け</button>
      </div>
    </>
  );
  if (!title) return list;
  return (
    <section className="card">
      <h2 className="card-title">{title}</h2>
      {list}
    </section>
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
            <button type="button" className="btn btn-small btn-danger-text" onClick={() => onChange(teams.filter((_, j) => j !== i))}>削除</button>
          </div>
          <textarea
            className="input"
            rows={Math.max(3, t.members.length + 1)}
            aria-label={`${t.name} のメンバー (1 行に 1 人)`}
            placeholder={'1 行に 1 人'}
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
