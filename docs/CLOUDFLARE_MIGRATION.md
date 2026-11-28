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
| `STORE_READONLY` | 変数（任意） | `1` で Supabase へ一切書き込まない（Render と並行して確認する期間用） |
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
1. Cloudflare に `STORE_READONLY=1` を付けてデプロイし、Render と並行して表示・ログイン・入場を確認（この間 Cloudflare 側は保存しない）。
2. 切り替え時刻を告知。Supabase の aef_* をバックアップ（SQL でコピーテーブルを作成、またはダッシュボードのバックアップ）。
3. Render を停止（サービスを Suspend）。停止時に Render が全データを保存する。
4. Cloudflare の `STORE_READONLY` を外して再デプロイ（最新データを読み直して起動）。
5. プレイヤーに新 URL を案内。数日間 Render のサービスは削除せず残す。

## 問題発生時に Render へ戻す手順
1. Cloudflare 側で `STORE_READONLY=1` を設定して再デプロイ（以後の書き込みを止める）。
2. Render のサービスを Resume。起動時に Supabase の最新データ（Cloudflare 側で保存された分を含む）を読み込む。
3. 必要なら Cloudflare の Worker を前の版へ戻す: `npx wrangler@4.169.0 rollback <version-id>`。
4. 2つのサーバーが同時に書き込みモードで動く状態は作らない（データが巻き戻るため）。
