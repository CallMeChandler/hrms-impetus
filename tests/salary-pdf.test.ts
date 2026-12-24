import { existsSync } from "node:fs";
import { writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderSalarySlip } from "@/server/pdf/salary-slip";
import { computeSalaryTotals } from "@/lib/money";
import { COMPANY_DEFAULTS, REFERENCE_SLIP_DEDUCTIONS, REFERENCE_SLIP_EARNINGS } from "@/server/db/defaults";

// The official stamp and signature are private and never committed. When they are on disk the
// test renders with them; otherwise it renders the dashed placeholders in their place.
const ASSETS = path.resolve(__dirname, "../private/official-assets");
async function asset(name: string) {
  const file = path.join(ASSETS, name);
  return existsSync(file) ? new Uint8Array(await readFile(file)) : null;
}

describe("salary slip PDF", () => {
  it("adds up the slip and renders it in the reference layout", async () => {
    // Made-up figures for a fictional employee.
    const amounts = ["30000", "15000", "2500", "500", "12000", "", "0"];
    const earnings = REFERENCE_SLIP_EARNINGS.map((l, i) => ({ ...l, amount: amounts[i] }));
    const deductions = REFERENCE_SLIP_DEDUCTIONS.map((l, i) => ({ ...l, amount: ["2000", "2000", "0", "", ""][i] }));
    const t = computeSalaryTotals(earnings, deductions);
    expect(t).toEqual({ totalEarnings: "60000.00", totalDeductions: "2000.00", netPay: "58000.00" });
    const pdf = await renderSalarySlip({
      company: COMPANY_DEFAULTS,
      employeeName: "Test Employee",
      employeeCode: "IR_DEL_99",
      designation: "Research Analyst",
      periodYear: 2026,
      periodMonth: 2,
      earnings,
      deductions,
      ...t,
      issueDate: "2026-03-01",
      refNo: "IR/SAL/2026/0001",
      revision: 1,
      showLogo: false,
      draft: false,
      stampPng: await asset("stamp.png"),
      signaturePng: await asset("signature.png"),
      placeholders: { stamp: true, signature: true },
    });
    expect(pdf.byteLength).toBeGreaterThan(10_000);
    if (process.env.SLIP_OUT) await writeFile(process.env.SLIP_OUT, pdf);
  });
});
