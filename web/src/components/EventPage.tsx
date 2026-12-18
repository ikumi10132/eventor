import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Block, PublicEvent, SecretContent } from '../../../api/src/types';
import { ApiError, publicApi } from '../api';
import { dateLabel, savedPassphrase, savePassphrase } from '../util';
import { IconCalendar, IconClock, IconLock, IconPin } from './Icons';

/** 続けてタップする回数と、その間隔の上限 */
const TAPS = 5;
const TAP_GAP_MS = 700;

/**
 * イベントのページ (/e/<key>)。ログインなしで見られる。
 * サプライズは、イベント名を 5 回続けてタップ → 合言葉 で開く (画面には入口を出さない)
 */
export function EventPage({ eventKey }: { eventKey: string }) {
  const [ev, setEv] = useState<PublicEvent | null>(null);
  const [error, setError] = useState('');
  const [secret, setSecret] = useState<SecretContent | null>(null);
  const [asking, setAsking] = useState(false);
  const taps = useRef({ count: 0, last: 0 });

  useEffect(() => {
    publicApi.event(eventKey).then(
      (e) => {
        setEv(e);
        document.title = e.title;
      },
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
    // 前に合言葉で開けた端末は、自動でサプライズも出す (合言葉が変わっていたら忘れる)
    const saved = savedPassphrase(eventKey);
    if (saved) {
      publicApi.unlock(eventKey, saved).then(setSecret, (e: unknown) => {
        if (e instanceof ApiError && e.status === 403) savePassphrase(eventKey, null);
      });
    }
  }, [eventKey]);

  const onTitleTap = () => {
    if (secret) return;
    const now = Date.now();
    const t = taps.current;
    t.count = now - t.last < TAP_GAP_MS ? t.count + 1 : 1; // 間があいたら数え直す
    t.last = now;
    if (t.count >= TAPS) {
      t.count = 0;
      setAsking(true);
    }
  };

  if (error) {
    return (
      <div className="center">
        <p className="error-text">{error}</p>
      </div>
    );
  }
  if (!ev) return <div className="center muted">読み込み中…</div>;

  return (
    <div className="ev-page">
      <header className="ev-hero">
        {/* タップしても見た目は何も変わらない (隠し入口だと分からないように) */}
        <h1 className="ev-title" onClick={onTitleTap}>
          {ev.title}
        </h1>
        <ul className="ev-facts">
          <li>
            <IconCalendar />
            <span>{dateLabel(ev.date)}</span>
          </li>
          {(ev.meetTime || ev.meetPlace) && (
            <li>
              <IconClock />
              <span>
                集合 {ev.meetTime && <strong>{ev.meetTime}</strong>} {ev.meetPlace}
              </span>
            </li>
          )}
        </ul>
        {ev.mapUrl && (
          <a className="btn btn-primary ev-map" href={ev.mapUrl} target="_blank" rel="noopener noreferrer">
            <IconPin /> 場所を地図で開く
          </a>
        )}
      </header>

      {secret && (
        <section className="ev-secret" aria-label="サプライズ">
          <p className="ev-secret-head">
            <IconLock /> {secret.secretTitle || 'サプライズ (内緒)'}
          </p>
          {secret.secretBlocks.map((b) => (
            <BlockView key={b.id} block={b} />
          ))}
        </section>
      )}

      {ev.blocks.map((b) => (
        <BlockView key={b.id} block={b} />
      ))}

      {asking && (
        <Unlock
          eventKey={eventKey}
          onClose={() => setAsking(false)}
          onOpen={(s) => {
            setSecret(s);
            setAsking(false);
            window.scrollTo({ top: 0 });
          }}
        />
      )}
    </div>
  );
}

export function BlockView({ block }: { block: Block }) {
  if (block.type === 'teams') {
    return (
      <section className="card ev-block">
        {block.title && <h2 className="card-title">{block.title}</h2>}
        <div className="ev-teams">
          {block.teams.map((t, i) => (
            <div key={i} className="ev-team">
              <p className="ev-team-name">{t.name}</p>
              <ul>
                {t.members.map((m, j) => (
                  <li key={j}>{m}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    );
  }
  return (
    <section className="card ev-block">
      {block.title && <h2 className="card-title">{block.title}</h2>}
      {block.body && <p className="ev-body">{block.body}</p>}
    </section>
  );
}

function Unlock({ eventKey, onClose, onOpen }: { eventKey: string; onClose: () => void; onOpen: (s: SecretContent) => void }) {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const s = await publicApi.unlock(eventKey, pass);
      savePassphrase(eventKey, pass);
      onOpen(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet ev-unlock" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2 className="card-title">合言葉</h2>
        <input className="input" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" aria-label="合言葉" />
        {error && <p className="error-text">{error}</p>}
        <div className="ev-unlock-actions">
          <button type="button" className="btn" onClick={onClose}>閉じる</button>
          <button className="btn btn-primary" disabled={busy || !pass.trim()}>開く</button>
        </div>
      </form>
    </div>
  );
}
