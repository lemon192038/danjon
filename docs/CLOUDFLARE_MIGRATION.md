# Cloudflare Workers 移行手順書（ABYSS : ETERNAL FRONTIER）

## 構成
```
ブラウザ ── 画面ファイル（/ /css /js /shared/...） ──▶ Workers Static Assets（dist/ = client/ + shared/）
   │ /api/*  /ws  /healthz
   ▼
Worker「danjon」(cf/worker.js) ──▶ Durable Object「WorldDO」1個 (cf/world-do.js)
                                        │ 既存のゲームサーバー（server/game/*）をそのまま実行
                                        ▼
                                     Supabase（aef_accounts / aef_chars / aef_world）
```
- 画面ファイルへのアクセスは Worker を通らない（無料・無制限・リクエスト数に数えない）。
- `/healthz` は Worker が直接返す（Durable Object を起こさない）。
- Durable Object は起動時に `shared/gen/*.json` を静的ファイルから読み込み、ゲームモジュールを読み込む（約0.2秒）。

## ファイル
| ファイル | 役割 |
|---|---|
| `wrangler.toml` | Worker 名 danjon、Static Assets（dist/）、Durable Object、ビルドコマンド |
| `cf/worker.js` | 入口。/api・/ws を Durable Object へ、それ以外は静的ファイル |
| `cf/world-do.js` | World を動かす Durable Object（REST・WebSocket・トークン保存・休止） |
| `server/protocol.js` | WebSocket の処理（Node と Cloudflare で共通） |
| `tools/build-cf-assets.mjs` | dist/ を作る（client/ と shared/ を同じ URL 配置で） |
| `test/cf/e2e.mjs`, `test/cf/mock-supabase.mjs` | ローカル E2E（本物の Supabase は使わない） |

## Secrets・変数
| 名前 | 種類 | 内容 |
|---|---|---|
| `SUPABASE_URL` | Secret | Render と同じ値 |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret | Render と同じ値（GitHub・チャットには書かない） |
| `STORE_WRITE` | 変数 | **`1` のときだけ** Supabase へ書き込む。未設定なら読み取り専用（設定忘れで Render と同時に書き込む事故を防ぐ）。起動ログに `Supabase writes ENABLED` / `DISABLED` と出る |
| `STORE_READONLY` | 変数（任意） | `1` なら `STORE_WRITE` に関係なく読み取り専用 |
| `LOCAL_DEV` / `DEV_TOOLS` / `DEV_START_GOLD` / `IDLE_PAUSE_MS` | ローカル専用 | `.dev.vars`（git 管理外）にだけ書く。本番では設定しない。`LOCAL_DEV` が無ければ開発用機能は必ず無効 |

Supabase が未設定・接続できない場合、Durable Object は起動せず 503 を返す（空のデータで動いて上書きする事故を防ぐ）。

## ローカルでの確認
```bash
npm run cf:build
npm run cf:test      # wrangler dev + 疑似 Supabase + Playwright で一通り確認
```

## デプロイ（承認後）
```bash
npx wrangler@4.169.0 login
npx wrangler@4.169.0 deployments list --name danjon    # 現在の版を控える（戻す時に使う）
npx wrangler@4.169.0 secret put SUPABASE_URL
npx wrangler@4.169.0 secret put SUPABASE_SERVICE_ROLE_KEY
npm run cf:deploy
```
Cloudflare の Git 連携（Workers Builds）を使う場合: ビルドコマンド `npm ci`、デプロイコマンド `npx wrangler deploy`（`wrangler.toml` の `[build]` が build-data と dist 作成を行う）、ルートディレクトリはリポジトリ直下。

## Render から切り替える手順
1. Cloudflare を `STORE_WRITE` なし（読み取り専用）でデプロイし、Render と並行して表示・ログイン・入場を確認（この間 Cloudflare 側は保存しない。確認は管理者だけで行う）。
2. 切り替え時刻を告知。Supabase の aef_* をバックアップ（SQL でコピーテーブルを作成、またはダッシュボードのバックアップ）。
3. Render を停止（サービスを Suspend）。停止時に Render が全データを保存する。
4. Supabase の `aef_world` の `main` 行の `updated_at` が2分以上止まっていることを確認してから、Cloudflare に `STORE_WRITE=1` を設定して再デプロイ（最新データを読み直して起動。ログに `Supabase writes ENABLED`）。Render は休止（スリープ）ではなく Suspend で止める（休止中はアクセスで自動起動して書き込みを再開するため）。
5. プレイヤーに新 URL を案内。数日間 Render のサービスは削除せず残す。

## 問題発生時に Render へ戻す手順
1. Cloudflare 側の `STORE_WRITE` を削除して再デプロイ（以後の書き込みを止める）。`updated_at` が止まったことを確認する。
2. Render のサービスを Resume。起動時に Supabase の最新データ（Cloudflare 側で保存された分を含む）を読み込む。
3. 必要なら Cloudflare の Worker を前の版へ戻す: `npx wrangler@4.169.0 rollback <version-id>`。
4. 2つのサーバーが同時に書き込みモードで動く状態は作らない（データが巻き戻るため）。

## 無料枠・CPU 制限の検証（検証用 Worker「danjon-test」）
本番 Worker「danjon」とは別の Worker で行う。`wrangler.test.toml` は `TEST_MODE=1` で、Supabase の Secrets を一切使わず、データは Durable Object のメモリ上だけに置く（本番データ・本物のプレイヤーデータには触れない。再起動で消える）。

```bash
npx wrangler@4.169.0 deploy -c wrangler.test.toml
```
```bash
node test/cf/verify-test-worker.mjs https://danjon-test.<サブドメイン>.workers.dev 10 10 --tail
```
- TEST_MODE でない Worker（本番 danjon）に対しては実行を拒否する。
- 確認内容: Durable Object の CPU 上限（1回の呼び出しで約0/25/100/1,000/10,000/32,500ms の CPU を使う）、World 初期化と scrypt（新規登録・ログイン）の CPU（`--tail` で Cloudflare が測った呼び出しごとの CPU 時間を表示）、10人×10分の通信量（受信/送信・圧縮後）とリクエスト消費量（1時間あたり・10万件に達するまでの時間）、無料枠超過時の表示（Worker 内で超過を模擬。実際の枠は消費しない）。
- 結果は `cf-verify-result.json`（git 管理外）に保存。
- 実際に1日の無料枠を使い切る試験は行わない（無料枠はアカウント全体で共有のため、本番 danjon も同日中止まる）。
- 終わったら削除: `npx wrangler@4.169.0 delete --name danjon-test`

## 無料枠超過時の挙動（実装済み）
| 状況 | プレイヤーに見えるもの |
|---|---|
| Worker の1日10万件超過（Cloudflare の Error 1027） | 画面は表示される（静的ファイルは無料・無制限）。ログイン時「本日のサーバー利用上限に達しました…日本時間 9:00 にリセット」 |
| Durable Object の枠超過・障害 | Worker が JSON の 429/503 を返し、同じ内容の日本語メッセージ |
| 接続中に切断 | 2秒→4秒→8秒→16秒→32秒→以後60秒間隔で再接続（ゆらぎ付き）。12回（約8分）失敗したら自動再接続をやめ、「再接続する」ボタンを表示 |
| ゲームデータが読めない | タイトル画面に原因と「再読み込み」ボタン（背景だけの画面にならない） |
