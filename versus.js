// ===========================================================
//  対戦 (multiplayer) — ステップ1: 部屋とロビーだけ
//
//  使うのは Supabase の Realtime だけ。データベースもログインも無い。
//  - Presence (いま誰がいるか)  … プレイヤー一覧と、部屋の設定を配るのに使う
//  - Broadcast (合図を送る)     … ホストの「スタート」を全員に伝えるのに使う
//
//  部屋 = チャンネル "room-XXXX"。誰もいなくなれば部屋も消える。
//
//  ステップ2 で レース、ステップ3 で タイムアタック、ステップ4 で 早押し を
//  足した (このファイルの下半分。3つは同じコードをほとんどそのまま使っている)。
// ===========================================================

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;

// ルームコードに使う文字。0 O 1 I は読み上げると間違えるので外す。
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// 部屋につないでから「今いる人」を数えるまで待つ時間 (ミリ秒)。
// subscribe した直後に Supabase が全員ぶんの presence を送ってくるので、
// それが届くのを待ってから 満員です などを判断する。
const SYNC_WAIT = 1200;

// 早押しの「心ぱく」(heartbeat)。進行役がまだ生きているかを確かめるのに使う。
// 出場者は全員 HEARTBEAT_MS ごとに合図を流し、HEARTBEAT_DEAD のあいだ
// 届かなかった人は、presence にまだ残っていても「もういない」とみなす。
const HEARTBEAT_MS = 2000;
const HEARTBEAT_DEAD = 6000;
const HEARTBEAT_CHECK = 1000;   // 進行役を見なおす間ごう

// ===== 画面と部品 =====
const versusScreen = document.getElementById("versus");
const hostSetup = document.getElementById("host-setup");
const joinScreen = document.getElementById("join");
const lobbyScreen = document.getElementById("lobby");
const versusResult = document.getElementById("versus-result");

const hostNameInput = document.getElementById("host-name");
const typeBox = document.getElementById("vs-type");
const modeBox = document.getElementById("vs-mode");
const levelBox = document.getElementById("vs-level");
const countGroup = document.getElementById("vs-count-group");
const countBox = document.getElementById("vs-count");
const secondsGroup = document.getElementById("vs-seconds-group");
const secondsTitle = document.getElementById("vs-seconds-title");
const secondsBox = document.getElementById("vs-seconds");
const hostError = document.getElementById("host-error");
const createRoomBtn = document.getElementById("create-room-btn");

const joinCodeInput = document.getElementById("join-code");
const joinNameInput = document.getElementById("join-name");
const joinError = document.getElementById("join-error");
const joinRoomBtn = document.getElementById("join-room-btn");

const roomCodeEl = document.getElementById("room-code");
const lobbySettings = document.getElementById("lobby-settings");
const playerCountEl = document.getElementById("player-count");
const playerList = document.getElementById("player-list");
const lobbyNote = document.getElementById("lobby-note");
const lobbyStartBtn = document.getElementById("lobby-start-btn");

const countdownEl = document.getElementById("countdown");
const countdownNumber = document.getElementById("countdown-number");

// 結果 (順位) の画面
const raceReasonEl = document.getElementById("race-reason");
const rankList = document.getElementById("rank-list");
const raceReviewTitle = document.getElementById("race-review-title");
const raceReview = document.getElementById("race-review");
const resultNote = document.getElementById("result-note");
const againBtn = document.getElementById("again-btn");

// ゲーム中ずっと出している進みぐあいの箱 (HUD)
const versusHud = document.getElementById("versus-hud");
const versusTimer = document.getElementById("versus-timer");
const versusBars = document.getElementById("versus-bars");
const versusNote = document.getElementById("versus-note");

// ゲームの種類ごとの設定。表 (MULTIPLAYER.md) をそのまま写したもの。
// counts が null なら「問題数」の選択そのものが無い。
const typeOptions = {
    "レース": {
        counts: [10, 20, 40, 80],
        secondsTitle: "制限時間",
        seconds: [90, 120]
    },
    "早押し": {
        counts: [10, 20, 40],
        secondsTitle: "1問あたりの時間",
        seconds: [10, 15]
    },
    "タイムアタック": {
        counts: null,
        secondsTitle: "時間",
        seconds: [60, 90, 120, 180]
    }
};

// ===== ホストの設定で選んだもの =====
let pickedType = null;
let pickedMode = null;
let pickedLevel = null;
let pickedCount = null;
let pickedSeconds = null;

// ===== 部屋の状態 =====
let vsClient = null;      // Supabase の client (最初に使うときだけ作る)
let channel = null;       // いまつながっている部屋
let roomCode = null;
let myId = null;          // 自分の id (presence のキー)
let myName = "";
let myOrder = 0;          // 部屋に入った順番 (0 がホスト)
let roomSettings = null;  // ホストが決めた設定
let players = [];         // { id, name, order, online } の一覧。抜けた人も残す。
let hostId = null;
let trackedAsHost = false;   // 自分の presence に設定を入れたか
let connecting = false;      // つないでいる途中は二重に押させない
let hostTries = 0;           // コードがぶつかったときの作り直し回数
let syncTimer = null;
let probing = false;         // まだ「様子を見ている」途中か (下の connectRoom 参照)
let probeIsHost = false;     // その様子見が ホスト のものか 参加 のものか
let goneIds = [];            // 「抜けます」と言ってきた人の id (下の announceLeaving)
let leftAnnounced = false;   // 自分の「抜けます」をもう流したか
let countdownTimer = null;
let countdownDone = null;    // 3・2・1 が終わったときに動かす関数

// ===== Supabase につなぐ =====

// client は使うときに1回だけ作る。config.js がまだ空なら null を返す。
function getClient() {
    if (vsClient) {
        return vsClient;
    }
    if (typeof supabase === "undefined" || typeof supabaseConfig === "undefined") {
        return null;
    }
    if (!supabaseConfig.url || supabaseConfig.url.indexOf("PUT-") === 0) {
        return null;
    }

    vsClient = supabase.createClient(supabaseConfig.url, supabaseConfig.anonKey, {
        // ログインを使わないので、セッションを保存する必要もない
        auth: { persistSession: false }
    });
    return vsClient;
}

// ===== 小さな道具 =====

function makeId() {
    return Math.random().toString(36).slice(2, 10);
}

function makeRoomCode() {
    let code = "";
    for (let i = 0; i < 4; i = i + 1) {
        code = code + CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
    }
    return code;
}

// 90 → 「90秒」、120 → 「2分」。
// 2分以上のときだけ「分」にする。MULTIPLAYER.md の表が
// 60秒 / 90秒 / 2分 / 3分 なので、60 は「1分」ではなく「60秒」のまま。
function secondsLabel(sec) {
    if (sec >= 120 && sec % 60 === 0) {
        return (sec / 60) + "分";
    }
    return sec + "秒";
}

// ロビーに出す設定の一行
function settingsText(s) {
    if (!s) {
        return "設定を読み込んでいます…";
    }

    const parts = [s.type, s.mode, s.level];
    if (s.count) {
        parts.push(s.count + "問");
    }
    if (s.type === "早押し") {
        parts.push("1問 " + secondsLabel(s.seconds));
    } else if (s.type === "レース") {
        parts.push("制限 " + secondsLabel(s.seconds));
    } else {
        parts.push(secondsLabel(s.seconds));
    }
    return parts.join(" ・ ");
}

// 画面の下に出す一行。まちがいなら赤、ふつうの知らせならうすい色。
function setStatus(el, text, isError) {
    el.textContent = text;
    el.className = isError ? "screen-error" : "screen-note";
}

function isHost() {
    return hostId !== null && hostId === myId;
}

// ===== 順番の決め方 (ここだけ) =====
//
// ふたりが同時に入ると、どちらも「今いる人の最大 + 1」を見るので、
// 同じ番号になることがある。そのときは presence のキー (= id) が小さい方を先にする。
// 全員がこの同じ規則で並べるので、どの画面でも順番もホストも必ず同じになる。
// 下の「満員です」の数え方も同じ規則を使っている (enterRoom の ahead)。
function keyComesFirst(idA, idB) {
    return idA < idB;
}

// 番号が入っていない人が混ざっても並べ方が壊れないように。
// (番号が無い = 後ろ、として扱う)
function safeOrder(value) {
    return typeof value === "number" ? value : Number.MAX_SAFE_INTEGER;
}

function comparePlayers(a, b) {
    if (a.order !== b.order) {
        return a.order - b.order;
    }
    if (a.id === b.id) {
        return 0;
    }
    return keyComesFirst(a.id, b.id) ? -1 : 1;
}

function onlinePlayers() {
    return players.filter(function (p) {
        return p.online;
    });
}

function findPlayer(id) {
    return players.find(function (p) {
        return p.id === id;
    });
}

// ===== ホストの設定画面 =====

// ボタンのかたまりをひとつ受け取って、押されたら選択を付け替える。
// container 自身に listener を付けるので、あとから作ったボタンでも効く
// (問題数と時間のボタンは、ゲームの種類が決まってから作る)。
function setupOptions(container, pick) {
    container.addEventListener("click", function (event) {
        const button = event.target.closest("button");
        if (!button) {
            return;
        }
        selectOne(container.querySelectorAll("button"), button);   // script.js
        pick(button.dataset.value);
    });
}

// values からボタンを作り直す。label は文字の作り方。
function fillOptions(container, values, label) {
    container.textContent = "";
    values.forEach(function (v) {
        const button = document.createElement("button");
        button.dataset.value = v;
        button.textContent = label(v);
        container.append(button);
    });
}

setupOptions(typeBox, function (value) {
    pickedType = value;

    // 種類が変わると問題数と時間の選択肢も変わるので、作り直して選択を消す
    pickedCount = null;
    pickedSeconds = null;

    const opt = typeOptions[value];

    countGroup.hidden = !opt.counts;
    if (opt.counts) {
        fillOptions(countBox, opt.counts, function (v) {
            return v + "問";
        });
    }

    secondsTitle.textContent = opt.secondsTitle;
    secondsGroup.hidden = false;
    fillOptions(secondsBox, opt.seconds, secondsLabel);
});

setupOptions(modeBox, function (value) {
    pickedMode = value;
    updateVersusLevels();
});

setupOptions(levelBox, function (value) {
    pickedLevel = value;
});

setupOptions(countBox, function (value) {
    pickedCount = Number(value);
});

setupOptions(secondsBox, function (value) {
    pickedSeconds = Number(value);
});

// 単語モードには その他 / 超難 のデータが無いので、ソロと同じように隠す。
function updateVersusLevels() {
    const hide = pickedMode === "単語";

    levelBox.querySelectorAll(".kanji-only").forEach(function (b) {
        b.hidden = hide;
        if (hide && b.classList.contains("selected")) {
            b.classList.remove("selected");
            pickedLevel = null;
        }
    });
}

function resetHostSetup() {
    pickedType = null;
    pickedMode = null;
    pickedLevel = null;
    pickedCount = null;
    pickedSeconds = null;

    hostSetup.querySelectorAll("button").forEach(function (b) {
        b.classList.remove("selected");
    });
    levelBox.querySelectorAll(".kanji-only").forEach(function (b) {
        b.hidden = false;
    });

    countBox.textContent = "";
    secondsBox.textContent = "";
    countGroup.hidden = true;
    secondsGroup.hidden = true;

    setStatus(hostError, "", false);
    createRoomBtn.disabled = false;
}

// 足りないものがあればその文を返す。全部そろっていれば null。
function missingSetting() {
    if (!hostNameInput.value.trim()) {
        return "ニックネームを入れてください";
    }
    if (!pickedType) {
        return "ゲームの種類を選んでください";
    }
    if (!pickedMode) {
        return "モードを選んでください";
    }
    if (!pickedLevel) {
        return "レベルを選んでください";
    }
    if (typeOptions[pickedType].counts && !pickedCount) {
        return "問題数を選んでください";
    }
    if (!pickedSeconds) {
        return typeOptions[pickedType].secondsTitle + "を選んでください";
    }
    return null;
}

createRoomBtn.addEventListener("click", function () {
    if (connecting) {
        return;
    }

    const missing = missingSetting();
    if (missing) {
        setStatus(hostError, missing, true);
        return;
    }
    if (!getClient()) {
        setStatus(hostError, "Supabase の設定 (config.js) がまだです", true);
        return;
    }

    myName = hostNameInput.value.trim();
    roomSettings = {
        type: pickedType,
        mode: pickedMode,
        level: pickedLevel,
        count: pickedCount,       // タイムアタックでは null
        seconds: pickedSeconds
    };

    hostTries = 0;
    setStatus(hostError, "部屋を作っています…", false);
    createRoomBtn.disabled = true;
    connectRoom(makeRoomCode(), true);
});

// ===== 参加画面 =====

// 入れた文字をすぐ大文字にして、コードに使わない文字は消す。
joinCodeInput.addEventListener("input", function () {
    const cleaned = joinCodeInput.value
        .toUpperCase()
        .split("")
        .filter(function (ch) {
            return CODE_LETTERS.indexOf(ch) >= 0;
        })
        .join("");

    joinCodeInput.value = cleaned.slice(0, 4);
});

function tryJoin() {
    if (connecting) {
        return;
    }

    const code = joinCodeInput.value.trim();
    if (code.length !== 4) {
        setStatus(joinError, "ルームコードは4文字です", true);
        return;
    }
    if (!joinNameInput.value.trim()) {
        setStatus(joinError, "ニックネームを入れてください", true);
        return;
    }
    if (!getClient()) {
        setStatus(joinError, "Supabase の設定 (config.js) がまだです", true);
        return;
    }

    myName = joinNameInput.value.trim();
    setStatus(joinError, "つないでいます…", false);
    joinRoomBtn.disabled = true;
    connectRoom(code, false);
}

joinRoomBtn.addEventListener("click", tryJoin);

// Enter でも参加できるように。IME で変換中の Enter は変換の確定なので見送る。
[joinCodeInput, joinNameInput].forEach(function (input) {
    input.addEventListener("keydown", function (event) {
        if (event.key === "Enter" && !event.isComposing) {
            event.preventDefault();
            tryJoin();
        }
    });
});

// ===== 部屋につなぐ =====

function connectRoom(code, asHost) {
    const client = getClient();

    connecting = true;
    roomCode = code;
    myId = makeId();
    players = [];
    hostId = null;
    roomSettings = asHost ? roomSettings : null;
    trackedAsHost = false;
    goneIds = [];
    leftAnnounced = false;

    channel = client.channel("room-" + code, {
        config: {
            presence: { key: myId },
            // self: true にすると、送った本人にも broadcast が届く。
            // ホストも他の人と同じ道でカウントダウンを始められる。
            broadcast: { self: true }
        }
    });

    channel.on("presence", { event: "sync" }, onPresenceSync);

    // ホストの「スタート」。問題と制限時間が一緒に入っている。
    channel.on("broadcast", { event: "start" }, function (message) {
        beginGame(message.payload);
    });

    // 誰かが1問答えるたびに来る「今ここまで進んだ」の知らせ。
    channel.on("broadcast", { event: "progress" }, function (message) {
        takeProgress(message.payload);
    });

    // ===== ここから下の3つは早押しだけで使う =====

    // ホスト (審判) の「第n問、いま始め」。
    channel.on("broadcast", { event: "round" }, function (message) {
        beginRound(message.payload);
    });

    // 出場者の「合ってました」。ホストに届いた順がそのまま早押しの順になる。
    channel.on("broadcast", { event: "claim" }, function (message) {
        takeClaim(message.payload);
    });

    // ホスト (審判) の「この回は○○の勝ち」。点数も一緒に入っている。
    channel.on("broadcast", { event: "result" }, function (message) {
        takeRoundResult(message.payload);
    });

    // 誰かの「今から抜けます」。窓を閉じた・退出をおした人から来る。
    // presence が気づくのを待たずに、すぐオフラインにする。
    channel.on("broadcast", { event: "leaving" }, function (message) {
        takeLeaving(message.payload);
    });

    // 早押しの「まだいます」。進行役えらびに使う (下の 心ぱく の節)。
    channel.on("broadcast", { event: "beat" }, function (message) {
        if (message.payload) {
            noteBeat(message.payload.id);
        }
    });

    // ホストの「もう一度」。全員でロビーに戻る。
    channel.on("broadcast", { event: "again" }, function () {
        backToLobby();
    });

    probing = true;
    probeIsHost = asHost;

    channel.subscribe(function (status) {
        if (status === "SUBSCRIBED") {
            if (probing) {
                // Supabase は track した人にしか部屋の中身を送ってこない。
                // 「だまって見てから入るか決める」ができないので、まず joining の
                // 印を付けて track し、中身が見えてから決める。joining が付いた人は
                // onPresenceSync が読みとばすので、他の人の一覧には出てこない。
                // = 9人目や、コードを打ちまちがえた人は、誰の画面にも現れない。
                channel.track({ id: myId, joining: true });

                // ふつうは下の onPresenceSync がすぐ来るので、これは保険。
                syncTimer = setTimeout(finishProbe, SYNC_WAIT);
            } else {
                // 通信が切れて、つなぎ直せたとき。ここでもう一度 SUBSCRIBED が来る。
                // 自分の presence は切れたときに消えているので、出し直す。
                // (ここで joining の印を付け直すと、自分が全員の一覧から消える。)
                trackPresence();
            }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            // 部屋に入る途中なら「つながりませんでした」。
            // 入ったあとの切れは Supabase が自分でつなぎ直すので、待つ。
            // 切れている間は自分の合図が自分に返ってこないので、
            // HUD の一行がそれを知らせる (hudNote)。
            if (connecting) {
                failConnect(asHost, "サーバーにつながりませんでした");
            }
        }
    });
}

// 部屋の中身が見えた。入れるかどうかを決める。2回動かないように probing で守る。
function finishProbe() {
    if (!probing) {
        return;
    }
    probing = false;

    if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
    }
    enterRoom(probeIsHost);
}

// presence の中身を全部取り出す。presenceState() は { キー: [中身, ...] } の形。
// ひとつのキーに中身が 2つ並ぶことがある (様子見の印と、本当に入ったあとの中身)。
// そのときは「本当に入ったほう」を選ぶ。[0] を決め打ちで取ると、様子見の印が
// 先に残っていた場合にその人がずっと一覧に出てこなくなる。
function presenceMetas() {
    if (!channel) {
        return [];
    }

    const state = channel.presenceState();
    const list = [];

    Object.keys(state).forEach(function (key) {
        // 「抜けます」と言ってきた人は、presence から消えるのを待たずに外す。
        if (goneIds.indexOf(key) >= 0) {
            return;
        }

        const metas = state[key].filter(function (m) {
            return m && m.id;
        });
        if (metas.length === 0) {
            return;
        }

        const real = metas.find(function (m) {
            return !m.joining;
        });
        list.push(real || metas[0]);
    });
    return list;
}

// ちゃんと部屋に入った人だけ。様子見中 (joining) の人は数えない。
function roomMembers() {
    return presenceMetas().filter(function (m) {
        return !m.joining;
    });
}

// 自分の presence を出す (= 部屋に入る)。
// ホストのときだけ設定も一緒に出す。これで後から来た人にも設定が伝わる。
function trackPresence() {
    const payload = { id: myId, name: myName, order: myOrder };

    if (isHost()) {
        payload.settings = roomSettings;
        // ゲーム中かどうかもホストが知らせる。これが無いと、ゲームが
        // 始まったあとに入ってきた人は「今やっているのか」が分からない。
        payload.playing = gameRunning();
        trackedAsHost = true;
    }
    channel.track(payload);
}

// 部屋の中身が見えたあと。ここで 満員です などを判断して、本当に部屋に入る。
function enterRoom(asHost) {
    const others = roomMembers().filter(function (m) {
        return m.id !== myId;
    });

    if (asHost) {
        // 同じコードの部屋がすでにあった場合 (ほぼ起きないが) は作り直す
        if (others.length > 0) {
            hostTries = hostTries + 1;
            unsubscribe();

            if (hostTries > 3) {
                failConnect(true, "部屋を作れませんでした。もう一度おしてください");
            } else {
                connectRoom(makeRoomCode(), true);
            }
            return;
        }
        myOrder = 0;
        hostId = myId;    // 自分しかいないので自分がホスト
    } else {
        if (others.length === 0) {
            // データベースが無いので、「部屋がある」= 「誰かが入っている」。
            failConnect(false, "その部屋は見つかりませんでした");
            return;
        }

        // 同時に入ろうとしている人のうち、キーが自分より前の人は「もう入った」
        // ことにして数に入れる (keyComesFirst = 上の並べ方と同じ規則)。
        // こうしないと、2人が同時に入って 9人になってしまう。
        const ahead = presenceMetas().filter(function (m) {
            return m.joining && m.id !== myId && keyComesFirst(m.id, myId);
        }).length;

        if (others.length + ahead >= MAX_PLAYERS) {
            failConnect(false, "満員です");
            return;
        }

        // 入った順番は「今いる人の中で一番大きい番号 + 1」。
        // それぞれの端末の時計はずれているかもしれないので、時刻は使わない。
        let maxOrder = -1;
        others.forEach(function (m) {
            if (typeof m.order === "number" && m.order > maxOrder) {
                maxOrder = m.order;
            }
        });
        myOrder = maxOrder + 1;
    }

    connecting = false;
    trackPresence();
    openLobby();
}

// つなげなかったとき。部屋から出て、元の画面にわけを出す。
function failConnect(asHost, message) {
    const wasHostFlow = asHost;

    leaveRoom();
    connecting = false;

    if (wasHostFlow) {
        showScreen(hostSetup);
        createRoomBtn.disabled = false;
        setStatus(hostError, message, true);
    } else {
        showScreen(joinScreen);
        joinRoomBtn.disabled = false;
        setStatus(joinError, message, true);
    }
}

// ===== 抜けるときの知らせ =====
//
// 窓を閉じられると、Supabase が「もういない」と判断するまで 30秒ほどかかる。
// その間ずっとオンラインに見えるので、早押しは進行役がいないまま止まり、
// レース / タイムアタックは抜けた人を待ちつづけてしまう。
// そこで、閉じる直前に自分から「抜けます」と流し、presence も自分で外す。
// (untrack は presence をすぐ消す。broadcast はそれが届かなかったときの保険。)
function announceLeaving() {
    if (!channel || leftAnnounced) {
        return;
    }
    leftAnnounced = true;

    // 様子見の途中 (joining) の人は誰の一覧にも出ていないので、知らせる物も無い
    if (probing) {
        return;
    }

    channel.send({ type: "broadcast", event: "leaving", payload: { id: myId } });
    channel.untrack();
}

// 閉じる・再読み込み・ほかのページへ。どちらが先に来ても、流すのは1回だけ。
window.addEventListener("pagehide", announceLeaving);
window.addEventListener("beforeunload", announceLeaving);

// 誰かの「抜けます」が届いた。
function takeLeaving(p) {
    if (!p || !p.id || p.id === myId) {
        return;
    }
    if (goneIds.indexOf(p.id) < 0) {
        goneIds.push(p.id);
    }
    delete beats[p.id];

    // あとは presence が変わったときとまったく同じ。一覧の作り直し・ホストの
    // 決め直し・進行役の引きつぎ・終わりの判定が、全部そこに入っている。
    if (!probing) {
        onPresenceSync();
    }
}

function unsubscribe() {
    if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
    }
    if (channel) {
        announceLeaving();   // 退出 / ✕ でもここを通る
        channel.unsubscribe();
        if (vsClient) {
            vsClient.removeChannel(channel);
        }
        channel = null;
    }
}

// 部屋から出て、状態を全部まっさらにする。goHome からも呼ばれる。
function leaveRoom() {
    unsubscribe();
    stopCountdown();
    resetRace();

    probing = false;
    roomCode = null;
    roomSettings = null;
    players = [];
    hostId = null;
    myOrder = 0;
    trackedAsHost = false;
    goneIds = [];
}

// ===== Presence: 誰がいるか =====

// 部屋の中身が変わるたびに呼ばれる。入ってきた人・抜けた人・名前の変更が全部ここに来る。
function onPresenceSync() {
    if (!channel) {
        return;
    }

    // まだ様子見の途中なら、これが「部屋の中身が見えた」合図。
    // 入れるかどうかを決めるのが先で、一覧を作るのはそのあと。
    if (probing) {
        finishProbe();
        return;
    }

    const online = roomMembers();

    // いま居る人を一覧に足す / 更新する
    online.forEach(function (m) {
        const found = findPlayer(m.id);
        if (found) {
            found.name = m.name;
            found.order = safeOrder(m.order);
            found.online = true;
        } else {
            players.push({
                id: m.id,
                name: m.name,
                order: safeOrder(m.order),
                online: true
            });
        }
    });

    // presence に居ない人は「オフライン」。消さずに残して、灰色で出す。
    players.forEach(function (p) {
        p.online = online.some(function (m) {
            return m.id === p.id;
        });
    });

    // 入った順にならべる
    players.sort(comparePlayers);

    // ホスト = オンラインの中で一番早く入った人。
    // 全員がこの同じ計算をするので、相談しなくてもホストが決まる。
    // ホストが抜けたら、次の人が自動でホストになる (host migration)。
    const here = onlinePlayers();
    hostId = here.length > 0 ? here[0].id : null;

    // 設定はホストの presence に入っているので、そこから読む
    const hostMeta = online.find(function (m) {
        return m.id === hostId;
    });
    if (hostMeta) {
        if (hostMeta.settings) {
            roomSettings = hostMeta.settings;
        }
        roomPlaying = hostMeta.playing === true;
    }

    // 自分が新しくホストになったら、設定を自分の presence に入れ直す。
    // そうしないと、次に来た人が設定を読めない。
    if (isHost() && !trackedAsHost) {
        trackPresence();
    }

    // 早押しの進行役 (審判) が入れ代わったか。
    // 決めるのは checkReferee ひとつだけで、そこは「なった / やめた」
    // その瞬間しか動かない (sync のたびに動かすと同じ問題を何度も配ってしまう)。
    checkReferee();

    updateLobby();
    updateHud();
    updateResultButtons();

    // ゲームの途中で入ってきた人のために、自分の進みぐあいを流し直す。
    catchUpNewcomer(here.length);

    // 誰かが抜けたせいで「残っている全員が終わった」ことになる場合がある。
    checkGameOver();
}

// ===== ロビー =====

function openLobby() {
    roomCodeEl.textContent = roomCode;
    updateLobby();
    showScreen(lobbyScreen);
}

function updateLobby() {
    if (!roomCode) {
        return;
    }

    lobbySettings.textContent = settingsText(roomSettings);

    playerList.textContent = "";
    players.forEach(function (p) {
        const row = document.createElement("div");
        row.className = p.online ? "player-row" : "player-row offline";

        // ホストには王かんを付ける。列をそろえたいので、ホストでなくても箱は置く。
        const crown = document.createElement("span");
        crown.className = "player-crown";
        crown.textContent = p.id === hostId ? "👑" : "";

        const name = document.createElement("span");
        name.className = "player-name";
        name.textContent = p.id === myId ? p.name + " (あなた)" : p.name;

        row.append(crown, name);

        // 抜けた人には オフライン の札を付ける
        if (!p.online) {
            const tag = document.createElement("span");
            tag.className = "player-tag";
            tag.textContent = "オフライン";
            row.append(tag);
        }

        playerList.append(row);
    });

    const here = onlinePlayers().length;
    playerCountEl.textContent = here + " / " + MAX_PLAYERS;

    // スタートはホストだけ。2人以上オンラインでないと押せない。
    lobbyStartBtn.hidden = !isHost();
    lobbyStartBtn.disabled = here < MIN_PLAYERS || watchingGame();

    if (watchingGame()) {
        // ゲーム中に入ってきた人はここで待つ。進みぐあいは下の HUD で見える。
        lobbyNote.textContent = "今ゲーム中です。次のゲームから参加できます";
    } else if (!isHost()) {
        lobbyNote.textContent = "ホストが始めるのを待っています";
    } else if (here < MIN_PLAYERS) {
        lobbyNote.textContent = "ルームコードを友だちに伝えてください (2人以上で始められます)";
    } else {
        lobbyNote.textContent = "そろったら スタート をおしてください";
    }
}

lobbyStartBtn.addEventListener("click", function () {
    if (!isHost() || onlinePlayers().length < MIN_PLAYERS || watchingGame()) {
        return;
    }
    const questions = pickQuestions();
    if (questions.length === 0) {
        lobbyNote.textContent = "このレベルの問題データがありません";
        return;
    }

    // 問題はホストが1回だけ混ぜて、そのまま全員に配る。
    // 各自でシャッフルすると人によって順番が変わってしまう。
    // 出場者もここで決める (この合図より後に入ってきた人は次のゲームから)。
    // 送った本人にも届く設定 (broadcast.self) なので、ホストもこれで始まる。
    channel.send({
        type: "broadcast",
        event: "start",
        payload: {
            // 種類も一緒に配る。順位の付け方とバーの出し方がこれで変わる。
            type: roomSettings.type,
            mode: roomSettings.mode,
            seconds: roomSettings.seconds,
            questions: questions,
            players: onlinePlayers().map(function (p) {
                return { id: p.id, name: p.name };
            })
        }
    });
});

// ===== 3・2・1 のカウントダウン =====

function showCountdownNumber(n) {
    countdownNumber.textContent = n;

    // クラスを外して付け直すと、アニメーションがもう一度最初から流れる。
    // 間の offsetWidth はブラウザに「今すぐ計算して」と言うためのおまじない。
    countdownNumber.classList.remove("pop");
    void countdownNumber.offsetWidth;
    countdownNumber.classList.add("pop");
}

function startCountdown(onDone) {
    stopCountdown();
    countdownDone = onDone;

    let n = 3;
    showCountdownNumber(n);
    countdownEl.hidden = false;

    countdownTimer = setInterval(function () {
        n = n - 1;

        if (n === 0) {
            // stopCountdown が countdownDone を消すので、先に取っておく
            const done = countdownDone;
            stopCountdown();
            if (done) {
                done();
            }
            return;
        }
        showCountdownNumber(n);
    }, 1000);
}

function stopCountdown() {
    countdownDone = null;
    if (countdownTimer) {
        clearInterval(countdownTimer);
        countdownTimer = null;
    }
    countdownEl.hidden = true;
}

// ===========================================================
//  レース (ステップ2) と タイムアタック (ステップ3)
//
//  全員が「同じ問題・同じ順番」を、自分のペースで解く。
//  (早押しだけは流れがちがう。このファイルのいちばん下を見ること。)
//
//  ちがうのは4つだけ。あとは全部同じコードが動く:
//    ・問題数     レースは 10〜80問、タイムアタックは 300問 (足りなければ全部)
//    ・終わり方   レースは「全員おわり」か時間切れ、タイムアタックは時間切れだけ
//                 (問題を出し切った人は「問題がなくなりました」と出して待つ)
//    ・バー       レースは「どこまで進んだか」、タイムアタックは先頭との正解数くらべ
//    ・同点のとき レースは かかった時間、タイムアタックは スキップの数
//
//  通信は broadcast の3つだけ:
//    start    … ホストが「種類・問題・制限時間・出場者」を配る (スタート時に1回)
//    progress … 各自が1問答えるたびに「正解数・どこまで進んだか」を送る
//    again    … ホストの「もう一度」。全員ロビーに戻る
//
//  点数は各自のブラウザが言ってきたものをそのまま信じる (MULTIPLAYER.md の
//  「やらないこと」のとおり、いかさま対策はしない)。
// ===========================================================

const RACE_TICK = 200;        // 残り時間を書きかえる間ごう (ミリ秒)
const COUNTDOWN_MS = 3000;    // 3・2・1 にかかる時間

// タイムアタックで配る問題の数。時間内に解き切れない数にしておく。
// データがこれより少ないレベル (漢字の N5 は 79字) ならある分だけ。
const TIME_ATTACK_COUNT = 300;

let gameOn = false;        // ゲームが動いていると自分が思っているか (出場でも観戦でも)
let iPlay = false;         // 自分が出場しているか (false = 見ているだけ)
let raceOver = false;      // ゲームが終わったか
let raceType = null;       // "レース" か "タイムアタック" (start の合図で届く)
let raceMode = null;       // "単語" か "漢字"
let raceTotal = 0;         // 問題数
let raceSeconds = 0;       // 制限時間。0 = 知らない (ゲーム中に入ってきた人)
let raceStart = 0;         // 自分のレースが始まった時刻 (performance.now())
let raceClock = null;      // 残り時間を数えるタイマー
let raceFinished = false;  // 自分が解き終わった / 時間切れになった
let myElapsed = null;      // 自分が終わるまでにかかった時間 (同点のときの順位決め)
let raceParticipants = []; // このゲームに出ている人 [{ id, name }] (ホストが配る)
let raceProgress = {};     // id → { name, correct, skipped, done, total, finished, elapsed }
let roomPlaying = false;   // ホストの presence から読む「今ゲーム中」
let lastOnlineCount = 0;   // 前回の sync のときに何人いたか (下の catchUp 用)

// ===== 時間の数え方 =====
//
// 時刻 (Date.now) は端末ごとにずれているので、やりとりには使わない。
// 使うのは performance.now()、つまり「スタートの合図からの経過ミリ秒」。
// これならどの端末でも同じように数えられる。
// 合図 (broadcast) は全員にほぼ同時 (通信のおくれぶんだけ) に届くので、
// 3・2・1 も、制限時間が切れるタイミングも、全員そろう。
// 同点のときの「早く終わった人」も、この経過ミリ秒でくらべる。

function elapsedNow() {
    return Math.round(performance.now() - raceStart);
}

// ===== 今どんな状態か =====

// 今やっているゲームの種類。
// 出場者と、スタートの時に部屋にいた人は start の合図 (raceType) で分かる。
// ゲームの途中で入ってきた人は合図を受け取っていないので、
// ホストの presence から来た部屋の設定を見る。
function gameType() {
    if (raceType) {
        return raceType;
    }
    return roomSettings ? roomSettings.type : "レース";
}

function isTimeAttack() {
    return gameType() === "タイムアタック";
}

function isQuiz() {
    return gameType() === "早押し";
}

// ホストが presence に出す「今ゲーム中」。自分が知っていることだけで決める。
function gameRunning() {
    return gameOn && !raceOver;
}

// ロビーで見ているだけか (ゲームに出ていないのに、部屋ではゲームが動いている)。
function watchingGame() {
    if (gameOn) {
        return !iPlay && !raceOver;
    }
    // 自分は start の合図を受け取っていない = ゲームが始まったあとに来た人。
    // ゲーム中かどうかはホストの presence から知る。
    return roomPlaying;
}

function playerOnline(id) {
    const p = findPlayer(id);
    // まだ一覧に入っていない人は「いる」とみなす。
    // いないことにすると、ゲームを早く終わらせてしまう。
    return p ? p.online : true;
}

function playerFinished(id) {
    const pr = raceProgress[id];
    return pr ? pr.finished : false;
}

// ===== ホスト: 問題を用意する =====

function pickQuestions() {
    const lists = roomSettings.mode === "漢字" ? kanjiLists : wordLists;
    const pool = lists[roomSettings.level];

    if (!pool) {
        return [];
    }

    // タイムアタックには問題数の設定が無いので 300問。
    // slice はデータが足りなければある分だけ返すので、それで「全部」になる。
    const count = roomSettings.count || TIME_ATTACK_COUNT;

    // shuffle は script.js。元の一覧はさわらずコピーを混ぜてくれる。
    return shuffle(pool).slice(0, count);
}

// ===== スタートの合図が来た =====

function beginGame(data) {
    if (!data || !data.questions || gameOn) {
        return;
    }

    raceType = data.type || "レース";
    raceMode = data.mode;
    raceSeconds = data.seconds;
    raceTotal = data.questions.length;
    raceParticipants = (data.players || []).slice();
    raceProgress = {};
    raceFinished = false;
    myElapsed = null;
    raceOver = false;
    gameOn = true;

    // 出場者の一覧に自分がいなければ観戦。
    // (スタートが押された後に入ってきた人がここに来る)
    iPlay = raceParticipants.some(function (p) {
        return p.id === myId;
    });

    if (isQuiz()) {
        resetQuizState();
        // 出場者全員を 0点 で並べておく。1問目の前から人数が見える。
        const scores = {};
        raceParticipants.forEach(function (p) {
            scores[p.id] = { name: p.name, points: 0 };
        });
        applyScores(scores);
    }

    if (isHost()) {
        trackPresence();     // playing: true を presence に入れる
    }

    if (iPlay) {
        startCountdown(function () {
            startRace(data.questions);
        });
    } else {
        // 観戦の人にカウントダウンは出さない。
        // ただし時計は出場者とそろえたいので、同じ3秒だけ待ってから始める。
        setTimeout(function () {
            startRace(null);
        }, COUNTDOWN_MS);
    }

    updateLobby();
    updateHud();
}

function startRace(questions) {
    if (!gameOn || raceOver) {
        return;    // 待っている間に部屋から出た / やめた
    }

    raceStart = performance.now();

    // 早押しの時計は「1問ごと」なので、全体の時計は動かさない。
    if (isQuiz()) {
        startQuiz(questions);
    } else {
        raceClock = setInterval(raceTick, RACE_TICK);

        if (iPlay) {
            startVersusGame(questions, raceMode);   // script.js: ゲーム画面に入る
            sendProgress();                         // 0点のバーを出しておく
        }
        raceTick();
    }

    updateLobby();
    updateHud();
}

// ===== 時計 =====

function raceTick() {
    if (!gameOn || raceOver) {
        return;
    }

    const leftMs = raceSeconds * 1000 - (performance.now() - raceStart);
    showTime(leftMs > 0 ? Math.ceil(leftMs / 1000) : 0);

    if (raceSeconds > 0 && leftMs <= 0) {
        endRace("時間切れ");
    }
}

function stopRaceClock() {
    if (raceClock) {
        clearInterval(raceClock);
        raceClock = null;
    }
}

// 90 → 「1:30」、5 → 「0:05」。のこりが少なくなったら赤にする。
// 早押しは1問 10〜15秒しかないので、10秒で赤くすると最初から赤い。
function showTime(sec) {
    const minutes = Math.floor(sec / 60);
    const rest = sec % 60;
    const lowAt = isQuiz() ? 3 : 10;

    versusTimer.textContent = minutes + ":" + (rest < 10 ? "0" + rest : rest);
    versusTimer.className = sec <= lowAt ? "low" : "";
}

// ===== 自分の進みぐあいを送る =====

// script.js が、1問答えるたびに (reportVersus から) 呼ぶ。
function onVersusAnswer() {
    if (!gameOn || !iPlay || raceOver) {
        return;
    }

    // 全問終わった = レースならゴール、タイムアタックなら問題切れ。
    // どちらも入力を止めて、かかった時間を覚える。
    // ここで止めるので、最後の答えを見たまま他の人を待つことになる。
    if (!raceFinished && answeredCount() >= raceTotal) {
        markFinished(elapsedNow());
        lockVersusGame();     // script.js
    }

    sendProgress();
    checkGameOver();
}

// 新しい人が入ってきたら、自分の進みぐあいをもう一度流す。
// progress は「1問答えたとき」にしか流れないので、これが無いと、
// ゲームの途中で入ってきた人のバーが、誰かが次に答えるまで空っぽになる。
function catchUpNewcomer(onlineNow) {
    if (gameOn && iPlay && onlineNow > lastOnlineCount) {
        sendProgress();
    }
    lastOnlineCount = onlineNow;
}

function markFinished(ms) {
    if (raceFinished) {
        return;
    }
    raceFinished = true;
    myElapsed = ms;
}

function sendProgress() {
    // 早押しの点数はホストが数えて result で配る。
    // ここで自己申告を流すと、せっかくの点数を 0 で上書きしてしまう。
    if (!channel || !iPlay || isQuiz()) {
        return;
    }

    const mine = {
        id: myId,
        name: myName,
        correct: correctCount,          // script.js
        // タイムアタックの同点はスキップの少ない人が上。そのための数。
        skipped: skippedItems.length,   // script.js
        done: answeredCount(),          // script.js
        total: raceTotal,
        finished: raceFinished,
        elapsed: myElapsed
    };

    // 自分の分は待たずにそのまま反映する (送ったものも自分に返ってくるが、
    // 中身は同じなので上書きされても変わらない)。
    raceProgress[myId] = mine;
    updateHud();

    channel.send({ type: "broadcast", event: "progress", payload: mine });
}

// 誰かの進みぐあいが届いた
function takeProgress(p) {
    if (!p || !p.id) {
        return;
    }

    raceProgress[p.id] = {
        name: p.name,
        correct: p.correct || 0,
        skipped: p.skipped || 0,
        done: p.done || 0,
        total: p.total || 0,
        finished: p.finished === true,
        elapsed: typeof p.elapsed === "number" ? p.elapsed : null
    };

    updateHud();
    checkGameOver();
}

// ===== 終わりの判定 =====

// 「オンラインの出場者が全員終わった」かどうか。
// 抜けた人 (オフライン) は待たない。自分もこの数に入っているので、
// 自分が解き終わるまではここが true にならない。
function everyoneDone() {
    const left = raceParticipants.filter(function (p) {
        return playerOnline(p.id) && !playerFinished(p.id);
    });
    return left.length === 0;
}

function checkGameOver() {
    if (!gameOn || raceOver || raceParticipants.length === 0) {
        return;
    }
    // タイムアタックが終わるのは時間切れのときだけ。
    // 問題を全部出し切った人は「問題がなくなりました」と出して待つ (仕様どおり)。
    // ここで止めないと、全員が待ちに入った瞬間に終わってしまうし、
    // 時間切れと同時に起きると、人によって終わりの文がちがってしまう。
    if (isTimeAttack()) {
        return;
    }
    if (everyoneDone()) {
        endRace("全員おわり");
    }
}

// ゲームの終わり。時間切れは「全員いっせいに終わる」ので、
// まだ解いている途中でもここで打ち切る (MULTIPLAYER.md のとおり)。
function endRace(reason) {
    if (!gameOn || raceOver) {
        return;
    }
    raceOver = true;
    stopRaceClock();
    stopRoundClock();     // 早押しの1問ごとの時計
    clearGapTimer();      // 早押しの「次の問題まで2秒」
    stopHeartbeat();
    stopCountdown();

    if (iPlay && !raceFinished) {
        // 時間切れ。ここまでの正解数で決まり。
        // かかった時間は制限時間いっぱいにしておく (解き終わった人より後ろ)。
        markFinished(raceSeconds * 1000);
        lockVersusGame();     // script.js
        sendProgress();
    }

    // ホストは presence の playing を false に戻す。
    // これでロビーで見ていた人も「終わった」と分かる。
    if (channel && isHost()) {
        trackPresence();
    }

    if (iPlay) {
        showRanking(reason);
    } else {
        gameOn = false;
        updateLobby();
        updateHud();
    }
}

// ===== 進みぐあいの箱 (HUD) =====

function updateHud() {
    const show = (gameOn && !raceOver) || watchingGame();

    versusHud.hidden = !show;
    if (!show) {
        return;
    }

    // ゲーム中に入ってきた人は制限時間を知らないので、時計は出さない。
    versusTimer.hidden = raceSeconds === 0;

    drawBars();
    versusNote.textContent = hudNote();
}

function hudNote() {
    // 自分の心ぱくが自分に返ってこない = 自分の通信が切れている。
    // (broadcast は self: true なので、ふつうはすぐ返ってくる。)
    // ほかの人の画面では、別の人が進行役を引きついで続いている。
    if (isQuiz() && iPlay && quizReady && !raceOver && !beatAlive(myId)) {
        return "通信が切れています。つなぎ直しています…";
    }

    // 早押しの「○○ が正解！」はここに出す。
    // 観戦の人には、誰が取ったかを知る手だてがこれしかない。
    if (isQuiz() && quizNote) {
        return quizNote;
    }
    if (!iPlay) {
        return "観戦中。次のゲームから参加できます";
    }
    if (raceFinished) {
        // タイムアタックは「終わり」ではなく「問題が切れた」。時間が来るまで待つ。
        return isTimeAttack()
            ? "問題がなくなりました。時間切れまで待ってください"
            : "おわり！ みんなを待っています";
    }
    return "";
}

// バーを出す人の一覧。
// ふだんはホストが配った出場者の順 (入った順) を使う。
// ゲーム中に入ってきた人はその一覧を持っていないので、
// 届いた progress から作る (名前も progress に入っている)。
function barPlayers() {
    if (raceParticipants.length > 0) {
        return raceParticipants;
    }
    return Object.keys(raceProgress).map(function (id) {
        return { id: id, name: raceProgress[id].name || "？" };
    });
}

// タイムアタック / 早押しのバーの「いっぱい」。今いちばん取っている人の数。
// どちらも「全体の何割まで進んだか」が作れない (タイムアタックは問題が
// 終わらないし、早押しは全員が同じ1問を見ている)。そのかわり先頭の人を
// いっぱいにして、そこまでの割合でバーを伸ばす。
// 0 だと割り算ができないので、下は 1。
function topCorrect() {
    let best = 1;

    barPlayers().forEach(function (p) {
        const pr = raceProgress[p.id];
        if (pr && pr.correct > best) {
            best = pr.correct;
        }
    });
    return best;
}

function drawBars() {
    versusBars.textContent = "";

    // レースだけが「どこまで進んだか」。他の2つは点数くらべ。
    const byScore = isTimeAttack() || isQuiz();
    const leader = byScore ? topCorrect() : 1;

    barPlayers().forEach(function (p) {
        const pr = raceProgress[p.id] || {};
        const total = pr.total || raceTotal || 1;
        const done = pr.done || 0;
        const correct = pr.correct || 0;
        const online = playerOnline(p.id);

        const row = document.createElement("div");
        row.className = "bar-row";
        if (p.id === myId) {
            row.classList.add("me");       // 自分の行は目立たせる
        }
        if (!online) {
            row.classList.add("offline");  // 抜けた人は灰色 (点数はそのまま)
        }

        const name = document.createElement("span");
        name.className = "bar-name";
        name.textContent = p.id === myId ? "あなた" : p.name;

        // バーはレースなら「どこまで進んだか」、他の2つなら
        // 「先頭の人とくらべてどのくらい取ったか」。横の数字は正解数 (早押しは点)。
        const track = document.createElement("span");
        track.className = "bar-track";

        const fill = document.createElement("span");
        fill.className = "bar-fill";
        fill.style.width = Math.round(
            (byScore ? correct / leader : done / total) * 100
        ) + "%";
        track.append(fill);

        const scoreEl = document.createElement("span");
        scoreEl.className = "bar-score";
        scoreEl.textContent = correct;

        row.append(name, track, scoreEl);

        // 「完了」が出るのはレースだけ。タイムアタックは問題が終わらないし、
        // 早押しは全員が同じ1問を見ているので、先に終わる人がいない。
        if (!online) {
            row.append(makeBarTag("オフライン"));
        } else if (pr.finished && !byScore) {
            row.append(makeBarTag("完了"));
        }

        versusBars.append(row);
    });
}

function makeBarTag(text) {
    const tag = document.createElement("span");
    tag.className = "bar-tag";
    tag.textContent = text;
    return tag;
}

// ===== 順位 =====

// 正解数 (早押しは点数) の多い順。同点なら、
//   レース           … 早く終わった人が上
//   タイムアタック   … スキップの少ない人が上 (終わりが無いので時間でくらべられない)
//   早押し           … 同じ順位。並べる順だけ id で決める (下の drawRanking)
// それも同じなら id でくらべる (keyComesFirst = 並べ方の規則はここだけ)。
// 全員が同じ規則で並べるので、どの画面でも順位は同じになる。
function ranking() {
    const timeAttack = isTimeAttack();
    const quiz = isQuiz();

    const rows = barPlayers().map(function (p) {
        const pr = raceProgress[p.id] || {};
        return {
            id: p.id,
            name: p.name,
            correct: pr.correct || 0,
            skipped: pr.skipped || 0,
            // 終わっていない人 (通信が切れた人など) は一番後ろ
            elapsed: typeof pr.elapsed === "number" ? pr.elapsed : Infinity,
            online: playerOnline(p.id)
        };
    });

    rows.sort(function (a, b) {
        if (a.correct !== b.correct) {
            return b.correct - a.correct;
        }
        if (quiz) {
            // 同点はほんとうに同点。下の keyComesFirst は並べる順だけを決める。
        } else if (timeAttack) {
            if (a.skipped !== b.skipped) {
                return a.skipped - b.skipped;
            }
        } else if (a.elapsed !== b.elapsed) {
            return a.elapsed - b.elapsed;
        }
        return keyComesFirst(a.id, b.id) ? -1 : 1;
    });
    return rows;
}

function showRanking(reason) {
    clearVersusGame();      // script.js: ソロの動きに戻す
    hideQuitDialog();       // script.js
    exitBtn.hidden = true;
    progress.hidden = true;

    // タイムアタックは必ず「時間切れ」で終わる (checkGameOver 参照)。
    // 早押しは必ず最後の問題まで行って終わる。
    if (reason === "時間切れ") {
        raceReasonEl.textContent = "時間切れ！";
    } else if (reason === "全問おわり") {
        raceReasonEl.textContent = "全問おわり！";
    } else {
        raceReasonEl.textContent = "全員おわり！";
    }

    drawRanking();
    drawReview();
    updateResultButtons();
    updateHud();            // raceOver なので HUD は消える

    showScreen(versusResult);
}

function drawRanking() {
    rankList.textContent = "";

    const quiz = isQuiz();
    let shown = 1;        // いま出している順位の数字
    let lastScore = null;

    ranking().forEach(function (r, i) {
        // 早押しは同点なら同じ順位 (1位・2位・2位・4位)。
        // レース と タイムアタックは同点でも必ず差が付くので、そのまま並び順。
        if (!quiz || r.correct !== lastScore) {
            shown = i + 1;
            lastScore = r.correct;
        }

        const row = document.createElement("div");
        row.className = "rank-row";
        if (r.id === myId) {
            row.classList.add("me");
        }
        if (!r.online) {
            row.classList.add("offline");
        }

        const placeEl = document.createElement("span");
        placeEl.className = "rank-place";
        placeEl.textContent = shown + "位";

        const name = document.createElement("span");
        name.className = "rank-name";
        name.textContent = r.id === myId ? r.name + " (あなた)" : r.name;

        const scoreEl = document.createElement("span");
        scoreEl.className = "rank-score";
        scoreEl.textContent = r.correct + (quiz ? "点" : "問");

        row.append(placeEl, name, scoreEl);
        rankList.append(row);
    });
}

// 自分が答えた問題の ✓ / ✕。answered (script.js) に記録が入っている。
// 飛び飛びの配列なので forEach は答えた問題だけを回る
// (時間切れでとばした問題は出てこない)。
function drawReview() {
    raceReview.textContent = "";
    clearTranslations();   // script.js。下で、この画面の行を入れ直す

    answered.forEach(function (rec) {
        const row = document.createElement("div");
        row.className = "skipped-item";

        const mark = document.createElement("span");
        const ok = rec.outcome === "ok";
        mark.className = ok ? "review-mark ok" : "review-mark ng";
        mark.textContent = ok ? "✓" : "✕";

        const kanjiSpan = document.createElement("span");
        kanjiSpan.className = "skipped-kanji";
        kanjiSpan.textContent = rec.item.kanji;

        const textWrap = document.createElement("span");

        const readingSpan = document.createElement("span");
        readingSpan.textContent = itemReadingsText(rec.item);   // script.js

        const meaningSpan = document.createElement("span");
        meaningSpan.className = "skipped-meaning";
        showTranslation(meaningSpan, rec.item);                 // script.js

        textWrap.append(readingSpan, meaningSpan);
        row.append(mark, kanjiSpan, textWrap);
        raceReview.append(row);
    });

    raceReviewTitle.hidden = answeredCount() === 0;
    // 行が1つも無ければ、言語の切りかえを出す意味も無い (script.js)
    drawLangToggle(raceLangToggle, answeredCount() > 0);
}

// もう一度 はホストだけ。ホストが抜けて自分がホストになったら出す必要があるので、
// presence が変わるたびに (onPresenceSync から) ここを通る。
function updateResultButtons() {
    if (versusResult.hidden) {
        return;
    }

    againBtn.hidden = !isHost();
    resultNote.textContent = isHost()
        ? "もう一度 をおすと、全員でロビーに戻ります"
        : "ホストが もう一度 をおすと、全員でロビーに戻ります";
}

againBtn.addEventListener("click", function () {
    if (!isHost() || !channel) {
        return;
    }
    channel.send({ type: "broadcast", event: "again", payload: {} });
});

// ===========================================================
//  早押し (対戦 ステップ4)
//
//  レース / タイムアタックとちがって、全員が「同じ1問」を同時に見る。
//  進行役はホストで、ホストが審判も兼ねる。増える合図はこの3つだけ:
//
//    round  … ホスト「第n問、いま始め」+ そのときの点数
//    claim  … 出場者「合ってました」。ホストに届いた順が早押しの順になる
//    result … ホスト「この回は○○の勝ち (or 時間切れ)」+ 全員の点数
//
//  時計の考え方はレースと同じで、時刻そのものは送らない。
//  「round が届いた瞬間」が合図で、そこから performance.now() で数える。
//
//  点数を数えるのはホストだけ。各自で数えると、claim の届く順が人によって
//  ちがうので、画面ごとに点数が食いちがう。round と result が点数を
//  持ち回るので、ホストが変わっても、途中から見ている人も同じ点数になる。
// ===========================================================

const QUIZ_GAP = 2000;     // 答えを見せてから次の問題までの時間 (ミリ秒)

let quizRound = -1;        // いま何問目か (-1 = まだ1問目が来ていない)
let quizOver = false;      // この回の決着がついたか
let quizNote = "";         // HUD に出す一行 (「○○ が正解！」など)
let quizScores = {};       // id → { name, points }。ホストが数えて配る
let quizReady = false;     // ゲーム画面の用意ができたか (下の pendingRound 参照)
let pendingRound = null;   // 用意ができる前に届いてしまった round
let roundStart = 0;        // この回が始まった時刻 (performance.now())
let roundClock = null;     // 1問の残り時間を数えるタイマー
let gapTimer = null;       // 進行役が次の問題を出すまでの待ち
let beats = {};            // id → その人の心ぱくが最後に届いた時刻
let beatTimer = null;      // 自分の心ぱくを流すタイマー
let refCheckTimer = null;  // 進行役を見なおすタイマー
let actingAsReferee = false;   // 今、自分が進行役をやっているか

function resetQuizState() {
    stopRoundClock();
    clearGapTimer();
    stopHeartbeat();

    quizRound = -1;
    quizOver = false;
    quizNote = "";
    quizScores = {};
    quizReady = false;
    pendingRound = null;
    beats = {};
    actingAsReferee = false;
}

// 点数が届いた。ホストが数えたものが本物なので、そのまま受け取る。
// バーと順位は raceProgress を見るので、点数をそこに写しておく
// (こうすると drawBars も ranking もレースのまま動く)。
function applyScores(scores) {
    if (!scores) {
        return;
    }
    quizScores = scores;

    Object.keys(scores).forEach(function (id) {
        raceProgress[id] = {
            name: scores[id].name,
            correct: scores[id].points,
            skipped: 0,
            done: 0,
            total: 0,
            finished: false,
            elapsed: null
        };
    });
    updateHud();
}

// ===== 心ぱく (heartbeat) と 進行役えらび =====
//
// 早押しは進行役がいないと止まってしまう。窓を閉じた人が presence から
// 消えるまで 30秒ほどかかるので、presence だけに頼ると、その間ずっと
// 「いるはずの進行役」を待つことになる (実測 33秒)。
//
// そこで出場者は全員、2秒ごとに「まだいます」を流す。6秒とどかなかった人は、
// presence にまだ残っていても、進行役えらびでは「もういない」とみなす。
//
// 進行役 = 心ぱくが届いている出場者のうち、いちばん早く部屋に入った人。
// ホストの決め方 (入った順がいちばん早いオンラインの人) と同じ規則で、
// 「オンライン」のところだけ心ぱくに変えたもの。全員がこの同じ計算をするので、
// 相談しなくても進行役は1人に決まる。
//
// 自分の心ぱくも、自分で書きこまずに**返ってきたものを数える**
// (broadcast は self: true なので、ふつうは数十ミリ秒で返ってくる)。
// こうすると、自分の通信が切れたときに自分が真っ先に分かる:
//   ・返ってこない = 自分が切れている → 自分は進行役をやめる
//   ・向こうでは別の人が心ぱくを見て進行役を引きつぐ
//   ・つながり直すと番号のいちばん小さい人に進行役がもどり、
//     代わりをしていた人は手を引く (checkReferee の下半分)
// → 進行役が2人になることはない。

function beatAlive(id) {
    const at = beats[id];
    return typeof at === "number" && performance.now() - at < HEARTBEAT_DEAD;
}

function noteBeat(id) {
    if (id) {
        beats[id] = performance.now();
    }
}

function sendBeat() {
    if (!channel || !gameOn || raceOver || !iPlay) {
        return;
    }
    channel.send({ type: "broadcast", event: "beat", payload: { id: myId } });
}

function startHeartbeat() {
    stopHeartbeat();

    // 始めた時点では全員いるものとして数えはじめる。
    // (ここを空にすると、1回目の心ぱくが返ってくるまで誰も進行役になれない。)
    beats = {};
    raceParticipants.forEach(function (p) {
        beats[p.id] = performance.now();
    });

    beatTimer = setInterval(sendBeat, HEARTBEAT_MS);
    refCheckTimer = setInterval(checkReferee, HEARTBEAT_CHECK);
    sendBeat();
}

function stopHeartbeat() {
    if (beatTimer) {
        clearInterval(beatTimer);
        beatTimer = null;
    }
    if (refCheckTimer) {
        clearInterval(refCheckTimer);
        refCheckTimer = null;
    }
}

// 今の進行役は誰か。早押し以外ではふだんのホスト。
function refereeId() {
    if (!isQuiz() || !gameOn) {
        return hostId;
    }

    // 自分の心ぱくが自分に返ってこない = 切れているのは自分。
    // 向こうでは別の人が引きついでいるので、自分は進行役をやめる。
    // これが「止まっていたホストが戻ってきても進行役が2人にならない」
    // ための1本目の守り (2本目は下の「番号のいちばん小さい人」)。
    if (iPlay && !beatAlive(myId)) {
        return null;
    }

    let best = null;

    raceParticipants.forEach(function (p) {
        if (!playerOnline(p.id) || !beatAlive(p.id)) {
            return;
        }

        const found = findPlayer(p.id);
        const order = found ? found.order : Number.MAX_SAFE_INTEGER;

        // 番号が小さい人が先。同じなら id (keyComesFirst = 並べ方の規則はここだけ)
        if (!best || order < best.order ||
                (order === best.order && keyComesFirst(p.id, best.id))) {
            best = { id: p.id, order: order };
        }
    });

    // 出場していない人 (観戦) は心ぱくを流さないので、ここに来ると誰も
    // 見つからない。その時はふだんのホストにまかせる (今までと同じ動き)。
    return best ? best.id : hostId;
}

function isReferee() {
    return refereeId() === myId;
}

// 進行役が入れ代わったかを見る。
// 心ぱくが途切れたとき (上のタイマー) と、誰かが出入りしたとき
// (onPresenceSync) の両方からここを通る。動くのは「なった / やめた」
// その瞬間だけ — sync のたびに動かすと同じ問題を何度も配ってしまう。
function checkReferee() {
    if (!isQuiz() || !gameOn || raceOver || !iPlay) {
        return;
    }

    const mine = isReferee();

    if (mine && !actingAsReferee) {
        actingAsReferee = true;
        takeOverAsReferee();
    } else if (!mine && actingAsReferee) {
        // 進行役をゆずる。待っていた「次の問題」も取り消す。
        actingAsReferee = false;
        clearGapTimer();
    }

    // 通信が切れている間は合図が何も来ないので、HUD を書きかえる物も無い。
    // この1秒ごとの見なおしが、そのときの「通信が切れています」を出す役もする。
    updateHud();
}

// ===== ゲームのはじめ =====

function startQuiz(questions) {
    quizReady = true;

    if (iPlay) {
        startVersusQuiz(questions, raceMode);   // script.js: ゲーム画面に入る
        startHeartbeat();

        // カウントダウン中に1問目の合図が来ていたら、ここで出す。
        if (pendingRound) {
            const waiting = pendingRound;
            pendingRound = null;
            beginRound(waiting);
        }
    }

    actingAsReferee = isReferee();
    if (actingAsReferee) {
        hostStartRound(0);
    }
}

// ===== 1問ぶんの進行 =====

// ホスト (審判): 第 n 問を出す。
// n が問題数に届いたら、それが「ぜんぶ終わり」の合図になる。
function hostStartRound(n) {
    if (!channel || !isReferee() || !gameOn || raceOver) {
        return;
    }
    clearGapTimer();

    channel.send({
        type: "broadcast",
        event: "round",
        payload: { round: n, scores: quizScores }
    });
}

// 全員: 「第n問、いま始め」が届いた。
function beginRound(data) {
    if (!data) {
        return;
    }

    // ゲームの途中で入ってきた人 (start を受け取っていない人) は、
    // 問題も問題数も持っていない。点数と一行の知らせだけ受け取って見ている。
    quizNote = "";
    applyScores(data.scores);
    if (!gameOn || raceOver) {
        return;
    }

    // 出場者は、カウントダウンが終わってゲーム画面に入るまで待つ。
    // start の届く時間は人によって少しちがうので、自分のカウントダウンが
    // 終わる前に1問目の合図が来ることがある。
    if (iPlay && !quizReady) {
        pendingRound = data;
        return;
    }

    // 最後の問題まで終わった。
    if (data.round >= raceTotal) {
        endRace("全問おわり");
        return;
    }

    quizRound = data.round;
    quizOver = false;
    quizNote = "";
    roundStart = performance.now();
    startRoundClock();

    if (iPlay) {
        showQuizRound(quizRound);   // script.js
    }
    updateHud();
}

function startRoundClock() {
    stopRoundClock();
    roundClock = setInterval(roundTick, RACE_TICK);
    roundTick();
}

function stopRoundClock() {
    if (roundClock) {
        clearInterval(roundClock);
        roundClock = null;
    }
}

function clearGapTimer() {
    if (gapTimer) {
        clearTimeout(gapTimer);
        gapTimer = null;
    }
}

function roundTick() {
    if (!gameOn || raceOver) {
        stopRoundClock();
        return;
    }

    const leftMs = raceSeconds * 1000 - (performance.now() - roundStart);
    showTime(leftMs > 0 ? Math.ceil(leftMs / 1000) : 0);

    if (leftMs > 0 || quizOver) {
        return;
    }

    // 時間切れ。数え終わったら止めて、審判の返事を待つ。
    // 「誰も正解しなかった」と決められるのはホストだけ。
    stopRoundClock();
    if (isReferee()) {
        hostDecideRound(null);
    }
}

// 出場者: 自分の答えが合っていた (script.js から)。審判に知らせる。
// 勝ったかどうかはまだ分からない。先に誰かの claim が届いていれば負け。
function onQuizCorrect() {
    if (!channel || !gameOn || raceOver || quizOver || !iPlay) {
        return;
    }

    channel.send({
        type: "broadcast",
        event: "claim",
        payload: { round: quizRound, id: myId, name: myName }
    });
}

// ホスト (審判): 「合ってました」が届いた。
// いちばん先に届いた1通だけが勝ち。2通目からは quizOver で落ちる。
function takeClaim(p) {
    if (!isReferee() || !gameOn || raceOver || quizOver) {
        return;
    }
    if (!p || p.round !== quizRound) {
        return;    // 前の問題の分が遅れて届いた
    }
    hostDecideRound(p);
}

// ホスト (審判): この回の決着を全員に配る。winner が null なら時間切れ。
function hostDecideRound(winner) {
    if (!channel || !isReferee() || quizOver) {
        return;
    }
    quizOver = true;   // 2通目以降の claim はここで止まる

    if (winner && quizScores[winner.id]) {
        quizScores[winner.id].points = quizScores[winner.id].points + 1;
    }

    channel.send({
        type: "broadcast",
        event: "result",
        payload: {
            round: quizRound,
            winnerName: winner ? winner.name : null,
            winnerId: winner ? winner.id : null,
            scores: quizScores
        }
    });
}

// 全員: この回の決着が届いた。
function takeRoundResult(r) {
    if (!r) {
        return;
    }

    // 誰が取ったかは、ゲームの途中で入ってきた人にも見せる (HUD の一行)。
    quizNote = r.winnerName
        ? r.winnerName + " が正解！"
        : "時間切れ。だれも正解しませんでした";
    applyScores(r.scores);

    if (!gameOn || raceOver || r.round !== quizRound) {
        return;    // 見ているだけの人 / 古い回の結果
    }

    quizOver = true;
    stopRoundClock();
    showTime(0);

    if (iPlay) {
        showQuizAnswer(quizNote, r.winnerId === myId);   // script.js
    }
    updateHud();

    // 2秒みんなで答えを見てから、進行役が次の問題を出す。
    if (isReferee()) {
        scheduleNextRound();
    }
}

function scheduleNextRound() {
    clearGapTimer();
    gapTimer = setTimeout(function () {
        gapTimer = null;
        hostStartRound(quizRound + 1);
    }, QUIZ_GAP);
}

// ===== 審判の交代 =====
//
// 自分が進行役になった瞬間に、checkReferee から1回だけ呼ばれる。
// 点数は round / result の合図で全員が持っているので、誰でも続きを進められる。
function takeOverAsReferee() {
    // 出場していない人 (ゲームの途中で来た人) は進行役にならない。
    if (!isQuiz() || !gameOn || raceOver || !iPlay || !channel) {
        return;
    }

    if (quizOver) {
        // 結果は出ている。ふつうどおり2秒後に次の問題へ。
        scheduleNextRound();
    } else {
        // 結果が出ていない問題は、同じ問題をやり直す。
        // 前のホストがいつ始めたかは分からないので、残り時間は引きつげない。
        hostStartRound(quizRound < 0 ? 0 : quizRound);
    }
}

// ===== もう一度 / 片づけ =====

// レースの状態を全部まっさらにする。部屋からは出ない。
function resetRace() {
    stopRaceClock();
    resetQuizState();

    gameOn = false;
    iPlay = false;
    raceOver = false;
    raceType = null;
    raceMode = null;
    raceTotal = 0;
    raceSeconds = 0;
    raceFinished = false;
    myElapsed = null;
    raceParticipants = [];
    raceProgress = {};
    roomPlaying = false;
    lastOnlineCount = 0;

    clearVersusGame();     // script.js
    versusHud.hidden = true;
}

// ホストの「もう一度」で全員ここに来る。同じ部屋・同じ人でロビーに戻る。
function backToLobby() {
    resetRace();

    exitBtn.hidden = true;
    progress.hidden = true;

    if (channel && isHost()) {
        trackPresence();   // playing: false に戻す
    }

    updateLobby();
    updateHud();
    showScreen(lobbyScreen);
}

// ===== 画面の行き来 =====

// ☰ → 対戦。ソロのゲーム中に押されてもいいように、ヘッダーも元に戻す。
function openVersus() {
    leaveRoom();
    hideQuitDialog();        // script.js
    exitBtn.hidden = true;
    progress.hidden = true;
    showScreen(versusScreen);
}

document.getElementById("host-btn").addEventListener("click", function () {
    resetHostSetup();
    showScreen(hostSetup);
    hostNameInput.focus();
});

document.getElementById("join-btn").addEventListener("click", function () {
    joinCodeInput.value = "";
    joinRoomBtn.disabled = false;
    setStatus(joinError, "", false);
    showScreen(joinScreen);
    joinCodeInput.focus();
});

document.getElementById("versus-back").addEventListener("click", goHome);
document.getElementById("host-back").addEventListener("click", openVersus);
document.getElementById("join-back").addEventListener("click", openVersus);
document.getElementById("lobby-leave").addEventListener("click", goHome);
document.getElementById("result-leave").addEventListener("click", goHome);
