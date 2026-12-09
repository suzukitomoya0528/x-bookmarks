-- ============================================================
-- Xブクマ帳: テーブルと権限設定
-- Supabaseの「SQL Editor」に貼り付けて実行してください。
-- 実行前に、下の YOUR_EMAIL@gmail.com を自分のGoogleアカウントのメールアドレスに書き換えてください。
-- ============================================================

-- フォルダ
create table if not exists public.folders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null,
  sort       integer not null default 0,
  created_at timestamptz not null default now()
);

-- ブックマーク（folder_id が null なら「未分類」）
create table if not exists public.bookmarks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tweet_id      text not null,
  url           text not null,
  author_name   text,
  author_handle text,
  text          text,
  memo          text,
  folder_id     uuid references public.folders(id) on delete set null,
  saved_at      timestamptz not null default now(),
  unique (user_id, tweet_id)
);

create index if not exists bookmarks_user_saved_idx on public.bookmarks (user_id, saved_at desc);
create index if not exists bookmarks_folder_idx on public.bookmarks (folder_id);

-- 自分専用にする判定（ログイン中のユーザー本人で、かつ指定のメールアドレス）
create or replace function public.is_owner(uid uuid)
returns boolean
language sql
stable
as $$
  select uid = auth.uid()
     and (auth.jwt() ->> 'email') = 'YOUR_EMAIL@gmail.com'
$$;

-- RLS（行単位の権限）を有効にして、本人以外は何も読み書きできないようにする
alter table public.folders   enable row level security;
alter table public.bookmarks enable row level security;

drop policy if exists "owner only" on public.folders;
create policy "owner only" on public.folders
  for all to authenticated
  using (public.is_owner(user_id))
  with check (public.is_owner(user_id));

drop policy if exists "owner only" on public.bookmarks;
create policy "owner only" on public.bookmarks
  for all to authenticated
  using (public.is_owner(user_id))
  with check (public.is_owner(user_id));

-- ブラウザ（ログイン済みユーザー）からテーブルを読み書きする権限
-- ※ これがないと「permission denied for table ...」になる
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.folders   to authenticated;
grant select, insert, update, delete on public.bookmarks to authenticated;
