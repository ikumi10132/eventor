// Material Design 3 を参考にした小さな部品 (入力欄・アイコンボタン・メニュー・ダイアログ・スナックバー)
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { IconCheck } from './Icons';

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: 'text' | 'url' | 'date' | 'time' | 'password';
  multiline?: boolean;
  rows?: number;
  maxLength?: number;
  /** 入力欄の下に出す説明 */
  support?: ReactNode;
  autoFocus?: boolean;
  inputMode?: 'url' | 'text';
  autoComplete?: string;
}

/** 枠線の入力欄。ラベルは中にあり、入力すると枠の上に浮く */
export function TextField(p: TextFieldProps) {
  const id = useId();
  // 日付・時刻はブラウザが「年/月/日」を出すので、ラベルはいつも浮かせる
  const fixed = p.type === 'date' || p.type === 'time';
  const common = {
    id,
    className: 'md-input',
    value: p.value,
    maxLength: p.maxLength,
    placeholder: ' ',
    autoFocus: p.autoFocus,
    autoComplete: p.autoComplete,
  };
  return (
    <div className={`md-field${fixed ? ' md-field-fixed' : ''}${p.multiline ? ' md-field-multi' : ''}`}>
      {p.multiline ? (
        <textarea {...common} rows={p.rows ?? 4} onChange={(e) => p.onChange(e.target.value)} />
      ) : (
        <input {...common} type={p.type ?? 'text'} inputMode={p.inputMode} onChange={(e) => p.onChange(e.target.value)} />
      )}
      <label className="md-label" htmlFor={id}>{p.label}</label>
      {p.support && <p className="md-support">{p.support}</p>}
    </div>
  );
}

export function IconButton({ label, onClick, children, disabled, tone }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean; tone?: 'danger' }) {
  return (
    <button type="button" className={`md-icon-btn${tone ? ` md-icon-${tone}` : ''}`} aria-label={label} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  tone?: 'danger';
  hidden?: boolean;
}

/** ボタンを押すと開くメニュー。外を押すか Esc で閉じる */
export function Menu({ button, items, align = 'end' }: { button: (open: () => void, isOpen: boolean) => ReactNode; items: MenuItem[]; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="md-menu-anchor" ref={ref}>
      {button(() => setOpen((o) => !o), open)}
      {open && (
        <ul className={`md-menu md-menu-${align}`} role="menu">
          {items
            .filter((i) => !i.hidden)
            .map((i) => (
              <li key={i.label} role="none">
                <button
                  type="button"
                  role="menuitem"
                  className={`md-menu-item${i.tone ? ` md-menu-${i.tone}` : ''}`}
                  onClick={() => {
                    setOpen(false);
                    i.onClick();
                  }}
                >
                  {i.icon}
                  <span>{i.label}</span>
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

/** ダイアログ (角の丸い、まん中に出る四角)。スマホでは下から出る */
export function Dialog({ title, icon, children, actions, onClose }: { title: string; icon?: ReactNode; children: ReactNode; actions: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="md-scrim" onClick={onClose}>
      <div className="md-dialog" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        {icon && <div className="md-dialog-icon">{icon}</div>}
        <h2 className="md-dialog-title">{title}</h2>
        <div className="md-dialog-body">{children}</div>
        <div className="md-dialog-actions">{actions}</div>
      </div>
    </div>
  );
}

/** 画面の下に短く出るお知らせ */
export function useSnackbar() {
  const [msg, setMsg] = useState<{ text: string; error?: boolean; id: number } | null>(null);
  const show = useCallback((text: string, error = false) => {
    const id = Date.now();
    setMsg({ text, error, id });
    window.setTimeout(() => setMsg((m) => (m?.id === id ? null : m)), error ? 6000 : 3500);
  }, []);
  const view = msg && (
    <div className={`md-snackbar${msg.error ? ' md-snackbar-error' : ''}`} role="status">
      <span>{msg.text}</span>
      <button type="button" className="md-snackbar-close" onClick={() => setMsg(null)}>閉じる</button>
    </div>
  );
  return { show, view };
}

/** 選んだものに印が付く、横並びのボタン */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="md-segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'selected' : ''} onClick={() => onChange(o.value)}>
          {value === o.value && <IconCheck size={16} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
