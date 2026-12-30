-- 错题本 · Supabase schema（第二阶段云端化时用；当前本地版不依赖它）
-- 在 Supabase SQL Editor 里整段执行。所有表开启 RLS，家长只能看到自己的数据。

create extension if not exists "pgcrypto";

-- 孩子
create table if not exists public.children (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '',
  grade text not null default '一年级',
  created_at timestamptz not null default now()
);

-- 错题
create table if not exists public.mistakes (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null default '其他' check (subject in ('语文','数学','英语','其他')),
  image_path text,                         -- Supabase Storage 里的对象路径（bucket: mistake-images）
  question_text text not null default '',
  correct_answer text not null default '',
  child_answer text not null default '',
  knowledge_point text not null default '',
  error_reason text not null default '',
  note text not null default '',
  status text not null default 'new' check (status in ('new','review','mastered')),
  streak int not null default 0,           -- 连续答对次数
  review_count int not null default 0,
  correct_count int not null default 0,
  created_at timestamptz not null default now(),
  created_date date not null default current_date,
  due_date date,                           -- 下次复习日；已掌握为 null
  last_review_date date
);
create index if not exists mistakes_user_due_idx on public.mistakes (user_id, due_date);
create index if not exists mistakes_child_idx on public.mistakes (child_id);

-- 复习记录
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  mistake_id uuid not null references public.mistakes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  review_date date not null default current_date,
  is_correct boolean not null,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists reviews_mistake_idx on public.reviews (mistake_id, review_date);

-- 知识点
create table if not exists public.knowledge_points (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null default '其他',
  name text not null,
  grade text not null default '一年级',
  created_at timestamptz not null default now(),
  unique (user_id, subject, name)
);

-- ---------- RLS ----------
alter table public.children enable row level security;
alter table public.mistakes enable row level security;
alter table public.reviews enable row level security;
alter table public.knowledge_points enable row level security;

drop policy if exists children_own on public.children;
create policy children_own on public.children for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists mistakes_own on public.mistakes;
create policy mistakes_own on public.mistakes for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists reviews_own on public.reviews;
create policy reviews_own on public.reviews for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists knowledge_points_own on public.knowledge_points;
create policy knowledge_points_own on public.knowledge_points for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- 图片存储（私有 bucket，只有登录家长能读写自己的目录） ----------
insert into storage.buckets (id, name, public)
values ('mistake-images', 'mistake-images', false)
on conflict (id) do nothing;

drop policy if exists mistake_images_own on storage.objects;
create policy mistake_images_own on storage.objects for all to authenticated
  using (bucket_id = 'mistake-images' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'mistake-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- 复习规则（与 core.js 保持一致） ----------
-- 新错题：due_date = created_date + 1
-- 做对：streak += 1；streak >= 2 → status = 'mastered', due_date = null
--       否则 status = 'review', due_date = today + (3, 7, 14)[streak-1]
-- 做错：streak = 0；status = 'review'；due_date = today + 1
-- 每次复习都往 reviews 插一条（review_date, is_correct），并更新 mistakes 的上述字段。
