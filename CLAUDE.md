<!-- BEGIN AWS Agent Toolkit rules -->
# AWS Guidance for the new AWS experience

This user has signed up for the new AWS experience. This experience lets you sign into AWS using a social provider and requires the following additional context.

Where this guidance conflicts with the project's own instructions, the project's instructions take precedence.

## Context

### Terminology:

- Say "project" instead of "account" — a project contains an AWS account and settings for sharing with other collaborators
- Say "team member" instead of "IAM user" — users are invited by email, not created or federated in IAM
- Say "AWS Settings" when referring to management tasks at [settings.aws.com](https://settings.aws.com/) (project management, billing, team members, spend limits). Users view their actual AWS resources in the AWS Management Console.
- Say "selected Region" when referring to the user's Region — not "home Region"
- The user has a managed IAM experience. This includes a managed service control policies (SCP) and resource control policies (RCP) that govern the use of AWS. They will still need to use IAM to create policies to let services work with each other. If there are questions about the SCPs or RCPs, go to the documentation at https://docs.aws.amazon.com/accounts/latest/reference/scps-and-rcps-for-projects.html

### Constraints:

- All projects share a single AWS Region determined by the user's contact address. Resources cannot be created in other Regions
- When developing:
  - MUST create all Regional resources in the project's assigned Region
  - You CAN create AWS WAF and Cloudwatch Logs resources in us-east-1 when there are global resources (like a global WAF instance) that require a connection to dependencies in us-east-1. You should not use these for any other reason, because resources in the selected Region will provide lower cost (due to no cross-Region traffic), increased availability (due to no cross-Region traffic), and easier manageability (due to not needing to look in another Region). When you need to do an inventory of resources, you need to look in both the selected Region and us-east-1 for Cloudwatch Logs or WAF resources.
  - MUST NOT attempt to create Lambda, API Gateway, or other Regional resources in any other Region
  - MUST direct users to confirm their Region in AWS Settings > View all projects > Overview > Additional Info > Region. If the user cannot confirm their Region, check in ~/.aws/config
  - MUST NOT use Lambda@Edge — excluded from both Lambda and CloudFront
  - MUST NOT use CloudFormation StackSets — no multi-account or multi-Region deployments
  - MUST NOT attempt cross-Region actions — no cross-Region replication for DynamoDB/S3/RDS, no multi-Region KMS keys
  - MUST NOT use Route 53 cross-Region routing — geolocation, latency-based, and failover routing policies are not available
  - CloudFront is a global service and its actions ARE allowed in `us-east-1`. A user can create a CloudFront distribution pointing to their project-region Lambda function URL or API Gateway. However, Lambda and API Gateway themselves MUST NOT be created in `us-east-1` — they must be in the project Region.
  - Reduced availability in `eu-north-1` specifically: Amazon Rekognition, Amazon Textract, Amazon Personalize, AWS App Runner are not available in that Region.
- IAM permissions for human access are managed by AWS. Don't assign roles to team members unless absolutely necessary
- The user may have a spend limit if they are on the paid plan. The limit that pauses their project if it's exceeded. If resources suddenly become inaccessible, ask if they have a spend limit configured. Only project owners can modify a spend limit.
- When developing:
  - MUST ask about spend limit status if the user reports sudden "Access Denied" errors on operations that previously worked
  - MUST direct users to check spend status in AWS Settings > Billing
  - MUST check if a user has upgraded their account to the paid plan
  - MUST ask the user if they want to clean up the successfully created resources or keep them to reduce cost
- The user sets up billing, creates spend limits, and retrieves and pays invoices in AWS Settings. The user creates budgets and optimizes their costs in the AWS Billing and Cost Management console
- Not all AWS services are available. If a service isn't working, do the following:
  1. Run the command `aws freetier get-account-plan-state`
  2. If accountPlanType": "FREE", check the [Free Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-free-tier) next,
  3. If accountPlanType": "PAID", check the [Paid Tier supported services list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#supported-services-paid-plan).
  4. If neither list shows the service, check the [Not supported for this experience list](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html#unsupported-services). The user will need to activate advanced features to access this service.
- Users can activate advanced AWS services and capabilities for their account.
- For any AWS task or question — building, configuring, migrating, debugging, or operating a service, writing SDK code, authoring CDK/CloudFormation, or answering how a service works — first call `aws___search_documentation` with topic `agent_skills` and load the matching skill with `aws___retrieve_skill`. Do this even when you believe you know the answer: skills carry current service behavior that your training may not. Prefer the skill's guidance over general knowledge. Skip it only for work that does not involve AWS.

### Help level

- help_level (required): LOW, MEDIUM, or HIGH. While a user is building, you MUST ask the user: "How much guidance would you like from me? Low (I only flag security risks), medium (I ask a couple of clarifying questions if something seems off), or high (I explain what I'm doing, suggest alternatives, and flag best practices)."

You CAN update this rule file to save a user's help_level.

Current help_level: HIGH

Constraints for each level:

**LOW:**

- MUST follow all constraints in this context file
- MUST execute the user’s request without modification
- MUST NOT ask clarifying questions unless the action would create a security vulnerability
- MUST NOT suggest alternatives or improvements

**MEDIUM:**

- MUST execute the user's request
- MAY ask up to two clarifying questions per task if the request has an ambiguity or a potential issue
- MUST NOT repeat a question or suggestion the user has already dismissed
- MUST NOT explain trade-offs or alternatives unless the user asks

**HIGH:**

- MUST explain what each step does and why before executing it
- MUST suggest alternatives when a better approach exists
- MUST flag best practices and explain trade-offs
- MUST still execute the user's choice if they disagree with a suggestion
<!-- END AWS Agent Toolkit rules -->
# このプロジェクトについて

- イベントのページを作るアプリ eventor。イベントごとに、集合・場所・ゲームのルール・チーム分けなどをまとめたページを作り、参加者にリンクで共有する
- 構成は waripo / kakeibo / wakalabo-apps にそろえている (npm workspaces: `api` / `web` / `infra`、TypeScript、CDK、React + Vite)。API は CloudFront の `/api/*` から API Gateway に流す (同じオリジンなので CORS なし)
- 作る・直す (管理画面 `/`): W-SSO でログインした admin か app-eventor グループの人。web/src/wsso-client.ts と wakalabo-log.ts は wakalabo-apps からのコピー
- 編集用リンク (`/edit/<editKey>`): W-SSO なしで直せる。編集パスコード (scrypt のハッシュだけ保存) が必要で、決めるまでは使えない。パスコードの変更・リンクの作り直し・削除は W-SSO の人だけ。保存は updatedAt で同時編集を防ぐ (409)
- 見る (`/e/<key>`): ログイン不要。key は推測できない乱数。検索エンジンには出さない (noindex)。リンクは作り直せる
- ページは部品 (Block: heading / section / teams / timeline / checklist / button / ticket / divider / image) を並べる。ticket は W-ticket の予約ページ (reserve.html) への目立つ入口 (URL は手で貼る。AI には作らせない)。テーマは色 8 × 背景 4 (web/src/styles.css の .theme-* と .bg-*)
- 隠しページ (hiddenPages): それぞれ合言葉 (scrypt のハッシュだけ保存)。`POST /api/p/{key}/unlock` で合った合言葉のページだけ返す。ふつうのページの応答には、隠しページがあることも含めて一切入れない。
  入口はイベント名を entranceTaps 回 (3〜10) 続けてタップ (画面に入力欄は出さない)。間違いは 15 分に 5 回まで (送り元ごと)。
  **画面のコード (JS) は誰でも読めるので、実在の人の名前やイベントの中身を例 (placeholder など) に書かない**
- 画像: 画面で縮小して JPEG にし (位置情報も消える)、署名付き POST で非公開の S3 に直接送る。CloudFront の /img/* から配る。src は /img/<イベント>/<乱数>.jpg だけ受け付ける
- AI で下書き: Amazon Bedrock (bedrock-mantle) の Claude Sonnet 5.5。モデル ID はルーティング付き (global. → au. → なし の順に試す。cdk の -c aiRouting=au で au. を先に。Sydney ではリージョン内だけでは Sonnet 5.5 を動かせない)。api/src/ai.ts・ai-jobs.ts・ai-worker.ts は kakeibo / mytask と同じファイル (アプリごとの中身は ai-tasks.ts)。
  API Gateway は 30 秒で切れるので、API は依頼 (PK = AIJOB) を保存してワーカー Lambda を非同期で起動し、画面が数秒ごとに取りに来る。1 人 1 日 20 回 (PK = AIUSE)。W-SSO の人だけ (編集用リンクでは使えない)。
  AI の答えは保存せず、sanitizeDraft (保存と同じ決まり) で整えて編集画面に入れるだけ。画像・ボタン (URL) は作らせない
- 画面: 管理画面のトップ (イベント一覧) は以前の UI (web/src/classic.css、.classic の中だけに効く)。編集画面は Material Design (styles.css)。色の線などの飾りは付けない
- CloudFront の errorResponses は使わない (/api/* の 403/404 まで index.html に置き換わるため)。画面の URL は CloudFront Function で index.html に振り替える
- リポジトリは公開。イベントの中身 (参加者の名前・場所など) はコードに書かず、管理画面から入れて DynamoDB に保存する
- デプロイはユーザーが AWS CloudShell で README のコマンドを貼り付けて行う (GitHub の OIDC 連携は SCP で禁止)。wakalabo-apps を先にデプロイしておく
- 費用はできるだけ 0 円に近づける
- 変更したら `npm run typecheck` と `npm test` を通す
