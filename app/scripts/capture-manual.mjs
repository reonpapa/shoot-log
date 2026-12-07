import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { createServer } from "vite";

const VERSION = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version;
const pdfOnly = process.argv.includes("--pdf-only");
const english = process.argv.includes("--english");
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(appRoot, "..");
const screenshotDir = join(repoRoot, `docs/manual/screenshots/${english ? "generated-en" : "generated"}`);
const manualOutput = join(appRoot, `public/manuals/shoot-log-operation-manual${english ? "-en" : ""}.pdf`);
const japaneseFontDir = join(appRoot, "node_modules/@fontsource/noto-sans-jp/files");

const chromeCandidates = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!executablePath) {
  throw new Error("Google Chromeが見つかりません。CHROME_PATHにChrome本体のパスを指定してください。");
}

const captures = [
  { name: "01-install", scene: "login", selector: ".install-guide" },
  { name: "02-login", scene: "login", selector: ".cloud-account" },
  { name: "03-account", scene: "account", selector: ".account-settings" },
  { name: "04-history", scene: "history", selector: ".session-list-header" },
  { name: "05-practice-theme", scene: "history", selector: ".active-practice-theme" },
  { name: "06-history-analysis", scene: "history-analysis", selector: ".history-analysis" },
  { name: "07-new-session", scene: "form", selector: ".session-form" },
  { name: "08-round-setup", scene: "round-before", selector: ".round-navigation" },
  { name: "09-current-shot", scene: "round-after", selector: ".current-shot" },
  { name: "10-analysis-summary", scene: "analysis", selector: ".analysis-header" },
  { name: "11-ai-analysis", scene: "analysis&openAi=1", selector: ".ai-analysis-export" },
  { name: "12-session-pace", scene: "analysis", selector: ".session-half-analysis" },
  { name: "13-stand-analysis", scene: "analysis", selector: ".stand-analysis" },
  { name: "14-review", scene: "analysis", selector: ".session-review" },
  { name: "15-master-data", scene: "master", selector: ".master-manager" },
  { name: "16-ammunition-ledger", scene: "ledger", selector: ".ammo-ledger-header" },
  { name: "17-firearm-permit", scene: "permit", selector: ".permit-profile" },
  { name: "18-backup", scene: "backup", selector: ".data-management" },
  { name: "19-support", scene: "support", selector: ".contact-support" },
  { name: "20-round-ammunition", scene: "round-before", selector: ".round-ammunition" },
  { name: "21-ammunition-purchase", scene: "ledger", selector: ".ammo-entry-form" },
  { name: "22-ammunition-amount", scene: "ledger", selector: ".ammo-summary" },
  { name: "23-trap-setting", scene: "round-before", selector: ".trap-setting-panel" },
  { name: "24-score-trend", scene: "history-analysis", selector: ".score-trend" },
  { name: "25-condition-comparison", scene: "history-analysis", selector: ".comparison-chart" },
  { name: "26-monthly-ammunition", scene: "history-analysis", selector: ".monthly-ammunition" },
];

const manualPages = [
  { kicker: "QUICK START", title: "最初に知っておくこと", bullets: ["記録は操作のたびに端末内へ保存されます。", "ログイン中はクラウドへ自動同期されます。", "定期的にJSONバックアップも保存してください。"], images: ["04-history", "08-round-setup"] },
  { kicker: "INSTALL / LOGIN", title: "インストールとログイン", bullets: ["SafariまたはChromeからホーム画面へ追加します。", "メールアドレスとパスワードでログインします。", "認証情報や再設定リンクは他人へ送らないでください。"], images: ["01-install", "02-login"] },
  { kicker: "ACCOUNT / SYNC", title: "アカウント設定と同期", bullets: ["スマートフォンの同期状態と所持許可はアカウント設定にまとめています。", "別端末の更新を確認したい場合は「今すぐ同期」を使います。", "通常は自動同期されます。"], images: ["03-account"] },
  { kicker: "SESSIONS", title: "射撃履歴と練習テーマ", bullets: ["主要操作は射撃履歴のタイトル直下に表示します。", "履歴カードから入力再開または成績分析を開きます。", "継続中のテーマと過去の達成状況を確認できます。"], images: ["04-history", "05-practice-theme"] },
  { kicker: "NEW SESSION", title: "新しいセッションを作る", bullets: ["日付、射撃場、種目、実包、使用銃を選択します。", "実包は複数選べます。複数選ぶと、ラウンドごとに使用実包を切り替えられます。", "天候、気温、風向、風の強さは傾向分析に使用します。", "今日の練習テーマを1つ決めます。"], images: ["07-new-session"] },
  { kicker: "ROUND INPUT", title: "ラウンドの準備", bullets: ["Round 1〜6を上段で切り替えます。1セッションに最大6ラウンドまで記録できます。", "実包を複数選んだセッションでは、そのラウンドで使った実包を選びます。消費は実包区分ごとに台帳へ転記されます。"], images: ["08-round-setup", "20-round-ammunition"] },
  { kicker: "FIELD / SET", title: "射面とセットを記録する", bullets: ["射面とセットは別々に選びます。同じ第1面でも、日によってISSF国際だったり練習セットだったりするためです。", "セットを選ぶと飛行距離と速度が自動で入り、その場で修正もできます。", "候補は「登録内容の管理」で追加・編集します。射面は射撃場ごと、セットは射撃場共通です。", "登録値はあくまで目安です。当日の射撃場掲示を必ず優先してください。"], images: ["23-trap-setting"] },
  { kicker: "SCORING", title: "クレーごとの結果を入力", bullets: ["「1」は初矢命中、「2」は二の矢命中を記録します。", "「1＋」は初矢命中後にも二発目を撃った場合に使い、命中は初矢の1点、実包は2発として記録します。", "失中方向はクレーの飛翔方向を記録し、入力後は自動で次へ進みます。"], images: ["09-current-shot"] },
  { kicker: "SESSION COMPLETE", title: "成績分析を見る", bullets: ["総合、ラウンド別、初矢・二の矢、失中方向を確認します。", "数値だけで原因を断定せず、練習の振り返りに利用します。"], images: ["10-analysis-summary"] },
  { kicker: "OPTIONAL AI ANALYSIS", title: "自分のAIで分析する", bullets: ["成績、条件、本人の振り返りを分析用データへ含めます。", "日付、射撃場、銃番号、氏名などは除外します。", "コピー内容を確認し、送信は自分で行います。"], images: ["11-ai-analysis"] },
  { kicker: "SESSION PACE", title: "前半・後半と射台別分析", bullets: ["前半と後半の命中率変化を確認します。", "射台別の命中率と失中したクレーの方向を比較します。"], images: ["12-session-pace", "13-stand-analysis"] },
  { kicker: "REVIEW", title: "射撃後の振り返り", bullets: ["今日の気づき、うまくいかなかったこと、次回試すことを記録します。", "不安や悩みも残すと、AIへ相談するときの背景になります。"], images: ["14-review"] },
  { kicker: "HISTORY ANALYSIS", title: "条件別・実包別の傾向", bullets: ["射撃場、実包、発射方式、期間で履歴を絞り込みます。", "条件差と記録数を確認し、少数データは参考値として扱います。", "上段の数値は絞り込みの集計です。右端の残弾合計だけは実包管理帳簿の現在値を表示します。"], images: ["06-history-analysis"] },
  { kicker: "TRENDS", title: "グラフで推移を見る", bullets: ["スコアと命中率の推移を折れ線で表示します。5回たまると移動平均も重ねます。", "グラフを横になぞると、その回の数値を表示します。「数値で見る」で表に切り替えられます。", "条件別の平均スコアは、天候・風・実包・射面セットを切り替えて棒グラフで比べられます。", "月別の消費発数と購入金額も確認できます。金額は実包管理帳簿に入力した分だけ集計します。"], images: ["24-score-trend", "25-condition-comparison", "26-monthly-ammunition"] },
  { kicker: "MASTER DATA", title: "登録内容を管理する", bullets: ["射撃場名と実包名を追加・修正します。", "名称変更は過去の履歴にも反映されます。"], images: ["15-master-data"] },
  { kicker: "AMMUNITION LEDGER", title: "実包管理帳簿", bullets: ["受・払・残を記録し、射撃セッションの消費を自動転記します。", "転記は実包区分ごとにまとめます。同じ区分の銘柄を使い分けても1行です。", "「PDFを保存」で帳簿を書き出します。パソコンはそのままダウンロード、iPhoneのホーム画面アプリでは共有シートから保存・印刷できます。", "「CSVを保存」は同じ出力範囲を表計算ソフト用に書き出します。1行1記録で、金額と単価も入ります。", "設定タブの「帳簿の名義」に氏名を入れると、印刷・PDFの見出しに氏名と許可証番号（所持許可管理に登録したもの）が入ります。", "出力前に区分、使用銃、期間を確認します。"], images: ["16-ammunition-ledger"] },
  { kicker: "PURCHASE AMOUNT", title: "購入金額と単価", bullets: ["購入・譲受の行に合計金額を入力すると、数量から1発あたりの単価を自動計算します。", "過去に登録済みの購入行も、台帳の「金額」欄に直接入力できます。", "年間の購入金額と全期間の平均単価を画面上部で確認できます。", "金額は画面表示のみで、神奈川県様式の印刷帳簿には出力されません。"], images: ["21-ammunition-purchase", "22-ammunition-amount"] },
  { kicker: "FIREARM PERMIT", title: "所持許可・更新管理", bullets: ["許可証原本の記載を最優先で入力します。", "更新申請開始日、期限、有効期限を銃ごとに管理します。", "氏名、住所、生年月日は保存しません。"], images: ["17-firearm-permit"] },
  { kicker: "BACKUP", title: "バックアップと復元", bullets: ["端末内の全データをJSONファイルへ保存します。", "復元は現在のデータを残したまま統合します。", "大きな操作の前に最新バックアップを保存してください。"], images: ["18-backup"] },
  { kicker: "SUPPORT", title: "困ったときの確認表", bullets: ["同期されない場合は通信状態とログイン中のアカウントを確認します。", "画面が古い場合は更新通知または復旧操作を使用します。", "問い合わせへパスワードや許可証番号を記載しないでください。"], images: ["19-support"] },
  { kicker: "VERSION HISTORY", title: "主要バージョン履歴", bullets: ["Version 2.33.0：帳簿の見出しに氏名と許可証番号を表示。氏名は任意入力で、空欄なら表示しない。", "Version 2.32.0：実包管理帳簿のCSV出力を追加。出力範囲はPDFと共通で、表計算ソフトで集計できる。", "Version 2.31.1：成長分析に残弾合計を追加。", "Version 2.31.0：1セッションのラウンド上限を4から6へ拡張。125枚の競技も1セッションで記録できる。", "Version 2.30.0：スコアと命中率の推移、条件別の平均スコア、月別の実包と費用をグラフで表示。", "Version 2.29.1：MacのPDF保存を共有シートからダウンロードへ変更。出力ファイル名を「実包管理帳簿_日付」に変更。", "Version 2.29.0：帳簿PDFをアプリ内で生成し、iPhoneのホーム画面アプリでも保存・共有できるように対応。消費の転記を実包区分ごとに集約。", "Version 2.28.0：射面とクレーのセットを別々に選べるように変更。セットを選ぶと飛行距離と速度を自動入力。", "Version 2.27.0：実包の購入金額から単価を自動計算。1セッションで複数の実包を選び、ラウンドごとに使い分けられるように対応。", "Version 2.26.1：射撃場マスター配下に射面設定の追加・編集・削除を統合。過去ラウンドは選択時点の設定を保持。", "Version 2.25.1：ラウンド単位の射面・クレー設定管理を追加。伊勢原・大井の設定候補、手動入力、設定別分析に対応。", "Version 2.24.0：個人の射撃記録を含まない管理者専用の匿名利用統計を追加。", "Version 2.23.0：Trap・Skeetの履歴判別、種目別成長分析、標準表示の種目設定を追加。", "Version 2.21.0：日本語・英語を全画面で切替。履歴、分析、アカウント、実包、所持許可、バックアップ、法的文書、英語版マニュアルに対応。", "Version 2.20.0：初矢命中後に二発目を発射した記録「1＋」を追加。得点と実包消費を分けて集計。", "Version 2.0.0：Supabaseによるアカウント・クラウド同期を導入。", "Version 1.0.0：PWA、成績PDF、実包管理、所持許可期限管理を統合。"], images: [] },
];

const englishManualPages = [
  { kicker: "QUICK START", title: "What to know first", bullets: ["Every change is saved immediately on this device.", "While signed in, records sync to the cloud automatically.", "Save a JSON backup regularly as an independent copy."], images: ["04-history", "08-round-setup"] },
  { kicker: "INSTALL / LOGIN", title: "Install and sign in", bullets: ["Add Shoot Log to the Home Screen or Dock from Safari, Chrome, or Edge.", "Sign in with your email address and password.", "Never share authentication or password-reset links."], images: ["01-install", "02-login"] },
  { kicker: "ACCOUNT / SYNC", title: "Account settings and sync", bullets: ["Display language, sync status, and firearm permits are managed from Account settings.", "Use Sync now to fetch changes made on another device.", "Normal changes sync automatically."], images: ["03-account"] },
  { kicker: "SESSIONS", title: "History and practice focus", bullets: ["Major actions appear directly below the Shooting history heading.", "Open a history card to continue entry or view analysis.", "Review the current focus and previous achievement results."], images: ["04-history", "05-practice-theme"] },
  { kicker: "NEW SESSION", title: "Create a session", bullets: ["Select date, range, discipline, ammunition, and firearm.", "You can select more than one ammunition; each round can then use a different one.", "Weather, temperature, and wind are used for trend analysis.", "Choose one concrete practice focus for the day."], images: ["07-new-session"] },
  { kicker: "ROUND INPUT", title: "Prepare a round", bullets: ["Use the upper tabs to switch between Rounds 1 to 6; a session holds up to six rounds.", "When a session uses several ammunition products, pick the one used in that round; usage is posted to the ledger per category."], images: ["08-round-setup", "20-round-ammunition"] },
  { kicker: "FIELD / SET", title: "Record the field and set", bullets: ["Field and set are selected separately, because the same field can run an ISSF set one day and a practice set the next.", "Choosing a set fills in the target distance and speed, which you can still adjust.", "Manage the options under Manage saved items: fields belong to a range, sets are shared across ranges.", "Stored values are estimates only. Always follow the notice displayed at the range that day."], images: ["23-trap-setting"] },
  { kicker: "SCORING", title: "Enter each target", bullets: ["1 records a first-shot hit and 2 records a second-shot hit.", "1+ records a first-shot hit followed by an extra second shot: one point and two shells.", "Miss direction means the target's flight direction. Entry advances automatically."], images: ["09-current-shot"] },
  { kicker: "SESSION COMPLETE", title: "Review the result", bullets: ["Review totals, rounds, first- and second-shot hits, and miss directions.", "Use the figures for reflection without inferring causes that were not recorded."], images: ["10-analysis-summary"] },
  { kicker: "OPTIONAL AI ANALYSIS", title: "Analyze with your own AI", bullets: ["The export includes scores, conditions, and your written review.", "Dates, range names, firearm identifiers, and personal identity are excluded.", "Review the copied content and send it yourself."], images: ["11-ai-analysis"] },
  { kicker: "SESSION PACE", title: "Pace and stand analysis", bullets: ["Compare hit rates between the first and second halves.", "Compare hit rate and missed target-flight direction by stand."], images: ["12-session-pace", "13-stand-analysis"] },
  { kicker: "REVIEW", title: "Post-session review", bullets: ["Record what you noticed, what did not work, and what to try next.", "Keeping concerns in the record provides context when asking an AI for help."], images: ["14-review"] },
  { kicker: "HISTORY ANALYSIS", title: "Condition and ammunition trends", bullets: ["Filter history by range, ammunition, fire mode, and period.", "Check both condition differences and sample size; treat small samples as indicative.", "The figures on top follow the filters; only Remaining shows the current ledger balance."], images: ["06-history-analysis"] },
  { kicker: "TRENDS", title: "Read the trends as charts", bullets: ["Score and hit rate are plotted per session; a moving average joins them after five sessions.", "Drag across a chart to read that session, or open View as table for the numbers.", "Average score by condition compares weather, wind, ammunition, and field or set as bars.", "Monthly shells used and purchase amounts are shown; amounts come from the ammunition ledger."], images: ["24-score-trend", "25-condition-comparison", "26-monthly-ammunition"] },
  { kicker: "MASTER DATA", title: "Manage saved items", bullets: ["Add or rename shooting ranges and ammunition products.", "Renaming is reflected in past history."], images: ["15-master-data"] },
  { kicker: "AMMUNITION LEDGER", title: "Manage ammunition", bullets: ["Record ammunition received, used, and remaining; completed sessions are added automatically.", "Usage is posted per ledger category, so several products in one category stay on a single line.", "Use Save PDF to export the ledger: it downloads on a computer, and opens the share sheet on an iPhone home-screen app.", "Save CSV exports the same date range for a spreadsheet, one row per entry including amount and unit price.", "Enter a name under Ledger holder in the settings tab to print it with the permit number on the PDF heading.", "Confirm category, firearm, and date range before output."], images: ["16-ammunition-ledger"] },
  { kicker: "PURCHASE AMOUNT", title: "Purchase amount and unit price", bullets: ["Enter the total paid on an acquisition row and the price per shell is calculated from the quantity.", "Rows recorded earlier can be updated directly in the Amount column of the ledger table.", "The yearly purchase total and the all-time average unit price are shown at the top of the screen.", "Amounts are shown on screen only and are not printed on the Kanagawa ledger form."], images: ["21-ammunition-purchase", "22-ammunition-amount"] },
  { kicker: "FIREARM PERMIT", title: "Permit and renewal", bullets: ["Always copy information from the original permit.", "Manage application start, deadline, and expiry for each firearm.", "Name, address, and date of birth are not stored."], images: ["17-firearm-permit"] },
  { kicker: "BACKUP", title: "Backup and restore", bullets: ["Export all device data to a JSON file.", "Restore merges with current data instead of deleting it.", "Save a fresh backup before major data operations."], images: ["18-backup"] },
  { kicker: "SUPPORT", title: "If something goes wrong", bullets: ["If data does not sync, check the connection and signed-in account.", "If the screen is outdated, use the update notice or safe recovery.", "Never include passwords or firearm permit numbers in support email."], images: ["19-support"] },
  { kicker: "VERSION HISTORY", title: "Major versions", bullets: ["Version 2.33.0: The ledger heading now shows the holder name and permit number; the name is optional.", "Version 2.32.0: Added CSV export for the ammunition ledger, sharing the PDF date range.", "Version 2.31.1: The analysis screen now shows the remaining ledger balance.", "Version 2.31.0: A session now holds up to six rounds instead of four, so a 125-target competition fits in one session.", "Version 2.30.0: Added charts for score and hit-rate trends, average score by condition, and monthly ammunition and cost.", "Version 2.29.1: On a Mac the ledger PDF now downloads instead of opening the share sheet, and the file is named with the export date.", "Version 2.29.0: The ledger PDF is now built in the app and can be saved or shared from an iPhone home-screen app; usage is posted per ledger category.", "Version 2.28.0: Field and target set are now chosen separately, and selecting a set fills in distance and speed.", "Version 2.27.0: Added purchase amounts with automatic unit-price calculation, plus multi-ammunition sessions with per-round selection.", "Version 2.26.1: Integrated target-setting add, edit, and delete controls under the range master while preserving past-round snapshots.", "Version 2.25.1: Added per-round field and target settings, Isehara and Ooi presets, manual entry, and setting-based analysis.", "Version 2.24.0: Added private administrator analytics without individual shooting records.", "Version 2.23.0: Added distinct Trap and Skeet history, discipline-specific growth analysis, and a default discipline setting.", "Version 2.21.0: Added Japanese and English throughout the app and an English operation manual.", "Version 2.20.0: Added 1+ to record an extra second shot after a first-shot hit.", "Version 2.0.0: Added Supabase accounts and cloud sync.", "Version 1.0.0: Integrated PWA, score PDF, ammunition, and permit deadlines."], images: [] },
];

function escapeHtml(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

async function imageData(name) {
  const bytes = await readFile(join(screenshotDir, `${name}.png`));
  return `data:image/png;base64,${bytes.toString("base64")}`;
}

async function fontData(weight) {
  const bytes = await readFile(join(japaneseFontDir, `noto-sans-jp-japanese-${weight}-normal.woff2`));
  return `data:font/woff2;base64,${bytes.toString("base64")}`;
}

async function buildManualHtml() {
  const selectedPages = english ? englishManualPages : manualPages;
  const noteText = english
    ? "Screens are actual React components displayed at smartphone width in manual capture mode. All data is fictional."
    : "画面はマニュアル撮影モードで、実際のReactコンポーネントをスマートフォン幅に表示したものです。データはすべて架空です。";
  const regularFont = await fontData(400);
  const boldFont = await fontData(700);
  const pages = [];
  for (const page of selectedPages) {
    const images = await Promise.all(page.images.map(async (name) => `<img alt="${escapeHtml(name)}" src="${await imageData(name)}">`));
    const layout = images.length === 0 ? "history-page" : images.length > 1 ? "two-images" : "one-image";
    pages.push(`<section class="page"><header><span>SHOOT LOG / OPERATION MANUAL</span><span>Version ${VERSION}</span></header><main class="${layout}"><div class="copy"><p class="kicker">${escapeHtml(page.kicker)}</p><h1>${escapeHtml(page.title)}</h1><ul>${page.bullets.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>${images.length > 0 ? `<aside>${escapeHtml(noteText)}</aside>` : ""}</div><div class="visuals">${images.join("")}</div></main><footer><span>https://reonpapa.github.io/shoot-log/</span><span>Shoot Log</span></footer></section>`);
  }
  return `<!doctype html><html lang="${english ? "en" : "ja"}"><head><meta charset="UTF-8"><style>
    @font-face { font-family: "Noto Sans JP Manual"; src: url("${regularFont}") format("woff2"); font-style: normal; font-weight: 400; }
    @font-face { font-family: "Noto Sans JP Manual"; src: url("${boldFont}") format("woff2"); font-style: normal; font-weight: 700 900; }
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #242128; font-family: "Noto Sans JP Manual", sans-serif; }
    .cover, .page { width: 210mm; height: 297mm; break-after: page; overflow: hidden; }
    .cover { position: relative; padding: 28mm 20mm; color: white; background: #17131b; }
    .cover-mark { position: absolute; z-index: 0; top: 18mm; right: 18mm; width: 54mm; height: 54mm; border: 12mm solid #6d3bd1; border-radius: 50%; box-shadow: inset 0 0 0 8mm #a880ff; }
    .cover-mark::after { position: absolute; left: -14mm; bottom: -14mm; width: 43mm; height: 25mm; background: #17131b; content: ""; }
    .cover small, .cover h1, .cover h2, .cover p { position: relative; z-index: 1; }
    .cover small { color: #bdb5c2; font-weight: 800; letter-spacing: .16em; }
    .cover h1 { margin: 18mm 0 4mm; font-size: 34pt; }
    .cover h2 { width: 112mm; margin: 0; color: #d8d1dd; font-size: 16pt; font-weight: 500; line-height: 1.55; }
    .cover p { position: absolute; bottom: 35mm; left: 20mm; width: 150mm; padding: 10mm; border: 1px solid #403648; border-radius: 5mm; background: #251f2a; font-size: 13pt; line-height: 1.8; }
    .page { padding: 10mm 13mm 9mm; border-top: 2mm solid #6d3bd1; }
    .page > header, .page > footer { display: flex; justify-content: space-between; color: #736d78; font-size: 7pt; }
    .page > header { height: 9mm; }
    .page > footer { height: 7mm; padding-top: 3mm; border-top: .2mm solid #ddd8e2; }
    .page main { height: 267mm; }
    .page main.one-image { display: grid; grid-template-columns: 1fr 82mm; gap: 9mm; align-items: start; }
    .page main.two-images { display: grid; grid-template-rows: auto 1fr; gap: 6mm; }
    .page main.history-page { display: block; padding: 10mm 8mm; }
    .history-page .copy { max-width: 155mm; margin: 0 auto; }
    .history-page ul { display: grid; gap: 4mm; padding: 0; list-style: none; }
    .history-page li { padding: 6mm 7mm; border-left: 1.5mm solid #6d3bd1; border-radius: 0 3mm 3mm 0; background: #f5f1fb; font-size: 11pt; line-height: 1.7; }
    .kicker { margin: 5mm 0 2mm; color: #6d3bd1; font-size: 8pt; font-weight: 700; }
    h1 { margin: 0 0 6mm; font-size: 22pt; }
    ul { margin: 0; padding-left: 6mm; font-size: 11pt; line-height: 1.8; }
    li { margin-bottom: 3mm; }
    aside { margin-top: 8mm; padding: 5mm; border: .3mm solid #cbb8ef; border-radius: 3mm; background: #f3edff; font-size: 8.5pt; line-height: 1.7; }
    .visuals { display: flex; justify-content: center; gap: 7mm; min-height: 0; }
    .one-image .visuals { padding-top: 7mm; }
    .visuals img { object-fit: cover; object-position: top; border: .35mm solid #d5d1d7; border-radius: 5mm; box-shadow: 0 2mm 5mm #0002; }
    .one-image .visuals img { width: 78mm; height: 169mm; }
    .two-images .visuals img { width: 69mm; height: 149mm; }
  </style></head><body><section class="cover"><i class="cover-mark" aria-hidden="true"></i><small>CLAY SHOOTING ANALYSIS</small><h1>Shoot Log</h1><h2>${english ? "Smartphone Operation Manual" : "スマートフォン操作マニュアル"}　Version ${VERSION}</h2><p>${english ? "Actual app screens are shown at a readable size for each task. Long screens are automatically scrolled to the relevant section and captured separately." : "実際の画面を、操作ごとに読みやすい大きさで掲載しています。長い画面は必要な位置へ自動スクロールして分割撮影しています。"}</p></section>${pages.join("")}</body></html>`;
}

await mkdir(screenshotDir, { recursive: true });
const vite = await createServer({ root: appRoot, logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
let browser;
try {
  await vite.listen();
  const address = vite.httpServer.address();
  if (!address || typeof address === "string") throw new Error("撮影用サーバーを起動できませんでした。");
  const origin = `http://127.0.0.1:${address.port}`;
  browser = await puppeteer.launch({
    executablePath,
    headless: true,
    protocolTimeout: 180_000,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  if (!pdfOnly) {
    for (const capture of captures) {
      let captured = false;
      let lastError;
      for (let attempt = 1; attempt <= 2 && !captured; attempt += 1) {
        const page = await browser.newPage();
        page.setDefaultTimeout(30_000);
        page.setDefaultNavigationTimeout(120_000);
        page.on("pageerror", (error) => process.stderr.write(`撮影画面エラー ${capture.name}: ${error.message}\n`));
        try {
          await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
          await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
          await page.goto(`${origin}/manual-preview.html?scene=${capture.scene}&lang=${english ? "en" : "ja"}`, { waitUntil: "networkidle0" });
          await page.waitForSelector(capture.selector, { visible: true, timeout: 30_000 });
          await page.evaluate(async (selector) => {
            await document.fonts.ready;
            const element = document.querySelector(selector);
            element?.scrollIntoView({ block: "start" });
            window.scrollBy(0, -12);
          }, capture.selector);
          await new Promise((resolveDelay) => setTimeout(resolveDelay, 300));
          await page.screenshot({ path: join(screenshotDir, `${capture.name}.png`), type: "png" });
          process.stdout.write(`撮影: ${capture.name}\n`);
          captured = true;
        } catch (error) {
          lastError = error;
          const bodyText = await page.$eval("body", (body) => body.innerText.slice(0, 500)).catch(() => "");
          process.stderr.write(`撮影再試行 ${capture.name} (${attempt}/2)${bodyText ? `: ${bodyText.replaceAll("\n", " ")}` : ""}\n`);
        } finally {
          await page.close().catch(() => undefined);
        }
      }
      if (!captured) throw new Error(`撮影 ${capture.name}（${capture.selector}）を表示できませんでした。`, { cause: lastError });
    }

    const roundSetupImage = await readFile(join(screenshotDir, "08-round-setup.png"));
    const currentShotImage = await readFile(join(screenshotDir, "09-current-shot.png"));
    if (roundSetupImage.equals(currentShotImage)) throw new Error("ラウンド準備と結果入力の画像が同一です。");

    await writeFile(join(screenshotDir, "manifest.json"), JSON.stringify({ version: VERSION, viewport: { width: 390, height: 844, deviceScaleFactor: 2 }, captures }, null, 2));
  }

  if (english) process.stdout.write(`英語画面の撮影完了: ${screenshotDir}\n`);
  {
    const manualPage = await browser.newPage();
    await manualPage.setContent(await buildManualHtml(), { waitUntil: "domcontentloaded", timeout: 0 });
    await manualPage.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images).map((item) => item.complete
        ? Promise.resolve()
        : new Promise((resolveImage, rejectImage) => {
            item.addEventListener("load", resolveImage, { once: true });
            item.addEventListener("error", rejectImage, { once: true });
          })));
    });
    await manualPage.pdf({ path: manualOutput, format: "A4", printBackground: true, preferCSSPageSize: true });
    process.stdout.write(`マニュアル生成: ${manualOutput}\n`);
  }
} finally {
  if (browser) await browser.close();
  await vite.close();
}
