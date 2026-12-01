// Edge Function 「ai」 — Claude に意味や例文を作ってもらって、表にためる。
//
// サイト (ai.js) から呼ばれる。入ってくるのは2通りだけ:
//
//   意味  { item_key: "w:食べる" | "k:食", lang: "en" | "ne", kind: "translation" }
//   例文  { item_key: "w:食べる" | "k:食",                     kind: "example" }
//
// **例文に lang が無いのはわざと。** 日本語の文と 英語・ネパール語の訳を
// 1回のお願いでまとめて作るので、言語を切りかえても作り直しが要らない。
// 意味は言語ごとに別の行 (ai_content) なので、そちらには lang が要る。
//
// 流れ:
//   1. item_key / lang / kind を確かめる。知らないものは断る。
//   2. 例文のときは、その単語にもう入っている例文を読む (まだ使っていない
//      場面と形を出すため、そして5つまでを守るため)。
//   3. Claude (claude-haiku-5-5) に聞く。
//   4. 意味は ai_content に upsert、例文は ai_examples に insert して返す。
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

// 短い答えしか要らない。意味は数語、例文は1文と2つの訳だけ。
// ふりがな (漢字[よみ]) の分と、訳が2つになった分で日本語の側が長いので
// 500 にしてある。切れてしまうと JSON ごと読めなくなる。
const MAX_TOKENS = 500;

// 1つの単語に入れる例文の数。ai_examples.sql のトリガーと同じ数。
const MAX_EXAMPLES = 5;

// 言語の名前は、そのままプロンプトに入れる。
const LANGS: Record<string, string> = {
  en: "English",
  ne: "Nepali (Devanagari script only — no romanization)",
};

// ネパール語は、ヒンディー語のつづりに流れやすいので毎回ことわっておく。
const NEPALI_NOTE =
  "Nepali must be standard Nepali as written in Nepal, in Devanagari. " +
  "Do not substitute Hindi words or Hindi spellings " +
  "(छ / हो, not है; गर्नु, not करना; राम्रो, not अच्छा).";

const KINDS = ["translation", "example"];

// ===== 例文のばらつき =====
//
// 同じ単語で何度も作ると、放っておけば同じような文ばかりになる。
// そこで、その単語でまだ使っていない場面と文の形から選んで注文する。
//
// **場面はこちらで決めない。** まだ使っていない場面を全部わたして、
// 「この語がいちばん自然に収まるものを選べ」と言い、選んだ場面を文と一緒に
// 返してもらう。無作為に決めると、語によっては合わない場面 (承る に
// 「買い物」など) が当たって、文のほうが不自然になる。場面は文のために
// あるので、合わない場面は使わせない。文の形のほうは、今ある文から読み取って
// こちらで選ぶ (形は数も少なく、どの語にもだいたい当てはまる)。

const CONTEXTS = [
  "日常生活",
  "仕事",
  "学校",
  "旅行",
  "ニュース・社会",
  "気持ち・人間関係",
  "買い物",
  "健康",
  "趣味",
  "カジュアルな会話",
  "丁寧な場面",
];

// 文の形。`used` は「この文はもうその形か」を見分けるためのもので、
// ふりがなを取りのぞいた文に当てる。形そのものは表にしまっていないので、
// 今ある文から読み取る (しまうと列が増えるし、読み取りで十分当たる)。
//
// **最後の「ふつうの形」だけ裏返しになっている**ことに注意: です / ます が
// 「無い」ことがその形なので、他のように当てはめるとちょうど逆になる
// (ていねいな文が1つあるだけで「ふつうの形はもう使った」になってしまう)。
const FORMS: { label: string; used: (s: string) => boolean }[] = [
  {
    label: "past tense (〜た / 〜ました)",
    used: (s) => /ました|でした|だった|かった|た[。、！]/.test(s),
  },
  {
    label: "negative (〜ない / 〜ません)",
    used: (s) => /ない|ません|なかった/.test(s),
  },
  { label: "a question (〜か / 〜の？)", used: (s) => /か[。？?]|？|\?/.test(s) },
  { label: "〜たい (wanting to do it)", used: (s) => /たい/.test(s) },
  { label: "〜ている / 〜ています (ongoing)", used: (s) => /てい|でい/.test(s) },
  {
    label: "casual plain form (no です / ます)",
    used: (s) => !/です|ます|ません/.test(s),
  },
];

/** どれか1つを無作為に。 */
function pickRandom<T>(all: T[]): T {
  return all[Math.floor(Math.random() * all.length)];
}

/** まだ使っていないものだけ。全部使っていたら、ぜんぶ返す。 */
function unusedOnes<T>(all: T[], used: (v: T) => boolean): T[] {
  const free = all.filter((v) => !used(v));
  return free.length > 0 ? free : all;
}

/** まだ使っていないものから1つ。全部使っていたら、どれでも1つ。 */
function pickUnused<T>(all: T[], used: (v: T) => boolean): T {
  return pickRandom(unusedOnes(all, used));
}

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
  English infinitives.

${NEPALI_NOTE}`;

const EXAMPLE_SYSTEM = `You write example sentences for a Japanese flashcard app.

You are given one Japanese word or kanji, a list of situations, and a
grammatical form. Choose the ONE situation from the list that this word fits
most naturally, write ONE short, natural Japanese sentence that uses the word
in that situation, then translate that same sentence into BOTH English and
Nepali.

- Pick the situation that suits the word best. A natural sentence matters more
  than any particular situation: never force the word into a situation it does
  not belong in. Reply with the situation you chose, copied exactly as it is
  written in the list, in the "context" field.
- Keep the Japanese simple: beginner grammar, around 8 to 20 characters.
- The sentence must fit the situation you chose, and must use the grammatical
  form you are given.
- The given word must actually appear in the sentence. For a single kanji, use
  it inside an ordinary word that contains it.
- Write the Japanese normally, with kanji and kana as a Japanese person would.
- Both translations are of the whole sentence, in natural everyday wording.

${NEPALI_NOTE}

FURIGANA — this part is mandatory and the sentence is rejected without it.
In the Japanese sentence, every kanji must be followed by its reading in
square brackets, written as KANJI[READING]:

  賛成[さんせい]は過半数[かはんすう]に達[たっ]した。
  私[わたし]は毎朝[まいあさ]パンを食[た]べます。

- Mark whole words, not single characters: 過半数[かはんすう], not
  過[か]半[はん]数[すう].
- The reading is hiragana only. No katakana, no romaji, no spaces, no
  punctuation inside the brackets.
- The reading covers exactly the kanji in front of the brackets, and nothing
  else. For a word with okurigana, the kana stay outside: 食[た]べます,
  達[たっ]した — never 食べ[たべ]ます.
- Kana and punctuation are left alone. Katakana gets no brackets.
- Do not leave a single kanji unmarked, and do not use brackets for anything
  else. The translation lines have no brackets at all.`;

// ふりがなの付け忘れだけを直してもらう、小さな聞き直し。
// 文そのものは作り直さない (せっかく出来た文を捨てずに済む)。
const READINGS_SYSTEM = `You give readings for Japanese words.

You are given one Japanese sentence and a list of words from it. For each word
in the list, reply with how that word is read in that sentence.

- The reading is hiragana only. No katakana, no romaji, no spaces, no
  punctuation, no brackets.
- The reading covers exactly the characters of the word you were given, and
  nothing else. 食 in 食べます is た, not たべ.
- Keep the word exactly as given, character for character.
- Reply for every word in the list, in the same order.`;

const TRANSLATION_SCHEMA = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: { gloss: { type: "string" } },
    required: ["gloss"],
    additionalProperties: false,
  },
};

// context が ja より前にあるのはわざと: 先に場面を決めてから文を書く
// 順になるので、選んだ場面と文が食いちがいにくい。
const EXAMPLE_SCHEMA = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: {
      context: { type: "string" },
      ja: { type: "string" },
      en: { type: "string" },
      ne: { type: "string" },
    },
    required: ["context", "ja", "en", "ne"],
    additionalProperties: false,
  },
};

const READINGS_SCHEMA = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: {
      readings: {
        type: "array",
        items: {
          type: "object",
          properties: {
            word: { type: "string" },
            reading: { type: "string" },
          },
          required: ["word", "reading"],
          additionalProperties: false,
        },
      },
    },
    required: ["readings"],
    additionalProperties: false,
  },
};

// ===== ふりがなの形を見る =====
//
// 例文の日本語は 漢字[よみ] の形で来る (EXAMPLE_SYSTEM)。
// モデルが形をまちがえることはあるので、ここで見てから しまう。
//
// 漢字のまとまり + [ひらがな] を1つの組として数える。々 (U+3005) や
// 〇 (U+3007) も漢字あつかい。data.js には互換漢字 (U+FA00 台) も
// あるので、そこも入れてある。
// ai.js の FURIGANA_RE と同じ形にしてある。**片方だけ直さないこと。**
const KANJI_SRC = "[\\u3005\\u3007\\u303B\\u4E00-\\u9FFF\\uF900-\\uFAFF]";
const KANA_SRC = "[\\u3041-\\u309F\\u30FC]";
const PAIR_SRC = "(" + KANJI_SRC + "+)\\[(" + KANA_SRC + "+)\\]";

const KANJI = new RegExp(KANJI_SRC);
const HIRAGANA_ONLY = new RegExp("^" + KANA_SRC + "+$");

/** 文を「ふつうの文字」と「漢字＋よみ」に分ける (ai.js の parseFurigana と同じ)。 */
type Piece = { base: string; reading: string | null };

function splitFurigana(ja: string): Piece[] {
  const pieces: Piece[] = [];
  const re = new RegExp(PAIR_SRC, "g");
  let last = 0;
  let found: RegExpExecArray | null;

  while ((found = re.exec(ja)) !== null) {
    if (found.index > last) {
      pieces.push({ base: ja.slice(last, found.index), reading: null });
    }
    pieces.push({ base: found[1], reading: found[2] });
    last = found.index + found[0].length;
  }
  if (last < ja.length) {
    pieces.push({ base: ja.slice(last), reading: null });
  }
  return pieces;
}

/** ふりがなを取りのぞいた、素の文。形を見るのと、聞き直しに使う。 */
function plainText(ja: string): string {
  return splitFurigana(ja).map((p) => p.base).join("");
}

/** 正しい組を全部取りのぞいた「残り」。ここに何が残るかで形が分かる。 */
function furiganaLeftovers(ja: string): string {
  return ja.replace(new RegExp(PAIR_SRC, "g"), "");
}

/** かっこが1つも余っていないか。サイト側はこれが崩れると素のまま出す。 */
function bracketsOk(ja: string): boolean {
  const rest = furiganaLeftovers(ja);
  return !rest.includes("[") && !rest.includes("]");
}

/** かっこも余っておらず、ふりがなの付いていない漢字も残っていないか。 */
function furiganaOk(ja: string): boolean {
  const rest = furiganaLeftovers(ja);
  return bracketsOk(ja) && !KANJI.test(rest);
}

/** ふりがなの付いていない漢字のまとまり。聞き直しで読みをもらう相手。 */
function unmarkedKanji(ja: string): string[] {
  const runs = new Set<string>();
  const re = new RegExp(KANJI_SRC + "+", "g");

  splitFurigana(ja).forEach((piece) => {
    if (piece.reading) {
      return; // もう付いている
    }
    let found: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((found = re.exec(piece.base)) !== null) {
      runs.add(found[0]);
    }
  });

  return Array.from(runs);
}

/** もらった読みを文に入れる。もう付いている組はそのまま。 */
function mergeReadings(ja: string, readings: Record<string, string>): string {
  const re = new RegExp(KANJI_SRC + "+", "g");

  return splitFurigana(ja).map((piece) => {
    if (piece.reading) {
      return piece.base + "[" + piece.reading + "]";
    }
    return piece.base.replace(re, (run) => {
      const reading = readings[run];
      return reading ? run + "[" + reading + "]" : run;
    });
  }).join("");
}

// ===== Claude に1回聞く =====

function anthropicClient(): Anthropic {
  // シークレットが入っていないと SDK は「環境変数が無い」とだけ言って止まる。
  // それだと「作れませんでした」と区別が付かないので、先に自分で見ておく。
  //   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-... --project-ref <ref>
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    throw new Error("ANTHROPIC_API_KEY is not set on this project");
  }
  return new Anthropic({ apiKey });
}

async function askOnce(
  system: string,
  user: string,
  // deno-lint-ignore no-explicit-any
  format: any,
  // deno-lint-ignore no-explicit-any
): Promise<any> {
  const response = await anthropicClient().messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system,
    // 辞書の見出しに考えごとは要らないし、考えた分も出力として課金される。
    // thinking を切れるのは claude-haiku-5-5 では effort が high 以下のときだけ。
    thinking: { type: "disabled" },
    output_config: { effort: "low", format },
    messages: [{ role: "user", content: user }],
  });

  // 安全装置で断られることもある。content を読む前に必ず見る。
  if (response.stop_reason === "refusal") {
    throw new Error("refused by the model");
  }

  const text = response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  return JSON.parse(text);
}

// ===== 意味 =====

async function makeTranslation(
  form: string,
  isWord: boolean,
  lang: string,
): Promise<string> {
  const what = isWord ? "Japanese word" : "Japanese kanji";
  const parsed = await askOnce(
    TRANSLATION_SYSTEM,
    `${what}: ${form}\nTarget language: ${LANGS[lang]}`,
    TRANSLATION_SCHEMA,
  );

  const gloss = String(parsed.gloss || "").trim();
  if (!gloss) {
    throw new Error("empty gloss");
  }
  return gloss;
}

// ===== 例文 =====

type Example = {
  context: string | null;
  ja: string;
  en: string | null;
  ne: string | null;
};

/** ふりがなの付け忘れを、読みだけ聞き直して埋める。 */
async function fillMissingFurigana(ja: string): Promise<string> {
  const missing = unmarkedKanji(ja);
  if (missing.length === 0) {
    return ja;
  }

  const parsed = await askOnce(
    READINGS_SYSTEM,
    `Sentence: ${plainText(ja)}\nWords: ${missing.join(", ")}`,
    READINGS_SCHEMA,
  );

  const readings: Record<string, string> = {};
  (parsed.readings || []).forEach((row: { word?: string; reading?: string }) => {
    const word = String(row.word || "").trim();
    const reading = String(row.reading || "").trim();

    // 聞いていない語と、ひらがなでない読みは捨てる。
    // 入れてしまうと、こちらで形をこわすことになる。
    if (missing.includes(word) && HIRAGANA_ONLY.test(reading)) {
      readings[word] = reading;
    }
  });

  const merged = mergeReadings(ja, readings);
  return bracketsOk(merged) ? merged : ja;
}

async function makeExample(
  form: string,
  isWord: boolean,
  existing: Example[],
): Promise<Example> {
  const what = isWord ? "Japanese word" : "Japanese kanji";

  // 場面は「この単語でまだ使っていないもの」を全部わたして、いちばん自然に
  // 収まるものを選んでもらう。CONTEXTS は11個で例文は5つまでなので、
  // ここが空になることはない (念のため unusedOnes が全部に戻してくれる)。
  const usedContexts = new Set(existing.map((e) => e.context));
  const offer = unusedOnes(CONTEXTS, (c) => usedContexts.has(c));

  // 文の形は、今ある文から読み取って、使っていないものから。
  const plain = existing.map((e) => plainText(e.ja));
  const shape = pickUnused(FORMS, (f) => plain.some((s) => f.used(s)));

  // 今ある文はそのまま見せて、まねをしないように言う。
  const avoid = plain.length > 0
    ? `\n\nSentences this word already has. Do not reuse these situations, ` +
      `subjects, or sentence structures:\n` +
      plain.map((s) => "- " + s).join("\n")
    : "";

  const user = `${what}: ${form}\n` +
    `Situations to choose from: ${offer.join(" / ")}\n` +
    `Grammatical form: ${shape.label}` +
    avoid;

  // ふりがなの形がくずれていたら、1回だけ文ごと聞き直す。
  let ja = "";
  let en = "";
  let ne = "";
  let chosen = "";

  for (let tries = 0; tries < 2; tries++) {
    const parsed = await askOnce(EXAMPLE_SYSTEM, user, EXAMPLE_SCHEMA);
    chosen = String(parsed.context || "").trim();
    ja = String(parsed.ja || "").trim();
    en = String(parsed.en || "").trim();
    ne = String(parsed.ne || "").trim();

    if (!ja || !en || !ne) {
      throw new Error("empty example");
    }
    if (furiganaOk(ja)) {
      break;
    }
  }

  // 2回目もだめだったとき。
  // かっこが余っているのは形がこわれているので、しまわずに断る —
  // 表に入れてしまうと、直す手だてが「作り直す」しか無くなるため。
  if (!bracketsOk(ja)) {
    throw new Error("furigana markup is broken");
  }

  // 残っているのが「ふりがなの付け忘れ」だけなら、文は正しいので捨てない。
  // 読みだけを小さく聞き直して埋める。それでも埋まらない分は素のまま出る
  // (サイト側はふりがなの無い文もそのまま出せる)。
  if (!furiganaOk(ja)) {
    ja = await fillMissingFurigana(ja);
    if (!bracketsOk(ja)) {
      throw new Error("furigana markup is broken");
    }
  }

  // 選んでもらった場面。わたした中に無い名前が返ってきたときだけ、
  // こちらで1つ選ぶ (場面は画面の「場面: 仕事」のふだになるので必ず要る)。
  const context = offer.includes(chosen) ? chosen : pickRandom(offer);

  return { context, ja, en, ne };
}

// ===== 表 =====
// service_role キーで読み書きする。RLS を通り抜けるので、ここだけが書けるところ。

function db() {
  return createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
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
  if (typeof kind !== "string" || !KINDS.includes(kind)) {
    return reply({ error: "unknown kind" }, 400);
  }
  // 例文は言語をまとめて作るので lang を使わない。意味だけが要る。
  if (kind === "translation" && (typeof lang !== "string" || !LANGS[lang])) {
    return reply({ error: "unknown lang" }, 400);
  }

  const sql = db();

  // ===== 意味 =====
  if (kind === "translation") {
    let content: string;
    try {
      content = await makeTranslation(key.form, key.isWord, lang as string);
    } catch (e) {
      // 中身まで返すのは、ここが外から見えるただ1つの手がかりだから。
      // API キーそのものは SDK が伏せるので、ここには出てこない。
      const why = e instanceof Error ? e.message : String(e);
      console.error("claude failed:", why);
      return reply({ error: "could not generate", detail: why }, 502);
    }

    const { error } = await sql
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
  }

  // ===== 例文 =====

  // もう入っている例文。場面と形をずらすのに使い、ついでに数を見る。
  const { data: rows, error: readError } = await sql
    .from("ai_examples")
    .select("context, ja, en, ne")
    .eq("item_key", itemKey as string)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (readError) {
    console.error("read failed", readError);
    return reply({ error: "could not read examples" }, 502);
  }

  const existing = (rows || []) as Example[];
  if (existing.length >= MAX_EXAMPLES) {
    return reply({ error: "already has " + MAX_EXAMPLES + " examples" }, 409);
  }

  let made: Example;
  try {
    made = await makeExample(key.form, key.isWord, existing);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.error("claude failed:", why);
    return reply({ error: "could not generate", detail: why }, 502);
  }

  // 同じ文が出来てしまうこともある (unique (item_key, ja))。その時は
  // 入れずに、出来た文をそのまま返す — 画面には出せるので困らない。
  const { data: saved, error: writeError } = await sql
    .from("ai_examples")
    .insert({
      item_key: itemKey as string,
      context: made.context,
      ja: made.ja,
      en: made.en,
      ne: made.ne,
    })
    .select("id, context, ja, en, ne")
    .maybeSingle();

  if (writeError) {
    console.error("insert failed", writeError);
  }

  return reply({
    item_key: itemKey,
    kind,
    example: saved || { id: null, ...made },
  });
});
