// ============================================================
// Xのブックマーク全件取り出しスクリプト（PCで1回だけ使う）
// 1. PCのChromeで https://x.com/i/bookmarks を開く
// 2. F12（MacはCmd+Option+I）で開発者ツール →「Console」タブ
// 3. このファイルの中身を全部貼り付けてEnter
//    （「allow pasting」と出たら、そのとおり入力してEnterしてから貼り直す）
// 4. 自動でスクロールして集め、終わると x-bookmarks-○件.json がダウンロードされる
// 途中で止めたいときは、Consoleで  window.__xbmStop = true  と入力すると、そこまでの分を保存します。
// ============================================================
(async () => {
  const found = new Map();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__xbmStop = false;

  const grab = () => {
    document.querySelectorAll('article[data-testid="tweet"]').forEach((art) => {
      // 投稿日時のリンク＝そのポスト自身のURL（引用元より先に出てくる）
      const link = art.querySelector('a[href*="/status/"] time')?.closest('a');
      if (!link) return;
      const m = link.getAttribute('href').match(/^\/([^/]+)\/status\/(\d+)/);
      if (!m || found.has(m[2])) return;
      const nameBox = art.querySelector('[data-testid="User-Name"]');
      const author_name = nameBox?.querySelector('span')?.textContent?.trim() || '';
      const text = art.querySelector('[data-testid="tweetText"]')?.innerText || '';
      found.set(m[2], {
        url: `https://x.com/${m[1]}/status/${m[2]}`,
        tweet_id: m[2],
        author_handle: m[1],
        author_name,
        text,
      });
    });
  };

  let idle = 0;
  let last = 0;
  while (idle < 10 && !window.__xbmStop) {
    grab();
    window.scrollBy(0, Math.floor(window.innerHeight * 0.8));
    await sleep(1500);
    if (found.size === last) idle++;
    else { idle = 0; last = found.size; }
    console.log(`取得中… ${found.size}件`);
  }
  grab();

  const data = [...found.values()]; // 上から順（＝Xで新しくブックマークした順）
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `x-bookmarks-${data.length}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  console.log(`完了: ${data.length}件を保存しました。件数がXの画面と大きく違う場合は、少し時間をおいてもう一度実行してください（重複は読み込み時に自動で除かれます）。`);
})();
