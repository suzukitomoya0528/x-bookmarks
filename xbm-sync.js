/* Xブクマ帳: Xのブックマークを取り出すスクリプト
   - PCのブックマークバーのボタン（bookmarklet.html から設置）から実行する
   - Consoleに貼り付けて実行してもよい
   - 2回目以降は、前回取り込んだ一番新しいポストまで来たら止まる */
(async () => {
  const TOOL_URL = '__TOOL_URL__';
  if (window.__xbmRunning) return;
  if (!/^\/i\/bookmarks/.test(location.pathname) && !window.__xbmForce) {
    if (confirm('Xのブックマークページを開きます。\n開いたら、もう一度このボタンを押してください。')) location.href = 'https://x.com/i/bookmarks';
    return;
  }
  window.__xbmRunning = true;

  const KEY = 'xbm:lastTop';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let lastTop = null;
  try { lastTop = localStorage.getItem(KEY); } catch (e) {}

  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#0f1419;color:#fff;padding:14px 16px;border-radius:14px;font:14px/1.6 -apple-system,sans-serif;box-shadow:0 6px 30px rgba(0,0,0,.45);width:280px;border:1px solid #2f3336';
  document.body.appendChild(box);
  const btn = (label, primary) =>
    `<button data-b="${label}" style="margin:10px 6px 0 0;padding:6px 14px;border-radius:999px;border:1px solid ${primary ? '#1d9bf0' : '#536471'};background:${primary ? '#1d9bf0' : 'transparent'};color:#fff;font:inherit;font-weight:700;cursor:pointer">${label}</button>`;
  const show = (html) => new Promise((res) => {
    box.innerHTML = html;
    box.onclick = (e) => { const b = e.target.dataset && e.target.dataset.b; if (b) res(b); };
  });
  const finish = () => { box.remove(); window.__xbmRunning = false; };

  const choice = await show(
    `<b>Xブクマ帳に取り込み</b><br>` +
    (lastTop ? '前回の続きから、新しいブックマークだけを取り出します。' : '初回なので、全件を取り出します（数百件で数分）。') +
    `<br>${btn('開始', true)}${lastTop ? btn('全件') : ''}${btn('やめる')}`
  );
  if (choice === 'やめる') return finish();
  const stopAt = choice === '開始' ? lastTop : null;

  const found = new Map();
  let reached = false;
  let stopped = false;
  box.innerHTML = `<b>取り出し中…</b><div data-n>0件</div>${btn('停止')}`;
  box.onclick = (e) => { if (e.target.dataset && e.target.dataset.b === '停止') stopped = true; };
  const counter = box.querySelector('[data-n]');

  const grab = () => {
    for (const art of document.querySelectorAll('article[data-testid="tweet"]')) {
      const time = art.querySelector('a[href*="/status/"] time');
      const link = time && time.closest('a');
      if (!link) continue;
      const m = link.getAttribute('href').match(/^\/([^/]+)\/status\/(\d+)/);
      if (!m) continue;
      if (stopAt && m[2] === stopAt) { reached = true; return; }
      if (found.has(m[2])) continue;
      const nameBox = art.querySelector('[data-testid="User-Name"]');
      const nameSpan = nameBox && nameBox.querySelector('span');
      const textBox = art.querySelector('[data-testid="tweetText"]');
      found.set(m[2], {
        url: `https://x.com/${m[1]}/status/${m[2]}`,
        tweet_id: m[2],
        author_handle: m[1],
        author_name: nameSpan ? nameSpan.textContent.trim() : '',
        text: textBox ? textBox.innerText : '',
      });
    }
  };

  window.scrollTo(0, 0);
  await sleep(1200);
  let idle = 0;
  let last = -1;
  while (!stopped && !reached && idle < 10) {
    grab();
    if (reached) break;
    counter.textContent = `${found.size}件`;
    if (found.size === last) idle++; else { idle = 0; last = found.size; }
    window.scrollBy(0, Math.floor(window.innerHeight * 0.8));
    await sleep(1500);
  }
  if (!reached && !stopped) grab();

  const data = [...found.values()]; // 上から順＝Xで新しくブックマークした順
  // 最後まで見たとき（前回の位置に着いた／一番下まで行った）だけ、次回の目印を更新する
  const complete = reached || !stopped;
  if (complete && data.length) { try { localStorage.setItem(KEY, data[0].tweet_id); } catch (e) {} }

  if (!data.length) {
    await show(`<b>新しいブックマークはありませんでした</b><br>${btn('閉じる', true)}`);
    return finish();
  }

  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `xbm-${stamp}-${data.length}件.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();

  const open = TOOL_URL.indexOf('__') === 0 ? '' :
    `<a href="${TOOL_URL}#import" target="_blank" rel="noopener" style="display:inline-block;margin:10px 6px 0 0;padding:6px 14px;border-radius:999px;background:#1d9bf0;color:#fff;font-weight:700;text-decoration:none">Xブクマ帳を開く</a>`;
  await show(
    `<b>${data.length}件を取り出しました</b><br>` +
    `ダウンロードしたJSONを、Xブクマ帳の画面にドラッグ＆ドロップしてください。` +
    (complete ? '' : '<br><small style="color:#8b98a5">途中で止めたので、次回も今回と同じ位置から取り出します。</small>') +
    `<br>${open}${btn('閉じる')}`
  );
  finish();
})();
