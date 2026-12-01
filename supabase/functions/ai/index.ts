// Edge Function 「ai」 — Claude に意味や例文を作ってもらって、表にためる。
//
// サイト (ai.js) から呼ばれる。入ってくるのは3つだけ:
//   { item_key: "w:食べる" | "k:食", lang: "en" | "ne", kind: "translation" | "example" }
//
// 流れ:
//   1. item_key / lang / kind を確かめる。知らないものは断る。
//   2. Claude (claude-haiku-5-5) に聞く。
//   3. ai_content に upsert して、作ったものを返す。
//
// Claude の API キーは Supabase のシークレット (ANTHROPIC_API_KEY)。
// SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY は Supabase が勝手に入れてくれる。
// service_role は RLS を通り抜けるので、書きこめるのはこの関数だけになる。
// ブラウザには anon キーしか置いていない (config.js) ので、キーは漏れない。
//
// デプロイ:
//   npx supabase functions deploy ai --project-ref wcobnpuddgbsvrgklbyy

import Anthropic from "npm:@anthropic-ai/sdk@1.14.0";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { KANJI_KEYS, WORD_KEYS } from "./keys.ts";

// ===== 設定 =====

const MODEL = "claude-haiku-5-5";

// 短い答えしか要らない。意味は数語、例文は1文とその訳だけ。
const MAX_TOKENS = 300;

// 言語の名前は、そのままプロンプトに入れる。
const LANGS: Record<string, string> = {
  en: "English",
  ne: "Nepali (Devanagari script only — no romanization)",
};

const KINDS = ["translation", "example"];

// ===== 出題データの見出し (keys.ts) =====
// 知らない文字列を Claude に投げられないようにするための表。
// 漢字は1文字ずつなので文字列を1字ずつに分け、単語は "\n" で分ける。
const kanjiKeys = new Set(Array.from(KANJI_KEYS));
const wordKeys = new Set(WORD_KEYS.split("\n"));

// ===== CORS =====
// ブラウザから直接呼ぶので、プリフライト (OPTIONS) にも答える必要がある。
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// ===== 入力を確かめる =====

/** item_key がうちの出題データにある見出しなら、その日本語を返す。 */
function parseKey(itemKey: unknown): { form: string; isWord: boolean } | null {
  if (typeof itemKey !== "string" || itemKey.length < 3) {
    return null;
  }

  const form = itemKey.slice(2);

  if (itemKey.startsWith("w:") && wordKeys.has(form)) {
    return { form, isWord: true };
  }
  if (itemKey.startsWith("k:") && kanjiKeys.has(form)) {
    return { form, isWord: false };
  }
  return null;
}

// ===== Claude に聞く =====
// 答えの形は構造化出力 (output_config.format) で決めてしまう。そうすると
// 前置きも ``` のかこいも付いてこないので、取り出す処理が要らない。
//
// 意味は translate.py (tr-ne.js を作ったスクリプト) と同じ注文にしてある。
// 作り直したときに、もとの対訳と見た目がそろうため。

const TRANSLATION_SYSTEM = `You translate Japanese vocabulary for a flashcard app.

You are given one Japanese word or kanji. Reply with a short gloss in the target
language, the kind of thing a dictionary gives:

- 1 to 6 words. No sentences, no explanations, no parentheses, no notes.
- If it has several senses, give the most common one. At most two senses,
  separated by a comma.
- For a single kanji, give what it means (a noun or a verb), not a description
  of the character itself.
- Translate the meaning, not the English wording: drop articles and "to" from
  English infinitives.`;

const EXAMPLE_SYSTEM = `You write example sentences for a Japanese flashcard app.

You are given one Japanese word or kanji. Write ONE short, natural Japanese
sentence that uses it, then translate that sentence into the target language.

- Keep the Japanese simple: beginner grammar, around 8 to 20 characters.
- The given word must actually appear in the sentence. For a single kanji, use
  it inside an ordinary word that contains it.
- Write the Japanese normally, with kanji and kana as a Japanese person would.
- The translation is of the whole sentence, in natural everyday wording.`;

const TRANSLATION_SCHEMA = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: { gloss: { type: "string" } },
    required: ["gloss"],
    additionalProperties: false,
  },
};

const EXAMPLE_SCHEMA = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: {
      ja: { type: "string" },
      translation: { type: "string" },
    },
    required: ["ja", "translation"],
    additionalProperties: false,
  },
};

async function askClaude(
  form: string,
  isWord: boolean,
  lang: string,
  kind: string,
): Promise<string> {
  // シークレットが入っていないと SDK は「環境変数が無い」とだけ言って止まる。
  // それだと「作れませんでした」と区別が付かないので、先に自分で見ておく。
  //   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-... --project-ref <ref>
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not set on this project");
  }

  const anthropic = new Anthropic({ apiKey });

  const what = isWord ? "Japanese word" : "Japanese kanji";
  const target = LANGS[lang];

  const response = await anthropic.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: kind === "example" ? EXAMPLE_SYSTEM : TRANSLATION_SYSTEM,
    // 辞書の見出しに考えごとは要らないし、考えた分も出力として課金される。
    // thinking を切れるのは claude-haiku-5-5 では effort が high 以下のときだけ。
    thinking: { type: "disabled" },
    output_config: {
      effort: "low",
      format: kind === "example" ? EXAMPLE_SCHEMA : TRANSLATION_SCHEMA,
    },
    messages: [{
      role: "user",
      content: `${what}: ${form}\nTarget language: ${target}`,
    }],
  });

  // 安全装置で断られることもある。content を読む前に必ず見る。
  if (response.stop_reason === "refusal") {
    throw new Error("refused by the model");
  }

  const text = response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  const parsed = JSON.parse(text);

  if (kind === "example") {
    const ja = String(parsed.ja || "").trim();
    const translation = String(parsed.translation || "").trim();
    if (!ja || !translation) {
      throw new Error("empty example");
    }
    // 1つの列にしまうので2行にする。サイト側は white-space: pre-line で出す。
    return ja + "\n" + translation;
  }

  const gloss = String(parsed.gloss || "").trim();
  if (!gloss) {
    throw new Error("empty gloss");
  }
  return gloss;
}

// ===== 本体 =====

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS });
  }
  if (req.method !== "POST") {
    return reply({ error: "POST only" }, 405);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return reply({ error: "body is not JSON" }, 400);
  }

  const itemKey = body.item_key;
  const lang = body.lang;
  const kind = body.kind;

  const key = parseKey(itemKey);
  if (!key) {
    return reply({ error: "unknown item_key" }, 400);
  }
  if (typeof lang !== "string" || !LANGS[lang]) {
    return reply({ error: "unknown lang" }, 400);
  }
  if (typeof kind !== "string" || !KINDS.includes(kind)) {
    return reply({ error: "unknown kind" }, 400);
  }

  let content: string;
  try {
    content = await askClaude(key.form, key.isWord, lang, kind);
  } catch (e) {
    // 中身まで返すのは、ここが外から見えるただ1つの手がかりだから。
    // API キーそのものは SDK が伏せるので、ここには出てこない。
    const why = e instanceof Error ? e.message : String(e);
    console.error("claude failed:", why);
    return reply({ error: "could not generate", detail: why }, 502);
  }

  // service_role キーで書きこむ。RLS を通り抜けるので、ここだけが書けるところ。
  const db = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );

  const { error } = await db
    .from("ai_content")
    .upsert(
      {
        item_key: itemKey as string,
        lang,
        kind,
        content,
        created_at: new Date().toISOString(),
      },
      { onConflict: "item_key,lang,kind" },
    );

  if (error) {
    // 作ったものは返す。ためておけなかっただけで、画面には出せる。
    console.error("upsert failed", error);
  }

  return reply({ item_key: itemKey, lang, kind, content });
});
