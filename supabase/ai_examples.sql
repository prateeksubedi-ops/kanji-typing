-- ai_examples — Claude に作ってもらった例文をためておく表。
--
-- Supabase ダッシュボードの SQL Editor にこのファイルを貼って一度だけ実行する。
-- (意味は今までどおり ai_content。例文だけがこちらに移る。)
--
-- ai_content とちがうのは2つ:
--
--   1. **1つの単語に例文が5つまで入る。** ai_content は
--      (item_key, lang, kind) で1行だったので、例文は1つしか持てなかった。
--      こちらは1文を1行にして、場面 (context) を変えながら足していく。
--
--   2. **日本語の文と、英語・ネパール語の訳が同じ行に入っている。**
--      Claude に1回聞くときに3つまとめて作ってもらうので、言語を切りかえても
--      作り直しは要らない。ai_content のように言語ごとに行を分けると、
--      同じ日本語の文が2行に分かれて、どちらが対かも分からなくなる。
--
-- 守り方は ai_content と同じ考え方:
--   ・だれでも SELECT できる (サイトは anon キーしか持っていない)。
--   ・ブラウザからの INSERT / UPDATE / DELETE は一切できない。
--     ポリシーを1つも書かなければ RLS が全部ことわる。書きこめるのは
--     Edge Function 「ai」の中の service_role キーだけ。
--   ・だから Claude を呼ぶ値段を払うのは関数を通ったときだけ。

create table if not exists public.ai_examples (
    id          bigserial primary key,
    item_key    text        not null,   -- "w:食べる" / "k:食" (ai_content と同じ)
    context     text,                   -- 「仕事」「旅行」… 古い例文は null
    ja          text        not null,   -- 漢字[よみ] のふりがな付き
    en          text,                   -- その文の英訳
    ne          text,                   -- その文のネパール語訳
    created_at  timestamptz not null default now(),

    -- 同じ単語に同じ文を2つ入れない。移行を何度流しても増えないのも、これのおかげ。
    constraint ai_examples_unique unique (item_key, ja)
);

-- サイトは「この単語の例文を全部」を1回で引いて、古い順に並べる。
create index if not exists ai_examples_lookup
    on public.ai_examples (item_key, created_at, id);

-- ===== 5つまで =====
-- Edge Function も入れる前に数えているので、これは二重の守り。
-- (ai_content の kind / lang の check と同じ役目。)
create or replace function public.ai_examples_limit()
returns trigger
language plpgsql
as $$
begin
    if (select count(*) from public.ai_examples
        where item_key = new.item_key) >= 5 then
        raise exception 'ai_examples: % already has 5 sentences', new.item_key;
    end if;
    return new;
end;
$$;

drop trigger if exists ai_examples_limit on public.ai_examples;
create trigger ai_examples_limit
    before insert on public.ai_examples
    for each row execute function public.ai_examples_limit();

alter table public.ai_examples enable row level security;

-- 読むのはだれでも。書きこみのポリシーは わざと 1つも作らない。
drop policy if exists "ai_examples read" on public.ai_examples;
create policy "ai_examples read"
    on public.ai_examples
    for select
    to anon, authenticated
    using (true);

-- ===== 権限 (grant) =====
--
-- ai_content.sql の長い説明と同じ。要点だけ:
--   ・grant が無いと PostgREST は表をスキーマキャッシュに入れないので、
--     「権限がありません」ではなく 404 の PGRST205 になる (表はあるのに
--     無いと言われる)。
--   ・service_role は RLS を通り抜けるが grant は通り抜けないので、
--     これが無いと Edge Function の insert だけが静かに失敗する。
--   ・anon は revoke all → grant select の順。足すだけだと TRUNCATE が
--     残ることがあり、TRUNCATE は RLS を通らない (1行も読めない anon が
--     表を丸ごと空にできてしまう)。

grant usage on schema public to anon, authenticated, service_role;

revoke all on table public.ai_examples from anon, authenticated;
grant select on table public.ai_examples to anon, authenticated;

grant select, insert, update, delete
    on table public.ai_examples to service_role;
grant usage, select on sequence public.ai_examples_id_seq to service_role;

-- ===== 今までの例文を移す =====
--
-- ai_content の kind = 'example' の行は 「日本語の文 \n その訳」 という
-- 1つの文字列で、言語ごとに別の行になっている。同じ日本語の文なら
-- 1行にまとめ、ちがう文なら別の例文としてそのまま残す (もう集まりなので
-- それで困らない)。場面は分からないので null。
--
-- on conflict do nothing なので、何度流しても増えない。
-- ai_content の行は消さない: 消しても得は無く、戻せなくなるだけ。
-- これより後は Edge Function が kind = 'example' を受け付けないので、
-- 新しい行は増えない。

insert into public.ai_examples (item_key, context, ja, en, ne, created_at)
select item_key,
       null,
       ja,
       max(case when lang = 'en' then tr end),
       max(case when lang = 'ne' then tr end),
       min(created_at)
from (
    select item_key,
           lang,
           created_at,
           split_part(content, E'\n', 1)                        as ja,
           nullif(regexp_replace(content, '^[^\n]*\n?', ''), '') as tr
    from public.ai_content
    where kind = 'example'
) as old
group by item_key, ja
on conflict (item_key, ja) do nothing;

-- PostgREST にスキーマキャッシュを読み直させる。これを忘れると、
-- grant を足しても数十秒〜数分 404 が続く。
notify pgrst, 'reload schema';

-- ===== 確かめ =====
-- anon と authenticated は SELECT の1行だけ、service_role は
-- SELECT / INSERT / UPDATE / DELETE の4行。
-- anon に TRUNCATE が出ていたら上の revoke が効いていない。
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'ai_examples'
order by grantee, privilege_type;

-- 移った数。
select count(*) as moved, count(context) as with_context
from public.ai_examples;
