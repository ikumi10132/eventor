# eventor

イベントのページを作るアプリです。イベントごとに、集合・場所・ゲームのルール・チーム分けなどを 1 ページにまとめ、参加者にリンクで共有します。

```
[参加者のスマホ] ─▶ CloudFront ─┬─▶ S3 (画面)
                                ├─▶ /img/* ─▶ S3 (画像、非公開)
                                └─▶ /api/* ─▶ API Gateway ─▶ Lambda ─▶ DynamoDB
[作る人] W-SSO でログイン (apps.wakalabo.net)
```

| ディレクトリ | 内容 |
|---|---|
| `api/` | Lambda (TypeScript)。イベントの保存・公開ページ・合言葉 |
| `web/` | 画面 (React + Vite)。管理画面 `/` とイベントのページ `/e/<key>` |
| `infra/` | AWS CDK。S3 (画面・画像) / CloudFront / API Gateway / Lambda / DynamoDB |

## 使い方

1. 管理画面 (`/`) に W-SSO でログインし、「イベントを作る」
2. 左で部品を組み立てると、右 (スマホは「プレビュー」) にでき上がりが出る。保存すると続けて直せる
3. 一覧の「見るリンク」をコピーして参加者に送る。ログインなしで見られる

| 部品 | 内容 |
|---|---|
| 大きな見出し | 大・中の 2 つの大きさ |
| 文章 | 見出しと文章 (ゲームのルールなど) |
| チーム分け | メンバーは 1 行に 1 人 (貼り付けやすい) |
| タイムテーブル | 時刻と予定 |
| チェックリスト | 持ち物など。チェックは見る人の端末にだけ残る |
| ボタン | リンク (https だけ) |
| 区切り線 | |
| 画像 | 端末で縮小して送る (写真の位置情報も消える)。イベントを一度保存してから足せる |

- テーマ: 色 8 種類 × 背景 4 種類 (無地・グラデーション・水玉・紙吹雪)
- 見るリンクの `/e/` のあとは推測できない乱数。検索エンジンにも出さない。広まりすぎたら「作り直す」

### 隠しページ (合言葉)

- 隠しページはいくつでも作れ、それぞれに合言葉を決める (例:「主役以外」「幹事だけ」)。入れた合言葉に合うページだけが開く
- 入口: 見るページで**イベント名を続けてタップ** (回数は 3〜10 回で選べる。最初は 5 回)。画面には入口を出さないので、ふつうに開いた人には隠しページがあることも分からない
- ふつうのページの応答には、隠しページの中身もあるかどうかも入らない。「管理用の名前」は見る人には一切出ない
- 合言葉は全角・半角、大文字・小文字を区別しない。保存するのはハッシュだけ。間違いは 15 分に 5 回まで (送り元ごと)
- 一度開けた端末は、次からも自動で出る (見せたくない人に画面を見られないよう注意)
- **合言葉は、見せたくない人がいないところで伝える**

### 編集用リンク (W-SSO のアカウントがない人も直せる)

1. 一覧の「編集用リンク」で「パスコードを決めて使う」(4 文字以上)
2. 「コピー」した編集用リンクと、パスコードを**別々に**送る
3. 受け取った人は、リンクを開いてパスコードを入れると、同じ編集画面で直せる

- パスコードがないと開けない。間違いは 15 分に 5 回まで。リンクが広まったら「作り直す」、使わなくなったら「編集用リンクを使えなくする」
- 編集用リンクからは、パスコードの変更・リンクの作り直し・削除はできない (W-SSO でログインした人だけ)
- 2 人が同時に直して保存したときは、後から保存した人に「ほかの人が先に保存しました」と出る (前の人の変更を消さない)
- 作る・消す・パスコードを決めることができるのは、W-SSO の admin か app-eventor グループの人 (ダッシュボードの「ユーザー管理」で設定)

## デプロイ (CloudShell)

前提: wakalabo-apps (W-SSO・ログ) を先にデプロイしておく。

AWS コンソールの CloudShell に貼り付けます。

```bash
source ~/.nvm/nvm.sh && nvm use 22 >/dev/null \
  && cd /tmp && rm -rf eventor && git clone --depth 1 https://github.com/ikumi10132/eventor.git && cd eventor \
  && npm ci && npm run build && cd infra && npx cdk deploy Eventor --require-approval never
```

(`nvm: command not found` と出たら、先に `curl -so- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash && source ~/.nvm/nvm.sh && nvm install 22`)

- 独自ドメイン `eventor.wakalabo.net` と証明書 (us-east-1 の ACM) は `infra/cdk.json` の context に書いてあります
- 初回だけ、お名前.com の DNS に CNAME を追加します: ホスト名 `eventor` → `Eventor.CloudFrontDomain` の値
- wakalabo-apps の `shared/apps.ts` には `https://eventor.wakalabo.net` で登録済みです (W-SSO はここにしかログイン後に戻らない)

## 開発

```bash
npm ci
npm run typecheck
npm test      # API のテスト (DynamoDB はメモリ上の簡易版に差し替え)
npm run dev   # http://localhost:5173 (web/public/config.json が必要。config.example.json を参考に)
```

localhost:5173 からの API の呼び出しは本番では許可していません。開発するときだけ `cdk deploy` に `-c localDev=true` を付けてデプロイしてください (終わったら付けずにデプロイし直す)。

## 費用

- DynamoDB はオンデマンド。イベントの数件なら月 0 円に近い
- 画像は S3 (縮小してから保存するので 1 枚数百 KB)。数十枚なら月 1 円未満
- Lambda・API Gateway・CloudFront も、この使い方なら無料枠に収まる
- AWS のリソースには `app=eventor` のタグが付く (ダッシュボードでアプリ別の利用料に出る)
