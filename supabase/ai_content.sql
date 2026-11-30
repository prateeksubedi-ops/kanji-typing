-- ai_content — Claude に作ってもらった意味と例文をためておく表。
--
-- Supabase ダッシュボードの SQL Editor にこのファイルを貼って一度だけ実行する。
-- (対戦 は Realtime だけなので表を使わない。これが初めての表になる。)
--
-- 考え方:
--   ・だれでも SELECT できる。サイトは anon キーしか持っていないので、
--     「もう作ってあるもの」はこれで読める。
--   ・ブラウザからの INSERT / UPDATE / DELETE は一切できない。
--     ポリシーを1つも書かなければ、RLS が全部ことわる。
--     書きこむのは Edge Function 「ai」だけで、関数の中では
--     service_role キーを使う。service_role は RLS を通り抜けるので、
--     ポリシーを足す必要はない。
--   ・だから Claude を呼ぶ値段を払うのは関数を通ったときだけで、
--     anon キーを持っている人が表を直接書きかえることはできない。

create table if not exists public.ai_content (
    id          bigserial primary key,
    item_key    text        not null,
    lang        text        not null,
    kind        text        not null,
    content     text        not null,
    created_at  timestamptz not null default now(),

    -- 1つの単語・1つの言語・1つの種類につき1行だけ。
    -- Edge Function の upsert がこの組を見て入れ替える。
    constraint ai_content_unique unique (item_key, lang, kind),

    -- 表に入れる前に、知らない種類・知らない言語をはじく。
    -- (Edge Function でも同じことを確かめているので、これは二重の守り。)
    constraint ai_content_kind_check check (kind in ('translation', 'example')),
    constraint ai_content_lang_check check (lang in ('en', 'ne'))
);

-- サイトは「この単語のこの言語ぶん」をまとめて1回で引く。
create index if not exists ai_content_lookup
    on public.ai_content (item_key, lang);

alter table public.ai_content enable row level security;

-- 読むのはだれでも。書きこみのポリシーは わざと 1つも作らない。
drop policy if exists "ai_content read" on public.ai_content;
create policy "ai_content read"
    on public.ai_content
    for select
    to anon, authenticated
    using (true);
