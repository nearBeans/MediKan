# MediKan — アニメ・ラノベ・マンガ 看板管理

個人用・自宅サーバー向けの、シンプルなカンバン管理アプリです。アニメ・ラノベ・マンガを「積み / 進行中 / 完了 / 中断」の4列で管理できます。

- Node.js 22 の ESM / plain JavaScript（ビルド不要）
- Hono + `@hono/node-server`
- Node 組み込みの `node:sqlite`（ネイティブ依存なし）
- 素の HTML / CSS / JavaScript、日本語 UI、レスポンシブ、ダークモード対応
- 読み取りは公開、書き込みは `ADMIN_TOKEN` による Bearer 認証

## 起動方法

### npm で起動

```bash
cp .env.example .env
# .env の ADMIN_TOKEN を十分に長いランダム文字列に変更する
npm install
ADMIN_TOKEN=your-secret-token npm start
```

ブラウザで <http://localhost:8787/> を開きます。`npm run dev` を使うとファイル変更時に自動再起動します。

環境変数をシェルで読み込む場合は、例えば次のように起動できます。

```bash
set -a; . ./.env; set +a
npm start
```

### Docker Compose で起動

```bash
cp .env.example .env
# .env の ADMIN_TOKEN を変更する
docker compose up -d --build
```

ブラウザで <http://localhost:8787/> を開きます。SQLite ファイルはホストの `./data/` に保存されます。

## 環境変数

| 変数 | 既定値 | 説明 |
| --- | --- | --- |
| `ADMIN_TOKEN` | （なし） | 書き込み系 API に必要な Bearer トークン。未設定の場合、起動時に警告し、追加・編集・削除・移動を拒否します。 |
| `DB_PATH` | `./data/medikan.db` | SQLite データベースファイルのパス。起動時にディレクトリとテーブルを自動作成します。 |
| `PORT` | `8787` | HTTP サーバーのポート。 |
| `EMBED_ALLOWED_ORIGINS` | `*` | `/embed` を iframe に埋め込めるオリジン。スペース区切りで複数指定できます。 |

## 画面と使い方

- `/` … 管理画面。上部タブでアニメ / ラノベ / マンガを切り替えます。カードはドラッグ&ドロップで列移動・並べ替えができます。スマホではカード右上の `⋯` メニューから移動できます。
- カードの `+1` で進捗を1つ進めます（総数がある場合は総数で止まります）。
- 初回アクセス時に書き込みトークンの入力欄が表示されます。入力したトークンはブラウザの `localStorage` に保存されます。右上の「トークン」からいつでも変更できます。
- `/embed` … iframe 埋め込み用の読み取り専用・コンパクト表示です。

## iframe 埋め込み例

```html
<iframe
  src="https://medikan.example.com/embed?type=anime&status=progress,plan&theme=auto"
  title="MediKan"
  style="width: 100%; height: 320px; border: 0;"
  loading="lazy"
></iframe>
```

`/embed` のクエリパラメータ:

| パラメータ | 説明 |
| --- | --- |
| `type` | `anime` / `novel` / `manga`。省略するとすべての種類を表示します。 |
| `status` | `plan,progress,done,dropped` のカンマ区切り。省略するとすべて表示します。 |
| `theme` | `light` / `dark` / `auto`。既定は `auto`（OS の設定に追従）。 |
| `bg` | `transparent` を指定すると背景を透過します。 |

埋め込み可能なオリジンは `EMBED_ALLOWED_ORIGINS` で制御し、`/embed` のレスポンスヘッダ `Content-Security-Policy: frame-ancestors` に反映されます。`/` と `/api` は `frame-ancestors 'self'` です。

## API

書き込み系（`POST` / `PATCH` / `DELETE` / `POST /api/items/:id/move`）には次のヘッダが必要です。

```text
Authorization: Bearer <ADMIN_TOKEN>
```

| メソッド | パス | 説明 |
| --- | --- | --- |
| GET | `/api/items?type=&status=` | アイテム一覧（認証不要） |
| POST | `/api/items` | アイテム追加 |
| PATCH | `/api/items/:id` | アイテム更新 |
| DELETE | `/api/items/:id` | アイテム削除 |
| POST | `/api/items/:id/move` | 列移動・並び替え `{ "status": "...", "position": 1.5 }` |

例:

```bash
curl -X POST http://localhost:8787/api/items \
  -H 'Authorization: Bearer your-secret-token' \
  -H 'Content-Type: application/json' \
  -d '{"type":"anime","title":"作品名","status":"plan","progress":0,"total":12}'
```

## バックアップ

データは SQLite の単一ファイルに保存されます。サーバーを停止するか書き込みを止めた状態で、`DB_PATH` のファイル（既定 `data/medikan.db`）をコピーするだけでバックアップできます。

```bash
# 例: 停止してコピー
docker compose stop medikan
cp data/medikan.db "backup/medikan-$(date +%Y%m%d).db"
docker compose start medikan
```

Docker 利用時はホスト側の `./data/medikan.db` をそのままコピーできます。復元はコピーしたファイルを元の場所に戻して起動してください。
