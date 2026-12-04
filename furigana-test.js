// ===== ふりがなの出方を Chromium と WebKit でくらべる =====
//
// これは**サイトのファイルではない**。.vercelignore に入っているので
// 配られない。開発のときだけ手で走らせる、見た目の見はり番。
//
// なぜ要るか: ふりがなは昔 <ruby>/<rt> で組んでいて、Chromium では
// 正しく見えるのに iPhone Safari だけ崩れていた (読みが左にずれ、土台の
// 漢字が散らばる)。Chromium だけで見ていると気づけない。
// CLAUDE.md の「ふりがなは WebKit でも見る」を参照。
//
// 使い方:
//
//     npx playwright install webkit chromium   (1回だけ)
//     npm install playwright                   (1回だけ。node_modules は gitignore)
//     python -m http.server 8777               (file:// では動かない)
//     node furigana-test.js
//
// 出来た絵は furigana-shots/ に入る (これも配らない)。
//
// 見るのは4つ:
//   spread   … 素の文とくらべて何px 広がったか。0 が正しい
//              (.fg-wide の付いた組 1つにつき 4px だけ増える)
//   perChar  … 土台1字あたり何px か。文字の大きさと同じなら字づめは正しい
//   rtOffset … 読みの中心が土台の中心から何px ずれているか。0 が正しい
//   toggle   … ふりがなを隠したとき、文が動かないか

const { chromium, webkit } = require("playwright");
const fs = require("fs");
const path = require("path");

const URL = "http://localhost:8777/index.html";
const OUT = path.join(__dirname, "furigana-shots");

// 読みが土台より広いもの・せまいものを混ぜてある。
// marked は「練習している単語に印が付くはず」かどうか。承る は文の中で
// 承った に活用しているので、わざと見つからない (CLAUDE.md の
// 「単語さがしは…見つからなければ印を付けない」)。
const SENTENCES = [
    {
        word: "享受", marked: true,
        ja: "彼女[かのじょ]は今[いま]、音楽[おんがく]を享受[きょうじゅ]しています。"
    },
    {
        word: "被害", marked: true,
        ja: "趣味[しゅみ]で被害[ひがい]の記録[きろく]をつけています。"
    },
    {
        word: "承る", marked: false,
        ja: "承[うけたまわ]った生活[せいかつ]の過半数[かはんすう]が達[たっ]しました。"
    }
];

const VIEWPORTS = [
    { name: "phone", width: 390, height: 844 },
    { name: "desktop", width: 1440, height: 900 }
];

// 読みのずれと字づめの乱れは、これより大きければ目で見て分かる。
const OFFSET_LIMIT = 1;     // px
const PER_CHAR_LIMIT = 1;   // px

// ===== ページの中で走る =====

// ゲーム画面と答えの箱を出して、例文の所に文を組み立てる。
// 本物の通信はしない (furiganaNodes() だけを呼ぶ)。
//
// page.evaluate() にわたせるのは関数1つだけで、そこから呼ぶ物は付いて
// いかない。なので これは下の installHelper() でページ側に入れておき、
// measure() / copyPayload() からは window ごしに呼ぶ。
function showSentence(arg) {
    document.querySelectorAll("section").forEach(function (one) {
        one.hidden = true;
    });

    const game = document.getElementById("game");
    game.hidden = false;
    game.classList.add("revealed");
    document.getElementById("word-ai").hidden = false;
    document.getElementById("word-ai-sentence").hidden = false;
    document.getElementById("word-ai-context").hidden = false;
    document.getElementById("word-ai-context").textContent = "場面: 日常生活";
    document.getElementById("word-furigana-btn").hidden = false;

    const el = document.getElementById("word-ai-example");
    const built = furiganaNodes(arg.ja, arg.word);

    el.textContent = "";
    el.classList.remove("furigana-off");
    el.appendChild(built.nodes);
    return built.hasFurigana;
}

// 組ひとつずつと、文ぜんたいの幅を測る。
function measure(arg) {
    const hasFurigana = showSentence(arg);
    const el = document.getElementById("word-ai-example");
    const fontSize = parseFloat(window.getComputedStyle(el).fontSize);

    // くらべる相手: ふりがなを外した素の文を、同じ見た目で隠して置く。
    const plain = arg.ja.replace(/([々〇〻一-鿿豈-﫿]+)\[([ぁ-ゟー]+)\]/g, "$1");
    const shadow = document.createElement("p");
    shadow.className = el.className;
    shadow.style.visibility = "hidden";
    shadow.textContent = plain;

    // 文の終わりの位置をくらべるための目印。文は中央よせなので、
    // 左端からの差は広がった幅のちょうど半分になる。
    const endOf = function (node) {
        const mark = document.createElement("span");
        mark.textContent = "|";
        node.appendChild(mark);
        const at = mark.getBoundingClientRect().left - node.getBoundingClientRect().left;
        mark.remove();
        return at;
    };

    el.parentNode.appendChild(shadow);
    const spread = (endOf(el) - endOf(shadow)) * 2;
    shadow.remove();

    const pairs = [];
    el.querySelectorAll(".fg").forEach(function (pair) {
        const base = pair.querySelector(".fg-base");
        const rt = pair.querySelector(".fg-rt");
        const baseBox = base.getBoundingClientRect();
        const rtBox = rt.getBoundingClientRect();

        pairs.push({
            base: base.textContent,
            reading: rt.textContent,
            wide: pair.classList.contains("fg-wide"),
            perChar: +(baseBox.width / base.textContent.length).toFixed(1),
            rtOffset: +((rtBox.left + rtBox.width / 2)
                - (baseBox.left + baseBox.width / 2)).toFixed(1),
            rtLeft: rtBox.left,
            rtRight: rtBox.right,
            rtTop: rtBox.top
        });
    });

    // となりあう読みがぶつかっていないか (同じ行のものだけくらべる)
    let gap = null;
    for (let i = 1; i < pairs.length; i++) {
        const left = pairs[i - 1];
        const right = pairs[i];
        if (Math.abs(left.rtTop - right.rtTop) > 2) {
            continue;
        }
        const space = +(right.rtLeft - left.rtRight).toFixed(1);
        if (gap === null || space < gap) {
            gap = space;
        }
    }

    // ふりがなを隠したとき、土台と行の高さが動かないか
    const before = [].map.call(el.querySelectorAll(".fg-base"), function (one) {
        return one.getBoundingClientRect().left;
    });
    const heightOn = el.getBoundingClientRect().height;
    el.classList.add("furigana-off");
    const after = [].map.call(el.querySelectorAll(".fg-base"), function (one) {
        return one.getBoundingClientRect().left;
    });
    const heightOff = el.getBoundingClientRect().height;
    el.classList.remove("furigana-off");

    const still = before.every(function (at, i) {
        return Math.abs(at - after[i]) < 0.01;
    }) && Math.abs(heightOn - heightOff) < 0.01;

    // 練習している単語の印。下線は土台だけ、読みには引かない。
    // 文の中で活用していると印は付かないので、無いこともある。
    const word = el.querySelector(".ai-word");
    const wordBase = word && word.querySelector(".fg-base");
    const wordRt = word && word.querySelector(".fg-rt");

    // 読みがコピーに混ざらないことは、印と関わりなく いつでも見る。
    const anyRt = el.querySelector(".fg-rt");
    const rtStyle = window.getComputedStyle(anyRt);

    return {
        hasFurigana: hasFurigana,
        fontSize: fontSize,
        spread: +spread.toFixed(1),
        minReadingGap: gap,
        toggleStill: still,
        marked: Boolean(word),
        wordUnderline: wordBase
            ? window.getComputedStyle(wordBase).textDecorationLine : null,
        wordReadingUnderline: wordRt
            ? window.getComputedStyle(wordRt).textDecorationLine : null,
        readingSelectable: rtStyle.webkitUserSelect || rtStyle.userSelect,
        overflowX: document.documentElement.scrollWidth
            - document.documentElement.clientWidth,
        pairs: pairs
    };
}

// コピーしたときに読みが混ざらないか。クリップボードそのものは headless の
// WebKit では読めないので、copy のイベントに入った文字を見る。
function copyPayload(arg) {
    showSentence(arg);

    const el = document.getElementById("word-ai-example");
    const range = document.createRange();
    range.selectNodeContents(el);

    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);

    let seen = null;
    const spy = function (event) {
        seen = {
            text: event.clipboardData.getData("text/plain"),
            prevented: event.defaultPrevented
        };
    };

    // ai.js の handler より後に付くので、横取りされた後の中身が見える。
    document.addEventListener("copy", spy);
    const ran = document.execCommand("copy");
    document.removeEventListener("copy", spy);
    sel.removeAllRanges();

    return { ran: ran, seen: seen };
}

// 上の showSentence をページの中に置く (measure から呼べるように)。
async function installHelper(page) {
    await page.evaluate("window.showSentence = " + showSentence.toString());
}

// ===== 走らせる =====

async function run() {
    fs.mkdirSync(OUT, { recursive: true });

    const problems = [];

    for (const [name, engine] of [["chromium", chromium], ["webkit", webkit]]) {
        const browser = await engine.launch();

        for (const view of VIEWPORTS) {
            const page = await browser.newPage({
                viewport: { width: view.width, height: view.height }
            });
            page.on("pageerror", function (error) {
                problems.push(`${name}/${view.name}: ページのエラー ${error}`);
            });
            await page.goto(URL, { waitUntil: "load" });
            await installHelper(page);

            for (const one of SENTENCES) {
                const got = await page.evaluate(measure, one);
                const where = `${name}/${view.name}/${one.word}`;

                console.log(`\n${where}  (${got.fontSize}px)`);
                console.log(`  spread ${got.spread}px   読みのすきま ${got.minReadingGap}px`
                    + `   隠しても動かない ${got.toggleStill}   横スクロール ${got.overflowX}px`);
                got.pairs.forEach(function (pair) {
                    console.log(`    ${pair.base}[${pair.reading}]`
                        + `  1字 ${pair.perChar}px  ずれ ${pair.rtOffset}px`
                        + (pair.wide ? "  (.fg-wide)" : ""));
                });

                if (!got.hasFurigana) {
                    problems.push(`${where}: ふりがなが1つも組まれていない`);
                }
                if (!got.toggleStill) {
                    problems.push(`${where}: ふりがなを隠すと文が動く`);
                }
                if (got.overflowX > 0) {
                    problems.push(`${where}: 横スクロールが出た (${got.overflowX}px)`);
                }
                if (got.marked !== one.marked) {
                    problems.push(`${where}: 練習している単語の印が`
                        + ` ${one.marked ? "付いていない" : "付いてしまった"}`);
                }
                if (got.marked && got.wordUnderline !== "underline") {
                    problems.push(`${where}: 練習している単語の土台に下線が無い`);
                }
                if (got.marked && got.wordReadingUnderline !== "none") {
                    problems.push(`${where}: 読みに下線が引かれている`);
                }
                if (got.readingSelectable !== "none") {
                    problems.push(`${where}: 読みがコピーに混ざる (user-select)`);
                }
                got.pairs.forEach(function (pair) {
                    if (Math.abs(pair.rtOffset) > OFFSET_LIMIT) {
                        problems.push(`${where}: ${pair.base} の読みが`
                            + ` ${pair.rtOffset}px ずれている`);
                    }
                    if (Math.abs(pair.perChar - got.fontSize) > PER_CHAR_LIMIT) {
                        problems.push(`${where}: ${pair.base} の土台が`
                            + ` 1字 ${pair.perChar}px (文字は ${got.fontSize}px)`);
                    }
                });

                await page.locator("#word-ai-sentence").screenshot({
                    path: path.join(OUT, `${name}-${view.name}-${one.word}.png`)
                });
            }

            // コピーは1つの文で見れば足りる
            const copied = await page.evaluate(copyPayload, SENTENCES[0]);
            const plain = SENTENCES[0].ja
                .replace(/([々〇〻一-鿿豈-﫿]+)\[([ぁ-ゟー]+)\]/g, "$1");
            const text = copied.seen ? copied.seen.text : null;
            console.log(`\n${name}/${view.name}/コピー  ${JSON.stringify(text)}`);
            if (text !== plain) {
                problems.push(`${name}/${view.name}: コピーが素の文にならない`
                    + ` (${JSON.stringify(text)})`);
            }

            await page.close();
        }
        await browser.close();
    }

    console.log("\n" + "=".repeat(60));
    if (problems.length === 0) {
        console.log("すべて通った。絵は " + OUT);
    } else {
        console.log("おかしい所:");
        problems.forEach(function (one) {
            console.log("  - " + one);
        });
        process.exitCode = 1;
    }
}

run();
