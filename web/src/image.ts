// 画像のアップロード。端末で縮小して JPEG にしてから、S3 に直接送る。
// 描き直すので、写真に入っている位置情報 (GPS) などは消える
import type { ImageUpload } from '../../api/src/types';

const MAX_SIDE = 1600;
const QUALITY = 0.82;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('画像を読み込めませんでした (JPEG・PNG などを選んでください)'));
    };
    img.src = url;
  });
}

/** 長い辺を 1600px までに縮小した JPEG */
export async function toJpeg(file: File): Promise<Blob> {
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('この端末では画像を変換できません');
  ctx.fillStyle = '#ffffff'; // 透明な部分は白にする
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('画像を変換できませんでした'))), 'image/jpeg', QUALITY));
}

/** 縮小して、署名付き POST で S3 に送る。ページで使う場所 (src) を返す */
export async function uploadImage(file: File, getUpload: () => Promise<ImageUpload>): Promise<string> {
  const jpeg = await toJpeg(file);
  const up = await getUpload();
  const form = new FormData();
  for (const [k, v] of Object.entries(up.fields)) form.append(k, v);
  form.append('file', jpeg, 'image.jpg');
  const res = await fetch(up.url, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`画像をアップロードできませんでした (${res.status})`);
  return up.src;
}
