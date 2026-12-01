// ===== AI (Claude) の意味と例文 =====
//
// 答えを見せたときに、その単語・漢字について Claude に作ってもらったものが
// すでにあるかどうかを ai_content という表で調べ、あればそれを出す。
// 無ければ、ボタンを押したときだけ作る。
//
//   ・AIの意味がある  → もとの意味 (words.js / data.js / tr-ne.js) の
//                       代わりにそれを出して、「AIによる」のふだを付ける
//   ・AIの例文がある  → 読みの下にそのまま出す
//   ・「AIで再生成」   → 今の言語で意味を作り直す (英語でも押せる)
//   ・「例文を作る」   → 例文がまだ無いときだけ作れる
//
// つくりは tr-ne.js と同じ考え方で、「無くても動く」ことを先に決めてある:
// Supabase の設定が無い・表が無い・関数が無い・通信が切れている、どの場合も
// ボタンを隠すか「取得できませんでした」を出すだけで、ゲームは何も変わらない。
//
// 読み書きの入口は Edge Function 「ai」だけ。表は だれでも読めるが
// ブラウザからは書けない (RLS)。値段のかかる Claude の呼び出しは
// 関数の中だけで起きる。supabase/ai_content.sql と
// supabase/functions/ai/index.ts を見ること。
//
// このファイルは versus.js より後に読む: Supabase のクライアントを作る
// getClient() が versus.js にあるので。

// 表と関数の名前
const AI_TABLE = "ai_content";
const AI_FUNCTION = "ai";

const AI_REGEN_LABEL = "AIで再生成";
const AI_EXAMPLE_LABEL = "例文を作る";
const AI_BUSY_LABEL = "作成中…";
const AI_ERROR_TEXT = "取得できませんでした";
const AI_TAG_TEXT = "AIによる";

// ===== 画面の部品 =====
// 単語モードと漢字モードで同じものが2組ある。mode は "word" か "kanji"。

const aiBoxes = {
    word: {
        box: document.getElementById("word-ai"),
        example: document.getElementById("word-ai-example"),
        regen: document.getElementById("word-regen-btn"),
        make: document.getElementById("word-example-btn"),
        note: document.getElementById("word-ai-note"),
        furigana: document.getElementById("word-furigana-btn")
    },
    kanji: {
        box: document.getElementById("kanji-ai"),
        example: document.getElementById("kanji-ai-example"),
        regen: document.getElementById("kanji-regen-btn"),
        make: document.getElementById("kanji-example-btn"),
        note: document.getElementById("kanji-ai-note"),
        furigana: document.getElementById("kanji-furigana-btn")
    }
};

// ===== 覚えておくこと =====

// 表から読んだもの / 作ったもの。かぎは "種類|言語|item_key"。
// 値は文字列。「調べたけれど何も無かった」は空文字で覚えておく。
// こうしておくと、同じ単語を振り返りで何度見ても通信は1回で済む。
let aiStore = {};

// もう問い合わせた "言語|item_key" の集合。二重に聞かないため。
let aiAsked = {};

// 今 答えを出している単語/漢字。null なら答えは出ていない。
let aiCurrent = null;   // { item, mode }

// 今 Claude に作ってもらっている最中か。ボタンの二度押しを止める。
let aiBusy = false;

// ===== かぎの作り方 =====

// item_key は「単語の 食べる」と「漢字の 食」を区別する必要がある
// (776語が両方にあるので、日本語だけでは足りない)。
// item.readings があるのが単語 (script.js の itemReadingsText と同じ見分け方)。
function aiItemKey(item) {
    return (item.readings ? "w:" : "k:") + item.kanji;
}

function aiStoreKey(kind, lang, item) {
    return kind + "|" + lang + "|" + aiItemKey(item);
}

// ===== Supabase =====
// getClient() は versus.js。config.js が置きかえられていなければ null を返す。
// versus.js ごと無い場合もあるので typeof で調べる (tr-ne.js と同じ理由)。
function aiClient() {
    if (typeof getClient !== "function") {
        return null;
    }
    return getClient();
}

// config.js の AI_ENABLED。false の間は AI の機能を丸ごと出さない。
// config.js が古くて AI_ENABLED が無い場合も「出さない」にしておく
// (勝手に Claude を呼んで請求が立つより、何も出ない方が安全)。
// typeof で調べるのは tr-ne.js と同じ理由: 一番上の const は window に
// 付かないので、window.AI_ENABLED では見つからない。
function aiEnabled() {
    return typeof AI_ENABLED !== "undefined" && AI_ENABLED === true;
}

// AI の機能を出していいか。
// 対戦中は出さない: 早押しは答えを2秒しか見せないので、作りかけの
// ものが出たり消えたりするだけになる。時間もお金もかかることなので、
// 一人で練習しているときだけにする。
function aiUsable() {
    if (!aiEnabled()) {
        return false;
    }
    if (typeof versusActive !== "undefined" && versusActive) {
        return false;
    }
    return Boolean(aiClient());
}

// ===== script.js から呼ばれるところ =====

// 答えの下の意味。AI で作り直したものがあればそれを返し、
// 無ければ null (もとの意味をそのまま出してもらう)。
// script.js の fillTranslation がこれを見る。
function aiSavedTranslation(item, lang) {
    const found = aiStore[aiStoreKey("translation", lang, item)];
    return found ? found : null;
}

// 「AIによる」のふだ。意味の後ろに付ける。
function aiTag() {
    const span = document.createElement("span");
    span.className = "ai-tag";
    span.textContent = AI_TAG_TEXT;
    return span;
}

// 答えを見せたとき (fillWordReveal / fillKanjiReveal から)。
function aiShowFor(item, mode) {
    aiCurrent = { item: item, mode: mode };
    aiBusy = false;

    const parts = aiBoxes[mode];

    // 前の問題で出した「取得できませんでした」を持ちこさない
    aiSetNote(mode, "");
    parts.box.hidden = !aiUsable();

    if (parts.box.hidden) {
        return;
    }

    aiDraw();
    aiLookup(item);
}

// 次の問題にうつるとき (showWord / showKanji から)。
function aiHideFor(mode) {
    aiCurrent = null;
    aiBusy = false;
    aiSetNote(mode, "");
    aiBoxes[mode].box.hidden = true;
}

// 言語が変わった / tr-ne.js が読めたとき (refreshTranslations の最後から)。
// 言語ごとに別の意味・別の例文なので、新しい言語のぶんを読みに行く。
function aiRefresh() {
    if (!aiCurrent || !aiUsable()) {
        return;
    }
    aiDraw();
    aiLookup(aiCurrent.item);
}

// ===== ふりがな =====
//
// 例文の日本語は Edge Function から 漢字[よみ] の形で来る
// (賛成[さんせい]は過半数[かはんすう]に達[たっ]した。)。
// それを <ruby>賛成<rt>さんせい</rt></ruby> に組み直して出す。
//
// **innerHTML は使わない。** 中身は Claude が作った文字列なので、タグとして
// 読ませてはいけない。createElement と textContent だけで組み立てる。
// 印の付いていない文 (ふりがなを入れる前にためた古い例文) は、組み直す物が
// 無いので、そのまま素の文として出る。

const FURIGANA_KEY = "kanji-typing-furigana";
const FURIGANA_HIDE_LABEL = "ふりがなを隠す";
const FURIGANA_SHOW_LABEL = "ふりがなを表示";

// 漢字のまとまり + [ひらがな]。Edge Function の FURIGANA_GROUP と同じ形。
const FURIGANA_RE =
    /([\u3005\u3007\u303B\u4E00-\u9FFF\uF900-\uFAFF]+)\[([\u3041-\u309F\u30FC]+)\]/g;

// ふりがなを出すかどうか。覚えておいて、次に来たときも同じにする。
let furiganaOn = loadFurigana();

function loadFurigana() {
    // プライベートウィンドウなどでは localStorage が使えないので、
    // 読めなかったときは既定 (出す) にもどす。
    try {
        return localStorage.getItem(FURIGANA_KEY) !== "off";
    } catch (e) {
        return true;
    }
}

function saveFurigana() {
    try {
        localStorage.setItem(FURIGANA_KEY, furiganaOn ? "on" : "off");
    } catch (e) {
        // 覚えられなくても、この回の表示は変わらない
    }
}

// 文を「ふつうの文字」と「漢字＋よみ」に分ける。
// 返すのは [{ base, reading }] の並び。reading が null ならふつうの文字。
function parseFurigana(text) {
    const parts = [];
    let last = 0;
    let found;

    // g 付きの正規表現は前に見つけた続きから探すので、必ず戻してから使う。
    FURIGANA_RE.lastIndex = 0;

    while ((found = FURIGANA_RE.exec(text)) !== null) {
        if (found.index > last) {
            parts.push({ base: text.slice(last, found.index), reading: null });
        }
        parts.push({ base: found[1], reading: found[2] });
        last = found.index + found[0].length;
    }

    if (last < text.length) {
        parts.push({ base: text.slice(last), reading: null });
    }
    return parts;
}

// 練習している単語が文のどこにあるかを探して、そこに印 (hit) を付ける。
// くらべるのは「ふりがなを取りのぞいた文」。見つからなければ何もしない
// (活用していたり、漢字モードでは別の単語の中に入っていたりするため)。
function markWord(parts, word) {
    const plain = parts.map(function (part) { return part.base; }).join("");
    const at = word ? plain.indexOf(word) : -1;

    if (at < 0) {
        return parts;
    }

    const end = at + word.length;
    const marked = [];
    let pos = 0;

    parts.forEach(function (part) {
        const from = pos;
        const to = pos + part.base.length;
        pos = to;

        if (to <= at || from >= end) {
            marked.push(part);                     // 単語の外
            return;
        }
        if (part.reading) {
            // ふりがなの付いた組は切り分けられないので、まるごと印を付ける
            marked.push({ base: part.base, reading: part.reading, hit: true });
            return;
        }

        // ふつうの文字は、単語からはみ出す所で切り分ける
        const head = Math.max(at, from) - from;
        const tail = Math.min(end, to) - from;

        if (head > 0) {
            marked.push({ base: part.base.slice(0, head), reading: null });
        }
        marked.push({ base: part.base.slice(head, tail), reading: null, hit: true });
        if (tail < part.base.length) {
            marked.push({ base: part.base.slice(tail), reading: null });
        }
    });

    return marked;
}

// 日本語の文を組み立てる。ふりがなが1つでもあったかどうかも返す
// (出し入れのボタンは、ふりがなの付いた文のときだけ出すため)。
function furiganaNodes(text, word) {
    const parts = markWord(parseFurigana(text), word);
    const box = document.createDocumentFragment();
    let hasRuby = false;

    parts.forEach(function (part) {
        let node;

        if (part.reading) {
            hasRuby = true;
            const ruby = document.createElement("ruby");
            ruby.appendChild(document.createTextNode(part.base));
            const rt = document.createElement("rt");
            rt.textContent = part.reading;
            ruby.appendChild(rt);
            node = ruby;
        } else {
            node = document.createTextNode(part.base);
        }

        if (part.hit) {
            const span = document.createElement("span");
            span.className = "ai-word";
            span.appendChild(node);
            node = span;
        }

        box.appendChild(node);
    });

    return { nodes: box, hasRuby: hasRuby };
}

// ふりがなを出す / 隠す。rt を消すだけなので、組み直す必要はない。
function toggleFurigana() {
    furiganaOn = !furiganaOn;
    saveFurigana();
    aiDraw();
}

// ===== 画面を書く =====

// 今の言語の例文とボタンの様子を、覚えているものから作り直す。
// 通信はしない。読むのは aiStore だけ。
function aiDraw() {
    if (!aiCurrent) {
        return;
    }

    const parts = aiBoxes[aiCurrent.mode];
    const example = aiStore[aiStoreKey("example", activeLang, aiCurrent.item)];

    parts.example.textContent = "";
    parts.example.hidden = !example;
    parts.furigana.hidden = true;

    if (example) {
        // 1行目が日本語の文、残りがその訳。組み直すのは日本語だけ。
        const lines = example.split("\n");
        const built = furiganaNodes(lines[0], aiCurrent.item.kanji);

        parts.example.appendChild(built.nodes);
        if (lines.length > 1) {
            parts.example.appendChild(
                document.createTextNode("\n" + lines.slice(1).join("\n")));
        }
        parts.example.appendChild(aiTag());

        // ふりがなは rt を消すだけで隠せるので、文は組み直さない。
        parts.example.classList.toggle("furigana-off", !furiganaOn);

        parts.furigana.hidden = !built.hasRuby;
        parts.furigana.textContent =
            furiganaOn ? FURIGANA_HIDE_LABEL : FURIGANA_SHOW_LABEL;
    }

    // 例文は1つだけ。もうあるなら「例文を作る」は出さない。
    parts.make.hidden = Boolean(example);

    parts.regen.textContent = AI_REGEN_LABEL;
    parts.make.textContent = AI_EXAMPLE_LABEL;
    parts.regen.disabled = aiBusy;
    parts.make.disabled = aiBusy;
}

function aiSetNote(mode, text) {
    const note = aiBoxes[mode].note;
    note.textContent = text;
    note.hidden = text === "";
}

// ===== 表から読む =====

// この単語の、今の言語ぶんの意味と例文を1回で引く。
// 失敗しても何も言わない: 「まだ作っていない」と同じあつかいでよく、
// もとの意味は出ているので、画面に出すことは何も無い。
function aiLookup(item) {
    if (!aiUsable()) {
        return;   // AI_ENABLED が false。表も読みに行かない
    }

    const lang = activeLang;
    const asked = lang + "|" + aiItemKey(item);

    if (aiAsked[asked]) {
        return;
    }
    aiAsked[asked] = true;

    const client = aiClient();
    if (!client) {
        return;
    }

    client.from(AI_TABLE)
        .select("kind, content")
        .eq("item_key", aiItemKey(item))
        .eq("lang", lang)
        .then(function (res) {
            if (res.error) {
                // 表がまだ無い / 読めない。次に見たときにもう一度ためす。
                delete aiAsked[asked];
                return;
            }

            // 「調べたけれど無かった」も覚えておきたいので、先に空で埋める
            aiStore[aiStoreKey("translation", lang, item)] =
                aiStore[aiStoreKey("translation", lang, item)] || "";
            aiStore[aiStoreKey("example", lang, item)] =
                aiStore[aiStoreKey("example", lang, item)] || "";

            (res.data || []).forEach(function (row) {
                aiStore[aiStoreKey(row.kind, lang, item)] = row.content;
            });

            aiAfterChange(item, lang);
        });
}

// 覚えているものが増えたあと。今その単語を見ているなら画面を書き直す。
// 意味の箱を書き直すのは script.js の refreshTranslations なので、そちらを呼ぶ
// (こちらの aiDraw は例文とボタンだけ)。
function aiAfterChange(item, lang) {
    if (!aiCurrent || aiCurrent.item !== item || lang !== activeLang) {
        return;
    }
    refreshTranslations();   // script.js。この中から aiRefresh() も通る
}

// ===== Claude に作ってもらう =====

// 1つ作ってもらう。できたら true、だめなら false。
// ここでは画面に何も出さない (何回か続けて呼ぶので、知らせるのは最後に1回)。
function aiAsk(item, lang, kind) {
    return aiClient().functions.invoke(AI_FUNCTION, {
        body: { item_key: aiItemKey(item), lang: lang, kind: kind }
    }).then(function (res) {
        const content = res.data ? res.data.content : null;

        if (res.error || !content) {
            return false;
        }

        aiStore[aiStoreKey(kind, lang, item)] = content;
        return true;
    }).catch(function () {
        return false;
    });
}

// 「AIで再生成」/「例文を作る」の共通部分。
// kinds は ["translation"] や ["translation", "example"] のように、
// 順番に作ってもらうもの。1つしくじったら、そこで止める。
// うまくいかなかったときは「取得できませんでした」を出して、
// 今出ているものはそのままにしておく (消さない)。
function aiGenerate(kinds) {
    if (!aiCurrent || aiBusy || !aiUsable()) {
        return;
    }

    const item = aiCurrent.item;
    const mode = aiCurrent.mode;
    const lang = activeLang;
    const parts = aiBoxes[mode];

    aiBusy = true;
    aiSetNote(mode, "");
    parts.regen.disabled = true;
    parts.make.disabled = true;

    // 押されたボタンの文字を「作成中…」にする。例文だけのときが
    // 「例文を作る」で、意味をふくむときは「AIで再生成」。
    const pressed = (kinds.length === 1 && kinds[0] === "example")
        ? parts.make
        : parts.regen;
    pressed.textContent = AI_BUSY_LABEL;

    // 1つずつ順番に。全部できたら、あるいは1つしくじったら done へ。
    function step(i) {
        if (i >= kinds.length) {
            done(true);
            return;
        }
        aiAsk(item, lang, kinds[i]).then(function (ok) {
            if (!ok) {
                done(false);
                return;
            }
            step(i + 1);
        });
    }

    function done(ok) {
        aiBusy = false;
        aiSetNote(mode, ok ? "" : AI_ERROR_TEXT);
        aiDraw();                    // ボタンの文字と使える状態をもとにもどす
        aiAfterChange(item, lang);   // 意味の箱も書き直す
    }

    step(0);
}

// 「AIで再生成」で作り直すもの。意味と、例文がもうあるならその例文も。
// 例文がまだ無いときに作らないのは、それが「例文を作る」の役目だから。
// 両方やるのは、ふりがなの無い古い例文を付け直せるようにするため。
function aiRegenKinds() {
    if (!aiCurrent) {
        return ["translation"];
    }
    const example = aiStore[aiStoreKey("example", activeLang, aiCurrent.item)];
    return example ? ["translation", "example"] : ["translation"];
}

// ===== ボタン =====

["word", "kanji"].forEach(function (mode) {
    aiBoxes[mode].regen.addEventListener("click", function () {
        aiGenerate(aiRegenKinds());
    });
    aiBoxes[mode].make.addEventListener("click", function () {
        aiGenerate(["example"]);
    });
    aiBoxes[mode].furigana.addEventListener("click", toggleFurigana);
});
