# Xブクマ帳 セットアップ手順

Xのブックマークを無課金のままフォルダ分けできる、自分専用のツールです。
構成は GitHub Pages（ページ）、Supabase（データ・ログイン）、Googleログインです。

所要時間はだいたい1〜2時間です。各サービスの画面の文言は変わることがあるので、多少違っていても近い項目を探してください。

## ファイル構成

| ファイル | 役割 |
|---|---|
| index.html / style.css / app.js | ツール本体 |
| config.js | SupabaseのURLとキー（手順1で書き換える） |
| manifest.json / icon-*.png | ホーム画面に追加したときのアプリ情報 |
| schema.sql | テーブルと権限設定（Supabaseで実行する） |
| migrate.js | Xのブックマークを全件取り出すスクリプト（PCで1回だけ使う） |

---

## 1. Supabase（データの置き場所）

1. https://supabase.com でアカウントを作り、「New project」を作成する
   - Region は Tokyo（Northeast Asia）にする
   - Database Password は控えておく（このツールでは使わない）
2. 左メニューの「SQL Editor」を開き、`schema.sql` の中身を貼り付ける
   - **`YOUR_EMAIL@gmail.com` を、自分がログインに使うGoogleアカウントのメールアドレスに書き換えてから**「Run」を押す
3. 「Project Settings → API」（または「API Keys」）で次の2つを控え、`config.js` に書き込む
   - Project URL → `SUPABASE_URL`
   - anon / publishable キー → `SUPABASE_ANON_KEY`
   - ※ service_role / secret キーは絶対に使わない

## 2. Googleログインの準備

1. https://console.cloud.google.com で新しいプロジェクトを作る
2. 「APIとサービス → OAuth同意画面」
   - User Type は「外部」
   - アプリ名やメールアドレスなど、必須の項目だけ埋める
   - 「テストユーザー」に自分のGmailを追加する
3. 「APIとサービス → 認証情報 → 認証情報を作成 → OAuthクライアントID」
   - 種類は「ウェブアプリケーション」
   - 「承認済みのリダイレクトURI」に `https://<SupabaseのプロジェクトID>.supabase.co/auth/v1/callback` を追加する
   - 作成後に表示される **クライアントID** と **クライアントシークレット** を控える
4. Supabaseに戻り、「Authentication → Sign In / Providers（Providers）→ Google」を有効にして、3で控えたIDとシークレットを貼る
5. Supabaseの「Authentication → URL Configuration」で、次の2か所にツールのURL `https://<GitHubユーザー名>.github.io/x-bookmarks/` を入れる
   - Site URL
   - Redirect URLs

## 3. GitHub Pages（ページの公開）

```bash
git init
git add .
git commit -m "Xブクマ帳"
git branch -M main
git remote add origin https://github.com/<GitHubユーザー名>/x-bookmarks.git
git push -u origin main
```

1. GitHubで **public** リポジトリ `x-bookmarks` を作ってから、上のコマンドでpushする
2. リポジトリの「Settings → Pages」で、Source を「Deploy from a branch」、Branch を `main` / `/(root)` にして保存する
3. 1〜2分で `https://<GitHubユーザー名>.github.io/x-bookmarks/` が開けるようになる
4. 開いて「Googleでログイン」を押し、ログインできれば成功

> リポジトリ名を変えた場合は、手順2-5のURLもそれに合わせてください。

## 4. iPhoneの設定

### ホーム画面に追加

1. Safariでツールを開いてログインする
2. 共有ボタン →「ホーム画面に追加」

### Xアプリから保存するショートカット

1. 「ショートカット」アプリ → 右上の「＋」→ 名前を「Xブクマ帳に保存」にする
2. 下の「ⓘ（詳細）」で「共有シートに表示」をオンにし、受け入れる種類を「URL」と「テキスト」だけにする
3. 次のアクションを順に追加する
   1. **URLをエンコード**：入力を「ショートカットの入力」にする
   2. **テキスト**：`https://<GitHubユーザー名>.github.io/x-bookmarks/?url=` と入力し、その直後に変数「URLエンコードされたテキスト」を挿入する
   3. **URLを開く**：入力を「テキスト」にする
4. Xアプリで、ポストの共有ボタン →「共有」（またはその他）→「Xブクマ帳に保存」

ツールがURL入力済みで開くので、フォルダを選んで「保存」を押します。

> ショートカットから開くとSafariで開きます。iPhoneでは、ホーム画面のアプリとSafariでログイン状態が別々になるので、**Safari側でも初回だけログイン**してください。

## 5. 今あるブックマークの移行（PCで1回だけ）

1. PCのChromeで https://x.com/i/bookmarks を開く
2. F12 で開発者ツールを開き、「Console」タブに `migrate.js` の中身を貼り付けてEnterを押す
   - 「allow pasting」と表示されたら、そのとおり入力してEnterを押し、もう一度貼り付ける
3. 自動でスクロールが始まる。終わると `x-bookmarks-○件.json` がダウンロードされる
   - 途中で止めたいときは、Consoleで `window.__xbmStop = true` と入力する（そこまでの分が保存される）
4. ツールの「⋯ → JSONを読み込む（移行）」でそのファイルを選ぶ
5. 全件が「未分類」に入る。「選択」でまとめて選び、フォルダへ移動する

件数が足りないときは、もう一度スクリプトを実行して読み込み直してください。読み込み済みのポストは自動で飛ばされます。

---

## 使い方メモ

- **保存**：iPhoneは共有シートから保存する。PCは右上の「＋」にURLを貼り付ける
- **二重に保存しようとしたとき**：「保存済み（フォルダ名）」と表示される。フォルダを変えて「更新」を押すと移動する
- **まとめて移動・削除**：「選択」を押してポストをタップし、下のバーで操作する
- **フォルダ**：「⋯ → フォルダの管理」で追加・名前変更・並べ替え・削除ができる（削除すると中のポストは「未分類」に戻る）
- **検索**：本文・メモ・投稿者名で絞り込める
- **バックアップ**：「⋯ → JSONで書き出す」で全データを保存できる。このファイルは「JSONを読み込む」で戻せる（フォルダの割り当ては戻らず、すべて「未分類」に入る）
- このツールで削除しても、X側のブックマークには影響しない

## うまくいかないとき

- **ログインしても元の画面に戻らない、エラーになる**：手順2-5のURLが、実際に開いているURLと末尾の `/` まで一致しているか確認する
- **ログインできたのに何も保存できない**：`schema.sql` のメールアドレスが、ログインしたGoogleアカウントと一致しているか確認する（違っていたら書き換えて再実行する）
- **埋め込みが表示されない**：削除されたポストや鍵アカウントのポストは表示されない。その場合は保存しておいた本文が表示される
- **しばらく使わずに開いたら読み込めない**：Supabaseの無料プランは、長期間アクセスがないとプロジェクトが一時停止されることがある。Supabaseの管理画面から「Restore」で復帰できる
