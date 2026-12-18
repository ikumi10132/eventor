import { useCallback, useEffect, useState } from 'react';
import type { EventInput, EventItem } from '../../api/src/types';
import { api, AuthError } from './api';
import { Editor } from './components/Editor';
import { EventPage } from './components/EventPage';
import { IconApps, IconCalendar, IconCopy, IconLink, IconLogout, IconParty, IconPlus } from './components/Icons';
import { getConfig, loadConfig } from './config';
import { copyToClipboard, dateLabel, pageUrl } from './util';
import { initLog, logView } from './wakalabo-log';
import { getAccessToken, handleRedirect, isLoggedIn, login, logout } from './wsso-client';

type Phase = { name: 'loading' } | { name: 'login' } | { name: 'ready' } | { name: 'error'; message: string };

/** /e/<key> はイベントのページ (ログイン不要)、それ以外は管理画面 (W-SSO) */
const pageKey = () => location.pathname.match(/^\/e\/([A-Za-z0-9_-]{16})\/?$/)?.[1];

export function App() {
  const [phase, setPhase] = useState<Phase>({ name: 'loading' });
  const key = pageKey();

  useEffect(() => {
    (async () => {
      try {
        await loadConfig();
        if (key) return setPhase({ name: 'ready' });
        handleRedirect();
        setPhase(isLoggedIn() ? { name: 'ready' } : { name: 'login' });
      } catch (e) {
        setPhase({ name: 'error', message: e instanceof Error ? e.message : String(e) });
      }
    })();
  }, [key]);

  if (phase.name === 'loading') return <div className="center muted">読み込み中…</div>;
  if (phase.name === 'error') {
    return (
      <div className="center">
        <p className="error-text">{phase.message}</p>
        <button className="btn" onClick={() => location.reload()}>再読み込み</button>
      </div>
    );
  }
  if (key) return <EventPage eventKey={key} />;
  if (location.pathname.startsWith('/e/')) {
    return (
      <div className="center">
        <p className="error-text">このイベントのページは見つかりません。リンクを確かめてください</p>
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
      </div>
    );
  }
  return <Admin onAuthError={() => setPhase({ name: 'login' })} />;
}

type View = { name: 'list' } | { name: 'new' } | { name: 'edit'; event: EventItem };

function Admin({ onAuthError }: { onAuthError: () => void }) {
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [view, setView] = useState<View>({ name: 'list' });
  const [toastMsg, setToastMsg] = useState<{ text: string; error?: boolean } | null>(null);

  // 共通のログ (どの画面を開いたか・画面のエラー)。apps.wakalabo.net の「ログ」で見られる
  useEffect(() => initLog({ url: getConfig().logUrl, app: 'eventor', getToken: getAccessToken }), []);
  useEffect(() => logView(view.name === 'list' ? 'イベント一覧' : view.name === 'new' ? 'イベントを作る' : 'イベントを直す'), [view.name]);

  const toast = useCallback((text: string, error = false) => {
    setToastMsg({ text, error });
    window.setTimeout(() => setToastMsg((t) => (t?.text === text ? null : t)), 3500);
  }, []);
  const handleError = useCallback(
    (e: unknown) => {
      if (e instanceof AuthError) return onAuthError();
      toast(e instanceof Error ? e.message : String(e), true);
    },
    [onAuthError, toast],
  );
  const reload = useCallback(() => api.events().then(setEvents, handleError), [handleError]);
  useEffect(() => void reload(), [reload]);

  const save = async (input: EventInput) => {
    try {
      if (view.name === 'edit') await api.updateEvent(view.event.id, input);
      else await api.createEvent(input);
      toast('保存しました');
      setView({ name: 'list' });
      window.scrollTo({ top: 0 });
      await reload();
    } catch (e) {
      handleError(e);
    }
  };
  const copy = async (ev: EventItem) => {
    try {
      await copyToClipboard(pageUrl(ev.key));
      toast('リンクをコピーしました');
    } catch {
      toast('コピーできませんでした', true);
    }
  };
  const renew = async (ev: EventItem) => {
    if (!confirm(`「${ev.title}」のリンクを作り直しますか? 今のリンクは開けなくなります`)) return;
    try {
      await api.renewLink(ev.id);
      toast('リンクを作り直しました。新しいリンクを送り直してください');
      await reload();
    } catch (e) {
      handleError(e);
    }
  };
  const remove = async (ev: EventItem) => {
    if (!confirm(`「${ev.title}」を削除しますか? リンクも開けなくなります`)) return;
    try {
      await api.deleteEvent(ev.id);
      toast('削除しました');
      await reload();
    } catch (e) {
      handleError(e);
    }
  };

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
              <button className={view.name === 'list' ? 'active' : ''} onClick={() => setView({ name: 'list' })}>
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
        {view.name === 'list' && (
          <>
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
                      項目 {ev.blocks.length} 個{ev.secretBlocks.length > 0 && ` · サプライズ ${ev.secretBlocks.length} 個 (${ev.hasPassphrase ? '合言葉あり' : '合言葉なし: 誰にも見えない'})`}
                    </p>
                  </div>
                  <div className="ev-item-actions">
                    <a className="btn btn-small" href={pageUrl(ev.key)} target="_blank" rel="noopener"><IconLink size={16} /> ページを開く</a>
                    <button className="btn btn-small" onClick={() => void copy(ev)}><IconCopy size={16} /> リンクをコピー</button>
                    <button className="btn btn-small" onClick={() => setView({ name: 'edit', event: ev })}>直す</button>
                    <button className="btn btn-small" onClick={() => void renew(ev)}>リンクを作り直す</button>
                    <button className="btn btn-small btn-danger-text" onClick={() => void remove(ev)}>削除</button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {view.name === 'new' && <Editor onCancel={() => setView({ name: 'list' })} onSave={save} />}
        {view.name === 'edit' && <Editor key={view.event.id} event={view.event} onCancel={() => setView({ name: 'list' })} onSave={save} />}
      </main>

      {toastMsg && <div className={`toast${toastMsg.error ? ' toast-error' : ''}`} role="status">{toastMsg.text}</div>}
    </div>
  );
}
