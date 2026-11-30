# -*- coding: utf-8 -*-
"""Nepali translations for 漢字タイピング — writes tr-ne.js.

Reads every entry in words.js and every kanji in data.js, asks Claude for a
short Nepali dictionary-style gloss, and writes tr-ne.js with the two tables
the site already looks for (translationsNeWords / translationsNeKanji).

Uses the Message Batches API: the same requests cost 50% less than live ones,
and the whole job is one submit + one collect instead of 20,000 calls.

The API key is read from the ANTHROPIC_API_KEY environment variable and is
never written to a file, printed, or stored in the state files.

    set ANTHROPIC_API_KEY=sk-ant-...        (Windows cmd; PowerShell: $env:...)
    export ANTHROPIC_API_KEY=sk-ant-...     (macOS / Linux)

    python translate.py plan      # how many items, and what it should cost
    python translate.py check     # one small live request, to see the output
    python translate.py submit    # asks before spending anything
    python translate.py status    # how far along the batch is
    python translate.py fetch     # collect finished results (safe to repeat)
    python translate.py retry     # ask again for the ones that failed
    python translate.py write     # write tr-ne.js from what has been collected
    python translate.py sample    # 10 words + 10 kanji, to eyeball the quality

plan / submit / retry take --skip-rare to leave out the 超難 level (9958 very
rare kanji — most of the job, and the part a learner is least likely to meet).
"""

import argparse
import io
import json
import os
import random
import re
import sys
import time
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))

# Japanese and Devanagari both have to survive printing. The Windows console
# defaults to a code page that can hold neither, so say what we are writing.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")

WORDS_JS = os.path.join(HERE, "words.js")
DATA_JS = os.path.join(HERE, "data.js")
OUT_JS = os.path.join(HERE, "tr-ne.js")

# Working files. Both are regenerable, so they are kept out of Git.
STATE_PATH = os.path.join(HERE, "translate-state.json")
RESULTS_PATH = os.path.join(HERE, "translate-results.json")

MODEL = "claude-haiku-5-5"

# How many items go in one request. Bigger groups mean fewer requests and less
# repeated system prompt, but a longer answer that has more room to go wrong.
GROUP_SIZE = 50
RETRY_GROUP_SIZE = 20

# Room for the answer. A group of 50 glosses is well under this; the headroom
# is what stops a long answer from being cut off halfway.
MAX_TOKENS = 8000

# claude-haiku-5-5, $ per million tokens, for prompts under 100K tokens.
PRICE_IN = 0.10
PRICE_OUT = 0.50
# The Message Batches API bills at half price.
BATCH_DISCOUNT = 0.5

# Used only for the estimate (output tokens cannot be counted in advance).
# `check` replaces this with a measured number.
OUT_TOKENS_PER_ITEM = 30

# Roughly what the JSON schema below adds to each request's input.
SCHEMA_TOKENS = 90

RARE_LEVEL = "超難"

SYSTEM = """You translate Japanese vocabulary into Nepali for a flashcard app.

For each item you are given a Japanese word or kanji, its reading(s) in kana,
and its English meaning(s). Reply with a short Nepali gloss, the kind of thing
a dictionary gives:

- Devanagari script only. No romanization, no English, no Japanese.
- 1 to 6 words. No sentences, no explanations, no parentheses, no notes.
- If the word has several senses, give the most common one. At most two senses,
  separated by a comma.
- For a single kanji, give what it means (a noun or a verb), not a description
  of the character itself.
- Translate the meaning, not the English wording: drop articles and "to" from
  English infinitives.

Return one entry for every id you are given, with the id copied exactly.
Never invent an id and never leave one out."""

# Structured outputs: the answer is guaranteed to be JSON in this shape, so
# there is no prose to strip and no "```json" fence to deal with.
SCHEMA = {
    "type": "json_schema",
    "schema": {
        "type": "object",
        "properties": {
            "translations": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "string"},
                        "ne": {"type": "string"},
                    },
                    "required": ["id", "ne"],
                    "additionalProperties": False,
                },
            }
        },
        "required": ["translations"],
        "additionalProperties": False,
    },
}

DEVANAGARI = re.compile(r"[ऀ-ॿ]")


# ===== reading the generated data files =====
# Both are one line of JSON with a `const name = ` in front and a `;` behind.
# Never print these: words.js is ~740 KB and data.js ~1.3 MB.

def load_js_table(path, var_name):
    text = io.open(path, encoding="utf-8").read().strip()
    prefix = "const " + var_name + " = "

    if not text.startswith(prefix) or not text.endswith(";"):
        raise SystemExit("unexpected shape in " + os.path.basename(path))

    return json.loads(text[len(prefix):-1])


def take(seq, n):
    return [x for x in seq][:n]


def build_items(skip_rare=False):
    """Every word and every kanji, each one once.

    The same word can appear at two JLPT levels and the same key can carry
    different readings, so entries are merged by key rather than overwritten —
    the site looks a translation up by that key alone.
    """
    word_lists = load_js_table(WORDS_JS, "wordLists")
    kanji_lists = load_js_table(DATA_JS, "kanjiLists")

    words = {}
    for level in word_lists:
        for entry in word_lists[level]:
            item = words.setdefault(entry["kanji"], {"kana": [], "en": []})
            merge(item["kana"], entry["readings"])
            merge(item["en"], entry["meanings"])

    kanji = {}
    for level in kanji_lists:
        if skip_rare and level == RARE_LEVEL:
            continue
        for entry in kanji_lists[level]:
            item = kanji.setdefault(entry["kanji"], {"kana": [], "en": []})
            merge(item["kana"], entry["on"])
            merge(item["kana"], entry["kun"])
            merge(item["en"], entry["meanings"])

    return words, kanji


def merge(into, values):
    for v in values:
        if v not in into:
            into.append(v)


def item_payload(key, item):
    """One line of the request. Kept small: this is sent ~20,000 times."""
    out = {"id": key}
    if item["kana"]:
        out["kana"] = "、".join(take(item["kana"], 3))
    if item["en"]:
        out["en"] = ", ".join(take(item["en"], 3))
    return out


def chunk(keys, size):
    return [keys[i:i + size] for i in range(0, len(keys), size)]


def build_groups(items, kind, size):
    """[(custom_id, [keys], user message), ...] — one per request."""
    groups = []
    for n, keys in enumerate(chunk(sorted(items), size)):
        payload = [item_payload(k, items[k]) for k in keys]
        head = ("These are Japanese words." if kind == "words"
                else "These are single Japanese kanji.")
        text = head + " Give the Nepali gloss for each.\n" + json.dumps(
            payload, ensure_ascii=False)
        groups.append(("%s-%04d" % (kind, n), keys, text))
    return groups


def request_params(text):
    """The body of one request. Shared by the batch and by `check`."""
    return {
        "model": MODEL,
        "max_tokens": MAX_TOKENS,
        "system": SYSTEM,
        # A gloss needs no reasoning, and thinking tokens are billed as output.
        "thinking": {"type": "disabled"},
        "output_config": {"effort": "low", "format": SCHEMA},
        "messages": [{"role": "user", "content": text}],
    }


# ===== the client =====

def get_client():
    if not os.environ.get("ANTHROPIC_API_KEY"):
        raise SystemExit(
            "ANTHROPIC_API_KEY is not set.\n"
            "  Windows (PowerShell):  $env:ANTHROPIC_API_KEY = 'sk-ant-...'\n"
            "  macOS / Linux:         export ANTHROPIC_API_KEY=sk-ant-...")

    try:
        import anthropic
    except ImportError:
        raise SystemExit("The SDK is missing. Install it with: pip install anthropic")

    # The SDK reads ANTHROPIC_API_KEY itself, so the key never passes
    # through this script's own variables.
    return anthropic.Anthropic()


# ===== state =====

def read_json(path, default):
    if not os.path.exists(path):
        return default
    return json.loads(io.open(path, encoding="utf-8").read())


def write_json(path, value):
    io.open(path, "w", encoding="utf-8", newline="").write(
        json.dumps(value, ensure_ascii=False, indent=1))


def load_results():
    return read_json(RESULTS_PATH, {"words": {}, "kanji": {}})


def load_state():
    return read_json(STATE_PATH, {"batches": []})


# ===== plan =====

def count_input_tokens(client, groups, samples=3):
    """Exact input tokens for a few groups, via the free count_tokens call."""
    picked = groups[:1] + random.sample(groups, min(samples, len(groups)))
    total = 0
    for _, _, text in picked:
        counted = client.messages.count_tokens(
            model=MODEL,
            system=SYSTEM,
            messages=[{"role": "user", "content": text}],
        )
        total += counted.input_tokens
    # count_tokens takes no output_config, so the JSON schema that rides along
    # with every real request is not in that number. Add it back.
    return total / float(len(picked)) + SCHEMA_TOKENS


def estimate(groups, items_count, per_request_in, out_per_item):
    tokens_in = per_request_in * len(groups)
    tokens_out = out_per_item * items_count
    cost = (tokens_in / 1e6 * PRICE_IN + tokens_out / 1e6 * PRICE_OUT)
    return tokens_in, tokens_out, cost * BATCH_DISCOUNT


def cmd_plan(args):
    words, kanji = build_items(args.skip_rare)
    groups = (build_groups(words, "words", GROUP_SIZE)
              + build_groups(kanji, "kanji", GROUP_SIZE))
    total = len(words) + len(kanji)

    per_request_in = None
    if os.environ.get("ANTHROPIC_API_KEY"):
        try:
            per_request_in = count_input_tokens(get_client(), groups)
        except Exception as e:                      # noqa: BLE001
            print("(could not count tokens: %s)" % e)

    if per_request_in is None:
        # Rough stand-in so `plan` still works with no key: Japanese text runs
        # at roughly one token per character, plus the system prompt.
        per_request_in = 260 + sum(
            len(t) for _, _, t in groups[:20]) / float(min(20, len(groups)))
        measured = "estimated"
    else:
        measured = "counted"

    tokens_in, tokens_out, cost = estimate(
        groups, total, per_request_in, args.out_per_item)

    print("items      %s  (words %s / kanji %s)%s"
          % (total, len(words), len(kanji),
             "   [超難 left out]" if args.skip_rare else ""))
    print("requests   %s  (groups of %s)" % (len(groups), GROUP_SIZE))
    print("model      %s, Message Batches API (half price)" % MODEL)
    print("input      ~%s tokens  (%s: ~%d per request)"
          % ("{:,}".format(int(tokens_in)), measured, per_request_in))
    print("output     ~%s tokens  (estimated: %s per item)"
          % ("{:,}".format(int(tokens_out)), args.out_per_item))
    print("cost       ~$%.2f" % cost)
    print()
    print("The output figure is the guess here; input is %s." % measured)
    print("`python translate.py check` sends one small live request"
          " (about $0.001) and reports the real output size.")
    return groups, total


# ===== check: one small live request =====

def cmd_check(args):
    words, kanji = build_items(args.skip_rare)
    client = get_client()

    for kind, items in (("words", words), ("kanji", kanji)):
        keys = sorted(items)[:args.n]
        _, _, text = build_groups({k: items[k] for k in keys}, kind, args.n)[0]

        try:
            response = client.messages.create(**request_params(text))
        except Exception as e:                      # noqa: BLE001
            # `check` exists to catch exactly this before a whole batch is
            # submitted. The two settings most likely to be refused are the
            # pair in request_params(): thinking "disabled" (allowed on
            # claude-haiku-5-5 only at effort high or below) and the JSON
            # schema in output_config.
            raise SystemExit(
                "The request was refused:\n  %s\n\n"
                "If it names `thinking` or `effort`, drop the \"thinking\" line"
                " from request_params()\n(the model then thinks a little, which"
                " costs more output tokens but changes nothing else)." % e)

        data = json.loads(
            next(b.text for b in response.content if b.type == "text"))

        print("--- %s (%d items) ---" % (kind, len(keys)))
        for row in data["translations"]:
            source = items.get(row["id"], {"en": []})
            print("  %-10s %-28s %s"
                  % (row["id"], ", ".join(take(source["en"], 2)), row["ne"]))

        used = response.usage
        print("  stop: %s | in %d, out %d (%.1f output tokens per item)"
              % (response.stop_reason, used.input_tokens, used.output_tokens,
                 used.output_tokens / float(len(keys))))
        print()

    print("Feed that last number back in with:")
    print("  python translate.py plan --out-per-item <n>")


# ===== submit =====

def confirm(question, assume_yes):
    if assume_yes:
        return True
    try:
        answer = input(question + " [y/N] ")
    except EOFError:
        # No terminal to ask in (piped, or run from another program).
        print("\nNothing submitted. Re-run with --yes to go ahead.")
        return False

    if answer.strip().lower() in ("y", "yes"):
        return True
    print("Nothing submitted.")
    return False


def submit_groups(client, groups, note, skip_rare):
    """Send one batch and remember it. Returns the batch id."""
    from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
    from anthropic.types.messages.batch_create_params import Request

    requests = [
        Request(
            custom_id=custom_id,
            params=MessageCreateParamsNonStreaming(**request_params(text)),
        )
        for custom_id, _, text in groups
    ]

    batch = client.messages.batches.create(requests=requests)

    state = load_state()
    state["batches"].append({
        "id": batch.id,
        "note": note,
        "skip_rare": skip_rare,
        "requests": len(requests),
        "created": time.strftime("%Y-%m-%d %H:%M:%S"),
        "fetched": False,
        # custom_id -> the keys that went into it, so a result can be checked
        # against what was actually asked for.
        "groups": {custom_id: keys for custom_id, keys, _ in groups},
        "kinds": {custom_id: custom_id.split("-")[0] for custom_id, _, _ in groups},
    })
    write_json(STATE_PATH, state)

    print("batch %s submitted (%d requests)" % (batch.id, len(requests)))
    print("Most batches finish within an hour. Check with:"
          " python translate.py status")
    return batch.id


def cmd_submit(args):
    done = [b for b in load_state()["batches"] if b["note"] == "main"]
    if done and not args.again:
        raise SystemExit(
            "A main batch was already submitted (%s). Use `fetch` to collect it,"
            "\n`retry` for the items that failed, or --again to submit another."
            % done[-1]["id"])

    groups, total = cmd_plan(args)
    print()

    if not confirm("Submit %d requests for %d items?" % (len(groups), total),
                   args.yes):
        return

    submit_groups(get_client(), groups, "main", args.skip_rare)


# ===== status / fetch =====

def cmd_status(args):
    client = get_client()
    state = load_state()

    if not state["batches"]:
        raise SystemExit("No batch has been submitted yet.")

    for record in state["batches"]:
        batch = client.messages.batches.retrieve(record["id"])
        counts = batch.request_counts
        print("%s  %-12s  %s  ok %d / errored %d / processing %d%s"
              % (record["id"], batch.processing_status, record["note"],
                 counts.succeeded, counts.errored, counts.processing,
                 "   [collected]" if record["fetched"] else ""))


def clean_gloss(text):
    """A gloss we are willing to put in the file, or None."""
    out = " ".join(text.split()).strip().strip("।|.;:,")

    if not out or not DEVANAGARI.search(out):
        return None        # empty, or the model answered in English
    if len(out) > 80:
        return None        # an explanation, not a gloss
    return out


def cmd_fetch(args):
    client = get_client()
    state = load_state()
    results = load_results()
    failed = []
    added = 0

    for record in state["batches"]:
        if record["fetched"]:
            continue

        batch = client.messages.batches.retrieve(record["id"])
        if batch.processing_status != "ended":
            print("%s is still %s — try again later."
                  % (record["id"], batch.processing_status))
            continue

        for result in client.messages.batches.results(record["id"]):
            custom_id = result.custom_id
            asked = record["groups"].get(custom_id, [])
            kind = record["kinds"].get(custom_id, "words")
            table = results[kind]

            if result.result.type != "succeeded":
                failed.extend(asked)
                continue

            message = result.result.message
            text = next((b.text for b in message.content if b.type == "text"), "")

            try:
                rows = json.loads(text)["translations"]
            except (ValueError, KeyError):
                # Cut off by max_tokens, or not the shape we asked for.
                failed.extend(asked)
                continue

            wanted = set(asked)
            got = set()
            for row in rows:
                key = row.get("id")
                if key not in wanted:
                    continue          # an id we never asked about
                gloss = clean_gloss(row.get("ne") or "")
                if gloss is None:
                    continue
                table[key] = gloss
                got.add(key)
                added += 1

            failed.extend(sorted(wanted - got))

        record["fetched"] = True
        write_json(STATE_PATH, state)

    write_json(RESULTS_PATH, results)

    print("collected %d new translations" % added)
    print("have now:  %d words / %d kanji"
          % (len(results["words"]), len(results["kanji"])))
    if failed:
        print("failed:    %d items" % len(failed))
        print("           " + " ".join(failed[:30])
              + (" ..." if len(failed) > 30 else ""))
        print("Run `python translate.py retry` to ask for them again.")


# ===== retry =====

def scope(args):
    """Whether 超難 is in this job.

    The answer is settled once, when the main batch is submitted, and then
    reused — so forgetting --skip-rare on a later `retry` cannot quietly turn
    into a batch for 9958 extra kanji.
    """
    for record in load_state()["batches"]:
        if record["note"] == "main":
            return record.get("skip_rare", False)
    return args.skip_rare


def missing_items(skip_rare):
    """Everything that is still not in the results file."""
    words, kanji = build_items(skip_rare)
    results = load_results()

    left = {}
    for kind, items in (("words", words), ("kanji", kanji)):
        have = results[kind]
        left[kind] = {k: v for k, v in items.items() if k not in have}
    return left


def cmd_retry(args):
    if not any(b["note"] == "main" for b in load_state()["batches"]):
        raise SystemExit("Nothing to retry — no batch has been submitted yet.")

    skip_rare = scope(args)
    left = missing_items(skip_rare)
    total = len(left["words"]) + len(left["kanji"])

    if total == 0:
        print("Nothing left — every item has a translation.")
        return

    groups = (build_groups(left["words"], "rewords", RETRY_GROUP_SIZE)
              + build_groups(left["kanji"], "rekanji", RETRY_GROUP_SIZE))

    print("%d items still missing, in %d smaller groups of %d%s"
          % (total, len(groups), RETRY_GROUP_SIZE,
             "   [超難 left out]" if skip_rare else ""))

    if not confirm("Submit the retry batch?", args.yes):
        return

    # The custom_id prefix decides which table a result goes in, and the retry
    # prefixes are not "words" / "kanji", so map them back here.
    batch_id = submit_groups(get_client(), groups, "retry", skip_rare)
    state = load_state()
    for record in state["batches"]:
        if record["id"] == batch_id:
            record["kinds"] = {
                custom_id: ("words" if custom_id.startswith("rewords") else "kanji")
                for custom_id, _, _ in groups
            }
    write_json(STATE_PATH, state)


# ===== write tr-ne.js =====

HEADER = """// 漢字タイピング — ネパール語の対訳 (translate.py が作ったファイル)
//
// Generated by translate.py: the Japanese words and kanji of words.js and
// data.js, with a short Nepali gloss translated from their English meanings
// by Claude (%s) through the Message Batches API.
//
// Do not edit by hand — `python translate.py write` overwrites it.
//
// LICENSE: this file is a translation of the meanings in data.js and words.js,
// so it inherits their terms, NOT the MIT licence of the code:
//   - kanji meanings come from KANJIDIC (EDRDG), CC BY-SA 4.0 (share-alike)
//   - word meanings come from Jonathan Waller's JLPT lists, CC BY
// See README.md「License」.
//
// 単語 %d 語 / 漢字 %d 字 (うち %d 字は、字形が同じ「互換漢字」なので
// NFKC で直した方の訳をそのまま使っている)。
// script.js は tr-ne.js を「ネパール語をえらんだときだけ」読み込む。
"""


def fill_from_normalized(table, missing):
    """Borrow a gloss for the kanji that came back without one.

    data.js holds a few CJK compatibility ideographs: a second code point for
    a character that looks exactly like an ordinary one (U+FA45 海 beside the
    normal U+6D77 海, U+FA10 塚 beside U+585A 塚, and so on — 66 of them).
    Asked about one of those, the model answers with the ordinary character as
    the id, so the reply never matched the key it was asked about and the item
    was counted as a failure. Asking again does not help; it is the same
    character to anything but a byte comparison.

    NFKC is exactly the mapping from the compatibility form to the ordinary
    one, so where the ordinary form has a gloss, the variant can use it. Done
    here rather than in the results file so that `write` stays repeatable and
    the collected answers stay exactly as the model gave them.

    Returns how many were filled in.
    """
    filled = 0
    for key in missing:
        plain = unicodedata.normalize("NFKC", key)
        if plain != key and plain in table:
            table[key] = table[plain]
            filled = filled + 1
    return filled


def js_table(name, table):
    lines = ["const %s = {" % name]
    keys = sorted(table)
    for i, key in enumerate(keys):
        comma = "," if i < len(keys) - 1 else ""
        lines.append("    %s: %s%s" % (json.dumps(key, ensure_ascii=False),
                                       json.dumps(table[key], ensure_ascii=False),
                                       comma))
    lines.append("};")
    return "\n".join(lines)


def cmd_write(args):
    results = load_results()
    words = dict(results["words"])
    # A copy: the borrowing below belongs to the file being written, not to
    # the record of what the model actually answered.
    kanji = dict(results["kanji"])

    if not words and not kanji:
        raise SystemExit("No results yet — run submit, then fetch.")

    left = missing_items(scope(args))
    borrowed = fill_from_normalized(kanji, sorted(left["kanji"]))

    body = (HEADER % (MODEL, len(words), len(kanji), borrowed)
            + "\n" + js_table("translationsNeWords", words)
            + "\n\n" + js_table("translationsNeKanji", kanji) + "\n")

    io.open(OUT_JS, "w", encoding="utf-8", newline="").write(body)

    print("wrote %s — %d words / %d kanji, %.0f KB"
          % (os.path.basename(OUT_JS), len(words), len(kanji),
             len(body.encode("utf-8")) / 1024.0))
    if borrowed:
        print("%d kanji took the gloss of their NFKC-normalized form"
              " (compatibility variants)" % borrowed)

    short = (len([k for k in left["words"] if k not in words])
             + len([k for k in left["kanji"] if k not in kanji]))
    if short:
        print("%d items still have no translation and are simply absent from"
              " the file; the site shows 「翻訳なし」 for those." % short)


# ===== sample =====

def cmd_sample(args):
    words, kanji = build_items(False)
    results = load_results()
    random.seed(args.seed)

    for kind, items in (("単語", words), ("漢字", kanji)):
        table = results["words" if kind == "単語" else "kanji"]
        keys = sorted(set(table) & set(items))
        if not keys:
            print("%s: nothing collected yet" % kind)
            continue

        print("--- %s ---" % kind)
        for key in random.sample(keys, min(args.n, len(keys))):
            item = items[key]
            print("  %-8s %-14s %-34s %s"
                  % (key,
                     "、".join(take(item["kana"], 2)),
                     ", ".join(take(item["en"], 2))[:33],
                     table[key]))
        print()


# ===== command line =====

def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    subs = parser.add_subparsers(dest="command")

    def add(name, func, **kwargs):
        p = subs.add_parser(name, **kwargs)
        p.set_defaults(func=func)
        return p

    def with_skip_rare(p):
        p.add_argument("--skip-rare", action="store_true",
                       help="leave out the 超難 level (9958 very rare kanji)")
        return p

    p = with_skip_rare(add("plan", cmd_plan, help="count items and estimate cost"))
    p.add_argument("--out-per-item", type=int, default=OUT_TOKENS_PER_ITEM,
                   help="output tokens per item, for the estimate")

    p = with_skip_rare(add("check", cmd_check, help="one small live request"))
    p.add_argument("-n", type=int, default=8, help="items per kind")

    p = with_skip_rare(add("submit", cmd_submit, help="submit the batch"))
    p.add_argument("--yes", action="store_true", help="skip the question")
    p.add_argument("--again", action="store_true",
                   help="submit a second main batch (normally refused)")
    p.add_argument("--out-per-item", type=int, default=OUT_TOKENS_PER_ITEM)

    add("status", cmd_status, help="how far along the batch is")
    add("fetch", cmd_fetch, help="collect finished results")

    p = with_skip_rare(add("retry", cmd_retry, help="re-ask for failed items"))
    p.add_argument("--yes", action="store_true", help="skip the question")

    with_skip_rare(add("write", cmd_write, help="write tr-ne.js"))

    p = add("sample", cmd_sample, help="show some results to check quality")
    p.add_argument("-n", type=int, default=10, help="per kind")
    p.add_argument("--seed", type=int, default=None)

    args = parser.parse_args()
    if not getattr(args, "command", None):
        parser.print_help()
        return
    args.func(args)


if __name__ == "__main__":
    main()
