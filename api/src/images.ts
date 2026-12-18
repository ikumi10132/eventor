// 画像のアップロード。画面から S3 に直接送るための、署名付きの POST を作る。
// - 受け付けるのは JPEG だけ (画面で縮小・変換してから送る。写真の位置情報もこのときに消える)
// - 大きさは 5 MB まで、置き場所はこのイベントの /img/<イベント>/ の下だけ、署名は 5 分で切れる
// - 画像は CloudFront の /img/* から配る。場所 (乱数) を知らないと見られない
import { randomBytes } from 'node:crypto';
import { S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import type { ImageUpload } from './types.js';

const BUCKET = process.env.IMAGE_BUCKET ?? '';
const s3 = new S3Client({});
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export async function imageUpload(eventId: string): Promise<ImageUpload> {
  const key = `img/${eventId}/${randomBytes(12).toString('base64url')}.jpg`;
  const post = await createPresignedPost(s3, {
    Bucket: BUCKET,
    Key: key,
    Conditions: [
      ['content-length-range', 1, MAX_IMAGE_BYTES],
      ['eq', '$Content-Type', 'image/jpeg'],
    ],
    Fields: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' },
    Expires: 300,
  });
  return { url: post.url, fields: post.fields, src: `/${key}` };
}
