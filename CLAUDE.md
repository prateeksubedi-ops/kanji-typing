# 漢字タイピング (Kanji Typing)

A standalone website for practicing Japanese readings by typing.
The user sees a JLPT word or kanji and types its reading in kana.

## Tech
- Plain HTML, CSS, JavaScript. No frameworks, no build tools, no server.
- Files: index.html, style.css, script.js, versus.js, config.js,
  data.js + words.js (both generated), convert_kanji.py, convert_words.py,
  MULTIPLAYER.md, README.md, LICENSE, .gitignore, .vercelignore
- `tr-ne.js` (Nepali translations) does NOT exist yet and is NOT in index.html:
  script.js adds a `<script>` for it at runtime, only when ネパール語 is chosen
  — see 「翻訳の言語」 below.
- data.js and words.js are loaded BEFORE script.js in index.html.
- Script order in index.html matters: data.js, words.js, script.js, then the
  Supabase UMD bundle (CDN), config.js, versus.js. versus.js calls into script.js
  (showScreen, selectOne, goHome, hideQuitDialog) so it has to come last.
- jlpt-csv/ holds the downloaded source CSVs; it is input only, never served.
- Opens directly in the browser (index.html). Deployed on Vercel — see Deployment.
- Both modes now run on real data; there is no sample data left in script.js.

## Structure
- One page with multiple "screens" (<section>), switched with the `hidden` attribute:
  - #home: mode (単語/漢字), level (N1–N5, その他, 超難),
    word count (10/20/40/80 or custom number)
  - #game: 単語 mode
  - #kanji-game: 漢字 mode
  - #summary: results for BOTH modes (score + skipped items for review)
  - #versus / #host-setup / #join / #lobby: 対戦 (see below)
  - #versus-result: the 対戦 ranking screen (順位 + your own ✓/✕ review)
- `#versus-hud` is NOT a screen: it is a div that lives outside every `<section>`,
  so the same progress bars show under the game screen (playing) and under the
  lobby (watching). `showScreen` never touches it; `updateHud()` does.
- `showScreen(el)` (script.js) hides every `<section>` but one. Everything that
  changes screens goes through it, so a new screen can't be left visible by
  accident. Adding a screen means adding a `<section>` and nothing else.
- Header is three flex boxes: `.header-side` (☰) · `#progress` 「3 / 20」 ·
  `.header-side.header-right` (⚙ then ✕). The two sides are `flex: 1`, which is
  what keeps the counter in the true centre however many buttons a side holds.
  The counter and ✕ are `hidden` outside a game; ☰ and ⚙ are always there.
  ☰ opens `#menu-panel` (対戦 / このサイトについて); ⚙ opens `#settings-panel`
  (翻訳の言語) — see 「翻訳の言語」 below.
- Each game screen is: 振り返り中 tag (hidden normally) → the word/kanji → the
  input(s) → the 前へ / わからない / 次へ row → feedback → the revealed answer.
- There is NO footer. The license credits required by KANJIDIC (EDRDG, CC BY-SA
  4.0) and Jonathan Waller's JLPT lists (tanos.co.uk, CC BY) live in
  `#about-panel` — see 「このサイトについて」 below. They are a license
  obligation, so they have to stay reachable from every screen (the ☰ menu is).

## Done
- Home screen UI with selectable buttons (.selected class), custom count input
  (clears button selection; clicking a button clears the input).
- スタート validates choices, then shuffles the level's list, slices to the count,
  and shows the game screen.
- 単語 mode: shows the word, user types the reading, Enter checks
  (ignores Enter while IME is composing via event.isComposing).
  It has the same わからない / 次へ flow and the same results screen as 漢字 mode.
  Correct → reveal, then Enter / 次へ → next word; after the last word → #summary.
  The old alert() is gone from both modes. Data comes from words.js.

## Done: 漢字 mode
- Mode buttons (.mode-btn) select like the other buttons; スタート checks that a mode
  was chosen and routes to #game (単語) or #kanji-game (漢字).
- User types ANY ONE valid 音読み and ANY ONE valid 訓読み; both must be correct to
  advance, and #kanji-result names which box was wrong (音読みと訓読みがちがいます).
- 訓読み uses the full form with okurigana (たべる, not た).
- `matchesReading(readings, text)` normalizes BOTH sides with normalizeKana before
  comparing. Normalizing only the input breaks every katakana word (アパート etc.) —
  531 of them — because the stored reading stays katakana. Input is trimmed.
- A kanji with no 音読み or no 訓読み hides that row (onRow.hidden / kunRow.hidden) and
  that row counts as correct.
- On a correct answer, #all-readings shows every reading; Enter again goes to the next
  kanji (waitingForNext flag).
- Data comes from `data.js` (see 漢字 data below), not from sample arrays.
- A row hidden with `hidden` needs a CSS rule too: `.reading-row` / `.options button`
  set `display`, which beats the browser's default `[hidden] { display: none }`.
  `.reading-row`, `.options button`, `.skipped-meaning`, `.nav-cell`,
  `.review-tag`, `.lang-toggle`, `#quit-dialog`, `#menu-panel`, `#about-panel`,
  `#settings-panel` and `#countdown` each have an
  explicit `[hidden] { display: none }` rule in style.css. Add one for any new
  element that sets `display` and gets toggled with `hidden`.

## Done: テーマ (style.css)
- All colours are CSS custom properties on `:root`; a single
  `@media (prefers-color-scheme: dark)` block redefines the same names, so no
  layout rule is repeated. Adding a colour means adding one variable to both.
- Light「pop」: bg #FBEAF0, text #4B1528, muted #993556, border #ED93B1,
  accent #D4537E on white buttons; the kanji sits on a white 22px card.
- Dark「night」: bg #042C53, text #E6F1FB, muted #85B7EB, border #378ADD,
  accent #EF9F27 on #0C447C buttons; the kanji is gold #FAC775 in serif, no card
  (`--card-bg: transparent`, `--card-shadow: none`).
- 音読み / 訓読み inputs keep their own green / purple palette in both themes so the
  two boxes stay distinguishable. Locked (read-only) inputs keep their colour and
  just drop to `opacity: .55`.
- Buttons: 10px radius, 1.5px border. スタート / ホームへ are solid accent pills;
  わからない・次へ is an outline accent pill; 自由 has a dashed border.
- Feedback colours come from `--ok` / `--ng`; `setFeedback(el, text, kind)` sets the
  text and an `ok` / `ng` / `skip` class. The ✓ on an already-correct reading is its
  own `.reading-ok` span (built in `readingPart()`), so only that reading is coloured.
- Don't put `color` on `#result` / `#kanji-result`: an id beats `.feedback.ng` and the
  feedback colours stop working. The base colour lives on `.feedback` instead.
- Phone width: `<meta name="viewport">` is set, `.options` wraps, inputs use
  `width: min(…, 100%)` with `box-sizing: border-box`, and under 480px the
  音読み / 訓読み rows stack label-above-input. Verified at 390px: no sideways scroll.

## Done: スキップ (わからない)
- #skip-btn sits in the middle of the 前へ / わからない / 次へ row; Ctrl+J (Cmd+J)
  does the same thing. Esc used to do this and no longer does — it was removed
  because Esc is how you cancel an IME conversion.
- Skipping shows all readings in #all-readings, locks both inputs and relabels the
  button 次へ. `showAnswer(item, onOk, kunOk)` does this for a correct answer too, so
  both states look the same and `waitingForNext` is set in one place.
- If a box already held a correct reading when わからない was pressed, that reading
  gets a ✓ in the reveal (skipKanji re-runs isReadingCorrect before revealing).
- Inputs are locked with `readOnly`, not `disabled`: a read-only input still receives
  keydown, so Enter keeps working to advance.
- `correctCount` counts only self-answered items; skipped ones go into `skippedItems`.
  Both are shared by the two modes and reset in startWordGame / startKanjiGame.
- At the end #summary replaces the alert: 「正解 X / スキップ Y」 plus one
  `.skipped-item` row per skipped kanji (kanji + readings) and a ホームへ button.
  The スキップした漢字 heading is hidden when nothing was skipped.
- `readingsText(item)` / `meaningsText(item)` build the strings; used in-game and
  in the summary. In-game the reveal is built from `readingPart()` spans instead,
  so a ✓'d reading can be coloured; the resulting text is identical.
- `showSummary()` is shared by both modes; `itemReadingsText(item)` picks the right
  shape (`item.readings` for 単語, on/kun for 漢字) and the heading says 単語 or 漢字
  based on `selectedMode`.

## Done: 英語の意味 (meanings)
- `convert_kanji.py` now keeps `(info.get("meanings") or [])[:3]`, so entries are
  `{ kanji, on, kun, meanings }`. Three is enough to be useful without wrapping.
- #all-readings is now a <div> holding #reveal-readings and #reveal-meanings.
  Meanings join with ", " in small gray text (14px, #999) under the readings, and
  #reveal-meanings is `hidden` when the kanji has none.
- Shown on a correct answer as well as on a skip, so the full answer is always seen
  before moving on.
- The summary rows show meanings too (`.skipped-meaning`, hidden when empty).
- Coverage: every N5–N1 and その他 kanji has meanings; 2272 of the 9958 超難 do not.

## Done: 単語 data (words.js)
- `convert_words.py [csv-dir]` reads n5.csv–n1.csv from
  github.com/jamsinclair/open-anki-jlpt-decks (src/), kept in jlpt-csv/, and writes
  `words.js`: `const wordLists = { N5…N1 }`.
- CSVs actually have 5 columns (expression, reading, meaning, tags, guid), not 3.
- Per entry: `{ kanji, readings: [...], meanings: [...] }`. `readings` is an array,
  not a single `reading`, because some words list alternatives ("いい; よい") and any
  of them counts as correct — same shape as 漢字 mode's `on` / `kun`.
- Cleaning: strip 〜 ～ ~ , brackets (keeping their contents), spaces and 。 from both
  expression and reading, so "〜 (まる) ごと" → "まるごと". Note there are THREE tilde
  characters and this data mostly uses ～ (U+FF5E), not 〜 (U+301C).
  Alternatives split on ; ・ 、. An expression with ";" keeps its first form
  ("足; 脚" → "足"). 々 is a real character and is kept.
- Meanings split on ", " only (the data also uses "; ", which stays joined), max 3.
- Kana-only words (ああ, カメラ) are included; 1195 of 8112 have kanji == reading.
- Counts: N5 713 / N4 663 / N3 2140 / N2 1897 / N1 2699 (8112 total, ~740 KB).
- Regenerate with `python convert_words.py jlpt-csv`.

## Done: 漢字 data (data.js)
- `convert_kanji.py` reads kanji.json (KANJIDIC via kanji-data) + kanji-jouyou.json
  and writes `data.js`: `const kanjiLists = { N5…N1, その他, 超難 }`.
- Grouping: `jlpt_new` → N5–N1; else in jouyou → その他; else → 超難.
- Per entry: `{ kanji, on: [...], kun: [...], meanings: [...] }`, hiragana readings,
  up to 3 English meanings.
  訓読み keeps okurigana ("." removed, 接頭/接尾 forms with "-" dropped, deduped).
  A kanji with no readings at all is skipped.
- Counts: N5 79 / N4 166 / N3 367 / N2 367 / N1 1232 / その他 172 / 超難 9958.
  data.js is ~1.3 MB; regenerate with `python convert_kanji.py` after editing it.
- その他 and 超難 are 漢字-mode only: `.level-btn.kanji-only` buttons are hidden
  (and deselected) when 単語 mode is chosen — `wordLists` has no data for them.

## Done: 振り返り (前へ / 次へ)
- Both modes have a three-button row: 前へ / わからない / 次へ, each in a `.nav-cell`
  with a small shortcut hint underneath (Ctrl+F / Ctrl+J / Enter). All three are
  outline accent pills (`.pill-btn`).
- `answered[i]` records each finished question the moment its answer is revealed:
  `{ item, outcome: "ok" | "skip", typed, ok, onOk, kunOk }`. Recording at reveal
  time (not when advancing) is what lets the CURRENT question be restored if you
  walk back and return to it mid-reveal.
- `reviewIndex` is the question being looked at, or `null` when playing normally.
  `inReview()` is the test used everywhere.
- A review page is READ-ONLY: it fills the inputs with the correct reading(s),
  locks them, shows 「✓ 正解」 or 「✕ スキップ」, the readings and the meanings, hides
  the わからない cell, shows the 振り返り中 tag and sets the counter to that
  question's number. It never touches `correctCount` or `skippedItems`.
- 前へ is disabled on question 1; 次へ is disabled unless you are in review.
  NOTE: that means on the current question, after a reveal, the MIDDLE button reads
  次へ while the right-hand 次へ is greyed out. Two buttons, same label. It follows
  the spec but is worth revisiting.
- `draft` holds what you had typed before stepping back, and `exitReview()` writes
  it back. Order matters there: showWord/showKanji resets the screen FIRST, then
  the draft goes back in, then the reveal is rebuilt if `waitingForNext` was set.
- Starting a game clears everything through `resetGameState()`.
- 振り返り is solo-only: `versusActive` disables 前へ and makes `goPrev()` return.

## Done: キーボードショートカット
- One `keydown` listener on `document` handles all of it. It returns immediately
  unless a game screen is visible, so Home and the results screen are untouched.
- `event.isComposing` is checked once at the top: while the IME is composing every
  key is left alone.
- Ctrl+J / Cmd+J = わからない. Ctrl+F / Cmd+F = 前へ. Both call `preventDefault()`,
  which does stop Chrome's and Edge's downloads/find — verified in both.
  `event.ctrlKey || event.metaKey` covers Windows and Mac.
- Enter: in review → 次へ; after a reveal → next question; otherwise → check answer.
  The per-input Enter listeners were removed so there is ONE place that decides.
  Enter is ignored when the target is a BUTTON (the button's own click handles it),
  and `blurActiveButton()` runs after each review step so Enter keeps meaning 次へ
  rather than re-firing the button you just clicked.

## Done: ゲーム画面のレイアウト
- `body` is a flex column with `min-height: 100vh` and `box-sizing: border-box`
  (the padding has to count toward the height). The `min-height` is what keeps the
  background covering the whole viewport when a screen is short. It used to also
  feed `footer { margin-top: auto }`; the footer is gone, but nothing else changed,
  so the rule stays as it is.
- `.nav-row` is a 3-column grid (`repeat(3, 1fr)`), `width: min(300px, 100%)`,
  `margin: 24px auto 0`. Grid, not flex+wrap, for three reasons: the buttons are
  always the same width, hiding the わからない cell during 振り返り leaves 前へ / 次へ
  where they were, and the row can never grow wider than the input.
  `.pill-btn` is `width: 100%`, 15px (14px on phones), `white-space: nowrap`.
- 24px is the gap between the input(s) and the button row. In 漢字 mode it comes out
  of margin collapsing (`.reading-row` 16px bottom vs `.nav-row` 24px top → 24px).
- `.nav-cell` gap is 6px so each button and its hint read as one group.
- 音読み / 訓読み inputs are `min(300px, 100%)`, the same as `#answer`, so the button
  row matches the input exactly in both modes.
- The 漢字 row is `ラベル(80px) + gap(16px) + 入力欄`, so the input's centre is 48px
  right of the page centre. `#kanji-game .nav-row` gets `transform: translateX(48px)`
  to sit directly under it, reset to `none` under 480px where the label stacks above.
- Both game screens lost their `<h1>` so the kanji/word is the focus; the header
  (☰ / 「3 / 20」 / ⚙) stays visible throughout.
- `index.html` links `style.css?v=8` — bump that when a CSS change seems to do nothing.

## Done: ゲームをやめる (✕ / Esc)
- `#exit-btn` (✕, `aria-label="ゲームを終了"`) sits after ⚙ in the header. It is
  `hidden` on the home and results screens and shown by startWordGame /
  startKanjiGame; goHome and showSummary hide it again.
- ✕ or Esc opens `#quit-dialog`, an in-page box — NOT `confirm()`, which cannot be
  themed. Esc only reaches it when the IME is not composing: the `event.isComposing`
  check moved to the very top of the keydown listener, before everything else.
- The box is a full-screen overlay (`position: fixed; inset: 0; z-index: 10`) over
  `--overlay`, so the game both dims AND stops receiving clicks — that is the whole
  of "the game is paused". Typing is stopped by moving focus to 続ける, and the
  shortcuts by `if (quitOpen) { handleQuitKey(event); return; }` at the top of the
  keydown listener.
- Enter and Esc both mean 続ける, the safe default. Enter is only allowed through to
  the button when the target IS 終了 (then the button's own click runs), so Tab +
  Enter is the only keyboard way out. Tab is trapped between the two buttons.
  Clicking the dark area outside the box also means 続ける.
- 続ける → `closeQuitDialog()` closes and calls `focusInput()` (the mode's input).
  `hideQuitDialog()` is the version that does NOT move focus; goHome uses it.
- 終了 → `quitGame()`. `answeredCount()` is `answered.filter(Boolean).length`
  (`answered` is a sparse array, so filter skips the holes). 0 answered → straight
  home, otherwise the normal `showSummary()` with the score so far. Unanswered
  questions were never recorded, so nothing extra had to be excluded.
- Works mid-振り返り too: the dialog opens over the review page, 続ける returns to it.
- `.dialog-buttons button:focus` is `:focus`, not `:focus-visible`, so the ring shows
  even when the box was opened by clicking ✕ with the mouse.
- New colours `--overlay` / `--dialog-bg` are defined in BOTH `:root` blocks.

## Done: このサイトについて (☰ メニュー)
- ☰ → 「このサイトについて」 opens `#about-panel`: the site description, the data
  credits (KANJIDIC / Jonathan Waller / kanji-data / open-anki-jlpt-decks) and a
  link to the GitHub repo. This is where the footer's credits went, and the
  licenses require them, so don't drop them.
- **It is NOT a `<section>`**, so `showScreen` never touches it. The screen
  underneath stays exactly as it was and is only covered up: closing it needs no
  "where did I come from" bookkeeping, because nothing was changed. That is also
  what makes it safe to open mid-game — nothing pauses, nothing is lost, and in
  対戦 the clock keeps running (opening a panel must not be a way to stop it).
- It is a full-screen `position: fixed` overlay on an opaque `--bg` (not
  `--overlay`): it covers the header too, so 戻る is the only thing you can press
  while it is open. `z-index: 30` puts it above `#menu-panel` (20) and
  `#quit-dialog` (10). Those two can never be open at the same time as it anyway
  — the menu closes itself on the way in, and the quit dialog swallows both Esc
  and every click, so ☰ is unreachable while it is up.
- `openAbout()` moves focus to 戻る, so typing can't land in the answer box behind
  it. `closeAbout()` gives focus back with `focusInput()` when a game screen is
  visible — the half-typed answer is still sitting in the input, untouched.
- Esc closes it. That check sits at the VERY TOP of the keydown listener (after
  `isComposing`, before `menuOpen` and `quitOpen`) and `return`s for every other
  key, which is what stops Enter / Ctrl+J / Esc→終了 from reaching the game.
  Esc is `preventDefault`ed; nothing else is, so Tab still walks the links.
- The links carry `target="_blank" rel="noopener"`. In the same tab they would
  throw away a game in progress — a real risk now that the credits can be opened
  from inside one.
- The box inside it is `.panel-box`, shared with `#settings-panel` (it used to be
  `.about-box`). The overlay rules are shared too: `#about-panel, #settings-panel`
  is one selector in style.css, and so is the `[hidden]` pair. A third panel of
  this kind should join those selectors rather than copy them.

## Done: 翻訳の言語 (⚙ の設定)
The ⚙ button finally does something: it opens `#settings-panel`, which holds one
setting — which language(s) the meaning is shown in when an answer is revealed.
No API and no network call: English is the data already in words.js / data.js,
and Nepali is a lookup table in a file that is not written yet.

- `#settings-panel` is built exactly like `#about-panel` (see above): NOT a
  `<section>`, so `showScreen` never touches it; a full-screen opaque `--bg`
  overlay at `z-index: 30` that covers the header, so 戻る is the only way out.
  Opening it mid-game pauses nothing and loses nothing — in 対戦 the clock keeps
  running, which is the point. `openSettings()` focuses 戻る, `closeSettings()`
  gives focus back with `focusInput()`. Esc closes it, and that check sits at the
  top of the keydown listener next to the `aboutOpen()` one (same shape, same
  `return` for every other key).
- It can never be open together with the ☰ menu or このサイトについて: it covers
  ☰ and ⚙, `openSettings()` closes the menu on the way in, and the quit dialog
  swallows Esc and every click, so ⚙ is unreachable while that is up.

### えらび方 (1つか2つ)
- `LANGUAGES` is the whole list (`en` English / `ne` नेपाली) and the ONLY place a
  language is named. The buttons live in `#lang-options`, a plain `.options` div,
  so they borrow the home screen's `.selected` look for free.
- They are a 付け外し (toggle), not 1択: `toggleLang()` adds or removes. 0 languages
  is refused (`#lang-note` says so) — with none chosen there is nothing to show.
- `langs` is always rebuilt from `LANGUAGES` by filtering, never by pushing. That
  one line takes care of order, duplicates and unknown codes at the same time, so
  the toggle's buttons never come out in the order they were clicked.
- Saved in localStorage under `kanji-typing-langs` as `{ langs, active }`. Both
  the read and the write are wrapped in try/catch: a private window or blocked
  storage must fall back to the default (English only), not throw.

### 答えの下の切りかえ
- Four `.lang-toggle` divs, all built by `drawLangToggle(el, show)`:
  `#word-lang-toggle`, `#kanji-lang-toggle`, `#summary-lang-toggle` (結果画面) and
  `#race-lang-toggle` (対戦の結果). It is hidden unless BOTH are true: two
  languages are chosen, and an answer is actually on screen.
- **`show` is remembered in `el.dataset.show`.** Without it, choosing a second
  language while an answer is already revealed could not add the toggle under it
  — `refreshTranslations()` would not know whether that screen has a reveal.
- The translation box is the SAME element that used to hold the English meanings
  (`#word-meanings`, `#reveal-meanings`, `.skipped-meaning`), so nothing moved:
  readings → toggle → meaning, and the single 次へ after a reveal is untouched.
- `showTranslation(box, item)` fills a box AND remembers the `{ box, item }` pair
  in `translationTargets`, which is what lets one click rewrite every box on the
  screen (`refreshTranslations()`). The list is emptied by `clearTranslations()`
  whenever a screen is rebuilt (`resetGameState`, `showSummary`, `drawReview`),
  so it never holds elements that are gone.
- 振り返り (前へ) goes through `fillWordReveal` / `fillKanjiReveal` like a normal
  reveal, so review pages get the toggle with no extra code.

### ネパール語 (tr-ne.js — まだ無い)
- Loaded lazily: `loadNepaliIfNeeded()` appends `<script src="tr-ne.js">` the
  first time ネパール語 is chosen (`nepaliAsked` keeps it to once). The file does
  not exist yet, so today that is a 404 and nothing more — every lookup then
  returns 「翻訳なし」 and the page carries on. Its `load` handler calls
  `refreshTranslations()`, which covers the case where an answer was revealed
  before the file arrived.
- Expected shape: `const translationsNe = { "食べる": "खानु" }`, values either a
  string or an array. `translationsNeWords` / `translationsNeKanji` may be used
  instead when a form means different things as a word and as a kanji;
  `nepaliTable(item)` prefers those and falls back to `translationsNe`.
- **Checked with `typeof`, never `window.translationsNe`.** A top-level `const`
  in a classic script does NOT become a window property, so the window lookup
  would miss the table even when the file loaded; and a bare reference to a
  missing file's variable throws ReferenceError. `typeof` is the one form that
  gets both cases right.
- 翻訳なし is only for Nepali. English with no meanings (2272 of the 超難 kanji)
  keeps the old behaviour: empty string → `showTranslation` hides the row.

## Done: 対戦 ステップ1 (部屋とロビー) — versus.js
Read `MULTIPLAYER.md` first; it is the spec and it still describes the whole
feature. Step 1 is the Supabase connection, the ☰ menu, the ホスト / 参加
screens, room codes, the lobby, host migration and the 3-2-1 countdown.
**All three game types are built on top of it** — レース (step 2),
タイムアタック (step 3) and 早押し (step 4), one section each below.
Nothing is refused on the host's settings screen any more.

- `config.js` holds `supabaseConfig = { url, anonKey }`. The anon key is meant to
  be public, so it is committed and served. **Never put `service_role` there.**
- Supabase is loaded from a CDN (`@supabase/supabase-js@2.45.4`, UMD build, which
  defines `window.supabase`). Pinned to an exact version on purpose.
- `getClient()` builds the client the first time it is needed, with
  `auth: { persistSession: false }` (there is no login, so nothing to persist).
  It returns `null` if config.js is still the placeholder, and the two 「部屋を
  作る / 参加する」 buttons turn that into a visible message.
- **No database at all.** Realtime only: Presence for who is in the room,
  Broadcast for the スタート signal. Nothing to set up in the Supabase
  dashboard — default public channels on the anon key are enough.

### Room codes
- 4 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` — `0 O 1 I` are left out so
  a code is never ambiguous read out loud. The 参加 input uppercases as you type
  and silently drops anything not in that alphabet.
- Channel name is `room-XXXX`. The host checks for a collision: if anyone is
  already in the channel it throws the code away and rolls a new one (up to 3
  times). 32^4 = ~1M codes, so this effectively never fires.

### Presence: the player list
- Each player tracks `{ id, name, order }`. `id` is also the presence key.
- **`order` is a join counter, not a timestamp.** On joining you read the presence
  state and take `max(order) + 1`; the host is 0. Client clocks are not in sync,
  so `Date.now()` would let a joiner with a slow clock steal the crown.
- `players[]` is the roster and is **never shrunk**. On every `sync` the people in
  presence are added/updated, and everyone else is flagged `online: false` — that
  is what gives 「オフライン」 greyed-out rows instead of disappearing rows.
- **Host migration needs no election.** host = the online player with the smallest
  `order`. Everyone runs that same line on every sync, so when the host drops the
  next-earliest player becomes host everywhere at once.
- The room settings ride along in the **host's** presence payload, which is how a
  late joiner gets them with no request/response. When you become host and your
  payload has no settings yet (`trackedAsHost` is false), you `track()` again to
  put them there. That flag is also what stops track → sync → track looping.

### Joining, and 満員です — the 「joining」 probe
- **Supabase only sends presence state to a client that has called `track()`.**
  Subscribing and quietly reading the room first returns `{}` and fires no sync
  event at all — verified against the live project. So "look before you leap"
  is impossible, and the obvious design (decide, then join) cannot be written.
- What happens instead: `connectRoom` subscribes and immediately tracks the
  **marker payload** `{ id, joining: true }`. `roomMembers()` filters those out,
  so a probing client is invisible to everyone else. Once the room is visible,
  `finishProbe` → `enterRoom` decides: 0 members → 「その部屋は見つかりません
  でした」 (no DB, so "the room exists" only means "somebody is in it"),
  8 or more → 「満員です」, otherwise `trackPresence()` replaces the marker with
  the real payload. A rejected 9th player never appears in anyone's list —
  tested, the host's roster stayed at 8 names.
- `finishProbe` runs on the first `sync`, with `SYNC_WAIT` (1200 ms) only as a
  fallback; the `probing` flag keeps it to once. The host probes too, which is
  how it detects a room-code collision.
- **`track()` replaces that key's meta, it does not append one** — verified
  against the live project: after the real join the key carries exactly one
  meta and nothing is still flagged `joining`. `presenceMetas()` still prefers
  the non-`joining` meta per key rather than taking `[0]`, so that if this ever
  changed, a player would not be hidden behind their own stale probe forever.
- Verified with an adversarial probe (a held-open `joining` payload keyed to
  sort first, carrying `order: -5`, a name and fake settings): it stays out of
  the roster, the online count, the order numbering, the crown, the settings
  and the DOM.

### One rule for ties: `keyComesFirst`
- Two people joining at the same moment both read the same room and compute the
  same `max(order) + 1`, so **equal order numbers are normal, not a bug**. The
  tie is broken by presence key, and that rule lives in exactly one place
  (`keyComesFirst`), used by both `comparePlayers` (list order, and therefore
  the crown) and the `ahead` count in `enterRoom`. If those two ever disagreed,
  two clients could both believe they took the last slot.
- `ahead` counts *other* probes keyed before yours as already in. So a probe
  keyed after you is ignored (you join), and one keyed before you occupies the
  slot (you get 「満員です」). Both directions are tested.
- Equal orders also happen without a race: someone leaves and a later joiner
  takes their number back. Two independent clients were checked to produce a
  byte-identical online list and the same crown in that situation.
- `safeOrder()` sorts a member with no `order` last, so a malformed payload can
  never silently become host.
- The 2–8 limit counts **online** players. An offline player's slot can be taken
  by a new joiner, because presence is all a joiner can see.
- A player's roster only holds people it has *seen*, so someone who joins late
  does not list players who left before they arrived. Everyone's live list
  agrees; only the greyed-out history differs.

### Testing 対戦 locally
- Needs HTTP (`python -m http.server 8777`) — the Chrome extension will not
  touch `file://` pages.
- To fake extra players, give each one **its own `createClient`**. Opening a
  second channel for the same `room-XXXX` topic on an existing client joins the
  *same* Phoenix membership: unsubscribing one then silently drops that client
  out of presence, and the symptom is confusing (the host keeps a stale
  `presenceState()` showing itself while everyone else marks it offline).

### Lobby and countdown
- スタート is `hidden` for everyone but the host and `disabled` under 2 online
  players. `#lobby-note` says which of those is true.
- スタート broadcasts `start`. The channel is created with
  `broadcast: { self: true }` so the host receives its own message — one code
  path starts the countdown for everybody.
- The countdown is a full-screen overlay (`#countdown`, `--overlay`) showing
  3 → 2 → 1, each number replayed through the `.pop` animation by removing and
  re-adding the class (the `void offsetWidth` in between is what forces the
  restart). `startCountdown(onDone)` takes a callback and runs it at 0;
  `stopCountdown()` clears it, so the callback is read into a local FIRST.
- `leaveRoom()` unsubscribes, removes the channel and clears all room state.
  `goHome()` calls it, so 退出 / 戾る / ☰ → 対戦 can never leave a stale
  subscription behind.

## Done: 対戦 ステップ2 (レース) — versus.js の下半分 + script.js のつなぎ目

レースだけ。全員が同じ問題を自分のペースで解き、制限時間が来るか、残っている
全員が解き終わったら終わり。順位は 正解数 → 同点なら早く終わった人。

### ソロのゲーム画面をそのまま使う
- 対戦中の画面は `#game` / `#kanji-game` そのもの。答え合わせ・IME・カタカナ→
  ひらがな・複数の読み、全部ソロと同じコードが動く。対戦専用の画面は
  `#versus-result` (順位) と `#versus-hud` (進みぐあい) だけ。
- script.js 側のつなぎ目は「対戦とのつなぎ目」の節にまとまっている:
  `startVersusGame(questions, mode)` / `lockVersusGame()` / `clearVersusGame()` /
  `reportVersus()` / `finishGame()`。状態は `versusActive` と `versusDone` の2つ。
- `startWordGame(list)` / `startKanjiGame(list)` は**出題リストを受け取る形に変えた**。
  ホーム画面が `shuffle(...).slice(...)` を渡し、対戦はホストが配った物を渡す。
  対戦側でシャッフルし直すと、人によって順番が変わってしまう。
- `reportVersus()` は 4か所 (checkWord / skipWord / checkKanji / skipKanji) の
  **いちばん最後**で呼ぶ。`record()` の中ではだめ: record は `showWordAnswer` の
  前に走るので、`lockVersusGame()` が消した `waitingForNext` を直後に立て直されてしまう。
- `versusDone` は keydown リスナーの Esc の**後**で止める。先に終わった人も
  ✕ / Esc で部屋から出られる必要があるため。
- 対戦中の ✕ / Esc → 終了 は `goHome()` (= 部屋から出る)。確認ボックスの文も
  `openQuitDialog()` が対戦用に差し替える。

### 通信 (broadcast は3つだけ。データベースは相変わらず無い)
- `start` … ホストが `{ mode, seconds, questions, players }` を1回だけ流す。
  **問題そのものを送る** (インデックスではなく)。各自の data.js / words.js が
  古くても、全員が同じ問題を見られるようにするため。80問でも十分小さい。
  `players` がその回の出場者。この合図より後に来た人は入っていない = 観戦。
- `progress` … 1問答えるたびに `{ id, name, correct, done, total, finished, elapsed }`。
  `broadcast: { self: true }` なので自分にも返ってくる (道が1本で済む)。
- `again` … ホストの「もう一度」。全員 `backToLobby()`。
- 点数は各自のブラウザの自己申告。MULTIPLAYER.md の「やらないこと」のとおり。

### 時間 — 時計は使わない
- `performance.now()` で「スタートの合図から何ミリ秒たったか」を数える。
  端末の時計 (`Date.now`) はずれているので、**時刻そのものはやりとりしない**。
  合図は全員にほぼ同時に届くので、3・2・1 も時間切れもそろう。
- 同点のときの「早く終わった人」も、この経過ミリ秒 (`elapsed`) でくらべる。
  時間切れで終わった人は `elapsed = 制限時間` なので、必ず完走者より後ろ。
- **時間切れ = ゲームそのものの終わり**。「自分だけ終わって待つ」ではない
  (MULTIPLAYER.md の「時間切れで終わる」をそのまま実装)。

### 終わりの判定
- `endRace(reason)` は2通りから呼ばれる: 時間切れ (`raceTick`) と、
  `everyoneDone()` = 「オンラインの出場者が全員 finished」(`checkGameOver`)。
- 自分も出場者に入っているので、自分が解き終わるまでは終わらない。
  抜けた人 (オフライン) は待たない。だから `onPresenceSync` からも
  `checkGameOver()` を呼ぶ — 誰かが抜けた瞬間に終わることがある。
- `playerOnline()` は一覧に無い人を**オンライン扱い**にする。
  いない事にすると、知らない人の分でゲームを早く終わらせてしまう。
- 全問解き終わった判定は「最後の答えを**記録した**とき」。Enter を押して
  次に進むのを待たない。待つと、最後の1問の Enter を押さない人のせいで
  全員が時間切れまで待たされる。そのかわり画面は最後の答えを出したまま止める。

### 観戦 (ゲーム中に入ってきた人)
- ロビーのまま `#versus-hud` だけ見せる。`watchingGame()` が true の間は
  スタートも押せず、ロビーの一行が「今ゲーム中です」に変わる。
- ゲームが動いているかは**ホストの presence の `playing`**で分かる
  (`gameRunning()` を `trackPresence()` が入れている)。start の合図は後から来た
  人には届かないので、これが無いと何も分からない。
- `progress` は「答えたとき」にしか流れないので、入ってきた直後のバーが空に
  なる。`catchUpNewcomer()` が、オンラインの人数が増えた sync で自分の進みぐあい
  を流し直してこれを埋める。
- 出場者一覧を持っていない人は、届いた `progress` からバーを作る
  (`barPlayers()`)。名前が payload に入っているのはこのため。
- ホストが抜けて「start を受け取っていない人」がホストになれるのは、出場者が
  全員いなくなった時だけ (order は入った順なので、後から来た人の番号は必ず大きい)。
  その時はゲームも終わっているので、`gameRunning()` が false で正しい。

### 画面
- `#versus-hud` = 残り時間 + 全員のバー + 一行メモ。`<section>` の外にあるので
  ゲーム画面でもロビーでも同じ物が出る。自分の行は `.me` (アクセント色)、
  抜けた人は `.offline` で灰色 + 「オフライン」のふだ、終わった人は「完了」。
  残り10秒で時計が赤 (`#versus-timer.low`)。
- `#versus-result` = 時間切れ / 全員おわり → 順位 → 自分の答えの ✓ / ✕ →
  もう一度 (ホストだけ) / 退出。並べ方は `ranking()` ひとつだけで、同点は
  `elapsed`、それも同じなら `keyComesFirst` — 全員の画面で同じ順になる。
- もう一度 はホストが変わると出す相手も変わるので、`updateResultButtons()` を
  `onPresenceSync` からも呼ぶ (結果画面が出ていなければ何もしない)。
- 振り返りの行はソロの結果画面と同じ `.skipped-item` を使い回し、左に
  `.review-mark` (✓ / ✕) を足しただけ。
- `index.html` links `style.css?v=8`.

## Done: 対戦 ステップ3 (タイムアタック) — versus.js

レースのコードをほぼそのまま使う。**新しい画面も CSS も1つも増えていない。**
ちがうのは下の4点だけで、どれも `isTimeAttack()` で分けている。

- `gameType()` / `isTimeAttack()` が「今どの種類か」を答える唯一の場所。
  出場者は `start` の payload に入れた `type` (= `raceType`) から、ゲームの
  途中で入ってきた観戦者は**ホストの presence の設定**から読む (観戦者は
  `start` を受け取っていないので `raceType` が null のまま)。
- **問題数**: `pickQuestions()` が `roomSettings.count || TIME_ATTACK_COUNT`
  (300)。`slice` はデータが足りなければある分だけ返すので、それがそのまま
  「全部」になる (漢字 N5 なら 79問)。ホスト設定の 問題数 の組は
  `typeOptions` の `counts: null` でもともと隠れる。
- **終わり方は時間切れだけ**。`checkGameOver()` はタイムアタックでは何もせずに
  返る。問題を出し切った人は `raceFinished` になって「問題がなくなりました」と
  出して待つ (= レースの「おわり！」と同じ仕組み、文だけちがう)。
  ここで `everyoneDone()` を効かせてはいけない: 時間切れとほぼ同時に起きるので、
  人によって結果画面の文 (時間切れ / 全員おわり) が食いちがう。実際に起きた。
- **バー**: 終わりが無いので「何割進んだか」が作れない。`topCorrect()` =
  今いちばん正解している人を 100% にして、そこからの割合で伸ばす。
  「完了」のふだもタイムアタックでは出さない (終わりが無いので)。
- **同点のとき**: レースは `elapsed` (早く終わった人)、タイムアタックは
  `skipped` (スキップの少ない人)。そのために `progress` の payload に
  `skipped` を足した。並べ方は相変わらず `ranking()` 1か所だけ。
- 前へ・スキップ・✕ / Esc・観戦・ホストが抜けたとき・もう一度 は
  **レースと同じコードがそのまま動く**。足していない。

## Done: 対戦 ステップ4 (早押し) — versus.js の下のほう + script.js

レース / タイムアタックとちがい、**全員が同じ1問を同時に見る**。進行役は
ホストで、ホストが審判も兼ねる。画面も CSS も増えていない (HUD の時計が
「1問の残り時間」、バーが「点数」になるだけ)。

### 合図は3つ増えるだけ
- `round` … ホスト「第n問、いま始め」+ そのときの点数。**受け取った瞬間が
  合図**で、そこから `performance.now()` で数える。時刻は相変わらず送らない。
- `claim` … 出場者「合ってました」。**ホストに届いた順がそのまま早押しの順**。
- `result` … ホスト「この回は○○の勝ち (or 時間切れ)」+ 全員の点数。
- **点数を数えるのはホストだけ**。各自で数えると、claim の届く順が人によって
  ちがうので画面ごとに点数が食いちがう。`round` と `result` が点数を持ち回るので、
  ホストが変わっても、途中から見ている人も同じ点数になる。
- `progress` は早押しでは**使わない**。`sendProgress()` が `isQuiz()` で早々に
  返る — 自己申告の 0点 を流すと、ホストが配った点数を上書きしてしまう。

### 1回ぶんの流れ
`hostStartRound(n)` → `round` → 全員 `beginRound()` (時計を始め、`showQuizRound(n)`)
→ 誰かが正解 → `claim` → ホストの `takeClaim()` → `hostDecideRound()` → `result`
→ 全員 `takeRoundResult()` (答えを見せる) → ホストが2秒待って次の回。
時間切れは `roundTick()` がホストの側で見つけて `hostDecideRound(null)`。
- **2通目以降の claim は `quizOver` で落ちる**。1回につき必ず1点。
- `n` が問題数に届いたら、その `round` がそのまま「ぜんぶ終わり」の合図になる。

### 気をつけたところ
- **カウントダウン中に1問目が来ることがある**。`start` の届く時間は人によって
  少しちがうので、自分の 3・2・1 が終わる前にホストの `round` が来る。
  `quizReady` が false の間は `pendingRound` に預けて、ゲーム画面に入った
  ところで出す。これが無いと、その人だけ画面が止まる。
- **審判の交代** (`takeOverAsReferee`) は `onPresenceSync` から、
  「ホストでなかった → ホストになった」**その瞬間だけ**呼ぶ (`wasHost`)。
  sync のたびに呼ぶと同じ問題を何度も配ってしまう。結果が出ていない回は
  **同じ回をやり直す** (前のホストがいつ始めたかは分からないので残り時間を
  引きつげない)。出場していない人 (観戦) は審判にならない。
- **窓を閉じられると presence が気づくのに時間がかかる**。Supabase が落ちたと
  見なすまで **30秒ほど**かかり、その間 早押しは進行役がいないので止まって
  見えた (実測 33秒)。これは下の「対戦 の立ち直り」で直した。
- ソロの `checkWord` / `checkKanji` は**使わない**。点も記録も答えの表示も
  するので早押しには合わない。`checkQuizAnswer()` が合否だけを返し、
  `showQuizAnswer()` が審判の返事で答えを出す。`record()` の ✓ は
  「自分が点を取った回」。
- `versusQuiz` (script.js) が立っている間は わからない を隠し、Ctrl+J も効かない。
  答えを見せている間は `lockVersusGame()` の `versusDone` で Enter も止まる
  (次に進めるのはホストだけ)。

### 画面まわりの分かれ目
- `drawBars` … レースだけが「どこまで進んだか」。タイムアタックと早押しは
  `topCorrect()` で先頭の人を 100% にした点数くらべ (`byScore`)。
  「完了」のふだが出るのもレースだけ。
- `drawRanking` … 早押しは**同点なら同じ順位** (1位・2位・2位・4位)。単位も
  「点」。レース / タイムアタックは同点でも必ず差が付くのでそのまま並び順、
  単位は「問」。
- `showTime` … 赤くなるのは、早押しは残り3秒から (1問 10〜15秒しか無いので
  10秒では最初から赤い)、他は残り10秒から。
- `hudNote` … 早押しの「○○ が正解！」はここ。観戦の人 (ゲームの途中で来た人を
  ふくむ) には、誰が取ったかを知る手だてがこれしかない。

## Done: 対戦 の立ち直り (抜けた人・切れた人) — versus.js

抜けた人を待って止まってしまう問題の直し。**画面も CSS も1つも増えていない。**
足したのは broadcast 2つ (`leaving` / `beat`) と、それを読む関数だけ。

### `leaving` — 「今から抜けます」(全モード共通)
- `announceLeaving()` が `channel.send({ event: "leaving" })` と `channel.untrack()`
  を流す。`pagehide` と `beforeunload` の両方に付けてあり (`leftAnnounced` で
  流すのは1回だけ)、`unsubscribe()` からも通るので 退出 / ✕ / ☰ も同じ道。
- **なぜ2つ流すのか**: `untrack()` は presence をその場で消す本筋、broadcast は
  それが届かなかったときの保険。どちらも1フレームで送れるので、閉じる直前でも間に合う。
- 受けた側は `goneIds` に id を足す。`presenceMetas()` がそこを読みとばすので、
  **一覧の作り直し・ホストの決め直し・進行役の交代・終わりの判定が全部そのまま動く**
  (`takeLeaving` は最後に `onPresenceSync()` を呼ぶだけ)。`goneIds` は消さない:
  つなぎ直した人は新しい `myId` で入ってくるので、取り消す必要が無い。
- 効き: 早押しの進行役の交代が **33秒 → 約0.1秒**。レース / タイムアタックも
  閉じた窓が **約50ミリ秒**で「オフライン」になり、残った人が解き終わった時点で
  ちゃんと「全員おわり」になる (前は抜けた人を30秒待っていた)。

### `beat` — 心ぱく (早押しだけ)
- 通信が切れた人は `leaving` を流せないので、こちらが保険。出場者は全員
  `HEARTBEAT_MS` (2秒) ごとに `beat` を流し、`HEARTBEAT_DEAD` (6秒) 届かない人は
  presence にまだ残っていても進行役えらびから外す。`HEARTBEAT_CHECK` (1秒) ごとに
  見なおす。**レース / タイムアタックでは動かさない** (進行役がいらない)。
- 進行役を決めるのは `refereeId()` 1か所だけ。ホストの決め方 (入った順が
  いちばん早いオンラインの人) と**同じ規則で、「オンライン」を「心ぱくが届いて
  いる」に変えたもの**。同じ番号のときは `keyComesFirst` (並べ方の規則はここだけ)。
- **自分の心ぱくは自分で書きこまない。返ってきたものを数える** (`broadcast.self`)。
  これが「進行役が2人にならない」しかけ: 返ってこない = 切れているのは自分、と
  自分で分かるので `refereeId()` が null を返して**自分から手を引く**。
  実測では、切れた側が 6.0秒で手を引き、別の人が 6.3秒で引きついだ
  (= 2人になる瞬間が無い)。つながり直すと番号のいちばん小さい人に戻るので、
  代わりをしていた人は `checkReferee` の下半分で手を引く。
- `checkReferee()` が「なった / やめた」の**その瞬間だけ**動く唯一の場所。
  心ぱくのタイマーと `onPresenceSync` の両方からここを通る (前の `wasHost` は廃止)。
  `isHost()` のままなのは 王かん・スタート・もう一度・設定の配布で、1問ずつの
  進行は全部 `isReferee()` に変えた。
- HUD の一行が「通信が切れています。つなぎ直しています…」になるのも
  `!beatAlive(myId)` から。切れている間は合図が何も来ない = HUD を書きかえる物も
  無いので、`checkReferee()` の最後で `updateHud()` を呼んでいる (これが無いと
  文が出ない。実際に出なかった)。

### つなぎ直し
- `channel.subscribe` の `SUBSCRIBED` は**つなぎ直しのたびにもう一度来る**。
  前のコードはそこで `joining` の印を track し直していたので、つなぎ直した人が
  全員の一覧から消えるところだった。`probing` で分け、2回目からは
  `trackPresence()` (本当の payload) を出すようにした。
- `CHANNEL_ERROR` / `TIMED_OUT` で `failConnect` するのは `connecting` の間だけ。
  ゲーム中の一時的な切れで部屋から放り出さないため (Supabase が自分でつなぎ直す)。
- 切れている間に過ぎた早押しの回は**取りもどさない**。つながった次の `round` から
  戻る (実測、次の回で合流)。残り時間を引きつぐ手だてが無いので、これでいい。
- 心ぱくが 6秒で気づくのに対し、**Supabase が自分で socket を捨ててつなぎ直すのは
  30秒ほどかかる** (向こうの heartbeat の間ごう)。切れた本人の復帰はそれ待ち。
  ただしその間もゲームは別の進行役で進んでいるので、止まるのは本人だけ。

### ここを直すときに気をつけること
- `goneIds` を読むのは `presenceMetas()` 1か所だけにしておくこと。
  満員の数え方 (`enterRoom` の `ahead`) もそこを通っているので、別に数え直すと
  2人が同時に最後の席を取れてしまう。
- `beats` に自分の時刻を直接入れないこと。入れた瞬間に「切れているのは自分」が
  分からなくなり、戻ってきたホストが2人目の進行役になる。

## Deployment
- Repo: https://github.com/prateeksubedi-ops/kanji-typing (public, branch `main`).
- Hosted on Vercel as a static site. No build step, no framework preset
  (Framework Preset: Other, no build command, output directory = the repo root).
- **Every push to `main` redeploys automatically.** A push to any other branch
  gets its own preview URL. There is nothing to run by hand.
- `vercel.json` is deliberately absent — a root index.html with no build command
  needs no config. Only add one for rewrites, headers or redirects.
- `.vercelignore` keeps the source data out of the *deployment* while it stays in
  Git: jlpt-csv/, kanji.json, kanji-jouyou.json, both convert_*.py, CLAUDE.md,
  MULTIPLAYER.md. So the live site is index.html + style.css + script.js +
  versus.js + config.js + data.js + words.js (~2 MB). If you add a file the page
  needs, make sure it is not ignored here — **config.js and versus.js must be
  served**, or 対戦 breaks on the live site only.
- data.js and words.js are generated but ARE committed, because the site has no
  build step — the deployment serves them as-is. Regenerate and commit them
  after changing either converter.
- Licensing is SPLIT, and this matters when adding files: the code is MIT
  (LICENSE, © 2026 Pratik Subedi), but data.js is CC BY-SA 4.0 (KANJIDIC
  derivative — share-alike, so anything built from it inherits that) and
  words.js is CC BY (Jonathan Waller's lists). MIT does not cover either.
  README.md's「License」section is the authoritative statement; keep it accurate.
- README.md carries the required license credits and must keep matching
  `#about-panel` in index.html (they used to live in a footer; they do not any
  more). The chain is longer than it looks: kanji.json comes from
  kanji-data (MIT) but the data in it is KANJIDIC (EDRDG, CC BY-SA 4.0), and the
  CSVs come from open-anki-jlpt-decks (Jonathan Waller's lists, CC BY).
- Supabase: used by 対戦 for Realtime only (no tables, no auth). Accounts and
  saved progress are still unbuilt.

## Planned
- 対戦 (multiplayer) is **complete** — all three game types are built.
  What is left is polish, not features: a late joiner's scoreboard is empty
  until the next 早押し round broadcast. A player who drops out (closed window,
  lost connection) no longer stalls anything — see 対戦 の立ち直り above.
- Romaji input mode: user types romaji with IME off, site converts live to kana
  (like 寿司打). Auto-detect IME vs romaji in the same box. Accept variant spellings
  (shi/si, chi/ti, tsu/tu, fu/hu, ji/zi), handle ん and っ.
- `tr-ne.js`, the Nepali lookup table — the site already loads it when ネパール語
  is chosen; until the file exists every word shows 「翻訳なし」. Adding another
  language is `LANGUAGES` + one `<button class="lang-btn">` + a loader like
  `loadNepaliIfNeeded()`.
- Accounts and saved progress (Supabase) — nothing built yet.
- Maybe trim 超難 (~10,000 very rare kanji) down by frequency ranking.
- Timer, speed stats, mistake review.

## Large files
- NEVER read these in full — they are generated or downloaded source data, and
  reading one burns the whole context window:
  `data.js` (~1.3 MB), `words.js` (~740 KB), `kanji.json`, `kanji-jouyou.json`,
  and anything in `jlpt-csv/`.
- `.claude/settings.json` denies `Read` on all of them, so the Read tool will
  refuse. That is on purpose; don't work around it.
- To check them, use small commands instead:
  - first characters: `python -c "print(open('data.js',encoding='utf-8').read(300))"`
  - count entries: `python -c "import json,re;print(len(re.findall(r'\"kanji\":', open('data.js',encoding='utf-8').read())))"`
  - look one entry up: `grep -o '{"kanji":"食"[^}]*}' data.js`
  - CSV shape: `head -3 jlpt-csv/n5.csv`
- The converters (`convert_kanji.py`, `convert_words.py`) are the readable
  description of what is in these files — read those instead.

## Notes
- Keep code beginner-readable: simple functions, comments explaining new concepts.
- Two CSS traps that have each bitten more than once:
  - an element that sets `display` ignores the `hidden` attribute unless it also has
    its own `[hidden] { display: none }` rule;
  - an id selector beats any class, so don't set a property on an id that a class is
    meant to override later. A descendant rule like `.options button` (0,1,1) also
    beats a bare class (0,1,0), which is why the three pill buttons live in
    `.nav-row` / `.nav-cell` rather than inside `.options`: there they can just be
    `.pill-btn` with nothing to fight.
- An inline-block element followed by an input can share a line box. `#word` and
  `#kanji` are therefore `display: block` with `width: fit-content` and auto side
  margins — as inline-block, the word sat *beside* its input at desktop width.
- The browser caches style.css hard; add `?v=…` when a CSS change seems to do nothing.