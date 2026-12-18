import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { EventItem } from '../../api/src/types';
import { api, AuthError, editApi } from './api';
import { Editor } from './components/Editor';
import { EventPage } from './components/EventPage';
import { IconApps, IconCalendar, IconCopy, IconLink, IconLock, IconLogout, IconParty, IconPlus } from './components/Icons';
import { getConfig, loadConfig } from './config';
import { copyToClipboard, dateLabel, editUrl, viewUrl } from './util';
import { initLog, logView } from './wakalabo-log';
import { getAccessToken, handleRedirect, isLoggedIn, login, logout } from './wsso-client';

type Phase = { name: 'loading' } | { name: 'login' } | { name: 'ready' } | { name: 'error'; message: string };

/** 画面の URL: /e/<key> 見るページ (ログイン不要)、/edit/<key> 編集用リンク (パスコード)、それ以外は管理画面 (W-SSO) */
function route(): { kind: 'view' | 'edit'; key: string } | { kind: 'admin' } | { kind: 'missing' } {
  const m = location.pathname.match(/^\/(e|edit)\/([A-Za-z0-9_-]{16})\/?$/);
  if (m) return { kind: m[1] === 'e' ? 'view' : 'edit', key: m[2]! };
  if (location.pathname.startsWith('/e/') || location.pathname.startsWith('/edit/')) return { kind: 'missing' };
  return { kind: 'admin' };
}

export function App() {
  const [phase, setPhase] = useState<Phase>({ name: 'loading' });
  const r = route();

  useEffect(() => {
    (async () => {
      try {
        await loadConfig();
        if (r.kind !== 'admin') return setPhase({ name: 'ready' });
        handleRedirect();
        setPhase(isLoggedIn() ? { name: 'ready' } : { name: 'login' });
      } catch (e) {
        setPhase({ name: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase.name === 'loading') return <div className="center muted">読み込み中…</div>;
  if (phase.name === 'error') {
    return (
      <div className="center">
        <p className="error-text">{phase.message}</p>
        <button className="btn" onClick={() => location.reload()}>再読み込み</button>
      </div>
    );
  }
  if (r.kind === 'view') return <EventPage eventKey={r.key} />;
  if (r.kind === 'edit') return <EditLink editKey={r.key} />;
  if (r.kind === 'missing') {
    return (
      <div className="center">
        <p className="error-text">このページは見つかりません。リンクを確かめてください</p>
      </div>
    );
  }
  if (phase.name === 'login') {
    return (
      <div className="center login">
        <img src="/icon.svg" alt="" width={64} height={64} />
        <h1>eventor</h1>
        <p className="muted">イベントのページを作る</p>
        <button className="btn btn-primary btn-wide" onClick={() => login()}>W-SSO でログイン</button>
        <p className="muted small">W-SSO のアカウントがない人は、作った人から編集用リンクと編集パスコードをもらってください</p>
      </div>
    );
  }
  return <Admin onAuthError={() => setPhase({ name: 'login' })} />;
}

function useToast() {
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const toast = useCallback((text: string, error = false) => {
    setMsg({ text, error });
    window.setTimeout(() => setMsg((t) => (t?.text === text ? null : t)), 3500);
  }, []);
  const view = msg && <div className={`toast${msg.error ? ' toast-error' : ''}`} role="status">{msg.text}</div>;
  return { toast, view };
}

// ---------- 編集用リンク (W-SSO なし、編集パスコード) ----------

const PASS_KEY = (key: string) => `ev.editpass.${key}`;

function EditLink({ editKey }: { editKey: string }) {
  const { toast, view } = useToast();
  const [ev, setEv] = useState<EventItem | null>(null);
  const [passcode, setPasscode] = useState(() => {
    try {
      return sessionStorage.getItem(PASS_KEY(editKey)) ?? '';
    } catch {
      return '';
    }
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const open = async (code: string) => {
    setBusy(true);
    setError('');
    try {
      setEv(await editApi.open(editKey, code));
      try {
        // タブを閉じるまで覚えておく (保存のたびにパスコードを送るため)
        sessionStorage.setItem(PASS_KEY(editKey), code);
      } catch {
        /* 覚えられなくても、この画面の間は使える */
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  // 同じタブで開き直したときは、覚えているパスコードで自動で開く
  useEffect(() => {
    if (passcode) void open(passcode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!ev) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void open(passcode);
    };
    return (
      <div className="center">
        <form className="card passcode-card" onSubmit={submit}>
          <h1 className="card-title"><IconLock /> 編集パスコード</h1>
          <p className="muted small">このイベントを直すには、作った人から教えてもらった編集パスコードを入れてください</p>
          <input className="input" autoFocus value={passcode} onChange={(e) => setPasscode(e.target.value)} autoComplete="off" aria-label="編集パスコード" />
          {error && <p className="error-text">{error}</p>}
          <button className="btn btn-primary" disabled={busy || !passcode.trim()}>{busy ? '確かめています…' : '開く'}</button>
        </form>
      </div>
    );
  }
  return (
    <div className="main main-wide">
      <Editor
        event={ev}
        save={(input, updatedAt) => editApi.save(editKey, passcode, input, updatedAt ?? ev.updatedAt)}
        getUpload={() => editApi.imageUpload(editKey, passcode)}
        onClose={() => window.open(viewUrl(ev.key), '_self')}
        onError={(e) => toast(e instanceof Error ? e.message : String(e), true)}
        onSaved={toast}
        headExtra={<span className="chip">編集用リンク</span>}
      />
      {view}
    </div>
  );
}

// ---------- 管理画面 (W-SSO) ----------

type View = { name: 'list' } | { name: 'new' } | { name: 'edit'; event: EventItem };

function Admin({ onAuthError }: { onAuthError: () => void }) {
  const { toast, view: toastView } = useToast();
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [view, setView] = useState<View>({ name: 'list' });
  const [passFor, setPassFor] = useState<EventItem | null>(null);

  // 共通のログ (どの画面を開いたか・画面のエラー)。apps.wakalabo.net の「ログ」で見られる
  useEffect(() => initLog({ url: getConfig().logUrl, app: 'eventor', getToken: getAccessToken }), []);
  useEffect(() => logView(view.name === 'list' ? 'イベント一覧' : view.name === 'new' ? 'イベントを作る' : 'イベントを直す'), [view.name]);

  const handleError = useCallback(
    (e: unknown) => {
      if (e instanceof AuthError) return onAuthError();
      toast(e instanceof Error ? e.message : String(e), true);
    },
    [onAuthError, toast],
  );
  const reload = useCallback(() => api.events().then(setEvents, handleError), [handleError]);
  useEffect(() => void reload(), [reload]);

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      await reload();
    } catch (e) {
      handleError(e);
    }
  };
  const copy = async (url: string, what: string) => {
    try {
      await copyToClipboard(url);
      toast(`${what}をコピーしました`);
    } catch {
      toast('コピーできませんでした', true);
    }
  };

  if (view.name !== 'list') {
    const current = view.name === 'edit' ? view.event : undefined;
    return (
      <div className="main main-wide">
        <Editor
          key={current?.id ?? 'new'}
          event={current}
          save={async (input, updatedAt) => {
            if (!current && view.name === 'new') {
              const created = await api.createEvent(input);
              setView({ name: 'edit', event: created }); // 続けて直せるように (画像も足せる)
              return created;
            }
            return api.saveEvent(current!.id, input, updatedAt ?? current!.updatedAt);
          }}
          getUpload={current ? () => api.imageUpload(current.id) : undefined}
          onClose={() => {
            setView({ name: 'list' });
            void reload();
          }}
          onError={handleError}
          onSaved={toast}
        />
        {toastView}
      </div>
    );
  }

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="メインメニュー">
        <div className="brand">
          <img src="/icon.svg" alt="" width={36} height={36} />
          <span className="brand-text">
            <strong>eventor</strong>
            <span className="muted small">イベントのページ</span>
          </span>
        </div>
        <button className="btn btn-primary btn-block" onClick={() => setView({ name: 'new' })}>
          <IconPlus /> イベントを作る
        </button>
        <nav>
          <ul className="side-nav">
            <li>
              <button className="active">
                <IconCalendar />
                <span className="grow">イベント一覧</span>
              </button>
            </li>
          </ul>
        </nav>
        <ul className="side-nav side-foot">
          <li><button onClick={() => window.open('https://apps.wakalabo.net', '_blank')}><IconApps /><span className="grow">アプリ一覧</span></button></li>
          <li><button onClick={logout}><IconLogout /><span className="grow">ログアウト</span></button></li>
        </ul>
      </aside>

      <main className="main">
        <header className="page-head">
          <h1 className="page-title">イベント</h1>
          <div className="head-actions">
            <button className="btn btn-primary phone-only" onClick={() => setView({ name: 'new' })}><IconPlus /> 作る</button>
            <button className="btn btn-ghost phone-only" onClick={logout}>ログアウト</button>
          </div>
        </header>
        {!events && <p className="muted">読み込み中…</p>}
        {events?.length === 0 && (
          <section className="card ev-empty">
            <IconParty size={32} />
            <p>まだイベントはありません</p>
            <button className="btn btn-primary" onClick={() => setView({ name: 'new' })}><IconPlus /> イベントを作る</button>
          </section>
        )}
        <ul className="ev-list">
          {events?.map((ev) => (
            <li key={ev.id} className="card ev-item">
              <div className="ev-item-main">
                <p className="muted small">{dateLabel(ev.date)}{ev.meetTime && ` ${ev.meetTime} 集合`}</p>
                <h2 className="card-title">{ev.title}</h2>
                <p className="muted small">
                  部品 {ev.blocks.length} 個{ev.hiddenPages.length > 0 && ` · 隠しページ ${ev.hiddenPages.length} 個`}
                </p>
              </div>
              <div className="ev-links">
                <div className="ev-link-row">
                  <span className="ev-link-label">見るリンク</span>
                  <a className="btn btn-small" href={viewUrl(ev.key)} target="_blank" rel="noopener"><IconLink size={16} /> 開く</a>
                  <button className="btn btn-small" onClick={() => void copy(viewUrl(ev.key), '見るリンク')}><IconCopy size={16} /> コピー</button>
                  <button className="btn btn-small" onClick={() => confirm('見るリンクを作り直しますか? 今のリンクは開けなくなります') && void run(() => api.renewLink(ev.id, 'view'), '見るリンクを作り直しました。新しいリンクを送り直してください')}>作り直す</button>
                </div>
                <div className="ev-link-row">
                  <span className="ev-link-label">編集用リンク</span>
                  {ev.hasEditPasscode ? (
                    <>
                      <button className="btn btn-small" onClick={() => void copy(editUrl(ev.editKey), '編集用リンク')}><IconCopy size={16} /> コピー</button>
                      <button className="btn btn-small" onClick={() => setPassFor(ev)}>パスコード</button>
                      <button className="btn btn-small" onClick={() => confirm('編集用リンクを作り直しますか? 今のリンクは使えなくなります') && void run(() => api.renewLink(ev.id, 'edit'), '編集用リンクを作り直しました')}>作り直す</button>
                    </>
                  ) : (
                    <button className="btn btn-small" onClick={() => setPassFor(ev)}><IconLock size={16} /> パスコードを決めて使う</button>
                  )}
                </div>
              </div>
              <div className="ev-item-actions">
                <button className="btn btn-primary btn-small" onClick={() => setView({ name: 'edit', event: ev })}>編集</button>
                <button className="btn btn-small btn-danger-text" onClick={() => confirm(`「${ev.title}」を削除しますか? リンクも開けなくなります`) && void run(() => api.deleteEvent(ev.id), '削除しました')}>削除</button>
              </div>
            </li>
          ))}
        </ul>
      </main>

      {passFor && (
        <PasscodeDialog
          event={passFor}
          onClose={() => setPassFor(null)}
          onSave={(code) =>
            run(async () => {
              await api.setEditPasscode(passFor.id, code);
              setPassFor(null);
            }, code ? '編集パスコードを決めました。編集用リンクとパスコードを別々に送ってください' : '編集用リンクを使えなくしました')
          }
        />
      )}
      {toastView}
    </div>
  );
}

function PasscodeDialog({ event, onClose, onSave }: { event: EventItem; onClose: () => void; onSave: (code: string | null) => Promise<void> }) {
  const [code, setCode] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void onSave(code);
  };
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet ev-unlock" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2 className="card-title">編集パスコード</h2>
        <p className="small">
          W-SSO のアカウントがない人も、編集用リンクとこのパスコードで「{event.title}」を直せるようになります。リンクとパスコードは別々に送ってください。
        </p>
        <input className="input" autoFocus value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" aria-label="編集パスコード (4 文字以上)" placeholder="4 文字以上" />
        <div className="ev-unlock-actions">
          {event.hasEditPasscode && (
            <button type="button" className="btn btn-danger-text" onClick={() => void onSave(null)}>編集用リンクを使えなくする</button>
          )}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>閉じる</button>
          <button className="btn btn-primary" disabled={code.trim().length < 4}>決める</button>
        </div>
      </form>
    </div>
  );
}

