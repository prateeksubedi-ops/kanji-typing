// 対戦 (multiplayer) で使う Supabase の設定。
//
// anon キーは「公開してよい」キーで、サイトが配るファイルに置くのが
// 正しい使い方です。ブラウザからは誰でも読めるので、
// service_role キーは絶対にここに書かないこと (全部の制限を無視できてしまう)。
const supabaseConfig = {
    url: "https://wcobnpuddgbsvrgklbyy.supabase.co",
    anonKey: "sb_publishable_yeXqtSr-UbNkXGpVarqmbQ_fYGBF3XT"
};

// AI の意味と例文 (ai.js) を出すかどうか。
//
// false の間は「AIで再生成」/「例文を作る」の箱ごと出さず、ai_content の表も
// 読みに行きません。意味は今までどおり words.js / data.js / tr-ne.js のものを
// 出すので、ゲームの動きは何も変わりません。
//
// true にするのは、Supabase 側の表 (ai_content) と Edge Function 「ai」を
// デプロイしたあとだけ。まだなら、押しても「取得できませんでした」しか
// 出ません。CLAUDE.md の「AI の意味と例文」→ デプロイ を見ること。
//
// 表も関数もデプロイ済みなので true。
// もし表や関数を作り直していて一時的に止めたいときは、ここを false に
// するだけでよく、ゲームの動きは何も変わりません。
const AI_ENABLED = true;
