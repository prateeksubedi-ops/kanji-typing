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

-- ===== 権限 (grant) =====
--
-- RLS とは別の話で、こちらが先に効く。RLS は「どの行を見てよいか」、
-- grant は「その表にそもそも触ってよいか」。
--
-- このプロジェクトは「新しく作った表を API に出す」設定が入っていないので、
-- grant を書かないと anon から表が見えない。PostgREST は触れない表を
-- スキーマキャッシュに入れないので、症状は「権限がありません」ではなく
-- 404 の PGRST205「Could not find the table 'public.ai_content'」になる。
-- 表はちゃんとあるのに無いと言われるので、ここで必ずつまずく。
--
-- service_role にも要る。RLS は通り抜けるが grant は通り抜けないので、
-- これが無いと Edge Function の upsert だけが静かに失敗する
-- (関数は console.error に書くだけで、作った意味はそのまま返す)。
-- bigserial の番号を取るのに、連番 (sequence) の分も要る。

grant usage on schema public to anon, authenticated, service_role;

-- 読むだけ。書きこみは grant しない = ポリシーが無いのと二重に止まる。
--
-- **先に全部とりあげてから select だけ返す。** grant を足すだけだと、
-- よけいな権限が残ったままになる。実際このプロジェクトでは anon に
-- REFERENCES / TRIGGER / TRUNCATE まで付いていた。
-- とくに TRUNCATE は RLS を通らない (行を1つも見られない anon が、
-- 表を丸ごと空にできてしまう) ので、これは消しておかないといけない。
-- revoke all → grant select なら、何度流しても SELECT だけに落ち着く。
revoke all on table public.ai_content from anon, authenticated;
grant select on table public.ai_content to anon, authenticated;

grant select, insert, update, delete
    on table public.ai_content to service_role;
grant usage, select on sequence public.ai_content_id_seq to service_role;

-- PostgREST にスキーマキャッシュを読み直させる。これを忘れると、
-- grant を足しても数十秒〜数分 404 が続く。
notify pgrst, 'reload schema';

-- ===== 確かめ =====
-- 流したあと、anon と authenticated は SELECT の1行だけ、
-- service_role は SELECT / INSERT / UPDATE / DELETE の4行。
-- anon に TRUNCATE が出ていたら上の revoke が効いていない。
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name = 'ai_content'
order by grantee, privilege_type;
