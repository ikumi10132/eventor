import { useState } from 'react';
import type { Block, HiddenPageView, PublicEvent } from '../../../api/src/types';
import { themeClass } from '../themes';
import { dateLabel } from '../util';
import { IconCalendar, IconClock, IconClose, IconLock, IconPin, IconTicket } from './Icons';

interface Props {
  event: PublicEvent;
  /** 合言葉で開けた隠しページ (プレビューでは選んだもの) */
  hidden: HiddenPageView[];
  /** イベント名のタップ (隠し入口) */
  onTitleTap?: () => void;
  /** チェックリストのチェックを、この端末に残すための鍵 (プレビューでは残さない) */
  storageKey?: string;
  /** 隠しページの右上の「閉じる」(見る画面だけ。プレビューでは出さない) */
  onCloseHidden?: (id: string) => void;
}

/** イベントのページの見た目。見る画面と、編集画面のプレビューで同じものを使う */
export function EventView({ event, hidden, onTitleTap, storageKey, onCloseHidden }: Props) {
  return (
    <div className={`ev-shell ${themeClass(event.theme)}`}>
      <div className="ev-page">
        <header className="ev-hero">
          {/* タップしても見た目は何も変わらない (隠し入口だと分からないように) */}
          <h1 className="ev-title" onClick={onTitleTap}>
            {event.title || 'イベント名'}
          </h1>
          <ul className="ev-facts">
            {event.date && (
              <li>
                <IconCalendar />
                <span>{dateLabel(event.date)}</span>
              </li>
            )}
            {(event.meetTime || event.meetPlace) && (
              <li>
                <IconClock />
                <span>
                  集合 {event.meetTime && <strong>{event.meetTime}</strong>} {event.meetPlace}
                </span>
              </li>
            )}
          </ul>
          {event.mapUrl && (
            <a className="md-btn ev-map" href={event.mapUrl} target="_blank" rel="noopener noreferrer">
              <IconPin /> 場所を地図で開く
            </a>
          )}
        </header>

        {hidden.map((p) => (
          <section key={p.id} className="ev-secret" aria-label={p.title || '隠しページ'}>
            <div className="ev-secret-top">
              <p className="ev-secret-head">
                <IconLock /> {p.title || '内緒'}
              </p>
              {onCloseHidden && (
                <button type="button" className="ev-secret-close" onClick={() => onCloseHidden(p.id)} aria-label="隠しページを閉じる" title="閉じる">
                  <IconClose />
                </button>
              )}
            </div>
            <Blocks blocks={p.blocks} storageKey={storageKey && `${storageKey}.${p.id}`} />
          </section>
        ))}

        <Blocks blocks={event.blocks} storageKey={storageKey} />
      </div>
    </div>
  );
}

function Blocks({ blocks, storageKey }: { blocks: Block[]; storageKey?: string }) {
  return (
    <>
      {blocks.map((b) => (
        <BlockView key={b.id} block={b} storageKey={storageKey && `${storageKey}.${b.id}`} />
      ))}
    </>
  );
}

export function BlockView({ block, storageKey }: { block: Block; storageKey?: string }) {
  switch (block.type) {
    case 'heading':
      return <h2 className={`ev-heading ev-heading-${block.size}`}>{block.text}</h2>;
    case 'divider':
      return <hr className="ev-divider" />;
    case 'button':
      return (
        <a className="md-btn ev-button" href={block.url} target="_blank" rel="noopener noreferrer">
          {block.label}
        </a>
      );
    case 'ticket':
      return (
        <section className="ev-block ev-ticket">
          <div className="ev-ticket-icon" aria-hidden="true">
            <IconTicket size={28} />
          </div>
          {block.title && <h2 className="ev-block-title">{block.title}</h2>}
          {block.note && <p className="ev-body">{block.note}</p>}
          <a className="md-btn ev-button" href={block.url} target="_blank" rel="noopener noreferrer">
            {block.label}
          </a>
        </section>
      );
    case 'image':
      return (
        <figure className="ev-image">
          <img src={block.src} alt={block.alt} loading="lazy" />
          {block.caption && <figcaption>{block.caption}</figcaption>}
        </figure>
      );
    case 'section':
      return (
        <section className="ev-block">
          {block.title && <h2 className="ev-block-title">{block.title}</h2>}
          {block.body && <p className="ev-body">{block.body}</p>}
        </section>
      );
    case 'teams':
      return (
        <section className="ev-block">
          {block.title && <h2 className="ev-block-title">{block.title}</h2>}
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
    case 'timeline':
      return (
        <section className="ev-block">
          {block.title && <h2 className="ev-block-title">{block.title}</h2>}
          <ol className="ev-timeline">
            {block.items.map((it, i) => (
              <li key={i}>
                <span className="ev-time">{it.time}</span>
                <span className="ev-time-text">{it.text}</span>
              </li>
            ))}
          </ol>
        </section>
      );
    case 'checklist':
      return <Checklist title={block.title} items={block.items} storageKey={storageKey} />;
  }
}

/** チェックは見る人の端末にだけ残る (ほかの人とは共有しない) */
function Checklist({ title, items, storageKey }: { title: string; items: string[]; storageKey?: string }) {
  const key = storageKey && `ev.check.${storageKey}`;
  const [checked, setChecked] = useState<string[]>(() => {
    if (!key) return [];
    try {
      return JSON.parse(localStorage.getItem(key) ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  const toggle = (item: string) => {
    const next = checked.includes(item) ? checked.filter((c) => c !== item) : [...checked, item];
    setChecked(next);
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* 残せなくても、この画面の間はチェックできる */
    }
  };
  return (
    <section className="ev-block">
      {title && <h2 className="ev-block-title">{title}</h2>}
      <ul className="ev-checklist">
        {items.map((it, i) => (
          <li key={i}>
            <label>
              <input type="checkbox" checked={checked.includes(it)} onChange={() => toggle(it)} />
              <span>{it}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
