import json

with open("kanji.json", encoding="utf-8") as f:
    data = json.load(f)
with open("kanji-jouyou.json", encoding="utf-8") as f:
    jouyou = json.load(f)

levels = {"N5": [], "N4": [], "N3": [], "N2": [], "N1": [], "その他": [], "超難": []}

for kanji, info in data.items():
    level = info.get("jlpt_new")
    if level is not None:
        group = "N" + str(level)      # JLPT kanji
    elif kanji in jouyou:
        group = "その他"               # common, but not in JLPT lists
    else:
        group = "超難"                 # rare kanji

    on = info.get("readings_on") or []

    kun = []
    for r in info.get("readings_kun") or []:
        if "-" in r:
            continue
        r = r.replace(".", "")
        if r not in kun:
            kun.append(r)

    # 英語の意味は長くなりすぎないように最初の3つだけ
    meanings = (info.get("meanings") or [])[:3]

    if not on and not kun:
        continue                       # no readings: can't be a question

    levels[group].append({
        "kanji": kanji,
        "on": on,
        "kun": kun,
        "meanings": meanings
    })

with open("data.js", "w", encoding="utf-8") as f:
    f.write("const kanjiLists = ")
    json.dump(levels, f, ensure_ascii=False)
    f.write(";\n")

for name, items in levels.items():
    with_meanings = sum(1 for it in items if it["meanings"])
    print(name, len(items), "(meanings:", str(with_meanings) + ")")