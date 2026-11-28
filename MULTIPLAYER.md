# 対戦 (Multiplayer) — spec

The plan for playing 漢字タイピング against other people. This file is the spec;
it describes the whole feature, including the parts that are not built.

**All of it is built**: the room / lobby / presence side (step 1), **レース**
(step 2), **タイムアタック** (step 3) and **早押し** (step 4).
See CLAUDE.md for what the code actually does.

## Tech
- Supabase **Realtime only**: Broadcast (messages) + Presence (who is online).
  No database tables, no login, no accounts.
- The Supabase URL and the **anon** key live in `config.js`. The anon key is
  meant to be public, so it is fine in a file the site serves.
  **Never put the `service_role` key in the site** — it bypasses every rule.
- One Realtime channel per room, named `room-XXXX` where `XXXX` is the room code.
- Because there is no database, the room exists only while someone is in it:
  all state (settings, players, scores, questions) is passed around as
  Broadcast messages and Presence state.

## Screens and flow
- The ☰ menu gets a 対戦 item.
- 対戦 screen: two choices.
  - **ホスト** — create a room, then the host settings below.
  - **参加** — join a room: 4-letter room code + nickname (max 12 characters).
- Both end up in the same lobby screen.

## Host settings
Chosen by the host before the room opens:
- **ゲームの種類**: レース / 早押し / タイムアタック
- **モード**: 単語 / 漢字 (same as solo)
- **レベル**: same level buttons as solo
- Then the options for the chosen type:

| 種類 | 設定 |
| --- | --- |
| レース | 問題数 10 / 20 / 40 / 80 + 制限時間 90秒 / 2分 |
| 早押し | 問題数 10 / 20 / 40 + 1問あたりの時間 10秒 / 15秒 |
| タイムアタック | 時間 60秒 / 90秒 / 2分 / 3分 |

## Room
- **2–8 players.** A 9th person trying to join sees 「満員です」.
- **Room code**: 4 random letters/numbers, with `0 O 1 I` left out so a code is
  never ambiguous when read out or typed.
- **Lobby** shows: the room code, the settings, and the player list.
  The host has a crown; offline players are greyed out.
- The host presses スタート. It needs **at least 2 online players**.
- Then a **3-2-1 countdown**, and the game starts for everyone at once.
- **Same questions, same order for everyone**: the host shuffles the list once
  and broadcasts it. Nobody shuffles locally.

## Players coming and going
- **Host leaves**: the game keeps going. The online player who joined earliest
  automatically becomes the new host.
- **Disconnect**: the player is marked オフライン, their score is frozen where it
  was, and they are shown greyed out. They are not removed.
- **Late joiners**: anyone can join the room at any time, but during a game they
  wait in the lobby and watch the live progress. They play from the next game.
- **Leaving is announced.** Closing the window, reloading, pressing 退出 or
  quitting with ✕ all send a 「抜けます」 message and drop the player's
  presence. Without it, Supabase takes about 30 seconds to notice a closed
  window, and everyone else waits for a player who is already gone.
- **A dropped connection cannot announce anything.** So during 早押し — the
  only mode that needs somebody to run the rounds — every player also sends a
  heartbeat every 2 seconds. A player whose heartbeat has been missing for
  6 seconds is treated as gone when choosing the referee.

## All game types
- 前へ (the solo review-navigation button) is **disabled** in 対戦.
- Answers are accepted exactly as in solo play: IME or romaji input,
  katakana→hiragana normalizing, and **any** valid reading counts.
- While a game runs, everyone sees **live progress for all players** (progress
  bars or a score list).
- At the end, everyone gets a **ranking screen** with a ✓/✕ review of their own
  answers, plus:
  - **もう一度** — for the host, back to the lobby with the same players.
  - **退出** — leave the room.

## レース
- Everyone works through the same list at their own pace.
- Skipping (わからない) is allowed: 0 points, and the answer is revealed.
- The game ends when **everyone has finished** or the **time limit** runs out.
- A player who finishes early waits and watches the others' progress bars.
- **Ranking**: most correct answers; ties broken by earliest finish time.

## 早押し
- **One shared question at a time**, with a countdown (10 or 15 seconds).
- Players can keep typing until somebody gets it right — a wrong answer does not
  lock you out.
- The **first correct answer gets 1 point**. The host decides who was first,
  by the order the answers arrive at the host.
- Everyone then sees 「<名前> が正解！」 plus the readings and the meaning for
  **2 seconds**, then the next question.
- If the countdown runs out: reveal the answer, nobody scores, next question.
- **No skipping.**
- The host drives the rounds: it broadcasts 「round N, start now」, and the
  countdown runs from the moment that message arrives — no clock is ever sent.
- Each player checks their own answer and tells the host 「I was right」. The
  host counts the points and broadcasts them, so every screen agrees.
- **Host leaves mid-round**: the next host takes over as referee. A round whose
  result was never broadcast is **restarted** with a fresh countdown.
- **Referee = the player with the earliest join order whose heartbeat is still
  arriving.** Everyone works that out for themselves from the same heartbeats,
  so there is never more than one referee: a player who stops hearing their own
  heartbeat come back knows the broken connection is their own and stands down,
  and when they reconnect the earliest join order wins again, so the stand-in
  hands the rounds back.
- **Ranking**: most points; **ties share the same rank** (1位・2位・2位・4位).

## タイムアタック
- Endless questions at your own pace until the time runs out. The host sends a
  shuffled list of **300** questions, which is more than anyone will reach
  (or the whole list, when the level has fewer).
- Skipping is allowed: 0 points, and the answer is revealed.
- The **time limit is the only end**. Someone who does reach the end of the list
  sees 「問題がなくなりました」 and waits for the clock like everyone else.
- Live progress is each player's **correct count**; there is no 「完了」, because
  the list does not end.
- **Ranking**: most correct answers; ties broken by **fewest skips**.

## Not doing (for now)
- **Cheating protection.** Scores are reported by each player's own browser and
  are trusted. This is a game for friends, not a leaderboard.
