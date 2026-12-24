import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, beforeAll } from "vitest";
import { parseHolidayWorkbook, resolveWeekday } from "@/server/services/holiday-import";
import { holidayDatesForBranch, listHolidays } from "@/server/services/holidays";
import { createTestDb, branchId } from "./helpers";
import type { DB } from "@/server/db";

const FILE = path.resolve(__dirname, "../seed-data/LIST OF HOLIDAYS _2027.xlsx");

describe("holiday workbook parsing", () => {
  it("uses the Year column and flags weekday mismatches", async () => {
    const sheets = await parseHolidayWorkbook(await readFile(FILE));
    const y27 = sheets.find((s) => s.name === "Holiday Calendar 2027")!;
    expect(y27.rows).toHaveLength(20);
    const ny = y27.rows.find((r) => r.name === "New Year's Day")!;
    expect(ny.date).toBe("2027-01-01");
    expect(ny.warnings).toEqual([]);
    const pongal = y27.rows.find((r) => r.name === "Pongal")!;
    expect(pongal.branches).toEqual({ BLR: true, DEL: false });
    const bakrid = y27.rows.find((r) => r.name.startsWith("Bakrid"))!;
    expect(bakrid.date).toBe("2027-04-17");
    expect(bakrid.warnings.join(" ")).toMatch(/Monday.*Saturday/);
    const gandhi = y27.rows.find((r) => r.name.startsWith("Mahatma"))!;
    expect(gandhi.warnings).toEqual([]); // "Sturday" is resolved to Saturday
    expect(y27.notes.join(" ")).toMatch(/Year column was used/);
  });

  it("resolves weekday typos", () => {
    expect(resolveWeekday("Sturday")).toBe(6);
    expect(resolveWeekday("Mon")).toBe(1);
    expect(resolveWeekday("Holiday")).toBeNull();
  });
});

describe("branch-specific holiday calendars", () => {
  let db: DB;
  beforeAll(async () => {
    db = await createTestDb();
  });

  it("keeps Delhi and Bengaluru holidays separate", async () => {
    const del = await branchId(db, "DEL");
    const blr = await branchId(db, "BLR");
    const delDates = await holidayDatesForBranch(db, del, "2027-01-01", "2027-12-31");
    const blrDates = await holidayDatesForBranch(db, blr, "2027-01-01", "2027-12-31");
    expect(blrDates.get("2027-01-15")).toBe("Pongal");
    expect(delDates.has("2027-01-15")).toBe(false);
    expect(delDates.get("2027-08-25")).toBe("Janamastami");
    expect(blrDates.has("2027-08-25")).toBe(false);
    expect(delDates.get("2027-01-26")).toBe("Republic Day");
    expect(blrDates.get("2027-01-26")).toBe("Republic Day");
  });

  it("marks inconsistent source rows for review and skips rows without branches", async () => {
    const all = await listHolidays(db, { from: "2026-01-01", to: "2027-12-31" });
    const bakrid = all.find((h) => h.date === "2027-04-17")!;
    expect(bakrid.reviewNote).toMatch(/Saturday/);
    // 2026 "Diwali/Deepawali" row has no branch marks in the workbook: not imported.
    expect(all.find((h) => h.date === "2026-11-08")).toBeUndefined();
    expect(all.find((h) => h.date === "2026-12-25")?.name).toBe("Christmas");
  });
});
