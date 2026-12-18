import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import * as apigw from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as nodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';
import { securityHeadersPolicy } from './csp.js';

// API Gateway のアクセスログの形 (1 リクエスト 1 行の JSON)。wakalabo-apps の ACCESS_LOG_FORMAT と同じにする。
// URL のパスやクエリ (トークンや ID が入る) と本文は残さず、ルートの名前 (routeKey) だけを残す
const ACCESS_LOG_FORMAT = JSON.stringify({
  t: '$context.requestTimeEpoch',
  id: '$context.requestId',
  route: '$context.routeKey',
  status: '$context.status',
  latency: '$context.responseLatency',
  ilatency: '$context.integrationLatency',
  sub: '$context.authorizer.claims.sub',
  ip: '$context.identity.sourceIp',
  ua: '$context.identity.userAgent',
  err: '$context.error.message',
  ierr: '$context.integrationErrorMessage',
})
  .replace('"$context.status"', '$context.status')
  .replace('"$context.responseLatency"', '$context.responseLatency');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOCAL_DEV_URL = 'http://localhost:5173';
/**
 * ローカル開発 (npm run dev) の画面からの呼び出し。本番では許可せず、
 * `npx cdk deploy -c localDev=true` でデプロイしたときだけ許可する
 */
const devOrigins = (scope: Construct): string[] =>
  [true, 'true'].includes(scope.node.tryGetContext('localDev')) ? [LOCAL_DEV_URL] : [];

export interface EventorStackProps extends cdk.StackProps {
  /** 独自ドメイン (例 eventor.wakalabo.net)。certificateArn (us-east-1 の ACM) とセットで指定 */
  domainName?: string;
  certificateArn?: string;
}

export class EventorStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: EventorStackProps = {}) {
    super(scope, id, props);
    if (!!props.domainName !== !!props.certificateArn) throw new Error('domainName と certificateArn は両方指定してください');
    if (props.certificateArn && !props.certificateArn.startsWith('arn:aws:acm:us-east-1:')) {
      throw new Error('CloudFront で使う証明書は us-east-1 で作成したものを指定してください');
    }

    // ---------- W-SSO と家計簿 (それぞれのアプリが SSM に置いた値を読む) ----------
    const wssoPoolId = ssm.StringParameter.valueForStringParameter(this, '/wakalabo/auth/user-pool-id');
    const wssoClientId = ssm.StringParameter.valueForStringParameter(this, '/wakalabo/auth/wsso-client-id');
    const ssoUrl = ssm.StringParameter.valueForStringParameter(this, '/wakalabo/auth/sso-url');

    // ---------- データ ----------
    const table = new dynamodb.TableV2(this, 'Table', {
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billing: dynamodb.Billing.onDemand(),
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      // 合言葉の間違いの回数 (PK = FAIL) は、期限が来たら自動で消える
      timeToLiveAttribute: 'ttl',
    });

    // ---------- API ----------
    // 画像 (S3、非公開)。画面から署名付き POST で直接アップロードし、CloudFront の /img/* から配る。
    // イベントを消しても画像は残す設定にはせず、スタックを消すときは画像も消す
    const imageBucket = new s3.Bucket(this, 'ImageBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      // 画面からのアップロード (POST) だけを受け付ける。署名付きなので、ほかの人は置けない
      cors: [{ allowedMethods: [s3.HttpMethods.POST], allowedOrigins: ['*'], allowedHeaders: ['*'], maxAge: 3600 }],
    });

    const fn = new nodejs.NodejsFunction(this, 'ApiFunction', {
      entry: path.join(root, 'api/src/handler.ts'),
      projectRoot: root,
      depsLockFilePath: path.join(root, 'package-lock.json'),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(15),
      environment: {
        TABLE_NAME: table.tableName,
        IMAGE_BUCKET: imageBucket.bucketName,
        NODE_OPTIONS: '--enable-source-maps',
      },
      bundling: { minify: true, sourceMap: true, externalModules: [] },
      logGroup: new logs.LogGroup(this, 'ApiLogs', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.DESTROY }),
    });
    table.grantReadWriteData(fn);
    // 署名付き POST を作るため (アップロードは画面から直接。/img/ の下だけ)
    imageBucket.grantPut(fn, 'img/*');

    // ---------- AI (Amazon Bedrock の Claude) ----------
    // AI の答えは 30 秒を超えることがあり、API Gateway (30 秒で切れる) では待てない。
    // API は依頼を保存してワーカーを非同期で起動し、画面が数秒ごとに結果を取りに来る
    const aiWorker = new nodejs.NodejsFunction(this, 'AiWorker', {
      entry: path.join(root, 'api/src/ai-worker.ts'),
      projectRoot: root,
      depsLockFilePath: path.join(root, 'package-lock.json'),
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: cdk.Duration.seconds(90),
      environment: {
        TABLE_NAME: table.tableName,
        // 推論の振り分け: global (世界中で動かす。割増なし) か au (オーストラリア内だけ。約 1 割高)。-c aiRouting=au で変えられる
        AI_ROUTING: this.node.tryGetContext('aiRouting') === 'au' ? 'au' : 'global',
        // -c aiModel=<モデル ID> を付けると、そのモデル ID だけを使う
        ...(this.node.tryGetContext('aiModel') ? { AI_MODEL: String(this.node.tryGetContext('aiModel')) } : {}),
        NODE_OPTIONS: '--enable-source-maps',
      },
      // 失敗しても自動でやり直さない (同じ依頼で 2 回お金がかからないように)
      retryAttempts: 0,
      bundling: { minify: true, sourceMap: true, externalModules: [] },
      logGroup: new logs.LogGroup(this, 'AiWorkerLogs', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.DESTROY }),
    });
    table.grantReadWriteData(aiWorker);
    // Bedrock (bedrock-mantle) で Claude を呼ぶ権限。リージョンは selected Region だけ
    aiWorker.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['bedrock-mantle:CreateInference'],
        resources: ['*'],
        conditions: { StringEquals: { 'aws:RequestedRegion': this.region } },
      }),
    );
    aiWorker.grantInvoke(fn);
    fn.addEnvironment('AI_WORKER', aiWorker.functionName);
    // 家計簿: 割り勘にした明細に印を付け、相手の家計簿に負担分を作る (明細とカテゴリーの読み書きだけ)。
    // Query は相手のカテゴリーの一覧を読むため (同じ名前のカテゴリーを探す)
    const authorizer = new HttpJwtAuthorizer('WssoAuthorizer', `https://cognito-idp.${this.region}.amazonaws.com/${wssoPoolId}`, {
      jwtAudience: [wssoClientId],
    });

    // ---------- 画面 (S3 + CloudFront)。API も同じ CloudFront の /api に置く ----------
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const api = new apigw.HttpApi(this, 'HttpApi', {
      defaultAuthorizer: authorizer,
      corsPreflight: {
        // 画面と API は同じサイト (CloudFront の /api/*) なので、ふだんは CORS を使わない。ローカル開発のときだけ
        allowOrigins: devOrigins(this),
        allowMethods: [apigw.CorsHttpMethod.GET, apigw.CorsHttpMethod.POST, apigw.CorsHttpMethod.PUT, apigw.CorsHttpMethod.DELETE],
        allowHeaders: ['authorization', 'content-type'],
        maxAge: cdk.Duration.hours(1),
      },
    });
    const integration = new HttpLambdaIntegration('ApiIntegration', fn);
    const { GET, POST, PUT, DELETE } = apigw.HttpMethod;
    // 管理画面 (W-SSO のログインが必要)
    api.addRoutes({ path: '/api/events', methods: [GET, POST], integration });
    api.addRoutes({ path: '/api/events/{id}', methods: [GET, PUT, DELETE], integration });
    api.addRoutes({ path: '/api/events/{id}/renew-link', methods: [POST], integration });
    // イベントのページ (ログイン不要。鍵は推測できない乱数。合言葉の間違いは 15 分に 5 回まで)
    api.addRoutes({ path: '/api/events/{id}/images', methods: [POST], integration });
    api.addRoutes({ path: '/api/events/{id}/edit-passcode', methods: [PUT], integration });
    // AI の下書き (W-SSO の人だけ。1 人 1 日 20 回まで)
    api.addRoutes({ path: '/api/ai/draft', methods: [POST], integration });
    api.addRoutes({ path: '/api/ai/jobs/{id}', methods: [GET], integration });
    // 見るページ (ログイン不要。鍵は推測できない乱数。合言葉の間違いは 15 分に 5 回まで)
    const none = new apigw.HttpNoneAuthorizer();
    api.addRoutes({ path: '/api/p/{key}', methods: [GET], integration, authorizer: none });
    api.addRoutes({ path: '/api/p/{key}/unlock', methods: [POST], integration, authorizer: none });
    // 編集用リンク (ログイン不要。編集パスコードが必要。間違いは 15 分に 5 回まで)
    api.addRoutes({ path: '/api/edit/{key}', methods: [PUT], integration, authorizer: none });
    api.addRoutes({ path: '/api/edit/{key}/open', methods: [POST], integration, authorizer: none });
    api.addRoutes({ path: '/api/edit/{key}/images', methods: [POST], integration, authorizer: none });
    const stage = api.defaultStage?.node.defaultChild as apigw.CfnStage;
    stage.defaultRouteSettings = { throttlingBurstLimit: 20, throttlingRateLimit: 10 };
    // 操作のログ (誰が・どの操作を・結果・応答時間)。apps.wakalabo.net の「ログ」で見る (90 日で消える)
    const accessLogs = new logs.LogGroup(this, 'AccessLogs', {
      logGroupName: '/wakalabo/access/eventor',
      retention: logs.RetentionDays.THREE_MONTHS,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    stage.accessLogSettings = { destinationArn: accessLogs.logGroupArn, format: ACCESS_LOG_FORMAT };

    const apiDomain = cdk.Fn.select(2, cdk.Fn.split('/', api.apiEndpoint)); // https://xxx.execute-api... → xxx.execute-api...
    // 応答ヘッダー: CSP (動かしてよいスクリプト・通信してよい相手) と安全のためのヘッダー (infra/lib/csp.ts)
    // CSP: 画像のアップロード先 (S3) にも通信する
    const securityHeaders = securityHeadersPolicy(this, 'SecurityHeaders', {
      distDir: path.join(root, 'web/dist'),
      region: this.region,
      connect: [`https://${imageBucket.bucketRegionalDomainName}`],
    });
    // 画面の URL (/e/<key>・/edit/<key> など) は index.html を返す。
    // CloudFront の errorResponses (403/404 → index.html) は /api/* の答えまで置き換えてしまい、
    // 「合言葉が違う (403)」などが画面に届かなくなるので使わない。拡張子のない画面の URL だけをここで振り替える
    const spaRouting = new cloudfront.Function(this, 'SpaRouting', {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(
        "function handler(event) { var r = event.request; if (r.uri.indexOf('.') === -1) { r.uri = '/index.html'; } return r; }",
      ),
    });
    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: securityHeaders,
        functionAssociations: [{ function: spaRouting, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new origins.HttpOrigin(apiDomain),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
        // 画像 (変わらないので長くキャッシュする)
        '/img/*': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(imageBucket),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
          responseHeadersPolicy: securityHeaders,
        },
      },
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
      ...(props.domainName &&
        props.certificateArn && {
          domainNames: [props.domainName],
          certificate: acm.Certificate.fromCertificateArn(this, 'Certificate', props.certificateArn),
        }),
    });
    const siteUrl = props.domainName ? `https://${props.domainName}` : `https://${distribution.distributionDomainName}`;

    new s3deploy.BucketDeployment(this, 'DeployWeb', {
      sources: [
        s3deploy.Source.asset(path.join(root, 'web/dist')),
        s3deploy.Source.jsonData('config.json', {
          // 画面のログ (開いた画面・画面のエラー) の送り先。wakalabo-apps が SSM に置く
          logUrl: ssm.StringParameter.valueForStringParameter(this, '/wakalabo/log/events-url'), apiUrl: '/api', ssoUrl, wssoClientId, region: this.region }),
      ],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ['/*'],
    });

    new cdk.CfnOutput(this, 'SiteUrl', { value: siteUrl });
    new cdk.CfnOutput(this, 'CloudFrontDomain', { value: distribution.distributionDomainName });
    new cdk.CfnOutput(this, 'TableName', { value: table.tableName });
  }
}
