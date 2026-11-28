// 対戦 (multiplayer) で使う Supabase の設定。
//
// anon キーは「公開してよい」キーで、サイトが配るファイルに置くのが
// 正しい使い方です。ブラウザからは誰でも読めるので、
// service_role キーは絶対にここに書かないこと (全部の制限を無視できてしまう)。
const supabaseConfig = {
    url: "https://wcobnpuddgbsvrgklbyy.supabase.co",
    anonKey: "sb_publishable_yeXqtSr-UbNkXGpVarqmbQ_fYGBF3XT"
};
