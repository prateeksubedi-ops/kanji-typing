"""words.js と data.js の「見出し」だけを取り出して keys.ts を書く。

Edge Function 「ai」は、送られてきた item_key がうちの出題データに
あるものかどうかを、この表で確かめる (知らない文字列を Claude に
投げられないようにするため)。関数の中に表を持たせるので、
データベースも通信も要らない。

    python convert_keys.py

出力は supabase/functions/ai/keys.ts。data.js / words.js を作り直したら
これも作り直して、Edge Function をもう一度デプロイすること。

形:
  KANJI_KEYS … 漢字を区切りなしでつないだ1本の文字列。
                漢字の見出しは必ず1文字なので区切りが要らない
                (12341件すべて1コードポイントであることを下で確かめている)。
  WORD_KEYS  … 単語を "\\n" でつないだ文字列。単語は長さがちがうので区切る。
"""

import io
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
WORDS_JS = os.path.join(HERE, "words.js")
DATA_JS = os.path.join(HERE, "data.js")
OUT_TS = os.path.join(HERE, "supabase", "functions", "ai", "keys.ts")

HEADER = """// convert_keys.py が作ったファイル。手で直さないこと。
// 漢字 %d字 / 単語 %d語。index.ts がこれを Set にして、
// 知らない item_key を断るのに使う。
//
// KANJI_KEYS は区切りなし (漢字の見出しは1文字ずつ)。
// WORD_KEYS は "\\n" 区切り。

"""


def load_js_table(path, var_name):
    """`const name = {...};` の1行から中身の JSON を取り出す。

    words.js は ~740 KB、data.js は ~1.3 MB あるので、中身は絶対に印字しない。
    """
    text = io.open(path, encoding="utf-8").read().strip()
    prefix = "const " + var_name + " = "

    if not text.startswith(prefix) or not text.endswith(";"):
        raise SystemExit("unexpected shape in " + os.path.basename(path))

    return json.loads(text[len(prefix):-1])


def collect(lists, field="kanji"):
    """どのレベルにある見出しも1つの集合にまとめる。

    同じ単語が2つのレベルに出てくることがあるので、集合で重複を消す。
    """
    found = set()
    for level in lists:
        for entry in lists[level]:
            found.add(entry[field])
    return found


def main():
    kanji = collect(load_js_table(DATA_JS, "kanjiLists"))
    words = collect(load_js_table(WORDS_JS, "wordLists"))

    # 漢字をつなげて書けるのは「1文字ずつ」だからで、そこが崩れたら気づきたい
    bad = [k for k in kanji if len(k) != 1]
    if bad:
        raise SystemExit("kanji key is not one character: %r" % bad[:5])

    # 単語の区切りに "\n" を使うので、見出しの中に入っていないことを確かめる
    bad = [w for w in words if "\n" in w]
    if bad:
        raise SystemExit("word key contains a newline: %r" % bad[:5])

    # 並べ替えておくと、作り直したときの差分が読める
    kanji_text = "".join(sorted(kanji))
    words_text = "\n".join(sorted(words))

    body = HEADER % (len(kanji), len(words))
    body += "export const KANJI_KEYS = " + json.dumps(kanji_text, ensure_ascii=False) + ";\n\n"
    body += "export const WORD_KEYS = " + json.dumps(words_text, ensure_ascii=False) + ";\n"

    os.makedirs(os.path.dirname(OUT_TS), exist_ok=True)
    io.open(OUT_TS, "w", encoding="utf-8", newline="\n").write(body)

    print("kanji %d / words %d -> %s (%.0f KB)"
          % (len(kanji), len(words), os.path.relpath(OUT_TS, HERE),
             len(body.encode("utf-8")) / 1024.0))


if __name__ == "__main__":
    main()
