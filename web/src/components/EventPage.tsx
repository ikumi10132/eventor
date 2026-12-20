import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { HiddenPageView, PublicEvent } from '../../../api/src/types';
import { ApiError, publicApi } from '../api';
import { savedPassphrases, savePassphrases } from '../util';
import { EventView } from './EventView';

/** 続けてタップするときの、1 回ごとの間隔の上限 */
const TAP_GAP_MS = 700;

/**
 * イベントのページ (/e/<key>)。ログインなしで見られる。
 * 隠しページは、イベント名を決まった回数続けてタップ → 合言葉 で開く (画面には入口を出さない)
 */
export function EventPage({ eventKey }: { eventKey: string }) {
  const [ev, setEv] = useState<PublicEvent | null>(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState<HiddenPageView[]>([]);
  /** 隠しページを開けた合言葉 (閉じるときに、この端末から忘れるため) */
  const passOf = useRef(new Map<string, string>());
  const [asking, setAsking] = useState(false);
  const taps = useRef({ count: 0, last: 0 });

  const addPages = (pages: HiddenPageView[], pass: string) => {
    for (const p of pages) passOf.current.set(p.id, pass);
    setHidden((cur) => [...cur, ...pages.filter((p) => !cur.some((c) => c.id === p.id))]);
  };

  /** 閉じる: 同じ合言葉で開いたページをまとめて閉じ、この端末の控えからも消す (次は合言葉がいる) */
  const closeHidden = (id: string) => {
    if (!confirm('この隠しページを閉じますか？\nもう一度見るときは、合言葉の入力が必要です。')) return;
    const pass = passOf.current.get(id);
    const ids = new Set([...passOf.current].filter(([, v]) => pass !== undefined && v === pass).map(([k]) => k));
    ids.add(id);
    setHidden((cur) => cur.filter((p) => !ids.has(p.id)));
    if (pass !== undefined) savePassphrases(eventKey, savedPassphrases(eventKey).filter((p) => p !== pass));
  };

  useEffect(() => {
    publicApi.event(eventKey).then(
      (e) => {
        setEv(e);
        document.title = e.title;
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
    // 前に合言葉で開けた端末は、自動で隠しページも出す (合言葉が変わっていたら忘れる)
    const saved = savedPassphrases(eventKey);
    for (const pass of saved) {
      publicApi.unlock(eventKey, pass).then(
        (r) => addPages(r.pages, pass),
        (e: unknown) => {
          if (e instanceof ApiError && e.status === 403) savePassphrases(eventKey, savedPassphrases(eventKey).filter((p) => p !== pass));
        },
      );
    }
  }, [eventKey]);

  const onTitleTap = () => {
    if (!ev) return;
    const now = Date.now();
    const t = taps.current;
    t.count = now - t.last < TAP_GAP_MS ? t.count + 1 : 1; // 間があいたら数え直す
    t.last = now;
    if (t.count >= ev.entranceTaps) {
      t.count = 0;
      setAsking(true);
    }
  };

  if (error) {
    return (
      <div className="center">
        <p className="md-error-text">{error}</p>
      </div>
    );
  }
  if (!ev) return <div className="center md-body-muted">読み込み中…</div>;

  return (
    <>
      <EventView event={ev} hidden={hidden} onTitleTap={onTitleTap} storageKey={eventKey} onCloseHidden={closeHidden} />
      {asking && (
        <Unlock
          eventKey={eventKey}
          onClose={() => setAsking(false)}
          onOpen={(pages, pass) => {
            addPages(pages, pass);
            savePassphrases(eventKey, [...new Set([...savedPassphrases(eventKey), pass])]);
            setAsking(false);
            window.scrollTo({ top: 0 });
          }}
        />
      )}
    </>
  );
}

function Unlock({ eventKey, onClose, onOpen }: { eventKey: string; onClose: () => void; onOpen: (p: HiddenPageView[], pass: string) => void }) {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await publicApi.unlock(eventKey, pass);
      onOpen(r.pages, pass);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="md-scrim" onClick={onClose}>
      <form className="md-dialog ev-unlock" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2 className="md-dialog-title">合言葉</h2>
        <input className="md-input md-input-plain" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" aria-label="合言葉" />
        {error && <p className="md-error-text">{error}</p>}
        <div className="md-dialog-actions">
          <button type="button" className="md-btn md-text" onClick={onClose}>閉じる</button>
          <button className="md-btn md-text" disabled={busy || !pass.trim()}>開く</button>
        </div>
      </form>
    </div>
  );
}
