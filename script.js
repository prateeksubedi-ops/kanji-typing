// ===== 画面 (screens) =====
const home = document.getElementById("home");
const game = document.getElementById("game");
const kanjiGame = document.getElementById("kanji-game");

// 画面は全部 <section>。ひとつ出すときに他を全部隠したいので、まとめて持っておく。
// 対戦の画面が増えても、ここを通していれば隠し忘れが起きない。
const allScreens = document.querySelectorAll("section");

function showScreen(element) {
    allScreens.forEach(function (s) {
        s.hidden = s !== element;
    });
    placeHud();   // 対戦の進みぐあいの置き場所は、どの画面かで変わる
}

// ===== 広い画面の右がわの箱 =====
// 広い画面 (1024px 以上) では、ゲーム画面が左右2列になり、答えは右の箱
// (.answer-panel) に出る。せまい画面ではその箱が「無い」のと同じ
// (style.css の display: contents) なので、下の関数はどちらの幅でも
// そのまま呼んでよい。

const WIDE_SCREEN = 1024;   // style.css の @media と同じ数

// 答えがもう出ているか。CSS がこの class を見て、
// 「答えるとここに表示されます」の案内と、答えを入れかえる。
function setRevealed(section, on) {
    section.classList.toggle("revealed", on);
}

// 今ゲーム画面が出ているなら、その右の箱。出ていなければ null。
function currentPanel() {
    if (!game.hidden) {
        return game.querySelector(".answer-panel");
    }
    if (!kanjiGame.hidden) {
        return kanjiGame.querySelector(".answer-panel");
    }
    return null;
}

// 対戦の進みぐあい (#versus-hud) の置き場所を決める。
// #versus-hud は <section> の外にあるので、ふだんは今出ている画面の下に
// 出る (ロビーで観戦しているときはこれでよい)。広い画面でゲーム中のときだけ
// 右の箱の中に移す。**要素を動かすだけ**なので、バーも時計も versus.js が
// 書いた中身のまま動く。何度呼んでもよい (もう同じ場所なら何もしない)。
function placeHud() {
    const hud = document.getElementById("versus-hud");
    const panel = versusActive && window.innerWidth >= WIDE_SCREEN
        ? currentPanel()
        : null;

    document.querySelectorAll(".answer-panel").forEach(function (p) {
        p.classList.toggle("has-hud", p === panel);
        // 早押しは、答えを見せている間も点数を出しっぱなしにする
        p.classList.toggle("hud-quiz", p === panel && versusQuiz);
    });

    if (panel) {
        if (hud.parentElement !== panel) {
            panel.insertBefore(hud, panel.firstChild);
        }
    } else if (hud.parentElement !== document.body) {
        // もとの場所 (カウントダウンの前) に戻す
        document.body.insertBefore(hud, document.getElementById("countdown"));
    }
}

// 幅が変わったとき (窓の大きさを変えた・画面を回した) も置き直す。
window.addEventListener("resize", placeHud);

// ===== 単語モードの要素 =====
const word = document.getElementById("word");
const answer = document.getElementById("answer");
const result = document.getElementById("result");
const wordReadings = document.getElementById("word-readings");
const wordMeanings = document.getElementById("word-meanings");
const wordPrevBtn = document.getElementById("word-prev-btn");
const wordActionBtn = document.getElementById("word-action-btn");
const wordActionHint = document.getElementById("word-action-hint");
const wordNavRow = document.getElementById("word-nav-row");
const wordReviewTag = document.getElementById("word-review-tag");

// ===== 漢字モードの要素 =====
const kanjiEl = document.getElementById("kanji");
const onRow = document.getElementById("on-row");
const kunRow = document.getElementById("kun-row");
const onAnswer = document.getElementById("on-answer");
const kunAnswer = document.getElementById("kun-answer");
const kanjiResult = document.getElementById("kanji-result");
const allReadings = document.getElementById("all-readings");
const revealReadings = document.getElementById("reveal-readings");
const revealMeanings = document.getElementById("reveal-meanings");
const prevBtn = document.getElementById("prev-btn");
const actionBtn = document.getElementById("action-btn");
const actionHint = document.getElementById("action-hint");
const navRow = document.getElementById("kanji-nav-row");
const reviewTag = document.getElementById("review-tag");

// ===== 翻訳の言語の切りかえ (答えの下に出る) =====
// 4つとも中身は JS が作る。答えを見せている間だけ、2言語えらんでいれば出る。
const wordLangToggle = document.getElementById("word-lang-toggle");
const kanjiLangToggle = document.getElementById("kanji-lang-toggle");
const summaryLangToggle = document.getElementById("summary-lang-toggle");
const raceLangToggle = document.getElementById("race-lang-toggle");
const langToggles = [
    wordLangToggle, kanjiLangToggle, summaryLangToggle, raceLangToggle
];

// ===== 結果画面の要素 =====
const summary = document.getElementById("summary");
const score = document.getElementById("score");
const skippedTitle = document.getElementById("skipped-title");
const skippedList = document.getElementById("skipped-list");
const homeBtn = document.getElementById("home-btn");

// ===== ヘッダーの要素 =====
const progress = document.getElementById("progress");
const exitBtn = document.getElementById("exit-btn");

// ===== 終了の確認ボックスの要素 =====
const quitDialog = document.getElementById("quit-dialog");
const quitTitle = document.getElementById("quit-title");
const quitNote = document.getElementById("quit-note");
const quitCancel = document.getElementById("quit-cancel");
const quitConfirm = document.getElementById("quit-confirm");

// ===== ホーム画面の要素 =====

const startBtn = document.getElementById("start-btn");
const customCount = document.getElementById("custom-count");
const modeButtons = document.querySelectorAll(".mode-btn");
const levelButtons = document.querySelectorAll(".level-btn");
const countButtons = document.querySelectorAll(".count-btn");
// その他 と 超難 は漢字モード専用 (単語データが無い)
const kanjiOnlyButtons = document.querySelectorAll(".level-btn.kanji-only");

let selectedMode = null;
let selectedLevel = null;
let selectedCount = null;

// ===== データ =====
// wordLists は words.js、kanjiLists は data.js にある。


// ===== ゲームの状態 =====
let gameWords = [];   // 単語モードの出題リスト
let gameKanji = [];   // 漢字モードの出題リスト
let index = 0;
let waitingForNext = false;  // 答えを見せている間 true
let correctCount = 0;        // 自力で正解した数 (両モード共通)
let skippedItems = [];       // わからないを押した単語/漢字 (両モード共通)

// ===== 振り返り (前へ / 次へ) の状態 =====
// answered[i] = 第 i 問を解いたときの記録。前へ で見返すのに使う。
// window.history と名前がぶつかるので history とは呼ばない。
let answered = [];
// 振り返りで見ている問題の番号。null なら「今の問題」を解いている。
let reviewIndex = null;
// 振り返りに入る前に入力してあった文字。戻るときに書き戻す。
let draft = null;

// 終了の確認ボックスが開いているか。開いている間はゲームを止める。
let quitOpen = false;

// ===== 対戦 (versus.js) とつながる部分 =====
// 対戦のゲーム中か。true の間だけ、ソロと動きを変える:
//   ・前へ (振り返り) が使えない
//   ・答えるたびに自分の進みぐあいを versus.js から配信する
//   ・最後まで解いても結果画面は出さない (順位は versus.js が出す)
let versusActive = false;
// 対戦で自分の番が終わったか (全問終わり か 時間切れ)。
// true の間は入力もショートカットも受け付けない。
let versusDone = false;
// 早押しか。早押しだけはソロと答え合わせの流れがちがう:
//   ・自分で答え合わせはするが、点数も記録も答えの表示もしない
//     (誰が勝ったかを決めるのは審判 = ホスト)
//   ・次の問題に進めるのは自分ではなくホスト
//   ・スキップが無い
let versusQuiz = false;

// ===== 共通の関数 =====

// カタカナをひらがなに直して、前後の空白を取る。
// カタカナとひらがなは文字コードがちょうど 0x60 (96) ずれているので、引き算で変換できる。
function normalizeKana(text) {
    let out = "";
    for (const ch of text.trim()) {
        const code = ch.codePointAt(0);
        if (code >= 0x30a1 && code <= 0x30f6) {       // ァ〜ヶ
            out = out + String.fromCodePoint(code - 0x60);
        } else {
            out = out + ch;
        }
    }
    return out;
}

// ヘッダーの「3 / 20」。ゲーム中だけ出す。
function setProgress(now, total) {
    progress.textContent = now + " / " + total;
    progress.hidden = false;
}

// 判定メッセージを出す。kind は "ok" / "ng" / "skip" で色が変わる。
function setFeedback(el, text, kind) {
    el.textContent = text;
    el.className = "feedback " + kind;
}

function shuffle(list) {
    const copy = list.slice();
    const shuffled = [];

    while (copy.length > 0) {
        const r = Math.floor(Math.random() * copy.length);
        shuffled.push(copy[r]);
        copy.splice(r, 1);
    }
    return shuffled;
}

function goHome() {
    hideQuitDialog();
    closeMenu();
    leaveRoom();        // 対戦の部屋に入っていたら出る (versus.js)
    exitBtn.hidden = true;
    progress.hidden = true;
    showScreen(home);
}

// 今どちらのモードか。振り返りの処理は両モードで同じ形にしたいので、
// この関数と下の 2つで「今のモードの物」を取り出す。
function isKanjiMode() {
    return selectedMode === "漢字";
}

function currentList() {
    return isKanjiMode() ? gameKanji : gameWords;
}

// 今のモードのボタンの行ひとそろい。
// action = 右の「1つで2役」のボタン、hint = その下の案内。
function navParts() {
    if (isKanjiMode()) {
        return {
            row: navRow,
            prev: prevBtn,
            action: actionBtn,
            hint: actionHint,
            tag: reviewTag
        };
    }
    return {
        row: wordNavRow,
        prev: wordPrevBtn,
        action: wordActionBtn,
        hint: wordActionHint,
        tag: wordReviewTag
    };
}

function inReview() {
    return reviewIndex !== null;
}

// ===== ホーム画面のボタン =====

// 3種類のボタンは動きが同じなので、ひとつの関数で選択の付け替えをする。
function selectOne(buttons, button) {
    buttons.forEach(function (b) {
        b.classList.remove("selected");
    });
    button.classList.add("selected");
}

// 単語モードでは その他 と 超難 を隠す。
// 隠すボタンが選ばれていたら、その選択も取り消す。
function updateKanjiOnlyButtons() {
    const hide = selectedMode === "単語";

    kanjiOnlyButtons.forEach(function (b) {
        b.hidden = hide;
        if (hide && b.classList.contains("selected")) {
            b.classList.remove("selected");
            selectedLevel = null;
        }
    });
}

modeButtons.forEach(function (button) {
    button.addEventListener("click", function () {
        selectOne(modeButtons, button);
        selectedMode = button.textContent;   // "単語" か "漢字"
        updateKanjiOnlyButtons();
    });
});

levelButtons.forEach(function (button) {
    button.addEventListener("click", function () {
        selectOne(levelButtons, button);
        selectedLevel = button.textContent;
    });
});

countButtons.forEach(function (button) {
    button.addEventListener("click", function () {
        selectOne(countButtons, button);
        selectedCount = Number(button.textContent);
        customCount.value = "";
    });
});

customCount.addEventListener("input", function () {
    countButtons.forEach(function (b) {
        b.classList.remove("selected");
    });
    selectedCount = Number(customCount.value);
});

startBtn.addEventListener("click", function () {
    if (selectedMode === null) {
        alert("モードを選んでください");
        return;
    }
    if (selectedLevel === null || !selectedCount || selectedCount < 1) {
        alert("レベルと単語数を選んでください");
        return;
    }

    if (selectedMode === "単語" && !wordLists[selectedLevel]) {
        alert("このレベルの単語データはまだありません");
        return;
    }

    if (selectedMode === "単語") {
        startWordGame(shuffle(wordLists[selectedLevel]).slice(0, selectedCount));
    } else {
        startKanjiGame(shuffle(kanjiLists[selectedLevel]).slice(0, selectedCount));
    }
});

// 新しいゲームを始めるときに、点数も振り返りも全部まっさらにする。
function resetGameState() {
    clearTranslations();
    index = 0;
    correctCount = 0;
    skippedItems = [];
    waitingForNext = false;
    answered = [];
    reviewIndex = null;
    draft = null;
}

// ===== 単語モード =====

// list = 出題する単語の一覧。ホーム画面からはシャッフルして渡し、
// 対戦ではホストが配ったものをそのまま渡す (ここで混ぜ直すと人によって順番が変わる)。
function startWordGame(list) {
    gameWords = list;
    resetGameState();
    showWord();

    showScreen(game);
    exitBtn.hidden = false;
    answer.focus();
}

function showWord() {
    word.textContent = gameWords[index].kanji;
    answer.value = "";
    setFeedback(result, "", "");
    wordReadings.textContent = "";
    wordMeanings.textContent = "";
    drawLangToggle(wordLangToggle, false);   // 答えを見せていないので出さない
    aiClear("word");                         // AI の意味・例文も片づける

    // 次の問題なので、入力のロックを外す。
    // 真ん中のボタンは いつでも「わからない」なので、文字は何もしない。
    answer.readOnly = false;

    // 振り返りの見た目を解除する
    wordReviewTag.hidden = true;
    setRevealed(game, false);   // 右の箱は「答えるとここに表示されます」に戻る

    setProgress(index + 1, gameWords.length);
    drawNavRow();
}

// 読みと意味を出す部分だけ。振り返りからも使う。
function fillWordReveal(item, ok) {
    wordReadings.textContent = "";
    wordReadings.append(readingPart(item.readings.join("、"), ok));

    // 読みの下: 言語の切りかえ → 今の言語の意味 → AI の例文とボタン
    drawLangToggle(wordLangToggle, true);
    showTranslation(wordMeanings, item);
    aiReveal(item, "word");

    setRevealed(game, true);   // 広い画面では、右の箱が答えに切りかわる
}

// 単語モードで答えを見せる。正解のときもスキップのときも同じ見た目。
function showWordAnswer(item, ok) {
    fillWordReveal(item, ok);

    answer.readOnly = true;
    waitingForNext = true;
    drawNavRow();   // 右のボタンが わからない → 次へ に変わる
}

function checkWord() {
    const item = gameWords[index];

    // 読みがいくつかある単語は、どれか一つ合っていれば正解
    if (matchesReading(item.readings, answer.value)) {
        correctCount = correctCount + 1;
        record(item, "ok", { answer: answer.value }, { ok: true });
        setFeedback(result, "正解 !  (Enterで次へ)", "ok");
        showWordAnswer(item, true);
        reportVersus();
    } else {
        setFeedback(result, "ちがいます", "ng");
    }
}

// 単語モードの「わからない」
function skipWord() {
    const item = gameWords[index];
    const ok = matchesReading(item.readings, answer.value);

    skippedItems.push(item);
    record(item, "skip", { answer: answer.value }, { ok: ok });
    setFeedback(result, "スキップ  (Enterで次へ)", "skip");
    showWordAnswer(item, ok);
    reportVersus();
}

function nextWord() {
    waitingForNext = false;
    index = index + 1;

    if (index === gameWords.length) {
        finishWordGame();
    } else {
        showWord();
        answer.focus();
    }
}

function finishWordGame() {
    finishGame();
}

// ===== 漢字モード =====

// list = 出題する漢字の一覧 (startWordGame と同じ考え方)。
function startKanjiGame(list) {
    gameKanji = list;
    resetGameState();
    showKanji();

    showScreen(kanjiGame);
    exitBtn.hidden = false;
    focusFirstRow();
}

function showKanji() {
    const item = gameKanji[index];

    kanjiEl.textContent = item.kanji;
    onAnswer.value = "";
    kunAnswer.value = "";
    setFeedback(kanjiResult, "", "");
    revealReadings.textContent = "";
    revealMeanings.textContent = "";
    drawLangToggle(kanjiLangToggle, false);   // 答えを見せていないので出さない
    aiClear("kanji");                        // AI の意味・例文も片づける

    // 読みが無い方の行は隠す
    onRow.hidden = item.on.length === 0;
    kunRow.hidden = item.kun.length === 0;

    setProgress(index + 1, gameKanji.length);

    // 次の問題なので、入力のロックを外す。
    // 真ん中のボタンは いつでも「わからない」なので、文字は何もしない。
    setInputsLocked(false);

    // 振り返りの見た目を解除する
    reviewTag.hidden = true;
    setRevealed(kanjiGame, false);   // 右の箱は案内の文に戻る

    drawNavRow();
}

// 答えを見せている間は入力できないようにする。
// disabled ではなく readOnly を使うと、キーが押されたことは受け取れるので、
// そのまま Enter で次の問題に進める。
function setInputsLocked(locked) {
    onAnswer.readOnly = locked;
    kunAnswer.readOnly = locked;
}

function focusFirstRow() {
    if (!onRow.hidden) {
        onAnswer.focus();
    } else {
        kunAnswer.focus();
    }
}

// 入力が正しい読みのどれかと一致するか調べる。
// その漢字に読みが無い行 (隠れている行) は、いつでも正しいことにする。
function isReadingCorrect(readings, inputEl) {
    if (readings.length === 0) {
        return true;
    }
    return matchesReading(readings, inputEl.value);
}

// 入力が readings のどれかと同じか。カタカナの単語 (アパート など) もあるので、
// 入力だけでなく「正解の側」もひらがなに直してからくらべる。
function matchesReading(readings, text) {
    const typed = normalizeKana(text);
    return readings.some(function (r) {
        return normalizeKana(r) === typed;
    });
}

function checkKanji() {
    const item = gameKanji[index];
    const onOk = isReadingCorrect(item.on, onAnswer);
    const kunOk = isReadingCorrect(item.kun, kunAnswer);

    if (onOk && kunOk) {
        correctCount = correctCount + 1;
        record(item, "ok", { on: onAnswer.value, kun: kunAnswer.value },
               { onOk: true, kunOk: true });
        setFeedback(kanjiResult, "正解 !  (Enterで次へ)", "ok");
        showAnswer(item, true, true);
        reportVersus();
        return;
    }

    // どちらの箱がまちがっていたかを伝える
    const wrong = [];
    if (!onOk) {
        wrong.push("音読み");
    }
    if (!kunOk) {
        wrong.push("訓読み");
    }
    setFeedback(kanjiResult, wrong.join("と") + "がちがいます", "ng");
}

// その漢字の読みを全部つないだ文字列を作る (結果画面でも使う)
function readingsText(item) {
    const parts = [];
    if (item.on.length > 0) {
        parts.push("音読み: " + item.on.join("、"));
    }
    if (item.kun.length > 0) {
        parts.push("訓読み: " + item.kun.join("、"));
    }
    return parts.join("　/　");
}

// 読みのひとかたまり。合っていた箱には ✓ を付けて、正解の色にする。
function readingPart(text, ok) {
    const span = document.createElement("span");
    span.textContent = ok ? text + " ✓" : text;
    if (ok) {
        span.className = "reading-ok";
    }
    return span;
}

// 英語の意味を ", " でつないだ文字列 (結果画面でも使う)
function meaningsText(item) {
    return item.meanings.join(", ");
}

// 読みと意味を出す部分だけ。振り返りからも使う。
// onOk / kunOk が true の箱には ✓ を付けて、合っていたことを伝える。
function fillKanjiReveal(item, onOk, kunOk) {
    // 合っていた箱だけ色を変えたいので、文字列ではなく span で組み立てる
    revealReadings.textContent = "";
    if (item.on.length > 0) {
        revealReadings.append(readingPart("音読み: " + item.on.join("、"), onOk));
    }
    if (item.kun.length > 0) {
        if (item.on.length > 0) {
            revealReadings.append("　/　");
        }
        revealReadings.append(readingPart("訓読み: " + item.kun.join("、"), kunOk));
    }

    // 読みの下: 言語の切りかえ → 今の言語の意味。
    // 意味が無い漢字もあるので、その時は showTranslation が行ごと隠す。
    drawLangToggle(kanjiLangToggle, true);
    showTranslation(revealMeanings, item);
    aiReveal(item, "kanji");

    setRevealed(kanjiGame, true);   // 広い画面では、右の箱が答えに切りかわる
}

// 答えを見せる状態にする。正解のときも スキップのときも同じ見た目にする。
function showAnswer(item, onOk, kunOk) {
    fillKanjiReveal(item, onOk, kunOk);

    setInputsLocked(true);
    waitingForNext = true;
    drawNavRow();   // 右のボタンが わからない → 次へ に変わる
}

// 「わからない」を押したとき。
// すでに正しく入れてあった箱は、答えの中で ✓ を付けて見せる。
function skipKanji() {
    const item = gameKanji[index];
    const onOk = isReadingCorrect(item.on, onAnswer) && item.on.length > 0;
    const kunOk = isReadingCorrect(item.kun, kunAnswer) && item.kun.length > 0;

    skippedItems.push(item);
    record(item, "skip", { on: onAnswer.value, kun: kunAnswer.value },
           { onOk: onOk, kunOk: kunOk });
    setFeedback(kanjiResult, "スキップ  (Enterで次へ)", "skip");
    showAnswer(item, onOk, kunOk);
    reportVersus();
}

function nextKanji() {
    waitingForNext = false;
    index = index + 1;

    if (index === gameKanji.length) {
        finishKanjiGame();
    } else {
        showKanji();
        focusFirstRow();
    }
}

function finishKanjiGame() {
    finishGame();
}

// ===== 振り返り (前へ / 次へ) =====

// 答えを見せた時点で、その問題の結果を覚えておく。
// marks は 単語モードなら { ok }、漢字モードなら { onOk, kunOk }。
function record(item, outcome, typed, marks) {
    answered[index] = {
        item: item,
        outcome: outcome,   // "ok" (自力で正解) か "skip"
        typed: typed,
        ok: marks.ok,
        onOk: marks.onOk,
        kunOk: marks.kunOk
    };
}

// 振り返り中に出す短いメッセージ
function reviewMessage(rec) {
    return rec.outcome === "ok" ? "✓ 正解" : "✕ スキップ";
}

// 解いた直後に出していたメッセージ (今の問題に戻るときに使う)
function liveMessage(rec) {
    return rec.outcome === "ok" ? "正解 !  (Enterで次へ)" : "スキップ  (Enterで次へ)";
}

function messageKind(rec) {
    return rec.outcome === "ok" ? "ok" : "skip";
}

// 今の問題に入力してあった文字を覚える / 書き戻す。
function saveDraft() {
    if (isKanjiMode()) {
        draft = { on: onAnswer.value, kun: kunAnswer.value };
    } else {
        draft = { answer: answer.value };
    }
}

function restoreDraft() {
    if (draft === null) {
        return;
    }
    if (isKanjiMode()) {
        onAnswer.value = draft.on;
        kunAnswer.value = draft.kun;
    } else {
        answer.value = draft.answer;
    }
    draft = null;
}

// 右のボタンは1つで2役。今は「次へ」の役か?
// 答えを見せた後 (正解・スキップ) と振り返り中が「次へ」、それ以外は
// 「わからない」。この1行が役わけのすべて。
function actionIsNext() {
    return inReview() || waitingForNext;
}

// ボタンの行をいまの状態から書き直す。
// 置いてある状態を読んで描くだけなので、どこから何度呼んでもよい。
// くわしくは CLAUDE.md の「Do not change」を読むこと。
function drawNavRow() {
    const nav = navParts();
    const isNext = actionIsNext();
    const prevTarget = inReview() ? reviewIndex - 1 : index - 1;

    // 早押しは わからない も 次へ も無い (回を進めるのは審判)。
    // 対戦で自分の番が終わったあとも、押せるものは何も残らない。
    nav.row.hidden = versusQuiz || versusDone;

    // 前へ: 1問目では押せない。対戦では振り返りそのものが無い。
    nav.prev.disabled = versusActive || prevTarget < 0 || !answered[prevTarget];

    // 右のボタン: 文字・見た目・下の案内の3つが、必ず一緒に変わる。
    nav.action.textContent = isNext ? "次へ" : "わからない";
    nav.action.classList.toggle("filled", isNext);
    nav.hint.textContent = isNext ? "Enter" : "Ctrl+J";
}

// 振り返り中は Enter を「次へ」にしたいので、ボタンからフォーカスを外す。
function blurActiveButton() {
    const el = document.activeElement;
    if (el && el.tagName === "BUTTON") {
        el.blur();
    }
}

// 第 i 問を読み取り専用で見せる。点数やスキップ数には何もしない。
function showReview(i) {
    reviewIndex = i;
    const rec = answered[i];
    const nav = navParts();

    if (isKanjiMode()) {
        showKanjiReview(rec);
    } else {
        showWordReview(rec);
    }

    // 振り返り中は ふだを出す (右のボタンは drawNavRow が 次へ にする)
    nav.tag.hidden = false;

    setProgress(i + 1, currentList().length);
    drawNavRow();
    blurActiveButton();
}

function showWordReview(rec) {
    word.textContent = rec.item.kanji;

    // 読みを入れたうえでロックする
    answer.value = rec.item.readings[0];
    answer.readOnly = true;

    setFeedback(result, reviewMessage(rec), messageKind(rec));
    fillWordReveal(rec.item, rec.ok);
}

function showKanjiReview(rec) {
    const item = rec.item;

    kanjiEl.textContent = item.kanji;

    // 読みが無い方の行は隠す
    onRow.hidden = item.on.length === 0;
    kunRow.hidden = item.kun.length === 0;

    // 読みを入れたうえでロックする
    onAnswer.value = item.on.length > 0 ? item.on[0] : "";
    kunAnswer.value = item.kun.length > 0 ? item.kun[0] : "";
    setInputsLocked(true);

    setFeedback(kanjiResult, reviewMessage(rec), messageKind(rec));
    fillKanjiReveal(item, rec.onOk, rec.kunOk);
}

// 前へ: ひとつ前の「答え終わった問題」へ。
function goPrev() {
    const target = inReview() ? reviewIndex - 1 : index - 1;

    if (versusActive) {
        return;   // 対戦では振り返りをしない
    }
    if (target < 0 || !answered[target]) {
        return;
    }
    if (!inReview()) {
        saveDraft();   // 今の問題の入力を覚えておく
    }
    showReview(target);
}

// 次へ: 振り返りをひとつ先へ。今の問題まで来たら入力に戻る。
function goNextReview() {
    if (!inReview()) {
        return;
    }
    if (reviewIndex + 1 >= index) {
        exitReview();
    } else {
        showReview(reviewIndex + 1);
    }
}

// 振り返りをやめて今の問題に戻る。入力してあった文字はそのまま書き戻す。
// 答えを見せている途中だった場合は、その状態も作り直す。
function exitReview() {
    reviewIndex = null;
    const rec = answered[index];

    if (isKanjiMode()) {
        showKanji();
        restoreDraft();
        if (waitingForNext && rec) {
            setFeedback(kanjiResult, liveMessage(rec), messageKind(rec));
            showAnswer(rec.item, rec.onOk, rec.kunOk);
        }
        focusFirstRow();
    } else {
        showWord();
        restoreDraft();
        if (waitingForNext && rec) {
            setFeedback(result, liveMessage(rec), messageKind(rec));
            showWordAnswer(rec.item, rec.ok);
        }
        answer.focus();
    }

    drawNavRow();
}

// ===== ボタン =====

// 右のボタンが「わからない」の役のときにすること。
function doSkip() {
    if (isKanjiMode()) {
        skipKanji();
    } else {
        skipWord();
    }
}

function goNextQuestion() {
    if (isKanjiMode()) {
        nextKanji();
    } else {
        nextWord();
    }
}

function checkCurrent() {
    // 早押しは答え合わせだけして、合っていたら審判に知らせる。
    // 点を付けるのも答えを出すのも、審判の返事 (showQuizAnswer) を待つ。
    if (versusQuiz) {
        if (checkQuizAnswer()) {
            lockVersusGame();   // 自分はもう打てない。返事待ち
            onQuizCorrect();    // versus.js
        }
        return;
    }

    if (isKanjiMode()) {
        checkKanji();
    } else {
        checkWord();
    }
}

// 右のボタン。今の役 (わからない / 次へ) のとおりに動く。
// 分かれ方は下の keydown の Enter と同じ順で、最後だけちがう:
// Enter は「ふだんは答え合わせ」、このボタンは「ふだんは わからない」。
function onActionButtonClick() {
    if (versusDone || versusQuiz) {
        return;   // 行ごと隠れているので、ふつうはここに来ない
    }
    if (inReview()) {
        goNextReview();
    } else if (waitingForNext) {
        goNextQuestion();
    } else {
        doSkip();
    }
}

wordActionBtn.addEventListener("click", onActionButtonClick);
actionBtn.addEventListener("click", onActionButtonClick);

wordPrevBtn.addEventListener("click", goPrev);
prevBtn.addEventListener("click", goPrev);

// ===== ゲームをやめる (✕ / Esc) =====

// 今のモードの入力欄にカーソルを戻す。
function focusInput() {
    if (isKanjiMode()) {
        focusFirstRow();
    } else {
        answer.focus();
    }
}

// 答え終わった問題の数。answered は「解いた問題だけ」入る飛び飛びの配列なので、
// filter(Boolean) で中身のあるものだけ数える。
function answeredCount() {
    return answered.filter(Boolean).length;
}

function openQuitDialog() {
    if (!gameVisible() || quitOpen) {
        return;
    }

    // 対戦では「終了」は部屋から出ることなので、文も変える。
    if (versusActive) {
        quitTitle.textContent = "対戦をやめますか？";
        quitNote.textContent = "部屋から出てホームに戻ります";
    } else {
        quitTitle.textContent = "ゲームを終了しますか？";
        quitNote.textContent = "ここまでの結果を表示します";
    }

    quitOpen = true;
    quitDialog.hidden = false;
    quitCancel.focus();   // 安全な方 (続ける) から始める
}

// 閉じるだけ。カーソルは動かさない (ホームに戻るときなどに使う)。
function hideQuitDialog() {
    quitDialog.hidden = true;
    quitOpen = false;
}

// 続ける: 閉じて、入力欄にカーソルを戻す。
function closeQuitDialog() {
    hideQuitDialog();
    focusInput();
}

// 終了: ここまでの結果を出す。1問も答えていなければ結果は出さずホームへ。
function quitGame() {
    hideQuitDialog();

    // 対戦の途中でやめたときは、部屋から出てホームへ (goHome が leaveRoom を呼ぶ)。
    if (versusActive) {
        goHome();
        return;
    }

    if (answeredCount() === 0) {
        goHome();
    } else {
        showSummary();
    }
}

// ボックスが開いている間のキー。ゲームのショートカットはここで止まる。
function handleQuitKey(event) {
    // Esc = 続ける (安全な方)
    if (event.key === "Escape") {
        event.preventDefault();
        closeQuitDialog();
        return;
    }

    // Tab はボックスの中の2つのボタンだけを行き来する
    if (event.key === "Tab") {
        event.preventDefault();
        const other = document.activeElement === quitCancel ? quitConfirm : quitCancel;
        other.focus();
        return;
    }

    if (event.key === "Enter") {
        // 終了 の上で押したときだけ、ボタン自身のクリックにまかせる
        if (event.target === quitConfirm) {
            return;
        }
        event.preventDefault();
        closeQuitDialog();
    }
}

exitBtn.addEventListener("click", openQuitDialog);
quitCancel.addEventListener("click", closeQuitDialog);
quitConfirm.addEventListener("click", quitGame);

// ボックスの外 (暗いところ) を押したときも 続ける とみなす
quitDialog.addEventListener("click", function (event) {
    if (event.target === quitDialog) {
        closeQuitDialog();
    }
});

// ===== ☰ のメニュー =====
// 「対戦」と「このサイトについて」。外を押すか Esc で閉じる。

const menuBtn = document.getElementById("menu-btn");
const menuPanel = document.getElementById("menu-panel");
const menuVersus = document.getElementById("menu-versus");
const menuAbout = document.getElementById("menu-about");

function menuOpen() {
    return !menuPanel.hidden;
}

function openMenu() {
    menuPanel.hidden = false;
}

function closeMenu() {
    menuPanel.hidden = true;
}

menuBtn.addEventListener("click", function (event) {
    // 下の document の click (外を押したとき閉じる) まで届かせない
    event.stopPropagation();
    if (menuOpen()) {
        closeMenu();
    } else {
        openMenu();
    }
});

menuVersus.addEventListener("click", function () {
    closeMenu();
    openVersus();   // versus.js
});

menuAbout.addEventListener("click", function () {
    closeMenu();
    openAbout();
});

// メニューの外を押したら閉じる
document.addEventListener("click", function (event) {
    if (menuOpen() && !menuPanel.contains(event.target)) {
        closeMenu();
    }
});

// ===== このサイトについて =====
// #about-panel は <section> ではないので showScreen は触らない。つまり
// うしろの画面は「隠れているだけ」で、閉じれば開いたときの画面にそのまま戻る。
// ゲーム中に開いても、止まるものも消えるものも何も無い (タイマーも動き続ける)。

const aboutPanel = document.getElementById("about-panel");
const aboutClose = document.getElementById("about-close");

function aboutOpen() {
    return !aboutPanel.hidden;
}

function openAbout() {
    aboutPanel.hidden = false;
    // 開いたらすぐ Enter / Esc で閉じられるように、戻る にカーソルを移す。
    // 入力欄からカーソルが離れるので、開いている間に打った字が
    // 答えの欄に入ってしまうことも無い。
    aboutClose.focus();
}

function closeAbout() {
    aboutPanel.hidden = true;
    // ゲームの途中で開いていたなら、そのまま打ち続けられるように戻す。
    // 打ちかけの答えは消えていない (画面を隠していないので入力欄はそのまま)。
    if (gameVisible()) {
        focusInput();
    }
}

aboutClose.addEventListener("click", closeAbout);

// ===== 設定 (⚙) =====
// #settings-panel は <section> ではないので showScreen は触らない。
// 「このサイトについて」とまったく同じつくりで、画面全体をおおうだけ:
// うしろの画面は何も変わらないので、ゲーム中に開いても止まる物も消える物も無い。
// 中身が不透明 (--bg) なのでヘッダーごと隠れる = 開いている間は 戻る しか押せず、
// ☰ と ⚙ にも手が届かないので、メニューや このサイトについて とは同時に開かない。

const settingsBtn = document.getElementById("settings-btn");
const settingsPanel = document.getElementById("settings-panel");
const settingsClose = document.getElementById("settings-close");
const langButtons = document.querySelectorAll(".lang-btn");
const langNote = document.getElementById("lang-note");

function settingsOpen() {
    return !settingsPanel.hidden;
}

function openSettings() {
    closeMenu();
    settingsPanel.hidden = false;
    // 開いたらすぐ Esc / Enter で閉じられるように、戻る にカーソルを移す。
    // 入力欄から離れるので、打った字が答えの欄に入ってしまうことも無い。
    settingsClose.focus();
}

function closeSettings() {
    settingsPanel.hidden = true;
    // ゲームの途中なら、そのまま打ち続けられるようにカーソルを戻す。
    if (gameVisible()) {
        focusInput();
    }
}

settingsBtn.addEventListener("click", openSettings);
settingsClose.addEventListener("click", closeSettings);

// ===== 翻訳の言語 =====
// 答えを見せるときに出す「意味」の言語。1つか2つえらべて、2つのときは
// 答えの下の小さなボタンで切りかえる。えらんだ内容は localStorage に残す。

// えらべる言語。code は保存と tr-*.js のファイル名に使う。
const LANGUAGES = [
    { code: "en", label: "English" },
    { code: "ne", label: "नेपाली" }
];

const LANG_KEY = "kanji-typing-langs";
const NO_TRANSLATION = "翻訳なし";

// えらんでいる言語。並び順はいつも LANGUAGES のとおり (押した順ではない)。
let langs = ["en"];
// 今出している言語。必ず langs の中の1つ。
let activeLang = "en";

// 言語を切りかえたときに書きかえる箱の一覧。
// { box: 意味を入れる要素, item: その行の単語/漢字 } の組。
// 画面を作り直すときは clearTranslations() で空にしてから入れ直す。
let translationTargets = [];

function langLabel(code) {
    const found = LANGUAGES.find(function (l) {
        return l.code === code;
    });
    return found ? found.label : code;
}

// localStorage は使えないことがある (プライベートウィンドウ、ブラウザの設定で
// 切ってある、容量いっぱい など)。読み書きの両方を try/catch でくるんで、
// だめなときは「既定のまま (English だけ)」で何事もなく動かす。
function loadLangSettings() {
    try {
        const raw = localStorage.getItem(LANG_KEY);
        if (raw) {
            const saved = JSON.parse(raw) || {};
            const picked = saved.langs || [];
            // LANGUAGES の側から作ると、知らない code・重複・並び順が一度に片づく
            const list = LANGUAGES.filter(function (l) {
                return picked.indexOf(l.code) >= 0;
            }).map(function (l) {
                return l.code;
            });

            if (list.length > 0) {
                langs = list;
                activeLang = list.indexOf(saved.active) >= 0 ? saved.active : list[0];
            }
        }
    } catch (e) {
        // 読めない / 壊れている → 既定のまま
    }

    loadNepaliIfNeeded();
    drawLangOptions();
}

function saveLangSettings() {
    try {
        localStorage.setItem(LANG_KEY, JSON.stringify({
            langs: langs,
            active: activeLang
        }));
    } catch (e) {
        // 保存できなくても、開いている間はえらんだ設定で動く
    }
}

// ===== ネパール語の対訳 (tr-ne.js) =====
// tr-ne.js はまだ無い。ネパール語をえらんだときだけ <script> を足して読み込む。
// 無ければ 404 になるだけで、ページは止まらない (「翻訳なし」が出る)。
// ファイルに期待する形:
//   const translationsNe = { "食べる": "खानु", "山": "पहाड" };
// 値は文字列でも配列でもよい。単語と漢字で分けたいときは、この2つでもよい:
//   const translationsNeWords = { ... };
//   const translationsNeKanji = { ... };
// const で宣言した変数は window に乗らないので window.translationsNe では
// 見つからない。ファイルが無いときに ReferenceError にならない typeof で調べる。

let nepaliAsked = false;   // 読み込みは1回だけ

function loadNepaliIfNeeded() {
    if (nepaliAsked || langs.indexOf("ne") < 0) {
        return;
    }
    nepaliAsked = true;

    const tag = document.createElement("script");
    tag.src = "tr-ne.js";
    // 読み込みより先に答えが出ていることもあるので、読めたら書き直す
    tag.addEventListener("load", refreshTranslations);
    document.body.append(tag);
}

// その item に合う対訳の表。単語モードと漢字モードで分けて書いてあれば
// そちらを使い、1つにまとめてあれば translationsNe を使う。
// item.readings があるのが単語 (itemReadingsText と同じ見分け方)。
function nepaliTable(item) {
    const isWord = Boolean(item.readings);

    if (isWord && typeof translationsNeWords !== "undefined") {
        return translationsNeWords;
    }
    if (!isWord && typeof translationsNeKanji !== "undefined") {
        return translationsNeKanji;
    }
    if (typeof translationsNe !== "undefined") {
        return translationsNe;
    }
    return null;   // tr-ne.js がまだ無い
}

// その言語でのこの単語/漢字の意味。
// 英語は words.js / data.js に入っている意味そのまま。意味が無い物もあるので、
// その時は空文字を返して行ごと隠してもらう (今までと同じ見た目)。
// ネパール語はファイルか見出しが無ければ「翻訳なし」。
function translationFor(item, lang) {
    if (lang === "en") {
        return item.meanings ? meaningsText(item) : "";
    }

    const table = nepaliTable(item);
    const found = table ? table[item.kanji] : null;

    if (!found) {
        return NO_TRANSLATION;
    }
    return Array.isArray(found) ? found.join(", ") : found;
}

// 箱ひとつに、今の言語の意味を入れる。
// あとで言語を切りかえたときに書き直せるように、箱と item の組を覚えておく。
function showTranslation(box, item) {
    translationTargets = translationTargets.filter(function (t) {
        return t.box !== box;     // 同じ箱を二重に覚えない
    });
    translationTargets.push({ box: box, item: item });

    fillTranslation(box, item);
}

// AI で作り直した意味があれば、もとの意味の代わりにそれを出して、
// 「AIによる」のふだを付ける。無ければ今までどおり words.js / data.js /
// tr-ne.js の意味。どちらも空なら行ごと隠す。
function fillTranslation(box, item) {
    const fromAi = aiTranslation(item, activeLang);
    const text = fromAi || translationFor(item, activeLang);

    box.textContent = text;
    box.hidden = text === "";

    if (fromAi) {
        box.append(aiTag());   // ai.js
    }
}

// 画面を作り直す前に呼ぶ。消えた要素をいつまでも覚えておかないため。
function clearTranslations() {
    translationTargets = [];
}

// 言語の切りかえを作り直す。
// show = 今その画面に答え (翻訳) が出ているか。出ていなければ行ごと消す。
// 言語を1つしかえらんでいないときは、切りかえる相手がいないので出さない。
// 「出ているか」を dataset に残しておくのは、設定で言語を2つにしたときに、
// すでに出ている答えの下へ切りかえを足せるようにするため。
function drawLangToggle(el, show) {
    el.dataset.show = show ? "1" : "0";
    el.textContent = "";
    el.hidden = !show || langs.length < 2;

    if (el.hidden) {
        return;
    }

    langs.forEach(function (code) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = langLabel(code);
        if (code === activeLang) {
            b.className = "active";
        }
        b.addEventListener("click", function () {
            setActiveLang(code);
        });
        el.append(b);
    });
}

function setActiveLang(code) {
    activeLang = code;
    saveLangSettings();
    refreshTranslations();
}

// 言語が変わった / tr-ne.js が読めたとき。
// 今出ている翻訳の箱と、切りかえのボタンを全部書き直す。
function refreshTranslations() {
    translationTargets.forEach(function (t) {
        fillTranslation(t.box, t.item);
    });

    langToggles.forEach(function (el) {
        drawLangToggle(el, el.dataset.show === "1");
    });

    // AI の意味・例文も言語ごとに別なので、新しい言語のぶんを出し直す
    aiRedraw();
}

// ===== ai.js とのつなぎ目 =====
// AI の意味と例文 (Supabase + Claude) は ai.js にある。ai.js はいちばん
// 最後に読むので、読めていないこともある (ファイルが無い、通信が切れた)。
// そのときは「AI の機能が無いだけ」で、ゲームはそのまま動く。
// window には乗らないので typeof で調べる (tr-ne.js と同じ理由)。

// 答えを見せたとき。mode は "word" か "kanji"。
function aiReveal(item, mode) {
    if (typeof aiShowFor === "function") {
        aiShowFor(item, mode);
    }
}

// 次の問題にうつるとき。
function aiClear(mode) {
    if (typeof aiHideFor === "function") {
        aiHideFor(mode);
    }
}

// AI で作り直した意味。無ければ null。
function aiTranslation(item, lang) {
    return typeof aiSavedTranslation === "function"
        ? aiSavedTranslation(item, lang)
        : null;
}

// 言語が変わったとき。
function aiRedraw() {
    if (typeof aiRefresh === "function") {
        aiRefresh();
    }
}

// ===== 設定の中の言語のボタン =====
// ホーム画面のボタンとちがって「入れる / 外す」の付け外し。
// ただし 0個にはできない (意味を何も出せなくなってしまう)。

function drawLangOptions() {
    langButtons.forEach(function (b) {
        const on = langs.indexOf(b.dataset.lang) >= 0;
        b.classList.toggle("selected", on);
    });
}

function toggleLang(code) {
    const before = langs;

    if (before.indexOf(code) < 0) {
        // LANGUAGES の側から作り直して、並び順をいつも同じにする
        langs = LANGUAGES.filter(function (l) {
            return l.code === code || before.indexOf(l.code) >= 0;
        }).map(function (l) {
            return l.code;
        });
        loadNepaliIfNeeded();
    } else {
        if (before.length === 1) {
            langNote.textContent = "言語は1つはえらんでください";
            return;
        }
        langs = before.filter(function (c) {
            return c !== code;
        });
    }

    // 外した言語を表示中だったら、残っている方に移る
    if (langs.indexOf(activeLang) < 0) {
        activeLang = langs[0];
    }

    langNote.textContent = "";
    saveLangSettings();
    drawLangOptions();
    refreshTranslations();
}

langButtons.forEach(function (b) {
    b.addEventListener("click", function () {
        toggleLang(b.dataset.lang);
    });
});

// 保存してあった設定を読む (ネパール語なら tr-ne.js もここで読み込む)
loadLangSettings();

// ===== キーボードショートカット =====
// ゲームの画面が出ているときだけ効く。ホームと結果画面では何もしない。
// IME で変換中のキーは変換の操作なので、そのままブラウザにわたす。

function gameVisible() {
    return !game.hidden || !kanjiGame.hidden;
}

document.addEventListener("keydown", function (event) {
    // IME で変換中のキーは変換の操作。Esc も変換の取り消しなので手を出さない。
    if (event.isComposing) {
        return;
    }

    // 設定 が開いている間は Esc で閉じる。他のキーはブラウザにまかせる
    // (このサイトについて と同じ考え方)。ゲームのショートカットはここで止まる。
    if (settingsOpen()) {
        if (event.key === "Escape") {
            event.preventDefault();
            closeSettings();
        }
        return;
    }

    // このサイトについて が開いている間は Esc で閉じる。他のキーは、
    // リンクをたどる Tab などブラウザにまかせたいので preventDefault はしない。
    // ゲームのショートカットはここで全部止まる。
    if (aboutOpen()) {
        if (event.key === "Escape") {
            event.preventDefault();
            closeAbout();
        }
        return;
    }

    // メニューが開いている間は Esc で閉じる。
    if (menuOpen() && event.key === "Escape") {
        event.preventDefault();
        closeMenu();
        return;
    }

    // 確認ボックスが開いている間は、ゲームのショートカットを全部止める。
    if (quitOpen) {
        handleQuitKey(event);
        return;
    }

    if (!gameVisible()) {
        return;
    }

    // Esc = 終了の確認を出す
    if (event.key === "Escape") {
        event.preventDefault();
        openQuitDialog();
        return;
    }

    // 対戦で自分の番が終わったあとは、Esc (上) 以外のキーは何もしない。
    if (versusDone) {
        return;
    }

    // Windows は Ctrl、Mac は Cmd (metaKey)
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    // Ctrl+J / Cmd+J = わからない。
    // preventDefault でブラウザのダウンロード画面を開かせない。
    if (mod && key === "j") {
        event.preventDefault();
        // 早押しにスキップは無いので、押しても何も起きない。
        if (!inReview() && !waitingForNext && !versusQuiz) {
            doSkip();
        }
        return;
    }

    // Ctrl+F / Cmd+F = 前へ。
    // preventDefault でブラウザの検索窓を開かせない。
    if (mod && key === "f") {
        event.preventDefault();
        goPrev();
        return;
    }

    // Enter: 振り返り中は 次へ、答えを見せた後は次の問題、ふだんは答え合わせ。
    if (event.key === "Enter" && !mod) {
        // ボタンの上で押したときは、ボタン自身のクリックにまかせる
        if (event.target.tagName === "BUTTON") {
            return;
        }

        if (inReview()) {
            goNextReview();
        } else if (waitingForNext) {
            goNextQuestion();
        } else {
            checkCurrent();
        }
    }
});

// ===== 対戦とのつなぎ目 =====
// 対戦の中身 (部屋・通信・順位) は versus.js にある。
// ここにあるのは「ソロのゲーム画面を対戦でも使うための出入口」だけ。

// 対戦のゲームを始める。問題はホストが配ったものをそのまま使う。
function startVersusGame(questions, mode) {
    versusActive = true;
    versusDone = false;
    selectedMode = mode;      // isKanjiMode() がこれを見る

    if (mode === "漢字") {
        startKanjiGame(questions);
    } else {
        startWordGame(questions);
    }
}

// 対戦で自分の番が終わったとき (全問終わり か 時間切れ)。
// 画面はそのまま残して、入力だけ止める。
// = 先に終わった人は、他の人の進みぐあいを見ながら待つことになる。
function lockVersusGame() {
    versusDone = true;
    waitingForNext = false;

    if (isKanjiMode()) {
        setInputsLocked(true);
    } else {
        answer.readOnly = true;
    }
    drawNavRow();   // versusDone が立ったので、ボタンの行ごと消える
    blurActiveButton();
}

// 対戦をやめた / 順位を出したあと。ソロの動きに戻す。
function clearVersusGame() {
    versusActive = false;
    versusDone = false;
    versusQuiz = false;
}

// ===== 早押し =====
// 進行役はホスト。この4つを versus.js から呼んでもらう。

// 早押しのゲームを始める。最初の合図 (showQuizRound) が来るまでは打てない。
function startVersusQuiz(questions, mode) {
    versusQuiz = true;
    startVersusGame(questions, mode);
    lockVersusGame();
}

// 第 n 問を出す。ホストの合図で全員いっせいに呼ばれる。
function showQuizRound(n) {
    index = n;
    versusDone = false;
    waitingForNext = false;

    if (isKanjiMode()) {
        showKanji();
        focusFirstRow();
    } else {
        showWord();
        answer.focus();
    }

    // showWord / showKanji が行を出し直すので、ここで隠しに行く
    // (versusQuiz が立っているので drawNavRow が行ごと消す)
    drawNavRow();
}

// 早押しの答え合わせ。合っていれば true を返すだけ。
// 点も記録も答えの表示もしない (勝ったかどうかはまだ分からない)。
// まちがいは今までどおり知らせて、そのまま打ち直せる。
function checkQuizAnswer() {
    const item = currentList()[index];

    if (!isKanjiMode()) {
        if (matchesReading(item.readings, answer.value)) {
            setFeedback(result, "正解 !", "ok");
            return true;
        }
        setFeedback(result, "ちがいます", "ng");
        return false;
    }

    const onOk = isReadingCorrect(item.on, onAnswer);
    const kunOk = isReadingCorrect(item.kun, kunAnswer);

    if (onOk && kunOk) {
        setFeedback(kanjiResult, "正解 !", "ok");
        return true;
    }

    const wrong = [];
    if (!onOk) {
        wrong.push("音読み");
    }
    if (!kunOk) {
        wrong.push("訓読み");
    }
    setFeedback(kanjiResult, wrong.join("と") + "がちがいます", "ng");
    return false;
}

// 1問の決着がついた。審判が決めた文を出して、読みと意味を見せ、入力を止める。
// iWon = 自分が点を取ったか。振り返りの ✓ / ✕ はこれで決まる。
function showQuizAnswer(message, iWon) {
    const item = currentList()[index];
    const outcome = iWon ? "ok" : "skip";

    if (isKanjiMode()) {
        record(item, outcome, { on: onAnswer.value, kun: kunAnswer.value },
               { onOk: iWon, kunOk: iWon });
        setFeedback(kanjiResult, message, outcome);
        fillKanjiReveal(item, iWon, iWon);
    } else {
        record(item, outcome, { answer: answer.value }, { ok: iWon });
        setFeedback(result, message, outcome);
        fillWordReveal(item, iWon);
    }

    lockVersusGame();
}

// 答えたことを対戦の相手に知らせる。各モードの答え合わせの最後で呼ぶ。
function reportVersus() {
    if (versusActive) {
        onVersusAnswer();   // versus.js
    }
}

// 最後の問題まで終わったとき。ソロは結果画面、対戦は versus.js にまかせる。
function finishGame() {
    if (versusActive) {
        onVersusAnswer();   // versus.js (もう終わっていれば何もしない)
    } else {
        showSummary();
    }
}

// ===== 結果画面 =====

// 結果画面の「読み」。単語モードと漢字モードで形がちがう。
function itemReadingsText(item) {
    if (item.readings) {
        return item.readings.join("、");   // 単語モード
    }
    return readingsText(item);             // 漢字モード
}

// 結果画面。単語モードと漢字モードの両方から呼ぶ。
function showSummary() {
    clearTranslations();   // ここから下で、この画面の行を入れ直す
    score.textContent = "正解 " + correctCount + " / スキップ " + skippedItems.length;

    // スキップしたものを復習用にならべる
    skippedList.textContent = "";
    skippedItems.forEach(function (item) {
        const row = document.createElement("div");
        row.className = "skipped-item";

        const kanjiSpan = document.createElement("span");
        kanjiSpan.className = "skipped-kanji";
        kanjiSpan.textContent = item.kanji;

        const textWrap = document.createElement("span");

        const readingSpan = document.createElement("span");
        readingSpan.textContent = itemReadingsText(item);

        const meaningSpan = document.createElement("span");
        meaningSpan.className = "skipped-meaning";
        showTranslation(meaningSpan, item);

        textWrap.append(readingSpan, meaningSpan);
        row.append(kanjiSpan, textWrap);
        skippedList.append(row);
    });

    // 行が1つも無ければ、言語の切りかえを出す意味も無い
    drawLangToggle(summaryLangToggle, skippedItems.length > 0);

    // スキップが無ければ見出しも出さない
    skippedTitle.hidden = skippedItems.length === 0;
    skippedTitle.textContent = selectedMode === "単語"
        ? "スキップした単語"
        : "スキップした漢字";

    exitBtn.hidden = true;
    progress.hidden = true;
    showScreen(summary);
}

homeBtn.addEventListener("click", goHome);
