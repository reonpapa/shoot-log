import { useMemo, useRef, useState, type FormEvent } from "react";
import { calculateUnitPrice, entryTypeLabels, formatUnitPrice, formatYen, isPurchaseType, type AmmunitionFamily, type AmmunitionLedgerData, type LedgerEntryType } from "../domain/ammunition";
import { getSessionAmmunitionNames } from "../domain/shooting";
import { buildLedgerRows, getUnpostedConsumption, summarizePurchases } from "../services/ammunitionLedger";
import { downloadGeneratedFile, shareGeneratedFile } from "../services/fileDownload";
import { buildLedgerCsvFile, buildLedgerCsvText } from "../services/ledgerCsv";
import { buildLedgerPdfFile, canUseBrowserPrint, downloadLedgerPdf, isAbortError, isGestureError, shareLedgerPdf, shouldUseShareSheet } from "../services/ledgerPdf";
import type { StoredSession } from "../services/storage";
import "./AmmunitionLedger.css";
import { useLanguage } from "../i18n/LanguageContext";

interface Props {
  data: AmmunitionLedgerData;
  sessions: StoredSession[];
  ammunitionNames: string[];
  onChange: (data: AmmunitionLedgerData) => void;
  onBack: () => void;
}

const today = () => new Date().toLocaleDateString("sv-SE");
const currentYear = () => String(new Date().getFullYear());

function categoryTitle(family: AmmunitionFamily): string { return family === "rifle" ? "ライフル実包" : "散弾実包"; }

export function AmmunitionLedger({ data, sessions, ammunitionNames, onChange, onBack }: Props) {
  const { language, text } = useLanguage();
  const [tab, setTab] = useState<"ledger" | "settings">("ledger");
  const [date, setDate] = useState(today());
  const [type, setType] = useState<LedgerEntryType>("acquisition");
  const [categoryId, setCategoryId] = useState(data.categories[0]?.id ?? "");
  const [quantity, setQuantity] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [pdfState, setPdfState] = useState<"idle" | "working" | "sharing" | "ready" | "failed">("idle");
  const [pdfError, setPdfError] = useState("");
  const [csvState, setCsvState] = useState<"idle" | "sharing" | "ready">("idle");
  const pdfFileRef = useRef<File | null>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const printable = canUseBrowserPrint(window, navigator);
  const [firearmId, setFirearmId] = useState("");
  const [application, setApplication] = useState("");
  const [printMode, setPrintMode] = useState<"year" | "custom" | "all">("year");
  const [printYear, setPrintYear] = useState(currentYear());
  const [printFrom, setPrintFrom] = useState(`${currentYear()}-01-01`);
  const [printTo, setPrintTo] = useState(`${currentYear()}-12-31`);
  const rows = useMemo(() => buildLedgerRows(data, sessions), [data, sessions]);
  const unposted = useMemo(() => getUnpostedConsumption(data, sessions), [data, sessions]);
  const yearOptions = [...new Set([currentYear(), ...rows.map((row) => row.date.slice(0, 4))])].sort((a, b) => b.localeCompare(a));
  const printStart = printMode === "year" ? `${printYear}-01-01` : printMode === "custom" ? printFrom : "";
  const printEnd = printMode === "year" ? `${printYear}-12-31` : printMode === "custom" ? printTo : "";
  const printableRows = rows.filter((row) => (!printStart || row.date >= printStart) && (!printEnd || row.date <= printEnd));
  const carriedRow = printStart ? rows.filter((row) => row.date < printStart).at(-1) : undefined;
  const pdfFileName = text(`実包管理帳簿_${today().replaceAll("-", "")}.pdf`, `ammunition-ledger_${today().replaceAll("-", "")}.pdf`);
  const csvFileName = text(`実包管理帳簿_${today().replaceAll("-", "")}.csv`, `ammunition-ledger_${today().replaceAll("-", "")}.csv`);
  const printPeriod = printMode === "all" ? text("全期間", "All dates") : printMode === "year" ? text(`${printYear}年`, printYear) : `${printFrom} – ${printTo}`;
  const latest = rows.at(-1);
  const purchaseYear = printMode === "year" ? printYear : currentYear();
  const purchases = summarizePurchases(data, `${purchaseYear}-01-01`, `${purchaseYear}-12-31`);
  const allPurchases = summarizePurchases(data);
  const draftUnitPrice = calculateUnitPrice(totalAmount.trim() === "" ? undefined : Number(totalAmount), Math.floor(Number(quantity)));
  const trackedSessions = sessions.filter((item) => item.status === "completed" && (!data.trackingStartDate || item.session.date >= data.trackingStartDate));
  const unpostedTotal = unposted.reduce((sum, item) => sum + item.quantity, 0);
  const unmapped = [...new Set(trackedSessions.flatMap((item) => getSessionAmmunitionNames(item.session)).filter((name) => !data.productLinks.some((link) => link.ammunitionName === name)))];
  const noFirearm = trackedSessions.filter((item) => !item.session.firearmId || !data.firearms.some((firearm) => firearm.id === item.session.firearmId)).length;

  async function savePdf() {
    const root = printRef.current;
    if (!root || pdfState === "working" || pdfState === "sharing") return;
    if (pdfState === "ready" && pdfFileRef.current) { await deliverPdf(pdfFileRef.current); return; }
    setPdfState("working");
    setPdfError("");
    try {
      const file = await buildLedgerPdfFile(root, pdfFileName);
      pdfFileRef.current = file;
      await deliverPdf(file);
    } catch (error) {
      console.error("帳簿PDFの作成に失敗しました。", error);
      setPdfError((error as Error)?.message ?? "");
      setPdfState("failed");
    }
  }

  /** iOSは共有シート、デスクトップはダウンロード。共有がタップから離れて拒否されたら再タップを促す。 */
  async function deliverPdf(file: File) {
    if (!shouldUseShareSheet(navigator, file)) { downloadLedgerPdf(file); setPdfState("idle"); return; }
    setPdfState("sharing");
    try {
      await shareLedgerPdf(file);
      setPdfState("idle");
    } catch (error) {
      if (isAbortError(error)) { setPdfState("ready"); return; }
      if (isGestureError(error)) { setPdfState("ready"); return; }
      throw error;
    }
  }

  /** 表計算ソフト向けにCSVを書き出す。出力範囲はPDFと同じ指定に従う。 */
  async function saveCsv() {
    // CSVは組み立てが軽いので毎回作り直し、出力範囲の変更を取りこぼさない。
    const file = buildLedgerCsvFile(buildLedgerCsvText(printableRows, data, language === "en"), csvFileName);
    if (!shouldUseShareSheet(navigator, file)) { downloadGeneratedFile(file); setCsvState("idle"); return; }
    setCsvState("sharing");
    try {
      await shareGeneratedFile(file);
      setCsvState("idle");
    } catch (error) {
      if (isAbortError(error) || isGestureError(error)) { setCsvState("ready"); return; }
      console.error("帳簿CSVの共有に失敗しました。", error);
      downloadGeneratedFile(file);
      setCsvState("idle");
    }
  }

  function addEntry(event: FormEvent) {
    event.preventDefault();
    const amount = Math.floor(Number(quantity));
    if (!categoryId || !Number.isFinite(amount) || amount <= 0 || !application.trim()) return;
    const paid = Number(totalAmount);
    const recordedAmount = isPurchaseType(type) && totalAmount.trim() !== "" && Number.isFinite(paid) && paid >= 0 ? paid : undefined;
    onChange({ ...data, entries: [...data.entries, { id: crypto.randomUUID(), date, type, categoryId, quantity: amount, ...(recordedAmount === undefined ? {} : { totalAmount: recordedAmount }), ...(firearmId ? { firearmId } : {}), application: application.trim(), createdAt: new Date().toISOString() }] });
    setQuantity(""); setApplication(""); setTotalAmount("");
  }
  function updateEntryAmount(id: string, value: string) {
    const amount = Number(value);
    const totalAmount = value.trim() === "" || !Number.isFinite(amount) || amount < 0 ? undefined : amount;
    onChange({ ...data, entries: data.entries.map((item) => item.id === id ? { ...item, totalAmount } : item) });
  }
  function deleteEntry(id: string) {
    if (window.confirm(text("この手入力行を削除しますか？\n残弾数も再計算されます。", "Delete this manual entry?\nAmmunition balances will be recalculated."))) onChange({ ...data, entries: data.entries.filter((item) => item.id !== id) });
  }

  return <section className="ammo-ledger">
    <header className="ammo-ledger-header"><div><p className="eyebrow">AMMUNITION LEDGER</p><h2>{text("実包管理帳簿", "Ammunition ledger")}</h2><p>{text("神奈川県様式に合わせて、受・払・残を記録します。", "Records ammunition received, used, and remaining in the Kanagawa format.")}</p></div><div><button onClick={onBack}>{text("履歴へ戻る", "Back to history")}</button>{printable && <button onClick={() => window.print()}>{text("印刷", "Print")}</button>}<button className="primary-button" disabled={pdfState === "working" || pdfState === "sharing"} onClick={() => void savePdf()}>{pdfState === "working" ? text("PDFを作成中…", "Creating PDF…") : pdfState === "sharing" ? text("共有中…", "Sharing…") : pdfState === "ready" ? text("PDFを共有", "Share PDF") : text("PDFを保存", "Save PDF")}</button><button disabled={csvState === "sharing"} onClick={() => void saveCsv()}>{csvState === "sharing" ? text("共有中…", "Sharing…") : csvState === "ready" ? text("CSVを共有", "Share CSV") : text("CSVを保存", "Save CSV")}</button></div></header>
    {pdfState === "ready" && <aside className="ammo-warning"><strong>{text("PDFの準備ができました", "The PDF is ready")}</strong><span>{text("「PDFを共有」をもう一度押すと共有メニューが開きます。", "Press Share PDF again to open the share menu.")}</span></aside>}
    {pdfState === "failed" && <aside className="ammo-warning"><strong>{text("PDFを作成できませんでした", "Could not create the PDF")}</strong><span>{text("画面を再読み込みしてからもう一度お試しください。", "Reload the page and try again.")}</span>{pdfError && <span className="ammo-warning-detail">{pdfError}</span>}</aside>}
    <div className="ammo-summary"><article><span>{text("残弾合計", "Total remaining")}</span><strong className={(latest?.totalAfter ?? 0) < 0 ? "negative" : ""}>{latest?.totalAfter ?? 0}<small> {text("発", "shells")}</small></strong></article>{data.categories.map((category) => <article key={category.id}><span>{category.name}</span><strong className={(latest?.balanceAfter[category.id] ?? 0) < 0 ? "negative" : ""}>{latest?.balanceAfter[category.id] ?? 0}<small> {text("発", "shells")}</small></strong></article>)}{unpostedTotal > 0 && <article className="unposted-card"><span>{text("未転記の消費", "Usage not posted")}</span><strong>{unpostedTotal}<small> {text("発", "shells")}</small></strong><small>{text("帳簿区分が未設定の実包", "Ammunition without a category")}</small></article>}<article className="purchase-card"><span>{text(`${purchaseYear}年の購入金額`, `Purchases in ${purchaseYear}`)}</span><strong>{formatYen(purchases.totalAmount)}</strong><small>{purchases.unitPrice === undefined ? text("金額の記録なし", "No amounts recorded") : text(`${purchases.quantity}発・平均 ${formatUnitPrice(purchases.unitPrice)}/発`, `${purchases.quantity} shells · avg ${formatUnitPrice(purchases.unitPrice)}/shell`)}</small></article><article className="purchase-card"><span>{text("平均単価（全期間）", "Average unit price (all time)")}</span><strong>{allPurchases.unitPrice === undefined ? "—" : formatUnitPrice(allPurchases.unitPrice)}</strong><small>{allPurchases.unitPrice === undefined ? text("購入金額を入力すると表示されます", "Shown once purchase amounts are entered") : text(`${allPurchases.quantity}発・${formatYen(allPurchases.totalAmount)}`, `${allPurchases.quantity} shells · ${formatYen(allPurchases.totalAmount)}`)}</small></article></div>
    <section className="print-range"><strong>{text("出力範囲（PDF・CSV）", "Export range (PDF / CSV)")}</strong><label><input checked={printMode === "year"} name="print-mode" type="radio" onChange={() => setPrintMode("year")} />{text("年指定", "Year")}</label><select disabled={printMode !== "year"} value={printYear} onChange={(event) => setPrintYear(event.target.value)}>{yearOptions.map((year) => <option key={year}>{year}</option>)}</select><label><input checked={printMode === "custom"} name="print-mode" type="radio" onChange={() => setPrintMode("custom")} />{text("期間指定", "Custom")}</label><input disabled={printMode !== "custom"} type="date" value={printFrom} onChange={(event) => setPrintFrom(event.target.value)} /><span>–</span><input disabled={printMode !== "custom"} type="date" value={printTo} onChange={(event) => setPrintTo(event.target.value)} /><label><input checked={printMode === "all"} name="print-mode" type="radio" onChange={() => setPrintMode("all")} />{text("全期間", "All dates")}</label><small>{text(`${printableRows.length}件を出力`, `Export ${printableRows.length} entries`)}</small></section>
    {(unmapped.length > 0 || unpostedTotal > 0 || noFirearm > 0) && <aside className="ammo-warning"><strong>{text("台帳へ反映するための設定があります", "Some settings are required for ledger entries")}</strong>{unmapped.length > 0 && <span>{text("未分類の実包：", "Uncategorized ammunition: ")}{unmapped.map((name) => { const found = unposted.find((item) => item.ammunitionName === name); return found ? text(`${name}（未転記 ${found.quantity}発）`, `${name} (${found.quantity} shells not posted)`) : name; }).join("、")}</span>}
      {unpostedTotal > 0 && <span className="ammo-warning-strong">{text(`合計 ${unpostedTotal}発の消費が台帳へ反映されていません。帳簿区分を設定すると残弾が再計算されます。`, `${unpostedTotal} shells of usage are missing from the ledger. Assign a category to recalculate the balance.`)}</span>}{noFirearm > 0 && <span>{text(`使用銃未設定の完了セッション：${noFirearm}件`, `Completed sessions without a firearm: ${noFirearm}`)}</span>}<button onClick={() => setTab("settings")}>{text("基本設定を開く", "Open settings")}</button></aside>}
    <nav className="ammo-tabs"><button className={tab === "ledger" ? "selected" : ""} onClick={() => setTab("ledger")}>{text("入出庫・台帳", "Entries & ledger")}</button><button className={tab === "settings" ? "selected" : ""} onClick={() => setTab("settings")}>{text("銃・実包区分の設定", "Firearm & category settings")}</button></nav>
    {tab === "ledger" ? <>
      <form className="ammo-entry-form" onSubmit={addEntry}>
        <label><span>{text("日付", "Date")}</span><input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        <label><span>{text("内容", "Entry type")}</span><select value={type} onChange={(event) => setType(event.target.value as LedgerEntryType)}>{Object.entries(entryTypeLabels).map(([value, label]) => <option key={value} value={value}>{text(label, ({ acquisition: "Acquisition", consumption: "Consumption", adjustmentIn: "Positive adjustment", adjustmentOut: "Negative adjustment" } as Record<string, string>)[value] ?? label)}</option>)}</select></label>
        <label><span>{text("実包区分", "Category")}</span><select required value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">{text("選択", "Select")}</option>{data.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label><span>{text("数量", "Quantity")}</span><input required min="1" inputMode="numeric" type="number" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
        {isPurchaseType(type) && <label className="amount-field"><span>{text("合計金額（円・任意）", "Total paid (JPY, optional)")}</span><input min="0" inputMode="numeric" placeholder={text("例：12000", "e.g. 12000")} type="number" value={totalAmount} onChange={(event) => setTotalAmount(event.target.value)} /><small>{draftUnitPrice === undefined ? text("数量と金額から単価を自動計算します。", "The unit price is calculated from quantity and amount.") : text(`単価 ${formatUnitPrice(draftUnitPrice)}/発`, `${formatUnitPrice(draftUnitPrice)} per shell`)}</small></label>}
        <label><span>{text("使用銃（必要時）", "Firearm (if needed)")}</span><select value={firearmId} onChange={(event) => setFirearmId(event.target.value)}><option value="">{text("未指定", "Not specified")}</option>{data.firearms.map((item) => <option key={item.id} value={item.id}>{item.name}・{item.identifier}</option>)}</select></label>
        <label className="application"><span>{text("適用", "Description")}</span><input required placeholder={text("例：〇〇銃砲店・許可譲受", "e.g. Dealer purchase / permit transfer")} value={application} onChange={(event) => setApplication(event.target.value)} /></label>
        <button className="primary-button" disabled={data.categories.length === 0} type="submit">{text("台帳へ追加", "Add to ledger")}</button>
      </form>
      <LedgerTable data={data} rows={rows} onAmountChange={updateEntryAmount} onDelete={deleteEntry} />
    </> : <LedgerSettings data={data} ammunitionNames={ammunitionNames} onChange={onChange} />}
    <PrintLedger printRef={printRef} carryDate={printStart} carryBalances={carriedRow?.balanceAfter} data={data} period={printPeriod} rows={printableRows} />
  </section>;
}

function LedgerSettings({ data, ammunitionNames, onChange }: { data: AmmunitionLedgerData; ammunitionNames: string[]; onChange: Props["onChange"] }) {
  const { text } = useLanguage();
  const [categoryName, setCategoryName] = useState("");
  const [family, setFamily] = useState<AmmunitionFamily>("shot-shell");
  function addCategory(event: FormEvent) { event.preventDefault(); const name = categoryName.trim(); if (!name) return; onChange({ ...data, categories: [...data.categories, { id: crypto.randomUUID(), name, family }] }); setCategoryName(""); }
  function linkProduct(ammunitionName: string, categoryId: string) { onChange({ ...data, productLinks: [...data.productLinks.filter((item) => item.ammunitionName !== ammunitionName), ...(categoryId ? [{ ammunitionName, categoryId }] : [])] }); }
  function deleteCategory(id: string) { if (data.entries.some((item) => item.categoryId === id)) { window.alert(text("台帳行がある実包区分は削除できません。", "A category used by ledger entries cannot be deleted.")); return; } if (window.confirm(text("この実包区分を削除しますか？", "Delete this ammunition category?"))) onChange({ ...data, categories: data.categories.filter((item) => item.id !== id), productLinks: data.productLinks.filter((item) => item.categoryId !== id) }); }
  return <div className="ammo-settings">
    <section className="ledger-owner"><header><h3>{text("帳簿の名義", "Ledger holder")}</h3><span>{text("印刷・PDFの見出しに入ります", "Printed on the PDF heading")}</span></header><input placeholder={text("例：山田 太郎", "e.g. Taro Yamada")} value={data.permitProfile.ownerName} onChange={(event) => onChange({ ...data, permitProfile: { ...data.permitProfile, ownerName: event.target.value } })} /><p>{text(`氏名はこの端末（とクラウド同期先）だけに保存します。空欄なら見出しに出しません。許可証番号は所持許可管理の「許可証共通情報」から入ります${data.permitProfile.certificateNumber ? `：${data.permitProfile.certificateNumber}` : "（未登録）"}。`, `The name is stored only on this device (and your synced account). Leave it blank to keep it off the heading. The permit number comes from the permit screen${data.permitProfile.certificateNumber ? `: ${data.permitProfile.certificateNumber}` : " (not set)"}.`)}</p></section>
    <section className="tracking-start"><header><h3>{text("台帳開始日", "Ledger start date")}</h3><span>{text("開始日前の射撃履歴は自動転記しません", "Earlier shooting history will not be added automatically")}</span></header><input type="date" value={data.trackingStartDate} onChange={(event) => onChange({ ...data, trackingStartDate: event.target.value })} /><p>{text("この日付の開始残弾を「入出庫・台帳」から登録してください。", "Add the opening balance for this date under Entries & ledger.")}</p></section>
    <section><header><h3>{text("帳簿の実包区分", "Ledger categories")}</h3><span>{text("例：12番・散", "e.g. 12 gauge shotshell")}</span></header><form onSubmit={addCategory}><select value={family} onChange={(event) => setFamily(event.target.value as AmmunitionFamily)}><option value="shot-shell">{text("散弾実包", "Shotshell")}</option><option value="rifle">{text("ライフル実包", "Rifle ammunition")}</option></select><input required placeholder={text("12番・散", "12 gauge shotshell")} value={categoryName} onChange={(event) => setCategoryName(event.target.value)} /><button>{text("＋ 登録", "+ Add")}</button></form><ul>{data.categories.map((item) => <li key={item.id}><span><small>{item.family === "rifle" ? text("ライフル実包", "Rifle ammunition") : text("散弾実包", "Shotshell")}</small><strong>{item.name}</strong></span><button onClick={() => deleteCategory(item.id)}>{text("削除", "Delete")}</button></li>)}</ul></section>
    <section><header><h3>{text("使用銃", "Firearms")}</h3><span>{text("所持許可管理と共通", "Shared with permit management")}</span></header><p className="firearm-management-note">{text("銃の追加・修正・更新期限は、履歴画面上部の「所持許可管理」で行います。", "Add or edit firearms and renewal dates in Firearm permit management above the history.")}</p><ul>{data.firearms.map((item) => <li key={item.id}><span><strong>{item.name}</strong><small>{item.identifier}</small></span></li>)}</ul></section>
    <section className="product-links"><header><h3>{text("商品名と帳簿区分の対応", "Product-to-category mapping")}</h3><span>{text("射撃セッションを自動転記します", "Automatically adds shooting sessions")}</span></header>{ammunitionNames.length === 0 ? <p>{text("実包の商品名がまだ登録されていません。", "No ammunition products have been saved.")}</p> : <ul>{ammunitionNames.map((name) => <li key={name}><strong>{name}</strong><select value={data.productLinks.find((item) => item.ammunitionName === name)?.categoryId ?? ""} onChange={(event) => linkProduct(name, event.target.value)}><option value="">{text("未分類", "Uncategorized")}</option>{data.categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></li>)}</ul>}</section>
  </div>;
}

type Rows = ReturnType<typeof buildLedgerRows>;
function LedgerTable({ data, rows, onAmountChange, onDelete }: { data: AmmunitionLedgerData; rows: Rows; onAmountChange: (id: string, value: string) => void; onDelete: (id: string) => void }) {
  const { text } = useLanguage();
  const firearms = new Map(data.firearms.map((item) => [item.id, item]));
  const categories = new Map(data.categories.map((item) => [item.id, item]));
  const entries = new Map(data.entries.map((item) => [item.id, item]));
  return <div className="ledger-table-wrap"><table className="ledger-table"><thead><tr><th>{text("年月日", "Date")}</th><th>{text("使用銃", "Firearm")}</th><th>{text("適用", "Description")}</th><th>{text("実包区分", "Category")}</th><th>{text("受", "In")}</th><th>{text("払", "Out")}</th><th>{text("残", "Balance")}</th><th>{text("合計", "Total")}</th><th>{text("金額", "Amount")}</th><th>{text("単価", "Unit price")}</th><th /></tr></thead><tbody>{rows.length === 0 ? <tr><td colSpan={11}>{text("台帳記録がありません。", "No ledger entries.")}</td></tr> : [...rows].reverse().map((row) => { const firearm = row.firearmId ? firearms.get(row.firearmId) : undefined; const entry = entries.get(row.id); const editableAmount = row.source === "manual" && !!entry && isPurchaseType(entry.type); return <tr key={row.id}><td>{row.date}</td><td>{firearm ? <>{firearm.name}<small>{firearm.identifier}</small></> : "—"}</td><td>{row.application}{row.source === "session" && <small>{text("射撃履歴から自動反映", "Added from shooting history")}</small>}</td><td>{categories.get(row.categoryId)?.name ?? text("不明", "Unknown")}</td><td>{row.signedQuantity > 0 ? row.quantity : ""}</td><td>{row.signedQuantity < 0 ? row.quantity : ""}</td><td>{row.balanceAfter[row.categoryId]}</td><td>{row.totalAfter}</td><td className="amount-cell">{editableAmount
              ? <input className="amount-input" type="number" min="0" inputMode="numeric" placeholder={text("未入力", "None")} value={entry?.totalAmount ?? ""} onChange={(event) => onAmountChange(row.id, event.target.value)} />
              : row.totalAmount === undefined ? "" : formatYen(row.totalAmount)}</td><td className="amount-cell">{row.unitPrice === undefined ? "" : formatUnitPrice(row.unitPrice)}</td><td>{row.source === "manual" && <button onClick={() => onDelete(row.id)}>{text("削除", "Delete")}</button>}</td></tr>; })}</tbody></table></div>;
}

type PrintItem = { kind: "carry"; date: string; balances: Record<string, number> } | { kind: "entry"; row: Rows[number] };

function PrintLedger({ data, rows, carryDate, carryBalances, period, printRef }: { data: AmmunitionLedgerData; rows: Rows; carryDate: string; carryBalances?: Record<string, number>; period: string; printRef: React.RefObject<HTMLDivElement | null> }) {
  const categoryChunks = Array.from({ length: Math.ceil(data.categories.length / 3) }, (_, index) => data.categories.slice(index * 3, index * 3 + 3));
  const firearms = new Map(data.firearms.map((item) => [item.id, item]));
  const ledgerHolder = [data.permitProfile.ownerName.trim() && `氏名：${data.permitProfile.ownerName.trim()}`, data.permitProfile.certificateNumber.trim() && `許可証番号：${data.permitProfile.certificateNumber.trim()}`].filter(Boolean).join("　");
  const items: PrintItem[] = [...(carryDate && carryBalances ? [{ kind: "carry" as const, date: carryDate, balances: carryBalances }] : []), ...rows.map((row) => ({ kind: "entry" as const, row }))];
  const rowPages = Array.from({ length: Math.max(1, Math.ceil(items.length / 12)) }, (_, index) => items.slice(index * 12, index * 12 + 12));
  return <div className="print-ledger" ref={printRef}>{categoryChunks.flatMap((categories, categoryPage) => rowPages.map((pageItems, rowPage) => <section className="print-page" key={`${categoryPage}-${rowPage}`}><div className="print-title"><h1>実包管理帳簿</h1>{ledgerHolder && <span className="print-owner">{ledgerHolder}</span>}<span>{period}</span></div><table><thead><tr><th rowSpan={3}>年</th><th rowSpan={3}>月</th><th rowSpan={3}>日</th><th rowSpan={3}>使用銃<br />（銃番号等）</th><th rowSpan={3}>適用</th>{categories.map((item) => <th colSpan={3} key={item.id}>{categoryTitle(item.family)}<br />適合実包（{item.name}）</th>)}<th rowSpan={3}>残弾合計<br />（個）</th></tr><tr>{categories.map((item) => <th colSpan={3} key={item.id}>受　　払　　残</th>)}</tr><tr>{categories.flatMap((item) => [<th key={`${item.id}-in`}>受</th>, <th key={`${item.id}-out`}>払</th>, <th key={`${item.id}-balance`}>残</th>])}</tr></thead><tbody>{pageItems.map((item) => {
    if (item.kind === "carry") {
      const [year, month, day] = item.date.split("-");
      const total = Object.values(item.balances).reduce((sum, value) => sum + value, 0);
      return <tr key="carry"><td>{Number(year)}</td><td>{Number(month)}</td><td>{Number(day)}</td><td /><td>繰越残弾</td>{categories.flatMap((category) => [<td key={`${category.id}-in`} />, <td key={`${category.id}-out`} />, <td key={`${category.id}-balance`}>{item.balances[category.id] || ""}</td>])}<td>{total}</td></tr>;
    }
    const row = item.row;
    const [year, month, day] = row.date.split("-");
    const firearm = row.firearmId ? firearms.get(row.firearmId) : undefined;
    return <tr key={row.id}><td>{Number(year)}</td><td>{Number(month)}</td><td>{Number(day)}</td><td>{firearm ? `${firearm.name} ${firearm.identifier}` : ""}</td><td>{row.application}</td>{categories.flatMap((category) => category.id === row.categoryId ? [<td key={`${category.id}-in`}>{row.signedQuantity > 0 ? row.quantity : ""}</td>, <td key={`${category.id}-out`}>{row.signedQuantity < 0 ? row.quantity : ""}</td>, <td key={`${category.id}-balance`}>{row.balanceAfter[category.id]}</td>] : [<td key={`${category.id}-in`} />, <td key={`${category.id}-out`} />, <td key={`${category.id}-balance`}>{row.balanceAfter[category.id] || ""}</td>])}<td>{row.totalAfter}</td></tr>;
  })}</tbody></table><footer>散弾実包は散弾・単弾の別を記載。サボット弾、スラッグ弾は単弾で記載。</footer></section>))}</div>;
}
