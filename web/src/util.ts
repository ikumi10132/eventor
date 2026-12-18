const WEEK = ['日', '月', '火', '水', '木', '金', '土'];

/** "2026-12-30" → "2026年12月30日(水)" */
export function dateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const w = WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}年${m}月${d}日(${w})`;
}

/** クリップボードにコピーする。navigator.clipboard がない古い Safari (iOS 13.3 まで) は、隠した入力欄を選択してコピーする */
export async function copyToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.opacity = '0';
  document.body.appendChild(area);
  try {
    area.select();
    area.setSelectionRange(0, text.length);
    if (!document.execCommand('copy')) throw new Error('コピーできませんでした');
  } finally {
    area.remove();
  }
}

/** この端末で開けた合言葉を覚えておく (次に開いたときも自動で隠しページを表示する) */
const passKey = (key: string) => `ev.pass.${key}`;
export function savedPassphrases(key: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(passKey(key)) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function savePassphrases(key: string, list: string[]): void {
  try {
    if (list.length) localStorage.setItem(passKey(key), JSON.stringify(list));
    else localStorage.removeItem(passKey(key));
  } catch {
    /* 保存できなくても、この画面の間は見られる */
  }
}

/** 見るページ・編集用リンクの URL */
export const viewUrl = (key: string) => `${location.origin}/e/${key}`;
export const editUrl = (key: string) => `${location.origin}/edit/${key}`;
