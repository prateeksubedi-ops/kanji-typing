// ===========================================================
//  対戦 (multiplayer) — ステップ1: 部屋とロビーだけ
//
//  使うのは Supabase の Realtime だけ。データベースもログインも無い。
//  - Presence (いま誰がいるか)  … プレイヤー一覧と、部屋の設定を配るのに使う
//  - Broadcast (合図を送る)     … ホストの「スタート」を全員に伝えるのに使う
//
//  部屋 = チャンネル "room-XXXX"。誰もいなくなれば部屋も消える。
//  ゲームそのもの (レース / 早押し / タイムアタック) はまだ作っていない。
// ===========================================================

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;

// ルームコードに使う文字。0 O 1 I は読み上げると間違えるので外す。
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// 部屋につないでから「今いる人」を数えるまで待つ時間 (ミリ秒)。
// subscribe した直後に Supabase が全員ぶんの presence を送ってくるので、
// それが届くのを待ってから 満員です などを判断する。
const SYNC_WAIT = 1200;

// ===== 画面と部品 =====
const versusScreen = document.getElementById("versus");
const hostSetup = document.getElementById("host-setup");
const joinScreen = document.getElementById("join");
const lobbyScreen = document.getElementById("lobby");
const versusGame = document.getElementById("versus-game");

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
let countdownTimer = null;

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

    channel = client.channel("room-" + code, {
        config: {
            presence: { key: myId },
            // self: true にすると、送った本人にも broadcast が届く。
            // ホストも他の人と同じ道でカウントダウンを始められる。
            broadcast: { self: true }
        }
    });

    channel.on("presence", { event: "sync" }, onPresenceSync);
    channel.on("broadcast", { event: "start" }, function () {
        startCountdown();
    });

    probing = true;
    probeIsHost = asHost;

    channel.subscribe(function (status) {
        if (status === "SUBSCRIBED") {
            // Supabase は track した人にしか部屋の中身を送ってこない。
            // 「だまって見てから入るか決める」ができないので、まず joining の
            // 印を付けて track し、中身が見えてから決める。joining が付いた人は
            // onPresenceSync が読みとばすので、他の人の一覧には出てこない。
            // = 9人目や、コードを打ちまちがえた人は、誰の画面にも現れない。
            channel.track({ id: myId, joining: true });

            // ふつうは下の onPresenceSync がすぐ来るので、これは保険。
            syncTimer = setTimeout(finishProbe, SYNC_WAIT);
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            failConnect(asHost, "サーバーにつながりませんでした");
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

function unsubscribe() {
    if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
    }
    if (channel) {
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

    probing = false;
    roomCode = null;
    roomSettings = null;
    players = [];
    hostId = null;
    myOrder = 0;
    trackedAsHost = false;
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
    if (hostMeta && hostMeta.settings) {
        roomSettings = hostMeta.settings;
    }

    // 自分が新しくホストになったら、設定を自分の presence に入れ直す。
    // そうしないと、次に来た人が設定を読めない。
    if (isHost() && !trackedAsHost) {
        trackPresence();
    }

    updateLobby();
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
    lobbyStartBtn.disabled = here < MIN_PLAYERS;

    if (!isHost()) {
        lobbyNote.textContent = "ホストが始めるのを待っています";
    } else if (here < MIN_PLAYERS) {
        lobbyNote.textContent = "ルームコードを友だちに伝えてください (2人以上で始められます)";
    } else {
        lobbyNote.textContent = "そろったら スタート をおしてください";
    }
}

lobbyStartBtn.addEventListener("click", function () {
    if (!isHost() || onlinePlayers().length < MIN_PLAYERS) {
        return;
    }

    // 送った本人にも届く設定 (broadcast.self) なので、ホストもこれで始まる
    channel.send({ type: "broadcast", event: "start", payload: {} });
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

function startCountdown() {
    stopCountdown();

    let n = 3;
    showCountdownNumber(n);
    countdownEl.hidden = false;

    countdownTimer = setInterval(function () {
        n = n - 1;

        if (n === 0) {
            stopCountdown();
            showScreen(versusGame);
            return;
        }
        showCountdownNumber(n);
    }, 1000);
}

function stopCountdown() {
    if (countdownTimer) {
        clearInterval(countdownTimer);
        countdownTimer = null;
    }
    countdownEl.hidden = true;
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
document.getElementById("versus-game-leave").addEventListener("click", goHome);
