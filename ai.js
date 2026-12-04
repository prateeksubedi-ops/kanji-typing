// ===== AI (Claude) の意味と例文 =====
//
// 答えを見せたときに、その単語・漢字について Claude に作ってもらったものが
// すでにあるかどうかを調べ、あればそれを出す。無ければ、ボタンを押した
// ときだけ作る。表は2つ:
//
//   ai_content  … 意味。言語ごとに1行 (item_key, lang, kind='translation')。
//   ai_examples … 例文。1文を1行、1つの単語に5つまで。日本語の文と
//                 英語・ネパール語の訳が同じ行に入っているので、言語を
//                 切りかえても作り直しは要らない。
//
//   ・AIの意味がある   → もとの意味 (words.js / data.js / tr-ne.js) の
//                        代わりにそれを出して、「AIによる」のふだを付ける
//   ・AIの例文がある   → 読みの下に1つずつ出す (‹ 2 / 3 › で前後に動かす)
//   ・「意味を再生成」   → 今の言語の意味だけを作り直す (英語でも押せる)
//   ・「例文を作る」     → 例文がまだ1つも無いときだけ出る
//   ・「例文を再生成」   → 今までと別の場面・別の文の形で、もう1つ足す
//                        (作り直しではなく足す。5つで打ち止め)
//
// つくりは tr-ne.js と同じ考え方で、「無くても動く」ことを先に決めてある:
// Supabase の設定が無い・表が無い・関数が無い・通信が切れている、どの場合も
// ボタンを隠すか「取得できませんでした」を出すだけで、ゲームは何も変わらない。
//
// 書きこみの入口は Edge Function 「ai」だけ。表は だれでも読めるが
// ブラウザからは書けない (RLS)。値段のかかる Claude の呼び出しは
// 関数の中だけで起きる。supabase/ai_content.sql、supabase/ai_examples.sql と
// supabase/functions/ai/index.ts を見ること。
//
// このファイルは versus.js より後に読む: Supabase のクライアントを作る
// getClient() が versus.js にあるので。

// 表と関数の名前
const AI_TABLE = "ai_content";
const AI_EXAMPLE_TABLE = "ai_examples";
const AI_FUNCTION = "ai";

// 1つの単語にためる例文の数。Edge Function と ai_examples.sql と同じ数。
const AI_MAX_EXAMPLES = 5;

const AI_REGEN_LABEL = "意味を再生成";
const AI_EXAMPLE_REGEN_LABEL = "例文を再生成";
const AI_EXAMPLE_LABEL = "例文を作る";
const AI_BUSY_LABEL = "作成中…";
const AI_ERROR_TEXT = "取得できませんでした";
const AI_TAG_TEXT = "AIによる";
const AI_CONTEXT_PREFIX = "場面: ";

// ===== 画面の部品 =====
// 単語モードと漢字モードで同じものが2組ある。mode は "word" か "kanji"。

function aiParts(prefix) {
    return {
        box: document.getElementById(prefix + "-ai"),
        sentence: document.getElementById(prefix + "-ai-sentence"),
        context: document.getElementById(prefix + "-ai-context"),
        example: document.getElementById(prefix + "-ai-example"),
        furigana: document.getElementById(prefix + "-furigana-btn"),
        nav: document.getElementById(prefix + "-ai-nav"),
        prev: document.getElementById(prefix + "-ai-prev"),
        next: document.getElementById(prefix + "-ai-next"),
        count: document.getElementById(prefix + "-ai-count"),
        regen: document.getElementById(prefix + "-regen-btn"),
        exampleRegen: document.getElementById(prefix + "-example-regen-btn"),
        make: document.getElementById(prefix + "-example-btn"),
        limit: document.getElementById(prefix + "-ai-limit"),
        note: document.getElementById(prefix + "-ai-note")
    };
}

const aiBoxes = {
    word: aiParts("word"),
    kanji: aiParts("kanji")
};

// ===== 覚えておくこと =====

// 意味。かぎは "translation|言語|item_key"、値は文字列。
// 「調べたけれど何も無かった」は空文字で覚えておく。こうしておくと、
// 同じ単語を振り返りで何度見ても通信は1回で済む。
let aiStore = {};

// もう意味を問い合わせた "言語|item_key" の集合。二重に聞かないため。
let aiAsked = {};

// 例文。かぎは item_key、値は { id, context, ja, en, ne } の並び (古い順)。
// **言語ごとに分けない**: 1つの行に両方の訳が入っているので、言語を
// 切りかえても読み直す物が無い。
let aiExamples = {};

// もう例文を問い合わせた item_key の集合。
let aiExamplesAsked = {};

// 今どの例文を出しているか。かぎは item_key。
// 覚えておくのは、振り返りで戻ってきたときに同じ文が出るようにするため。
let aiExampleAt = {};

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

function aiStoreKey(lang, item) {
    return "translation|" + lang + "|" + aiItemKey(item);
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
    const found = aiStore[aiStoreKey(lang, item)];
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
// 意味は言語ごとに別の行なので、新しい言語のぶんを読みに行く。
// 例文は1つの行に両方の訳が入っているので、書き直すだけでよい。
function aiRefresh() {
    if (!aiCurrent || !aiUsable()) {
        return;
    }
    aiDraw();
    aiLookup(aiCurrent.item);
}

// ===== ふりがな =====
//
// 例文の日本語は 漢字[よみ] の形で表に入っている
// (賛成[さんせい]は過半数[かはんすう]に達[たっ]した。)。
// それを「読みを上に浮かせた組」に組み直して出す:
//
//     <span class="fg"><span class="fg-rt">さんせい</span>
//                      <span class="fg-base">賛成</span></span>
//
// **<ruby> は使わない。** ブラウザごとに作りがちがいすぎる。Safari (WebKit)
// は ruby を専用の組み方で並べるので、style.css の指定が届かない:
// 読みが土台の左半分ぶんずれ (彼女 の上の かのじょ が左にはみ出す)、
// 土台のほうは読みの幅に合わせて広げられる (承[うけたまわ] の 承 1字が
// 15px → 36.9px に伸びて、字が散らばって見えた)。実機の iPhone Safari で
// 見つかり、Playwright の WebKit でも同じように出た。
// ふつうの <span> だけで組めば、専用の組み方そのものが無いので、
// Chromium でも WebKit でも同じ指定がそのまま効く。
//
// **innerHTML は使わない。** 中身は Claude が作った文字列なので、タグとして
// 読ませてはいけない。createElement と textContent だけで組み立てる。
// 印の付いていない文 (ふりがなを入れる前にためた古い例文) は、組み直す物が
// 無いので、そのまま素の文として出る。

const FURIGANA_KEY = "kanji-typing-furigana";
const FURIGANA_HIDE_LABEL = "ふりがなを隠す";
const FURIGANA_SHOW_LABEL = "ふりがなを表示";

// 漢字のまとまり + [ひらがな]。Edge Function の PAIR_SRC と同じ形。
const FURIGANA_RE =
    /([々〇〻一-鿿豈-﫿]+)\[([ぁ-ゟー]+)\]/g;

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

// 読み1字は土台1字のおよそ何倍の幅か。読みは 10px、土台は 15px で、
// 広い画面では両方が同じ割合で育つので、この比は画面の大きさに関わらない。
const FG_RT_RATIO = 0.7;

// 片側にこれだけ (土台 0.5字ぶん) より広くはみ出す組にだけ、左右に小さな
// すきまを足す。足さないと、となりの組の読みとくっつく:
// 「音楽[おんがく]を享受[きょうじゅ]」の2つの読みは 1.3px しか空いていなかった。
const FG_RT_ROOM = 0.5;

// ふりがなの組を1つ作る。読みは style.css で流れから外してあるので、
// 組の幅は土台そのままになる (= 字づめが崩れない)。
function furiganaPair(base, reading) {
    const pair = document.createElement("span");
    pair.className = "fg";

    const rt = document.createElement("span");
    rt.className = "fg-rt";
    rt.textContent = reading;

    const baseBox = document.createElement("span");
    baseBox.className = "fg-base";
    baseBox.textContent = base;

    // 土台が先、読みが後。<ruby> と同じ並びなので、読み上げも
    // 「彼女 かのじょ」の順になる。見た目の上下は style.css が決める
    // (読みは流れの外にいるので、DOM の順は見た目に関わらない)。
    pair.appendChild(baseBox);
    pair.appendChild(rt);

    // 読みが土台より広い分の、片側ぶん。字の数から見つもる (測ると、文を
    // 出すたびにブラウザに並べ直させることになるので、ここでは測らない)。
    const over = (reading.length * FG_RT_RATIO - base.length) / 2;
    if (over > FG_RT_ROOM) {
        pair.classList.add("fg-wide");
    }

    return pair;
}

// 日本語の文を組み立てる。ふりがなが1つでもあったかどうかも返す
// (出し入れのボタンは、ふりがなの付いた文のときだけ出すため)。
function furiganaNodes(text, word) {
    const parts = markWord(parseFurigana(text), word);
    const box = document.createDocumentFragment();
    let hasFurigana = false;

    parts.forEach(function (part) {
        let node;

        if (part.reading) {
            hasFurigana = true;
            node = furiganaPair(part.base, part.reading);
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

    return { nodes: box, hasFurigana: hasFurigana };
}

// ===== えらんでコピーしたとき =====
//
// 読みは style.css の user-select: none で、もともとコピーに入らない。
// 残る困りごとは**改行**で、組 (.fg) が1つの要素になっているぶん、
// ブラウザは組の切れ目を行の切れ目と見なして改行を足してしまう
// (Chromium も WebKit も同じ。<ruby> のときは代わりに読みが
// 「彼女かのじょは今いま…」と混ざっていた)。
// えらんだ所が例文の中にすっぽり入っているときだけ、素の文を自分でわたす。

// えらんだ所を囲んでいる例文。例文の外にまたがっていれば null。
function exampleOf(range) {
    let node = range.commonAncestorContainer;

    if (node.nodeType === Node.TEXT_NODE) {
        node = node.parentNode;
    }
    return node && node.closest ? node.closest(".ai-example") : null;
}

// えらんだ所の、読みを抜いた文字。
function plainSelection(range) {
    const copy = document.createElement("div");

    copy.appendChild(range.cloneContents());
    copy.querySelectorAll(".fg-rt").forEach(function (rt) {
        rt.remove();
    });
    return copy.textContent;
}

function onExampleCopy(event) {
    const sel = window.getSelection();

    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
        return;
    }

    const range = sel.getRangeAt(0);

    if (!exampleOf(range) || !event.clipboardData) {
        return;   // 例文の外。ブラウザに任せる
    }

    const text = plainSelection(range);

    if (!text) {
        return;
    }
    event.clipboardData.setData("text/plain", text);

    // 書けたことを読み返してから、はじめてブラウザの既定を止める。
    // 書けていないのに止めると、コピーが空っぽになってしまう
    // (改行が入るほうが、何も取れないよりはずっとよい)。
    if (event.clipboardData.getData("text/plain") === text) {
        event.preventDefault();
    }
}

// ふりがなを出す / 隠す。読みを消すだけなので、組み直す必要はない。
function toggleFurigana() {
    furiganaOn = !furiganaOn;
    saveFurigana();
    aiDraw();
}

// ===== 例文の集まり =====

// 今の単語の例文の並び。まだ読んでいなければ空。
function aiExampleList(item) {
    return aiExamples[aiItemKey(item)] || [];
}

// 今どれを出しているか。はみ出していたら端にそろえる
// (例文が増えた・減ったときに、覚えていた番号が合わなくなるため)。
function aiExampleIndex(item) {
    const list = aiExampleList(item);
    if (list.length === 0) {
        return 0;
    }
    const at = aiExampleAt[aiItemKey(item)];
    if (typeof at !== "number" || at < 0) {
        return 0;
    }
    return Math.min(at, list.length - 1);
}

// ‹ › で前後に動かす。
function aiStep(by) {
    if (!aiCurrent) {
        return;
    }
    const list = aiExampleList(aiCurrent.item);
    const at = aiExampleIndex(aiCurrent.item) + by;

    if (at < 0 || at >= list.length) {
        return;
    }
    aiExampleAt[aiItemKey(aiCurrent.item)] = at;
    aiDraw();
}

// ===== 画面を書く =====

// 今の言語の意味・例文とボタンの様子を、覚えているものから作り直す。
// 通信はしない。読むのは aiStore と aiExamples だけ。
function aiDraw() {
    if (!aiCurrent) {
        return;
    }

    const parts = aiBoxes[aiCurrent.mode];
    const list = aiExampleList(aiCurrent.item);
    const at = aiExampleIndex(aiCurrent.item);
    const full = list.length >= AI_MAX_EXAMPLES;

    aiDrawSentence(parts, list[at]);
    aiDrawNav(parts, list, at);

    // 例文が1つも無いときだけ「例文を作る」。あるときは「例文を再生成」で
    // もう1つ足す。5つたまったら、どちらも出さずに「例文は5つまで」。
    parts.make.hidden = list.length > 0;
    parts.exampleRegen.hidden = list.length === 0 || full;
    parts.limit.hidden = !full;

    parts.regen.textContent = AI_REGEN_LABEL;
    parts.exampleRegen.textContent = AI_EXAMPLE_REGEN_LABEL;
    parts.make.textContent = AI_EXAMPLE_LABEL;
    parts.regen.disabled = aiBusy;
    parts.exampleRegen.disabled = aiBusy;
    parts.make.disabled = aiBusy;
}

// 1つの例文 (場面 + 日本語の文 + その訳)。
function aiDrawSentence(parts, example) {
    parts.sentence.hidden = !example;
    parts.example.textContent = "";
    parts.context.textContent = "";
    parts.context.hidden = true;
    parts.furigana.hidden = true;

    if (!example) {
        return;
    }

    // 場面。古い例文 (ai_content から移したもの) には入っていない。
    if (example.context) {
        parts.context.textContent = AI_CONTEXT_PREFIX + example.context;
        parts.context.hidden = false;
    }

    const built = furiganaNodes(example.ja, aiCurrent.item.kanji);
    parts.example.appendChild(built.nodes);

    // 訳は今の言語の列。古い例文は片方しか入っていないことがあるので、
    // 無ければ日本語の文だけを出す (そのために改行も足さない)。
    const translation = example[activeLang];
    if (translation) {
        parts.example.appendChild(document.createTextNode("\n" + translation));
    }
    parts.example.appendChild(aiTag());

    // ふりがなは読みを消すだけで隠せるので、文は組み直さない。
    parts.example.classList.toggle("furigana-off", !furiganaOn);

    parts.furigana.hidden = !built.hasFurigana;
    parts.furigana.textContent =
        furiganaOn ? FURIGANA_HIDE_LABEL : FURIGANA_SHOW_LABEL;
}

// ‹ 2 / 3 ›。例文が1つしか無いときは、動かす先が無いので出さない。
function aiDrawNav(parts, list, at) {
    parts.nav.hidden = list.length < 2;

    if (parts.nav.hidden) {
        return;
    }
    parts.count.textContent = (at + 1) + " / " + list.length;
    parts.prev.disabled = at === 0;
    parts.next.disabled = at >= list.length - 1;
}

function aiSetNote(mode, text) {
    const note = aiBoxes[mode].note;
    note.textContent = text;
    note.hidden = text === "";
}

// ===== 表から読む =====

// この単語ぶんを引く。意味は言語ごとなので言語が変わるたびに、
// 例文は言語に関わらないので1回だけ。
// 失敗しても何も言わない: 「まだ作っていない」と同じあつかいでよく、
// もとの意味は出ているので、画面に出すことは何も無い。
function aiLookup(item) {
    if (!aiUsable()) {
        return;   // AI_ENABLED が false。表も読みに行かない
    }
    aiLookupTranslation(item);
    aiLookupExamples(item);
}

function aiLookupTranslation(item) {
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
        .select("content")
        .eq("item_key", aiItemKey(item))
        .eq("lang", lang)
        .eq("kind", "translation")
        .then(function (res) {
            if (res.error) {
                // 表がまだ無い / 読めない。次に見たときにもう一度ためす。
                delete aiAsked[asked];
                return;
            }

            // 「調べたけれど無かった」も覚えておきたいので、先に空で埋める
            const rows = res.data || [];
            aiStore[aiStoreKey(lang, item)] =
                rows.length > 0 ? rows[0].content : "";

            aiAfterChange(item, lang);
        });
}

function aiLookupExamples(item) {
    const key = aiItemKey(item);

    if (aiExamplesAsked[key]) {
        return;
    }
    aiExamplesAsked[key] = true;

    const client = aiClient();
    if (!client) {
        return;
    }

    client.from(AI_EXAMPLE_TABLE)
        .select("id, context, ja, en, ne")
        .eq("item_key", key)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .then(function (res) {
            if (res.error) {
                delete aiExamplesAsked[key];
                return;
            }

            aiExamples[key] = res.data || [];

            if (aiCurrent && aiItemKey(aiCurrent.item) === key) {
                aiDraw();
            }
        });
}

// 覚えている意味が増えたあと。今その単語を見ているなら画面を書き直す。
// 意味の箱を書き直すのは script.js の refreshTranslations なので、そちらを呼ぶ
// (こちらの aiDraw は例文とボタンだけ)。
function aiAfterChange(item, lang) {
    if (!aiCurrent || aiCurrent.item !== item || lang !== activeLang) {
        return;
    }
    refreshTranslations();   // script.js。この中から aiRefresh() も通る
}

// ===== Claude に作ってもらう =====

// ボタンを押したときの共通部分。
// ask は「作ってもらう1回ぶん」で、できたら true を返す約束。
// うまくいかなかったときは「取得できませんでした」を出して、
// 今出ているものはそのままにしておく (消さない)。
function aiRun(pressed, ask) {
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
    parts.exampleRegen.disabled = true;
    parts.make.disabled = true;
    parts[pressed].textContent = AI_BUSY_LABEL;

    ask(item, lang).then(function (ok) {
        aiBusy = false;
        aiSetNote(mode, ok ? "" : AI_ERROR_TEXT);
        aiDraw();                    // ボタンの文字と使える状態をもとにもどす
        aiAfterChange(item, lang);   // 意味の箱も書き直す
    });
}

// 「意味を再生成」。今の言語の意味だけを作り直す。
// 例文はさわらない (別の表・別のボタンになった)。
function aiRegenTranslation() {
    aiRun("regen", function (item, lang) {
        return aiClient().functions.invoke(AI_FUNCTION, {
            body: {
                item_key: aiItemKey(item),
                lang: lang,
                kind: "translation"
            }
        }).then(function (res) {
            const content = res.data ? res.data.content : null;

            if (res.error || !content) {
                return false;
            }
            aiStore[aiStoreKey(lang, item)] = content;
            return true;
        }).catch(function () {
            return false;
        });
    });
}

// 「例文を作る」/「例文を再生成」。どちらも**1つ足す**。
// 場面と文の形をずらすのは Edge Function の側 (今ある文を見て決める)。
// 出来たものは一番うしろに付いて、そのまま表示に切りかわる。
function aiAddExample(pressed) {
    aiRun(pressed, function (item) {
        const key = aiItemKey(item);

        return aiClient().functions.invoke(AI_FUNCTION, {
            body: { item_key: key, kind: "example" }
        }).then(function (res) {
            const made = res.data ? res.data.example : null;

            if (res.error || !made || !made.ja) {
                return false;
            }

            const list = aiExamples[key] || [];
            // 同じ文が返ることもある (関数が入れずに返した場合)。増やさない。
            const already = list.some(function (one) {
                return one.ja === made.ja;
            });

            if (!already) {
                list.push(made);
            }
            aiExamples[key] = list;
            aiExampleAt[key] = list.length - 1;   // 出来たものを出す
            return true;
        }).catch(function () {
            return false;
        });
    });
}

// ===== ボタン =====

["word", "kanji"].forEach(function (mode) {
    const parts = aiBoxes[mode];

    parts.regen.addEventListener("click", aiRegenTranslation);
    parts.exampleRegen.addEventListener("click", function () {
        aiAddExample("exampleRegen");
    });
    parts.make.addEventListener("click", function () {
        aiAddExample("make");
    });
    parts.prev.addEventListener("click", function () {
        aiStep(-1);
    });
    parts.next.addEventListener("click", function () {
        aiStep(1);
    });
    parts.furigana.addEventListener("click", toggleFurigana);
});

// コピーは1か所で見る (例文の外なら何もしない)。
document.addEventListener("copy", onExampleCopy);
