// ===== 画面 (screens) =====
const home = document.getElementById("home");
const game = document.getElementById("game");
const kanjiGame = document.getElementById("kanji-game");

// ===== 単語モードの要素 =====
const word = document.getElementById("word");
const answer = document.getElementById("answer");
const result = document.getElementById("result");
const wordSkipBtn = document.getElementById("word-skip-btn");
const wordReadings = document.getElementById("word-readings");
const wordMeanings = document.getElementById("word-meanings");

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
const skipBtn = document.getElementById("skip-btn");

// ===== 結果画面の要素 =====
const summary = document.getElementById("summary");
const score = document.getElementById("score");
const skippedTitle = document.getElementById("skipped-title");
const skippedList = document.getElementById("skipped-list");
const homeBtn = document.getElementById("home-btn");

// ===== ホーム画面の要素 =====
const progress = document.getElementById("progress");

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
let waitingForNext = false;  // 漢字モード: 答えを見せている間 true
let correctCount = 0;        // 自力で正解した数 (両モード共通)
let skippedItems = [];       // わからないを押した単語/漢字 (両モード共通)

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
    progress.hidden = true;
    game.hidden = true;
    kanjiGame.hidden = true;
    summary.hidden = true;
    home.hidden = false;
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
        startWordGame();
    } else {
        startKanjiGame();
    }
});

// ===== 単語モード =====

function startWordGame() {
    gameWords = shuffle(wordLists[selectedLevel]).slice(0, selectedCount);
    index = 0;
    correctCount = 0;
    skippedItems = [];
    waitingForNext = false;
    showWord();

    home.hidden = true;
    kanjiGame.hidden = true;
    summary.hidden = true;
    game.hidden = false;
    answer.focus();
}

function showWord() {
    word.textContent = gameWords[index].kanji;
    answer.value = "";
    setFeedback(result, "", "");
    wordReadings.textContent = "";
    wordMeanings.textContent = "";

    // 次の問題なので、入力のロックを外してボタンの文字も戻す
    answer.readOnly = false;
    wordSkipBtn.textContent = "わからない";

    setProgress(index + 1, gameWords.length);
}

// 単語モードで答えを見せる。正解のときもスキップのときも同じ見た目。
function showWordAnswer(item, ok) {
    wordReadings.textContent = "";
    wordReadings.append(readingPart(item.readings.join("、"), ok));

    wordMeanings.textContent = meaningsText(item);
    wordMeanings.hidden = item.meanings.length === 0;

    answer.readOnly = true;
    wordSkipBtn.textContent = "次へ";
    waitingForNext = true;
}

// 単語モードの「わからない」
function skipWord() {
    const item = gameWords[index];
    const ok = matchesReading(item.readings, answer.value);

    skippedItems.push(item);
    setFeedback(result, "スキップ  (Enterで次へ)", "skip");
    showWordAnswer(item, ok);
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

answer.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" || event.isComposing) {
        return;
    }

    if (waitingForNext) {
        nextWord();
        return;
    }

    const item = gameWords[index];

    // 読みがいくつかある単語は、どれか一つ合っていれば正解
    if (matchesReading(item.readings, answer.value)) {
        correctCount = correctCount + 1;
        setFeedback(result, "正解 !  (Enterで次へ)", "ok");
        showWordAnswer(item, true);
    } else {
        setFeedback(result, "ちがいます", "ng");
    }
});

// ボタンは、答えを見せる前は「わからない」、見せた後は「次へ」
wordSkipBtn.addEventListener("click", function () {
    if (waitingForNext) {
        nextWord();
    } else {
        skipWord();
    }
});

function finishWordGame() {
    showSummary();
}

// ===== 漢字モード =====

function startKanjiGame() {
    gameKanji = shuffle(kanjiLists[selectedLevel]).slice(0, selectedCount);
    index = 0;
    correctCount = 0;
    skippedItems = [];
    waitingForNext = false;
    showKanji();

    home.hidden = true;
    game.hidden = true;
    summary.hidden = true;
    kanjiGame.hidden = false;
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

    // 読みが無い方の行は隠す
    onRow.hidden = item.on.length === 0;
    kunRow.hidden = item.kun.length === 0;

    setProgress(index + 1, gameKanji.length);

    // 次の問題なので、入力のロックを外してボタンの文字も戻す
    setInputsLocked(false);
    skipBtn.textContent = "わからない";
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
        setFeedback(kanjiResult, "正解 !  (Enterで次へ)", "ok");
        showAnswer(item, true, true);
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

// 答えを見せる状態にする。正解のときも スキップのときも同じ見た目にする。
// onOk / kunOk が true の箱には ✓ を付けて、合っていたことを伝える。
function showAnswer(item, onOk, kunOk) {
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

    // 意味が無い漢字もあるので、その時は行ごと隠す
    revealMeanings.textContent = meaningsText(item);
    revealMeanings.hidden = item.meanings.length === 0;

    setInputsLocked(true);
    skipBtn.textContent = "次へ";
    waitingForNext = true;
}

// 「わからない」を押したとき。
// すでに正しく入れてあった箱は、答えの中で ✓ を付けて見せる。
function skipKanji() {
    const item = gameKanji[index];
    const onOk = isReadingCorrect(item.on, onAnswer) && item.on.length > 0;
    const kunOk = isReadingCorrect(item.kun, kunAnswer) && item.kun.length > 0;

    skippedItems.push(item);
    setFeedback(kanjiResult, "スキップ  (Enterで次へ)", "skip");
    showAnswer(item, onOk, kunOk);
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

// 音読みと訓読みの両方の箱で、同じ Enter の処理をする
function handleKanjiKeydown(event) {
    if (event.key !== "Enter" || event.isComposing) {
        return;
    }

    if (waitingForNext) {
        nextKanji();
    } else {
        checkKanji();
    }
}

onAnswer.addEventListener("keydown", handleKanjiKeydown);
kunAnswer.addEventListener("keydown", handleKanjiKeydown);

// ボタンは、答えを見せる前は「わからない」、見せた後は「次へ」として働く。
skipBtn.addEventListener("click", function () {
    if (waitingForNext) {
        nextKanji();
    } else {
        skipKanji();
    }
});

// Esc でもスキップできる。入力の箱の外を押していても効くように、
// キーは画面 (document) 全体で受け取る。
// IME で変換中の Esc は変換の取り消しなので、そのときは何もしない。
document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape" || event.isComposing) {
        return;
    }
    if (waitingForNext) {
        return;
    }

    if (!kanjiGame.hidden) {
        skipKanji();
    } else if (!game.hidden) {
        skipWord();
    }
});

function finishKanjiGame() {
    showSummary();
}

// 結果画面の「読み」。単語モードと漢字モードで形がちがう。
function itemReadingsText(item) {
    if (item.readings) {
        return item.readings.join("、");   // 単語モード
    }
    return readingsText(item);             // 漢字モード
}

// 結果画面。単語モードと漢字モードの両方から呼ぶ。
function showSummary() {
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
        meaningSpan.textContent = meaningsText(item);
        meaningSpan.hidden = item.meanings.length === 0;

        textWrap.append(readingSpan, meaningSpan);
        row.append(kanjiSpan, textWrap);
        skippedList.append(row);
    });

    // スキップが無ければ見出しも出さない
    skippedTitle.hidden = skippedItems.length === 0;
    skippedTitle.textContent = selectedMode === "単語"
        ? "スキップした単語"
        : "スキップした漢字";

    progress.hidden = true;
    home.hidden = true;
    game.hidden = true;
    kanjiGame.hidden = true;
    summary.hidden = false;
}

homeBtn.addEventListener("click", goHome);
