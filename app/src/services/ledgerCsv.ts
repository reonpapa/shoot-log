/**
 * 実包管理帳簿をCSVで書き出す。
 * 表計算ソフトで集計し直せるように、1行＝1記録の素のまま（通貨記号や桁区切りなし）で出力する。
 * ExcelでもUTF-8と判定されるようBOMを付ける。
 */
import type { AmmunitionLedgerData } from "../domain/ammunition";
import type { CalculatedLedgerRow } from "./ammunitionLedger";

export const ledgerCsvHeaders = {
  ja: ["年月日", "使用銃", "銃番号", "適用", "実包区分", "受", "払", "残", "残弾合計", "金額", "単価", "記録元"],
  en: ["Date", "Firearm", "Firearm ID", "Description", "Category", "In", "Out", "Balance", "Total balance", "Amount", "Unit price", "Source"],
} as const;

/** 表計算ソフトが数式として解釈しないように守りつつ、CSVの1項目として整える。 */
export function escapeCsvField(value: string): string {
  const guarded = /^[=+@]/.test(value) ? `'${value}` : value;
  return /["\n\r,]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}

/** 帳簿の計算済み行を、CSVの各セル（文字列）へ変換する。 */
export function buildLedgerCsvRows(rows: CalculatedLedgerRow[], data: AmmunitionLedgerData, english = false): string[][] {
  const categories = new Map(data.categories.map((item) => [item.id, item.name]));
  const firearms = new Map(data.firearms.map((item) => [item.id, item]));
  return rows.map((row) => {
    const firearm = row.firearmId ? firearms.get(row.firearmId) : undefined;
    return [
      row.date,
      firearm?.name ?? "",
      firearm?.identifier ?? "",
      row.application,
      categories.get(row.categoryId) ?? (english ? "Unknown" : "不明"),
      row.signedQuantity > 0 ? String(row.quantity) : "",
      row.signedQuantity < 0 ? String(row.quantity) : "",
      String(row.balanceAfter[row.categoryId] ?? 0),
      String(row.totalAfter),
      row.totalAmount === undefined ? "" : String(Math.round(row.totalAmount)),
      row.unitPrice === undefined ? "" : row.unitPrice.toFixed(1),
      row.source === "manual" ? (english ? "Manual" : "手入力") : (english ? "Shooting history" : "射撃履歴"),
    ];
  });
}

/** CSV本文を組み立てる。改行はCRLF（Excel向け）。 */
export function buildLedgerCsvText(rows: CalculatedLedgerRow[], data: AmmunitionLedgerData, english = false): string {
  const header = english ? ledgerCsvHeaders.en : ledgerCsvHeaders.ja;
  const lines = [[...header], ...buildLedgerCsvRows(rows, data, english)];
  return lines.map((line) => line.map((field) => escapeCsvField(field)).join(",")).join("\r\n");
}

/** ExcelがUTF-8として読めるようにBOM付きで包む。 */
export function buildLedgerCsvFile(text: string, fileName: string): File {
  return new File(["﻿", text], fileName, { type: "text/csv;charset=utf-8" });
}
