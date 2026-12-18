# eventor

イベントのページを作るアプリです。イベントごとに、集合・場所・ゲームのルール・チーム分けなどを 1 ページにまとめ、参加者にリンクで共有します。

```
[参加者のスマホ] ─▶ CloudFront ─┬─▶ S3 (画面)
                                └─▶ /api/* ─▶ API Gateway ─▶ Lambda ─▶ DynamoDB
[作る人] W-SSO でログイン (apps.wakalabo.net)
```

| ディレクトリ | 内容 |
|---|---|
| `api/` | Lambda (TypeScript)。イベントの保存・公開ページ・合言葉 |
| `web/` | 画面 (React + Vite)。管理画面 `/` とイベントのページ `/e/<key>` |
| `infra/` | AWS CDK。S3 / CloudFront / API Gateway / Lambda / DynamoDB |

## 使い方

1. 管理画面 (`/`) に W-SSO でログインし、「イベントを作る」
2. 日付・集合・場所の地図の URL を入れ、「ページに出す内容」に文章 (ゲームのルールなど) やチーム分けを足す。チームのメンバーは 1 行に 1 人
3. 保存したら「リンクをコピー」して参加者に送る。ログインなしで見られる

- リンクの `/e/` のあとは推測できない乱数です。検索エンジンにも出しません
- リンクが広まりすぎたら「リンクを作り直す」。古いリンクは開けなくなります
- 作る・直すことができるのは、W-SSO の admin か app-eventor グループの人だけ (ダッシュボードの「ユーザー管理」で設定)

### サプライズ (合言葉)

「サプライズ」に入れた内容は、合言葉を入れた人にだけ見えます。

- 入口: イベントのページで**イベント名を 5 回続けてタップ**すると、合言葉を聞かれます。画面には入口を出さないので、ふつうに開いた人にはサプライズがあることも分かりません
- ふつうのページの応答には、サプライズの中身もあるかどうかも入りません (画面を調べても見つかりません)
- 合言葉は全角・半角、大文字・小文字の違いを区別しません。保存するのはハッシュだけです
- 一度開けた端末は、次からも自動でサプライズが出ます (見せたくない人に画面を見られないよう注意)
- 間違えるのは 15 分に 5 回まで (送り元ごと)
- **合言葉は、見せたくない人がいないところで伝えてください**

## デプロイ (CloudShell)

前提: wakalabo-apps (W-SSO・ログ) を先にデプロイしておく。

AWS コンソールの CloudShell に貼り付けます。

```bash
source ~/.nvm/nvm.sh && nvm use 22 >/dev/null \
  && cd /tmp && rm -rf eventor && git clone --depth 1 https://github.com/ikumi10132/eventor.git && cd eventor \
  && npm ci && npm run build && cd infra && npx cdk deploy Eventor --require-approval never
```

(`nvm: command not found` と出たら、先に `curl -so- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash && source ~/.nvm/nvm.sh && nvm install 22`)

初回は、完了したときに出る `SiteUrl` を wakalabo-apps の `shared/apps.ts` に登録し、wakalabo-apps をデプロイし直してください (W-SSO でログインしたあと、このアプリに戻れるようにするため)。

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
- Lambda・API Gateway・CloudFront も、この使い方なら無料枠に収まる
- AWS のリソースには `app=eventor` のタグが付く (ダッシュボードでアプリ別の利用料に出る)
