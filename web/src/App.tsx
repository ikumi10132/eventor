import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { EventItem } from '../../api/src/types';
import { api, AuthError, editApi } from './api';
import { Editor } from './components/Editor';
import { EventPage } from './components/EventPage';
import { IconApps, IconCopy, IconEdit, IconEye, IconKey, IconLink, IconLock, IconLogout, IconMore, IconParty, IconPlus, IconRefresh, IconShare, IconTrash } from './components/Icons';
import { Dialog, IconButton, Menu, TextField, useSnackbar } from './components/md';
import { getConfig, loadConfig } from './config';
import { COLOR_SWATCH } from './themes';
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

  if (phase.name === 'loading') return <div className="center md-body-muted">読み込み中…</div>;
  if (phase.name === 'error') {
    return (
      <div className="center">
        <p className="md-error-text">{phase.message}</p>
        <button className="md-btn md-outlined" onClick={() => location.reload()}>再読み込み</button>
      </div>
    );
  }
  if (r.kind === 'view') return <EventPage eventKey={r.key} />;
  if (r.kind === 'edit') return <EditLink editKey={r.key} />;
  if (r.kind === 'missing') {
    return (
      <div className="center">
        <p className="md-error-text">このページは見つかりません。リンクを確かめてください</p>
      </div>
    );
  }
  if (phase.name === 'login') {
    return (
      <div className="center">
        <div className="md-hero-card">
          <img src="/icon.svg" alt="" width={64} height={64} className="md-hero-logo" />
          <h1 className="md-headline">eventor</h1>
          <p className="md-body-muted">イベントのページを、部品を並べて作る</p>
          <button className="md-btn md-filled md-btn-wide" onClick={() => login()}>W-SSO でログイン</button>
          <p className="md-support-text">W-SSO のアカウントがない人は、作った人から編集用リンクと編集パスコードをもらってください</p>
        </div>
      </div>
    );
  }
  return <Admin onAuthError={() => setPhase({ name: 'login' })} />;
}

// ---------- 編集用リンク (W-SSO なし、編集パスコード) ----------

const PASS_KEY = (key: string) => `ev.editpass.${key}`;

function EditLink({ editKey }: { editKey: string }) {
  const { show, view } = useSnackbar();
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
        <form className="md-hero-card" onSubmit={submit}>
          <span className="md-hero-icon"><IconLock size={28} /></span>
          <h1 className="md-headline">編集パスコード</h1>
          <p className="md-body-muted">このイベントを直すには、作った人から教えてもらった編集パスコードを入れてください</p>
          <TextField label="編集パスコード" value={passcode} onChange={setPasscode} autoFocus autoComplete="off" />
          {error && <p className="md-error-text">{error}</p>}
          <button className="md-btn md-filled md-btn-wide" disabled={busy || !passcode.trim()}>{busy ? '確かめています…' : '開く'}</button>
        </form>
      </div>
    );
  }
  return (
    <>
      <Editor
        event={ev}
        save={(input, updatedAt) => editApi.save(editKey, passcode, input, updatedAt ?? ev.updatedAt)}
        getUpload={() => editApi.imageUpload(editKey, passcode)}
        onClose={() => window.open(viewUrl(ev.key), '_self')}
        onError={(e) => show(e instanceof Error ? e.message : String(e), true)}
        onSaved={show}
        badge="編集用リンク"
      />
      {view}
    </>
  );
}

// ---------- 管理画面 (W-SSO) ----------

type View = { name: 'list' } | { name: 'new' } | { name: 'edit'; event: EventItem };

function Admin({ onAuthError }: { onAuthError: () => void }) {
  const { show, view: snackbar } = useSnackbar();
  const [events, setEvents] = useState<EventItem[] | null>(null);
  const [view, setView] = useState<View>({ name: 'list' });
  const [passFor, setPassFor] = useState<EventItem | null>(null);

  // 共通のログ (どの画面を開いたか・画面のエラー)。apps.wakalabo.net の「ログ」で見られる
  useEffect(() => initLog({ url: getConfig().logUrl, app: 'eventor', getToken: getAccessToken }), []);
  useEffect(() => logView(view.name === 'list' ? 'イベント一覧' : view.name === 'new' ? 'イベントを作る' : 'イベントを直す'), [view.name]);

  const handleError = useCallback(
    (e: unknown) => {
      if (e instanceof AuthError) return onAuthError();
      show(e instanceof Error ? e.message : String(e), true);
    },
    [onAuthError, show],
  );
  const reload = useCallback(() => api.events().then(setEvents, handleError), [handleError]);
  useEffect(() => void reload(), [reload]);

  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      show(msg);
      await reload();
    } catch (e) {
      handleError(e);
    }
  };
  const copy = async (url: string, what: string) => {
    try {
      await copyToClipboard(url);
      show(`${what}をコピーしました`);
    } catch {
      show('コピーできませんでした', true);
    }
  };

  if (view.name !== 'list') {
    const current = view.name === 'edit' ? view.event : undefined;
    return (
      <>
        <Editor
          key={current?.id ?? 'new'}
          event={current}
          save={async (input, updatedAt) => {
            if (!current) {
              const created = await api.createEvent(input);
              setView({ name: 'edit', event: created }); // 続けて直せるように (画像も足せる)
              return created;
            }
            return api.saveEvent(current.id, input, updatedAt ?? current.updatedAt);
          }}
          getUpload={current ? () => api.imageUpload(current.id) : undefined}
          onClose={() => {
            setView({ name: 'list' });
            void reload();
          }}
          onError={handleError}
          onSaved={show}
        />
        {snackbar}
      </>
    );
  }

  return (
    <div className="md-app">
      <header className="md-top-bar">
        <img src="/icon.svg" alt="" width={32} height={32} className="md-top-logo" />
        <span className="md-top-headline">eventor</span>
        <span className="grow" />
        <IconButton label="アプリ一覧 (apps.wakalabo.net)" onClick={() => window.open('https://apps.wakalabo.net', '_blank')}><IconApps /></IconButton>
        <IconButton label="ログアウト" onClick={logout}><IconLogout /></IconButton>
      </header>

      <main className="md-main">
        <h1 className="md-display">イベント</h1>
        {!events && <p className="md-body-muted">読み込み中…</p>}
        {events?.length === 0 && (
          <div className="md-empty">
            <span className="md-hero-icon"><IconParty size={32} /></span>
            <p className="md-title">まだイベントはありません</p>
            <p className="md-body-muted">右下の「イベントを作る」から始めます</p>
          </div>
        )}
        <ul className="ev-cards">
          {events?.map((ev) => (
            <li key={ev.id} className="ev-card">
              <div className="ev-card-band" style={{ background: COLOR_SWATCH[ev.theme.color] }} />
              <button type="button" className="ev-card-main" onClick={() => setView({ name: 'edit', event: ev })}>
                <span className="md-label-muted">{dateLabel(ev.date)}{ev.meetTime && ` · ${ev.meetTime} 集合`}</span>
                <span className="ev-card-title">{ev.title}</span>
                <span className="ev-card-chips">
                  <span className="md-assist">部品 {ev.blocks.length}</span>
                  {ev.hiddenPages.length > 0 && <span className="md-assist"><IconLock size={14} /> 隠しページ {ev.hiddenPages.length}</span>}
                  {ev.hasEditPasscode && <span className="md-assist"><IconKey size={14} /> 編集用リンク</span>}
                </span>
              </button>
              <div className="ev-card-actions">
                <button className="md-btn md-tonal" onClick={() => setView({ name: 'edit', event: ev })}><IconEdit size={18} /> 編集</button>
                <a className="md-btn md-text" href={viewUrl(ev.key)} target="_blank" rel="noopener"><IconEye size={18} /> 見る</a>
                <span className="grow" />
                <Menu
                  button={(toggle) => <IconButton label="共有" onClick={toggle}><IconShare /></IconButton>}
                  items={[
                    { label: '見るリンクをコピー', icon: <IconLink />, onClick: () => void copy(viewUrl(ev.key), '見るリンク') },
                    { label: '編集用リンクをコピー', icon: <IconCopy />, onClick: () => void copy(editUrl(ev.editKey), '編集用リンク'), hidden: !ev.hasEditPasscode },
                    { label: '編集用リンクを使う', icon: <IconKey />, onClick: () => setPassFor(ev), hidden: ev.hasEditPasscode },
                  ]}
                />
                <Menu
                  button={(toggle) => <IconButton label="そのほか" onClick={toggle}><IconMore /></IconButton>}
                  items={[
                    { label: '編集パスコードを変える', icon: <IconKey />, onClick: () => setPassFor(ev), hidden: !ev.hasEditPasscode },
                    {
                      label: '見るリンクを作り直す',
                      icon: <IconRefresh />,
                      onClick: () => confirm('見るリンクを作り直しますか? 今のリンクは開けなくなります') && void run(() => api.renewLink(ev.id, 'view'), '見るリンクを作り直しました。新しいリンクを送り直してください'),
                    },
                    {
                      label: '編集用リンクを作り直す',
                      icon: <IconRefresh />,
                      hidden: !ev.hasEditPasscode,
                      onClick: () => confirm('編集用リンクを作り直しますか? 今のリンクは使えなくなります') && void run(() => api.renewLink(ev.id, 'edit'), '編集用リンクを作り直しました'),
                    },
                    {
                      label: '削除',
                      icon: <IconTrash />,
                      tone: 'danger',
                      onClick: () => confirm(`「${ev.title}」を削除しますか? リンクも開けなくなります`) && void run(() => api.deleteEvent(ev.id), '削除しました'),
                    },
                  ]}
                />
              </div>
            </li>
          ))}
        </ul>
      </main>

      <button className="md-fab" onClick={() => setView({ name: 'new' })}>
        <IconPlus size={24} /> イベントを作る
      </button>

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
      {snackbar}
    </div>
  );
}

function PasscodeDialog({ event, onClose, onSave }: { event: EventItem; onClose: () => void; onSave: (code: string | null) => Promise<void> }) {
  const [code, setCode] = useState('');
  return (
    <Dialog
      title="編集パスコード"
      icon={<IconKey size={24} />}
      onClose={onClose}
      actions={
        <>
          {event.hasEditPasscode && (
            <button type="button" className="md-btn md-text md-danger-text" onClick={() => void onSave(null)}>使えなくする</button>
          )}
          <span className="grow" />
          <button type="button" className="md-btn md-text" onClick={onClose}>閉じる</button>
          <button type="button" className="md-btn md-text" disabled={code.trim().length < 4} onClick={() => void onSave(code)}>決める</button>
        </>
      }
    >
      <p className="md-body-muted">
        W-SSO のアカウントがない人も、編集用リンクとこのパスコードで「{event.title}」を直せるようになります。リンクとパスコードは別々に送ってください。
      </p>
      <TextField label="編集パスコード (4 文字以上)" value={code} onChange={setCode} autoFocus autoComplete="off" />
    </Dialog>
  );
}
