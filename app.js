(() => {
  'use strict';

  const { SUPABASE_URL, SUPABASE_ANON_KEY } = window.APP_CONFIG;
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PAGE = 30;
  const LAST_FOLDER_KEY = 'xbm:lastFolder';

  const state = {
    user: null,
    started: false,
    folders: [],
    items: [],
    view: 'all',          // 'all' | 'inbox' | folder id
    q: '',
    shown: PAGE,
    selecting: false,
    selected: new Set(),
    editing: null,        // 編集中の既存アイテム
  };

  // ---------- ユーティリティ ----------
  function toast(msg, ms = 2500) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, ms);
  }

  // URL（や共有テキスト）からポストIDを取り出す
  function parseTweet(raw) {
    const m = String(raw || '').match(/(?:twitter\.com|x\.com)\/([^\/?#\s]+)\/status(?:es)?\/(\d+)/i);
    if (!m) return null;
    return { handle: m[1], id: m[2], url: `https://x.com/${m[1]}/status/${m[2]}` };
  }

  function folderName(id) {
    if (!id) return '未分類';
    return state.folders.find((f) => f.id === id)?.name ?? '未分類';
  }

  // Xの公開oEmbed（JSONP）で投稿者と本文を取ってくる
  function fetchOembed(t) {
    return new Promise((resolve) => {
      const cb = `__oe${Date.now()}${Math.floor(Math.random() * 1e6)}`;
      const s = document.createElement('script');
      const timer = setTimeout(() => done(null), 7000);
      function done(v) {
        clearTimeout(timer);
        try { delete window[cb]; } catch { window[cb] = undefined; }
        s.remove();
        resolve(v);
      }
      window[cb] = (d) => done(d);
      s.onerror = () => done(null);
      const src = `https://twitter.com/${t.handle}/status/${t.id}`;
      s.src = `https://publish.twitter.com/oembed?omit_script=1&dnt=true&lang=ja&callback=${cb}&url=${encodeURIComponent(src)}`;
      document.head.appendChild(s);
    }).then((d) => {
      if (!d || !d.html) return null;
      const doc = new DOMParser().parseFromString(d.html, 'text/html');
      const p = doc.querySelector('blockquote p');
      const handle = (d.author_url || '').split('/').filter(Boolean).pop() || null;
      return { author_name: d.author_name || null, author_handle: handle, text: p ? p.textContent : null };
    });
  }

  // Xの埋め込みスクリプト（1回だけ読み込む）
  let widgetsPromise = null;
  function loadWidgets() {
    if (widgetsPromise) return widgetsPromise;
    widgetsPromise = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://platform.twitter.com/widgets.js';
      s.async = true;
      s.onload = () => (window.twttr && window.twttr.ready ? window.twttr.ready(resolve) : resolve(null));
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
    return widgetsPromise;
  }

  // 画面に入ったカードから順に埋め込みを読み込む
  const embedObserver = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const box = e.target;
      embedObserver.unobserve(box);
      if (box.dataset.loaded) continue;
      box.dataset.loaded = '1';
      loadWidgets().then((tw) => {
        if (!tw || !box.isConnected) return;
        const holder = box.querySelector('.tw');
        const dark = matchMedia('(prefers-color-scheme: dark)').matches;
        tw.widgets.createTweet(box.dataset.tid, holder, { dnt: true, lang: 'ja', conversation: 'none', theme: dark ? 'dark' : 'light' })
          .then((el) => { if (el) box.querySelector('.fallback')?.remove(); })
          .catch(() => {});
      });
    }
  }, { rootMargin: '600px 0px' });

  // さらに読み込む（無限スクロール）
  const moreObserver = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting) && state.shown < filtered().length) {
      state.shown += PAGE;
      renderList(true);
    }
  }, { rootMargin: '800px 0px' });

  // ---------- データ ----------
  async function fetchAllBookmarks() {
    let all = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from('bookmarks').select('*')
        .order('saved_at', { ascending: false }).range(from, from + 999);
      if (error) throw error;
      all = all.concat(data);
      if (data.length < 1000) break;
    }
    return all;
  }

  async function load() {
    try {
      const [f, items] = await Promise.all([
        sb.from('folders').select('*').order('sort').order('created_at'),
        fetchAllBookmarks(),
      ]);
      if (f.error) throw f.error;
      state.folders = f.data;
      state.items = items;
    } catch (err) {
      toast('読み込みに失敗しました: ' + err.message, 5000);
    }
  }

  // ---------- 描画 ----------
  function filtered() {
    const q = state.q.trim().toLowerCase();
    return state.items.filter((it) => {
      if (state.view === 'inbox' && it.folder_id) return false;
      if (state.view !== 'all' && state.view !== 'inbox' && it.folder_id !== state.view) return false;
      if (q) {
        const hay = `${it.text || ''} ${it.memo || ''} ${it.author_name || ''} ${it.author_handle || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderChips() {
    const count = (fn) => state.items.filter(fn).length;
    const chips = [
      { id: 'all', name: 'すべて', n: state.items.length },
      { id: 'inbox', name: '未分類', n: count((i) => !i.folder_id) },
      ...state.folders.map((f) => ({ id: f.id, name: f.name, n: count((i) => i.folder_id === f.id) })),
    ];
    $('#folders').innerHTML = chips.map((c) =>
      `<button class="chip${state.view === c.id ? ' on' : ''}" data-view="${esc(c.id)}">${esc(c.name)}<small>${c.n}</small></button>`
    ).join('');
  }

  function folderOptions(selected) {
    return [`<option value="">未分類</option>`]
      .concat(state.folders.map((f) => `<option value="${esc(f.id)}"${f.id === selected ? ' selected' : ''}>${esc(f.name)}</option>`))
      .join('');
  }

  function cardHtml(it) {
    const sel = state.selected.has(it.id);
    const who = it.author_name || it.author_handle
      ? `<b>${esc(it.author_name || '')}</b> @${esc(it.author_handle || '')}`
      : esc(it.url);
    const body = it.text
      ? `<p class="fallback">${esc(it.text)}</p>`
      : `<p class="fallback empty">本文なし（埋め込みを読み込み中…）</p>`;
    return `<article class="card${sel ? ' sel' : ''}" data-id="${esc(it.id)}">
      <div class="card-head">
        ${state.selecting ? `<input type="checkbox" data-act="check"${sel ? ' checked' : ''} aria-label="選択">` : ''}
        <span class="who">${who}</span>
        <span class="tag">${esc(folderName(it.folder_id))}</span>
      </div>
      <div class="embed" data-tid="${esc(it.tweet_id)}">${body}<div class="tw"></div></div>
      ${it.memo ? `<div class="memo">${esc(it.memo)}</div>` : ''}
      <div class="card-actions">
        <a href="${esc(it.url)}" target="_blank" rel="noopener">Xで開く</a>
        <button type="button" data-act="edit">編集</button>
        <button type="button" data-act="del">削除</button>
      </div>
    </article>`;
  }

  function renderList(append = false) {
    const list = $('#list');
    const rows = filtered();
    if (!rows.length) {
      list.innerHTML = `<p class="empty-list">${state.q ? '見つかりませんでした' : 'まだポストがありません'}</p>`;
      return;
    }
    const start = append ? list.querySelectorAll('.card').length : 0;
    const html = rows.slice(start, state.shown).map(cardHtml).join('');
    if (append) list.insertAdjacentHTML('beforeend', html);
    else list.innerHTML = html;
    list.querySelectorAll('.embed:not([data-loaded])').forEach((el) => embedObserver.observe(el));
  }

  function render() {
    state.shown = PAGE;
    renderChips();
    renderList();
    renderBulk();
  }

  // 1枚だけ差し替え（埋め込みの再読み込みを避ける）
  function refreshCard(id) {
    const el = $(`#list .card[data-id="${CSS.escape(id)}"]`);
    const it = state.items.find((i) => i.id === id);
    const visible = it && filtered().some((i) => i.id === id);
    if (!el) return;
    if (!visible) { el.remove(); return; }
    el.querySelector('.tag').textContent = folderName(it.folder_id);
    let memo = el.querySelector('.memo');
    if (it.memo) {
      if (!memo) {
        memo = document.createElement('div');
        memo.className = 'memo';
        el.querySelector('.card-actions').before(memo);
      }
      memo.textContent = it.memo;
    } else if (memo) memo.remove();
  }

  function renderBulk() {
    $('#selectBtn').textContent = state.selecting ? '完了' : '選択';
    $('#bulk').hidden = !state.selecting;
    $('#bulkCount').textContent = `${state.selected.size}件`;
    $('#bulkFolder').innerHTML = folderOptions(null);
  }

  // ---------- 保存・編集ダイアログ ----------
  function openSave(raw, existing = null) {
    const dlg = $('#saveDlg');
    const t = existing ? parseTweet(existing.url) : parseTweet(raw);
    const dup = existing || (t && state.items.find((i) => i.tweet_id === t.id));
    state.editing = dup || null;

    $('#saveTitle').textContent = dup ? '編集' : '保存';
    $('#saveUrl').value = dup ? dup.url : (t ? t.url : (raw || ''));
    $('#saveUrl').readOnly = !!dup;
    $('#saveMemo').value = dup ? (dup.memo || '') : '';
    let lastFolder = null;
    try { lastFolder = localStorage.getItem(LAST_FOLDER_KEY); } catch {}
    if (lastFolder && !state.folders.some((f) => f.id === lastFolder)) lastFolder = null;
    $('#saveFolder').innerHTML = folderOptions(dup ? dup.folder_id : lastFolder);
    $('#saveOk').textContent = dup ? '更新' : '保存';

    const notice = $('#saveNotice');
    if (dup && !existing) {
      notice.textContent = `このポストは保存済みです（${folderName(dup.folder_id)}）。フォルダを変えて「更新」すると移動できます。`;
      notice.hidden = false;
    } else notice.hidden = true;

    const prev = $('#savePreview');
    prev.textContent = dup ? (dup.text || '') : '';
    dlg.dataset.meta = '';
    if (!dup && t) previewFor(t);
    dlg.showModal();
  }

  let previewSeq = 0;
  function previewFor(t) {
    const seq = ++previewSeq;
    const prev = $('#savePreview');
    prev.textContent = '本文を取得中…';
    fetchOembed(t).then((meta) => {
      if (seq !== previewSeq) return;
      $('#saveDlg').dataset.meta = meta ? JSON.stringify(meta) : '';
      prev.textContent = meta && meta.text ? `${meta.author_name || ''}：${meta.text}` : '（本文を取得できませんでした。URLとメモだけで保存します）';
    });
  }

  $('#saveUrl').addEventListener('change', () => {
    if (state.editing) return;
    const t = parseTweet($('#saveUrl').value);
    if (t) {
      const dup = state.items.find((i) => i.tweet_id === t.id);
      if (dup) { $('#saveDlg').close(); openSave(t.url); } else previewFor(t);
    }
  });

  $('#saveForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#saveOk');
    const folder_id = $('#saveFolder').value || null;
    const memo = $('#saveMemo').value.trim() || null;
    try { localStorage.setItem(LAST_FOLDER_KEY, folder_id || ''); } catch {}
    btn.disabled = true;
    try {
      if (state.editing) {
        const it = state.editing;
        const { error } = await sb.from('bookmarks').update({ folder_id, memo }).eq('id', it.id);
        if (error) throw error;
        Object.assign(it, { folder_id, memo });
        $('#saveDlg').close();
        renderChips();
        refreshCard(it.id);
        toast(`「${folderName(folder_id)}」に保存しました`);
      } else {
        const t = parseTweet($('#saveUrl').value);
        if (!t) { toast('XのポストURLを入れてください'); return; }
        let meta = null;
        try { meta = JSON.parse($('#saveDlg').dataset.meta || 'null'); } catch {}
        if (!meta) meta = await fetchOembed(t);
        const row = {
          user_id: state.user.id,
          tweet_id: t.id,
          url: meta && meta.author_handle ? `https://x.com/${meta.author_handle}/status/${t.id}` : t.url,
          author_name: meta?.author_name || null,
          author_handle: meta?.author_handle || (t.handle !== 'i' ? t.handle : null),
          text: meta?.text || null,
          memo,
          folder_id,
        };
        const { data, error } = await sb.from('bookmarks').insert(row).select().single();
        if (error) throw error;
        state.items.unshift(data);
        $('#saveDlg').close();
        render();
        toast(`「${folderName(folder_id)}」に保存しました`);
      }
    } catch (err) {
      toast('保存できませんでした: ' + err.message, 5000);
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- フォルダ管理 ----------
  function renderFolderEdit() {
    $('#folderEdit').innerHTML = state.folders.map((f, i) => `
      <li data-id="${esc(f.id)}">
        <input type="text" value="${esc(f.name)}" data-act="rename" aria-label="フォルダ名">
        <button type="button" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="上へ">↑</button>
        <button type="button" data-act="down" ${i === state.folders.length - 1 ? 'disabled' : ''} aria-label="下へ">↓</button>
        <button type="button" data-act="fdel" class="danger" aria-label="削除">✕</button>
      </li>`).join('') || '<li class="hint">まだフォルダがありません</li>';
  }

  async function saveOrder() {
    const updates = state.folders.map((f, i) => {
      f.sort = i;
      return sb.from('folders').update({ sort: i }).eq('id', f.id);
    });
    const results = await Promise.all(updates);
    const bad = results.find((r) => r.error);
    if (bad) toast('並べ替えを保存できませんでした: ' + bad.error.message, 5000);
  }

  $('#folderAdd').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#folderNew').value.trim();
    if (!name) return;
    const { data, error } = await sb.from('folders')
      .insert({ user_id: state.user.id, name, sort: state.folders.length }).select().single();
    if (error) return toast('追加できませんでした: ' + error.message, 5000);
    state.folders.push(data);
    $('#folderNew').value = '';
    renderFolderEdit();
    renderChips();
    renderBulk();
  });

  $('#folderEdit').addEventListener('change', async (e) => {
    if (e.target.dataset.act !== 'rename') return;
    const id = e.target.closest('li').dataset.id;
    const f = state.folders.find((x) => x.id === id);
    const name = e.target.value.trim();
    if (!name) { e.target.value = f.name; return; }
    const { error } = await sb.from('folders').update({ name }).eq('id', id);
    if (error) return toast('名前を変更できませんでした: ' + error.message, 5000);
    f.name = name;
    render();
    toast('名前を変更しました');
  });

  $('#folderEdit').addEventListener('click', async (e) => {
    const act = e.target.dataset.act;
    if (!act || act === 'rename') return;
    const id = e.target.closest('li').dataset.id;
    const i = state.folders.findIndex((x) => x.id === id);
    if (act === 'up' || act === 'down') {
      const j = act === 'up' ? i - 1 : i + 1;
      [state.folders[i], state.folders[j]] = [state.folders[j], state.folders[i]];
      renderFolderEdit();
      renderChips();
      await saveOrder();
    } else if (act === 'fdel') {
      const f = state.folders[i];
      const n = state.items.filter((it) => it.folder_id === id).length;
      if (!confirm(`「${f.name}」を削除しますか？\n中の${n}件は「未分類」に戻ります。`)) return;
      const { error } = await sb.from('folders').delete().eq('id', id);
      if (error) return toast('削除できませんでした: ' + error.message, 5000);
      state.folders.splice(i, 1);
      state.items.forEach((it) => { if (it.folder_id === id) it.folder_id = null; });
      if (state.view === id) state.view = 'all';
      renderFolderEdit();
      render();
    }
  });

  // ---------- 一覧の操作 ----------
  $('#folders').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    state.view = b.dataset.view;
    window.scrollTo({ top: 0 });
    render();
  });

  let searchTimer;
  $('#search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { state.q = e.target.value; render(); }, 200);
  });

  $('#list').addEventListener('click', async (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    const id = card.dataset.id;
    const it = state.items.find((i) => i.id === id);
    const act = e.target.dataset.act;
    if (act === 'check' || (state.selecting && !e.target.closest('a,button,.embed iframe'))) {
      if (state.selected.has(id)) state.selected.delete(id); else state.selected.add(id);
      card.classList.toggle('sel', state.selected.has(id));
      const cb = card.querySelector('input[type=checkbox]');
      if (cb) cb.checked = state.selected.has(id);
      $('#bulkCount').textContent = `${state.selected.size}件`;
      return;
    }
    if (act === 'edit') openSave(null, it);
    if (act === 'del') {
      if (!confirm('このポストを削除しますか？（X側のブックマークには影響しません）')) return;
      const { error } = await sb.from('bookmarks').delete().eq('id', id);
      if (error) return toast('削除できませんでした: ' + error.message, 5000);
      state.items = state.items.filter((i) => i.id !== id);
      card.remove();
      renderChips();
    }
  });

  $('#selectBtn').addEventListener('click', () => {
    state.selecting = !state.selecting;
    state.selected.clear();
    render();
  });

  $('#bulkMove').addEventListener('click', async () => {
    const ids = [...state.selected];
    if (!ids.length) return toast('ポストを選んでください');
    const folder_id = $('#bulkFolder').value || null;
    const { error } = await sb.from('bookmarks').update({ folder_id }).in('id', ids);
    if (error) return toast('移動できませんでした: ' + error.message, 5000);
    state.items.forEach((it) => { if (state.selected.has(it.id)) it.folder_id = folder_id; });
    state.selected.clear();
    render();
    toast(`${ids.length}件を「${folderName(folder_id)}」に移動しました`);
  });

  $('#bulkDel').addEventListener('click', async () => {
    const ids = [...state.selected];
    if (!ids.length) return toast('ポストを選んでください');
    if (!confirm(`${ids.length}件を削除しますか？`)) return;
    const { error } = await sb.from('bookmarks').delete().in('id', ids);
    if (error) return toast('削除できませんでした: ' + error.message, 5000);
    state.items = state.items.filter((it) => !state.selected.has(it.id));
    state.selected.clear();
    render();
    toast(`${ids.length}件を削除しました`);
  });

  $('#addBtn').addEventListener('click', () => openSave(''));

  // ---------- メニュー ----------
  $('#menuBtn').addEventListener('click', () => {
    $('#whoami').textContent = `ログイン中: ${state.user.email || ''}`;
    $('#menuDlg').showModal();
  });
  $('#mFolders').addEventListener('click', () => {
    $('#menuDlg').close();
    renderFolderEdit();
    $('#folderDlg').showModal();
  });
  $('#mImport').addEventListener('click', () => { $('#menuDlg').close(); $('#importFile').click(); });
  $('#mExport').addEventListener('click', () => {
    const data = { exported_at: new Date().toISOString(), folders: state.folders, bookmarks: state.items };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    a.href = URL.createObjectURL(blob);
    a.download = `x-bookmarks-backup-${ymd}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    $('#menuDlg').close();
  });
  $('#mLogout').addEventListener('click', async () => {
    await sb.auth.signOut();
    location.reload();
  });

  // ---------- 移行（JSON読み込み） ----------
  $('#importFile').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) importFile(file);
  });

  // PC: JSONファイルを画面にドラッグ＆ドロップで取り込み
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!state.started || !e.dataTransfer?.types?.includes('Files')) return;
    dragDepth++;
    document.body.classList.add('dropping');
  });
  window.addEventListener('dragleave', () => {
    if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dropping'); }
  });
  window.addEventListener('dragover', (e) => { if (state.started) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!state.started) return;
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('dropping');
    const file = [...(e.dataTransfer?.files || [])].find((f) => /\.json$/i.test(f.name) || f.type === 'application/json');
    if (file) importFile(file); else toast('JSONファイルをドロップしてください');
  });

  let importing = false;
  async function importFile(file) {
    if (importing) return;
    importing = true;
    try { await importFileInner(file); } finally { importing = false; }
  }

  async function importFileInner(file) {
    let list;
    try {
      const json = JSON.parse(await file.text());
      list = Array.isArray(json) ? json : json.bookmarks; // 移行スクリプトの出力 or バックアップ
      if (!Array.isArray(list)) throw new Error('形式が違います');
    } catch (err) {
      return toast('JSONを読めませんでした: ' + err.message, 5000);
    }
    const base = Date.now();
    const known = new Set(state.items.map((i) => i.tweet_id));
    const rows = [];
    list.forEach((r, i) => {
      const t = parseTweet(r.url);
      const id = r.tweet_id || t?.id;
      if (!id || known.has(id)) return;
      known.add(id);
      rows.push({
        user_id: state.user.id,
        tweet_id: id,
        url: r.url || t.url,
        author_name: r.author_name || null,
        author_handle: r.author_handle || t?.handle || null,
        text: r.text || null,
        memo: r.memo || null,
        folder_id: null, // すべて「未分類」へ
        saved_at: r.saved_at || new Date(base - i * 1000).toISOString(), // Xでの並び順を保つ
      });
    });
    if (!rows.length) return toast('新しく追加するポストはありませんでした');
    if (!confirm(`${rows.length}件を「未分類」に追加します。よろしいですか？`)) return;
    let done = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const { error } = await sb.from('bookmarks').upsert(chunk, { onConflict: 'user_id,tweet_id', ignoreDuplicates: true });
      if (error) { toast(`途中で失敗しました（${done}件まで完了）: ${error.message}`, 6000); break; }
      done += chunk.length;
      toast(`読み込み中… ${done} / ${rows.length}`);
    }
    await load();
    state.view = 'inbox';
    window.scrollTo({ top: 0 });
    render();
    toast(`${done}件を「未分類」に追加しました`, 4000);
  }

  // ---------- 共通 ----------
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  async function start() {
    if (state.started) return;
    state.started = true;
    $('#loading').hidden = true;
    $('#login').hidden = true;
    $('#app').hidden = false;
    await load();
    render();
    moreObserver.observe($('#sentinel'));
    if (location.hash === '#import') {
      history.replaceState(null, '', location.pathname);
      toast('ダウンロードしたJSONを、この画面にドラッグ＆ドロップしてください', 6000);
    }
    const pending = sessionStorage.getItem('xbm:pending');
    if (pending) {
      sessionStorage.removeItem('xbm:pending');
      openSave(pending);
    }
  }

  async function init() {
    // ショートカットから ?url=... で開かれたら、ログイン後まで覚えておく
    const params = new URLSearchParams(location.search);
    const shared = params.get('url') || params.get('text');
    if (shared) {
      sessionStorage.setItem('xbm:pending', shared);
      history.replaceState(null, '', location.pathname + location.hash);
    }

    sb.auth.onAuthStateChange((_event, session) => {
      if (session && !state.user) { state.user = session.user; start(); }
    });
    const { data: { session } } = await sb.auth.getSession();
    if (session) {
      state.user = session.user;
      start();
    } else {
      $('#loading').hidden = true;
      $('#login').hidden = false;
    }
  }

  $('#loginBtn').addEventListener('click', () => {
    sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + location.pathname },
    });
  });

  init();
})();
