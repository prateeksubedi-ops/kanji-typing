"""JLPT の単語 CSV を words.js に変換する。

使い方:  python convert_words.py [CSVのあるフォルダ]
CSV は jamsinclair/open-anki-jlpt-decks の src/n5.csv 〜 n1.csv。
列は expression, reading, meaning, tags, guid の5つ。
"""

import csv
import io
import json
import os
import sys

# CSV のフォルダは引数でもらう (中身は外から持ってきたデータなので、
# スクリプト自身とは別のフォルダに置いておく)
csv_dir = sys.argv[1] if len(sys.argv) > 1 else "jlpt-csv"

LEVELS = ["N5", "N4", "N3", "N2", "N1"]

# 読みや表記から取りのぞく文字。かっこは「かっこ自体」だけ消して、
# 中身は残す ("〜 (まる) ごと" → "まるごと")。
# 波線は 3種類ある (〜 U+301C / ～ U+FF5E / ~ ASCII)。このデータは ～ が大半。
JUNK = "〜～~()（）[]［］{}｛｝。 　"

# 読みに複数の候補が入っているときの区切り
ALT_SEPARATORS = [";", "・", "、"]


def clean(text):
    """かっこ・波線・空白を取りのぞく。"""
    for ch in JUNK:
        text = text.replace(ch, "")
    return text.strip()


def split_alternatives(text):
    """「いい; よい」のような候補を全部ばらして、きれいにして返す。"""
    parts = [text]
    for sep in ALT_SEPARATORS:
        new_parts = []
        for part in parts:
            new_parts.extend(part.split(sep))
        parts = new_parts

    out = []
    for part in parts:
        part = clean(part)
        if part and part not in out:      # 空と重複は入れない
            out.append(part)
    return out


def main():
    words = {}

    for level in LEVELS:
        path = os.path.join(csv_dir, level.lower() + ".csv")
        items = []
        seen = set()

        with io.open(path, encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                # 表記に候補があるときは最初のものを見出しにする ("足; 脚" → "足")
                kanji = clean((row.get("expression") or "").split(";")[0])
                readings = split_alternatives(row.get("reading") or "")

                # 意味は ", " で切って、最初の3つだけ
                meaning = (row.get("meaning") or "").strip()
                meanings = [m.strip() for m in meaning.split(", ") if m.strip()][:3]

                if not kanji or not readings:
                    continue                      # 出題できないので飛ばす

                key = (kanji, readings[0])
                if key in seen:
                    continue                      # 同じ単語が2回出てこないように
                seen.add(key)

                items.append({
                    "kanji": kanji,
                    "readings": readings,
                    "meanings": meanings
                })

        words[level] = items

    with io.open("words.js", "w", encoding="utf-8", newline="\n") as f:
        f.write("const wordLists = ")
        json.dump(words, f, ensure_ascii=False)
        f.write(";\n")

    for level in LEVELS:
        items = words[level]
        multi = sum(1 for it in items if len(it["readings"]) > 1)
        no_meaning = sum(1 for it in items if not it["meanings"])
        print(level, len(items),
              "(readings>1:", str(multi) + ",",
              "no meaning:", str(no_meaning) + ")")


main()
