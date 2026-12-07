import { describe, expect, it } from "vitest";
import { buildLedgerCsvFile, buildLedgerCsvRows, buildLedgerCsvText, escapeCsvField } from "./ledgerCsv";
import { buildLedgerRows } from "./ammunitionLedger";
import type { AmmunitionLedgerData } from "../domain/ammunition";

const data: AmmunitionLedgerData = {
  trackingStartDate: "",
  permitProfile: { ownerName: "", certificateNumber: "", originalIssueDate: "", issueDate: "" },
  categories: [{ id: "c1", name: "12番・散", family: "shot-shell" }],
  firearms: [{ id: "f1", name: "ベレッタ 686", identifier: "A1234" }],
  productLinks: [],
  entries: [
    { id: "e1", date: "2026-01-10", type: "acquisition", categoryId: "c1", quantity: 250, totalAmount: 12500, application: "〇〇銃砲店で購入", createdAt: "2026-01-10T00:00:00.000Z" },
    { id: "e2", date: "2026-01-20", type: "consumption", categoryId: "c1", quantity: 75, firearmId: "f1", application: "伊勢原・標的射撃", createdAt: "2026-01-20T00:00:00.000Z" },
  ],
};

describe("実包管理帳簿のCSV出力", () => {
  it("受・払・残と金額・単価を1行ずつ出す", () => {
    const rows = buildLedgerCsvRows(buildLedgerRows(data, []), data);
    expect(rows[0]).toEqual(["2026-01-10", "", "", "〇〇銃砲店で購入", "12番・散", "250", "", "250", "250", "12500", "50.0", "手入力"]);
    expect(rows[1]).toEqual(["2026-01-20", "ベレッタ 686", "A1234", "伊勢原・標的射撃", "12番・散", "", "75", "175", "175", "", "", "手入力"]);
  });

  it("見出し行を付け、CRLFで区切る", () => {
    const csv = buildLedgerCsvText(buildLedgerRows(data, []), data);
    const lines = csv.split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("年月日,使用銃,銃番号,適用,実包区分,受,払,残,残弾合計,金額,単価,記録元");
  });

  it("カンマ・引用符・数式を安全に包む", () => {
    expect(escapeCsvField("伊勢原,標的")).toBe('"伊勢原,標的"');
    expect(escapeCsvField('12"番')).toBe('"12""番"');
    expect(escapeCsvField("=1+1")).toBe("'=1+1");
    expect(escapeCsvField("12番・散")).toBe("12番・散");
  });

  it("ExcelがUTF-8と判定できるようBOMを付ける", async () => {
    const file = buildLedgerCsvFile("年月日", "実包管理帳簿_20260101.csv");
    expect(file.name).toBe("実包管理帳簿_20260101.csv");
    expect(file.type).toContain("text/csv");
    // text() はUTF-8デコード時にBOMを取り除くので、バイト列で確かめる。
    const bytes = new Uint8Array(await file.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });
});
