# 漢字タイピング (Kanji Typing)

A small website for practicing Japanese readings by typing. It shows you a JLPT
vocabulary word or a single kanji, and you type the reading in kana.

No frameworks, no build step, no server — plain HTML, CSS and JavaScript.

Live at **https://kanji-typing-xi.vercel.app**

## Features

- **単語 mode** — a word is shown, you type its reading. Words with several
  accepted readings (`いい` / `よい`) accept any of them.
- **漢字 mode** — a single kanji is shown, you type one valid 音読み *and* one
  valid 訓読み. 訓読み is typed in full, with okurigana (`たべる`, not `た`).
  Kanji that have no 音読み (or no 訓読み) hide that box.
- **Levels** — N5–N4–N3–N2–N1, plus その他 (remaining 常用漢字) and 超難
  (everything else in KANJIDIC). The last two are 漢字-mode only.
- **Length** — 10 / 20 / 40 / 80 questions, or type your own number.
- **わからない / 次へ** — skip a question with the button or Ctrl+J. The
  full answer is revealed, with a ✓ on anything you had already typed
  correctly. The same reveal happens after a correct answer, so you always see
  the complete reading and the English meaning before moving on.
- **Results screen** — 「正解 X / スキップ Y」 plus every skipped item listed with
  its readings and meanings, for review.
- **翻訳の言語 (⚙)** — the meaning shown with an answer can be English, नेपाली,
  or both. With both chosen, a small toggle under the readings switches between
  them, on the game screens and in the results review. The choice is remembered
  in `localStorage`. The Nepali table (`tr-ne.js`, ~990 KB) is downloaded only
  when that language is chosen; the two kanji it has no entry for show
  「翻訳なし」.
- **AI で作る意味と例文** — on the reveal, 「意味を再生成」 sits under the
  meaning and asks Claude for a fresh gloss in the language you are showing
  (English too). Below it, 「例文を作る」 asks for a short Japanese sentence
  using the word, and 「例文を再生成」 **adds another one** rather than replacing
  it: a word collects up to five sentences, shown one at a time with ‹ 2 / 3 ›
  arrows and a 「場面: 仕事」 label. For each new sentence Claude is given the
  situations this word has not used yet and picks the one that suits it most
  naturally, is asked for a grammatical form it has not used yet, and is sent
  the sentences it already has so they are not repeated. Japanese sentences
  carry furigana, which can be hidden. Both translations (English and Nepali)
  are written in the same request, so switching language never costs a
  generation. Anything Claude has produced is labelled 「AIによる」 and is
  saved, so the next person to meet that word sees it with no wait and no
  second API call; a saved gloss replaces the built-in meaning. If something
  cannot be fetched, 「取得できませんでした」 appears and whatever was already on
  screen stays put. Needs the Supabase setup below; without it the buttons
  simply do not appear, and nothing else changes. Not shown during 対戦.
- **Light and dark themes** — switched automatically from the OS setting via
  `prefers-color-scheme`. Works down to phone width.
- **Two columns on a wide screen** — from 1024px the game screen splits: the
  word or kanji, the input boxes and the buttons stay on the left, and
  everything that appears when the answer is revealed (readings, meaning,
  example sentence) goes into a panel on the right, so nothing on the left
  moves when you answer. During 対戦 that panel holds the live scoreboard.
  Everything on that layout — the kanji, the boxes, the buttons, the panel and
  its text — grows smoothly with the window up to about 1920px. Below 1024px
  the layout is exactly the single column it has always been.
- Typing with a Japanese IME is handled properly: Enter and Esc are ignored
  while the IME is still composing, and katakana input is accepted wherever
  hiragana is (and vice versa).
- **対戦 (multiplayer)** — ☰ → 対戦 lets you host a room or join one with a
  4-character code: 2–8 players, a lobby showing everyone (crown for the host,
  greyed out when someone drops), automatic host hand-over if the host leaves,
  and a 3-2-1 countdown when the host starts. All three game types are built:
  **レース** (same questions, your own pace, ranked by score then finishing
  time), **タイムアタック** (as many as you can before the clock runs out, ties
  broken by fewer skips) and **早押し** (everyone sees the same question at
  once, first correct answer takes the point, the host referees). A progress
  bar per player runs under the game the whole time, you can join mid-game as a
  spectator, and someone who closes their window or loses their connection no
  longer stalls the others. See `MULTIPLAYER.md`.

## Running it locally

Open `index.html` in a browser. That's all — there is nothing to install or build.

If you prefer to serve it over HTTP (some browser extensions refuse `file://`
pages):

```sh
python -m http.server 8000
# then open http://localhost:8000
```

### Multiplayer setup (optional)

Solo play needs nothing. For 対戦, put your own Supabase project's URL and
**anon** key in `config.js`:

```js
const supabaseConfig = {
    url: "https://xxxxxxxx.supabase.co",
    anonKey: "eyJ..."
};
```

Nothing has to be configured in the Supabase dashboard — 対戦 uses Realtime
only (Presence and Broadcast), with no database tables and no accounts. The anon
key is designed to be public and is served to the browser; the `service_role`
key must never go in this file.

### AI content setup (optional)

The 再生成 / 例文 buttons need two tables and one Edge Function in the same
Supabase project. Everything they need is in `supabase/`. The site works without
them — the buttons just stay hidden.

1. **Create the tables.** Paste `supabase/ai_content.sql` and then
   `supabase/ai_examples.sql` into the Supabase dashboard's SQL Editor and run
   each once. `ai_content` holds the glosses (one row per word, language and
   kind) and `ai_examples` holds the sentences (one row per sentence, up to
   five per word, with the Japanese and both translations side by side). Both
   have RLS on: anyone may `SELECT`, and there is deliberately no write policy,
   so the browser can read what has been generated but cannot write to it.
   `ai_examples.sql` also copies any sentences already in `ai_content` across,
   and is safe to run more than once.

2. **Store the Claude API key as a secret** (replace the placeholder with your
   own key — it is never served to the browser):

   ```sh
   npx supabase login
   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-... --project-ref wcobnpuddgbsvrgklbyy
   ```

3. **Deploy the function:**

   ```sh
   npx supabase functions deploy ai --project-ref wcobnpuddgbsvrgklbyy
   ```

The function is the only thing that calls Claude and the only thing that writes
to the table — it uses the `service_role` key, which Supabase injects into the
function's environment and which never leaves the server. It refuses any
`item_key` that is not in this site's own word/kanji lists (the lists are
compiled into `supabase/functions/ai/keys.ts`) and any language other than `en`
and `ne`, so it cannot be used as a general-purpose Claude proxy. There is no
rate limiting.

Regenerate `keys.ts` and redeploy the function after changing `data.js` or
`words.js`:

```sh
python convert_keys.py
npx supabase functions deploy ai --project-ref wcobnpuddgbsvrgklbyy
```

## Regenerating the data

`data.js` and `words.js` are **generated files**, committed so the site works
with no build step. Regenerate them only if you change the converters.

Both scripts need nothing but a standard Python 3 install.

### Kanji — `data.js`

```sh
python convert_kanji.py
```

Reads `kanji.json` and `kanji-jouyou.json` from the project root and writes
`data.js`, which defines `kanjiLists`. Entries are
`{ kanji, on, kun, meanings }`, readings in hiragana, up to three English
meanings. Grouping: a kanji's `jlpt_new` level becomes N5–N1; a kanji with no
JLPT level that is in the 常用 list goes to その他; everything else goes to 超難.

Current counts: N5 79 · N4 166 · N3 367 · N2 367 · N1 1232 · その他 172 ·
超難 9958.

### Vocabulary — `words.js`

```sh
python convert_words.py jlpt-csv
```

Reads `n5.csv`–`n1.csv` from the given directory (`jlpt-csv/` in this repo) and
writes `words.js`, which defines `wordLists`. Entries are
`{ kanji, readings, meanings }` — `readings` is a list because some words have
alternative readings and any of them is accepted. The converter strips the
tilde and bracket noise from the source data (`〜 (まる) ごと` → `まるごと`),
keeps kana-only words, and keeps up to three meanings.

Current counts: N5 713 · N4 663 · N3 2140 · N2 1897 · N1 2699 (8112 total).

Each script prints its per-level counts when it runs.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole page: every screen is a `<section>` toggled with `hidden` |
| `style.css` | All colours are CSS custom properties; the dark theme only redefines them |
| `script.js` | All the solo game logic, plus `showScreen`, the ☰ menu and the ⚙ settings |
| `versus.js` | 対戦: Supabase Realtime, room codes, the lobby, the countdown, and all three game types |
| `ai.js` | The 再生成 / 例文 buttons; reads `ai_content` + `ai_examples`, calls the `ai` function |
| `config.js` | Supabase URL and anon key (public by design) |
| `tr-ne.js` | Generated Nepali translations; loaded at runtime only when नेपाली is chosen |
| `translate.py` | words.js + data.js → tr-ne.js, via the Claude Message Batches API |
| `data.js` | Generated kanji data (`kanjiLists`) |
| `words.js` | Generated vocabulary data (`wordLists`) |
| `convert_kanji.py` | kanji.json + kanji-jouyou.json → data.js |
| `convert_words.py` | jlpt-csv/*.csv → words.js |
| `convert_keys.py` | data.js + words.js → supabase/functions/ai/keys.ts |
| `supabase/ai_content.sql` | The `ai_content` table (glosses) and its RLS policy |
| `supabase/ai_examples.sql` | The `ai_examples` table (up to 5 sentences per word), its RLS policy and the migration from `ai_content` |
| `supabase/functions/ai/` | The Edge Function that calls Claude and writes the tables |
| `kanji.json`, `kanji-jouyou.json` | Source kanji data (from kanji-data, see below) |
| `jlpt-csv/` | Source vocabulary CSVs (from open-anki-jlpt-decks, see below) |
| `CLAUDE.md` | Working notes on how the project is put together |
| `MULTIPLAYER.md` | The 対戦 spec (all of it is built) |

`data.js` and `words.js` are loaded **before** `script.js`; `versus.js` comes
after it (it uses helpers defined there) and `ai.js` after that (it uses
`getClient()` from `versus.js`). Nothing in `supabase/` is served to the
browser — it is deployed to Supabase instead.

## Data sources and licenses

This project contains no original language data. Everything comes from the
sources below and stays under their licenses.

### Kanji readings and meanings

- **KANJIDIC** — © [Electronic Dictionary Research and Development Group
  (EDRDG)](https://www.edrdg.org/wiki/index.php/KANJIDIC_Project), licensed
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- Used in its JSON form from
  [**kanji-data**](https://github.com/davidluzgouveia/kanji-data) by David Luz
  Gouveia (MIT license) — this is where `kanji.json` and `kanji-jouyou.json`
  come from. That dataset's JLPT levels also come from Jonathan Waller's JLPT
  resources (below).

Note that KANJIDIC's CC BY-SA 4.0 is a **share-alike** license: a derivative of
that data has to be shared under the same terms.

### Vocabulary

- **JLPT vocabulary lists** by Jonathan Waller,
  [tanos.co.uk](https://www.tanos.co.uk/jlpt/), licensed CC BY.
- Used via
  [**open-anki-jlpt-decks**](https://github.com/jamsinclair/open-anki-jlpt-decks)
  by Jamie Sinclair, which is where the CSVs in `jlpt-csv/` come from.

These credits also appear in the site itself, as the licenses require: ☰ →
「このサイトについて」, which is reachable from every screen.

## License

**The MIT license covers this project's code only. It does not cover the data
files.** Two different licenses apply in this repository, and reusing the data
carries obligations that MIT does not.

### Code — MIT

Copyright (c) 2026 Pratik Subedi. See [LICENSE](LICENSE).

This covers `index.html`, `style.css`, `script.js`, `versus.js`, `ai.js`,
`config.js`, `convert_kanji.py`, `convert_words.py`, `convert_keys.py`,
`translate.py` and `supabase/` — everything written for this project.

### Data — not MIT

| File | Derived from | License |
| --- | --- | --- |
| `data.js`, `kanji.json`, `kanji-jouyou.json` | KANJIDIC (EDRDG) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `words.js`, `jlpt-csv/*.csv` | Jonathan Waller's JLPT lists ([tanos.co.uk](https://www.tanos.co.uk/jlpt/)) | CC BY |
| `tr-ne.js` | the meanings in `data.js` **and** `words.js`, translated into Nepali | CC BY-SA 4.0 + CC BY |
| `supabase/functions/ai/keys.ts` | the headwords of `data.js` **and** `words.js` | CC BY-SA 4.0 + CC BY |

- **`data.js` is licensed CC BY-SA 4.0**, not MIT. It is generated from
  KANJIDIC, so it is a derivative work of a share-alike dataset. If you
  redistribute it, or anything built from it, you must credit EDRDG and release
  it under CC BY-SA 4.0 as well. Attribution on its own is not enough —
  share-alike is a condition, and the MIT license cannot relax it.
- **`words.js` is derived from Jonathan Waller's CC BY lists**, so
  redistributing it requires crediting him. CC BY has no share-alike condition,
  so it does not constrain what license you put on your own work around it.
- **`tr-ne.js` is a translation of the meanings in both**, so it carries both
  sets of obligations: credit EDRDG and Jonathan Waller, and release it under
  CC BY-SA 4.0. A translation is a derivative work; putting it through a
  machine translator does not reset its license. `translate.py` itself is MIT —
  it is code, and it contains none of the data.
- **`supabase/functions/ai/keys.ts` is the list of headwords** extracted from
  those same two files, so it is treated the same way. It carries no readings
  and no meanings — it exists only so the Edge Function can tell whether a
  request names one of this site's own entries.
- **The glosses and example sentences Claude generates are not in this
  repository.** They are written to the `ai_content` table in whoever's Supabase
  project is configured, and they are produced from the Japanese word alone —
  the Edge Function is never sent the meanings from `data.js` or `words.js`, so
  they are not a derivative of either dataset. They are, however, machine
  output: treat them as a convenience, not as dictionary data.
- The same applies to the source files those two are generated from:
  `kanji.json` and `kanji-jouyou.json` (via kanji-data) and the CSVs in
  `jlpt-csv/` (via open-anki-jlpt-decks). The kanji-data and
  open-anki-jlpt-decks *repositories* are MIT, but that covers their packaging
  work, not the underlying dictionary data, which stays under the licenses
  above.

In short: take the code under MIT, but keep `data.js`, `words.js` and
`tr-ne.js` under the licenses of the dictionaries they come from.
