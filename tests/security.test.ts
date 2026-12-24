import { beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import * as s from "@/server/db/schema";
import type { DB } from "@/server/db";
import { buildContext, type Ctx } from "@/server/auth/context";
import { checkAllowedEmail } from "@/lib/email-policy";
import { requestOtp, verifyOtp, OTP_MAX_ATTEMPTS } from "@/server/auth/otp";
import { createEmployee, setAccountStatus } from "@/server/services/employees";
import { saveRole, setUserGrants, setUserRoles } from "@/server/services/access";
import { createDraft, publishSlip, readSlipPdf, getSlip } from "@/server/services/salary";
import { saveClaim, reviewClaim, markReimbursed, getClaim, canTransition } from "@/server/services/expenses";
import { createTicket, getTicket, listTickets } from "@/server/services/helpdesk";
import { applyLeave, getBalances, reviewLeave, adjustBalance } from "@/server/services/leave";
import { canReadFile, uploadFile } from "@/server/services/files";
import { parseReceiptText } from "@/server/services/receipt-parser";
import { ctxFor, createTestDb, branchId, SA, SA2 } from "./helpers";

let db: DB;
let sa: Ctx;
const ids: Record<string, string> = {};

async function addEmployee(name: string, email: string, branch: "DEL" | "BLR", roleKeys: string[] = []) {
  const roleIds = roleKeys.length ? (await db.select().from(s.roles).where(inArray(s.roles.key, roleKeys))).map((r) => r.id) : [];
  return createEmployee(sa, db, {
    fullName: name,
    officialEmail: email,
    personalEmail: null,
    phone: null,
    dateOfBirth: null,
    joiningDate: "2025-01-01",
    departmentId: null,
    designationId: null,
    employmentTypeId: null,
    reportingManagerId: null,
    branchId: await branchId(db, branch),
    address: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    emergencyContactRelation: null,
    roleIds,
    createAccount: true,
  });
}

// A 1x1 PNG; the trailing byte makes each upload a distinct file.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
let pngN = 0;
async function receipt(c: Ctx) {
  const f = await uploadFile(c, db, { data: Buffer.concat([PNG, Buffer.from([pngN++])]), name: `receipt-${pngN}.png`, declaredType: "image/png", category: "receipt" });
  return f.id;
}

const lines = (earn: string, ded: string) => ({
  earnings: [{ label: "Basic", amount: earn }],
  deductions: [{ label: "Professional tax", amount: ded }],
});

beforeAll(async () => {
  db = await createTestDb();
  sa = await ctxFor(db, SA, true);
  ids.alice = (await addEmployee("Test Alice", "test.alice@impetus-research.com", "DEL")).id;
  ids.bob = (await addEmployee("Test Bob", "test.bob@impetus-research.com", "BLR")).id;
  ids.hr = (await addEmployee("Test Hira", "test.hr@impetus-research.com", "DEL", ["hr"])).id;
});

describe("sign-in eligibility", () => {
  it("accepts only the company domain and the two named Superadmins", () => {
    expect(checkAllowedEmail("someone@impetus-research.com").ok).toBe(true);
    expect(checkAllowedEmail("  Admin@Impetus-Research.com ").ok).toBe(true);
    expect(checkAllowedEmail(SA2).ok).toBe(true);
    for (const bad of ["someone@gmail.com", "x@impetus-research.com.evil.io", "x@sub.impetus-research.com", "x@impetus-research.co", "a b@impetus-research.com", "x@impetus-researchXcom"]) {
      expect(checkAllowedEmail(bad).ok, bad).toBe(false);
    }
  });

  it("does not send a code to an unknown company address, but answers the same way", async () => {
    const sent: string[] = [];
    const r = await requestOtp(db, "nobody.here@impetus-research.com", "login", "10.0.0.1", async (to) => sent.push(to));
    expect(r.ok).toBe(true);
    expect(sent).toEqual([]);
    expect(await db.query.otpChallenges.findFirst({ where: eq(s.otpChallenges.email, "nobody.here@impetus-research.com") })).toBeUndefined();
  });

  it("rejects an outside domain before doing anything", async () => {
    const r = await requestOtp(db, "attacker@gmail.com", "login", "10.0.0.2", async () => undefined);
    expect(r.ok).toBe(false);
  });
});

describe("one-time codes", () => {
  it("delivers a working code once, enforces the cooldown, and never accepts it twice", async () => {
    let code = "";
    const deliver = async (_to: string, m: { text?: string; html: string }) => {
      code = /(\d{6})/.exec(m.text ?? m.html)![1];
    };
    const r = await requestOtp(db, "test.alice@impetus-research.com", "login", "10.0.0.3", deliver);
    expect(r.ok).toBe(true);
    const again = await requestOtp(db, "test.alice@impetus-research.com", "login", "10.0.0.3", deliver);
    expect(again.ok).toBe(false);
    const ok = await verifyOtp(db, "test.alice@impetus-research.com", code, "login");
    expect(ok.ok).toBe(true);
    const replay = await verifyOtp(db, "test.alice@impetus-research.com", code, "login");
    expect(replay.ok).toBe(false);
  });

  it("locks a code after too many wrong guesses", async () => {
    let code = "";
    await db.delete(s.otpChallenges);
    await requestOtp(db, "test.bob@impetus-research.com", "login", "10.0.0.4", async (_t, m) => {
      code = /(\d{6})/.exec(m.text ?? m.html)![1];
    });
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) expect((await verifyOtp(db, "test.bob@impetus-research.com", wrong, "login")).ok).toBe(false);
    expect((await verifyOtp(db, "test.bob@impetus-research.com", code, "login")).ok).toBe(false);
  });

  it("rejects an expired code", async () => {
    let code = "";
    await db.delete(s.otpChallenges);
    await requestOtp(db, "test.hr@impetus-research.com", "login", "10.0.0.5", async (_t, m) => {
      code = /(\d{6})/.exec(m.text ?? m.html)![1];
    });
    await db.update(s.otpChallenges).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(s.otpChallenges.email, "test.hr@impetus-research.com"));
    expect((await verifyOtp(db, "test.hr@impetus-research.com", code, "login")).ok).toBe(false);
  });

  it("limits how many codes one address can request in an hour", async () => {
    await db.delete(s.otpChallenges);
    let last = { ok: true } as { ok: boolean };
    for (let i = 0; i < 8; i++) {
      await db.update(s.otpChallenges).set({ createdAt: new Date(Date.now() - 120_000) });
      last = await requestOtp(db, "test.alice@impetus-research.com", "login", `10.1.0.${i}`, async () => undefined);
    }
    expect(last.ok).toBe(false);
  });

  it("refuses sign-in for a deactivated account", async () => {
    await setAccountStatus(sa, db, ids.bob, false);
    await db.delete(s.otpChallenges);
    const sent: string[] = [];
    await requestOtp(db, "test.bob@impetus-research.com", "login", "10.0.0.9", async (to) => sent.push(to));
    expect(sent).toEqual([]);
    await setAccountStatus(sa, db, ids.bob, true);
  });
});

describe("Superadmin protections", () => {
  it("can't create a role called Superadmin, and nobody else can create roles", async () => {
    await expect(saveRole(sa, db, { name: "Super Admin", description: null, permissions: [] })).rejects.toThrow();
    const hr = await ctxFor(db, "test.hr@impetus-research.com", true);
    await expect(saveRole(hr, db, { name: "Helpers", description: null, permissions: ["leave.view"] })).rejects.toThrow();
  });

  it("requires a fresh OTP for role changes even for a Superadmin", async () => {
    const stale = await ctxFor(db, SA, false);
    await expect(saveRole(stale, db, { name: "Readers", description: null, permissions: ["employees.view"] })).rejects.toThrow();
  });

  it("never makes a company account a Superadmin, whatever roles it holds", async () => {
    const adminRole = await db.query.roles.findFirst({ where: eq(s.roles.key, "admin") });
    const hrUser = await db.query.users.findFirst({ where: eq(s.users.email, "test.hr@impetus-research.com") });
    await setUserRoles(sa, db, hrUser!.id, [{ roleId: adminRole!.id, branchIds: null }]);
    const c = (await buildContext(db, hrUser!.id))!;
    expect(c.isSuperadmin).toBe(false);
    expect(c.perms.has("stamp.apply" as never)).toBe(false);
    // Restore HR
    const hrRole = await db.query.roles.findFirst({ where: eq(s.roles.key, "hr") });
    await setUserRoles(sa, db, hrUser!.id, [{ roleId: hrRole!.id, branchIds: null }]);
  });

  it("can't change a Superadmin's own access", async () => {
    const other = await db.query.users.findFirst({ where: eq(s.users.email, SA2) });
    await expect(setUserGrants(sa, db, other!.id, [{ permission: "leave.view", allow: false, branchIds: null }])).rejects.toThrow();
  });
});

describe("custom roles", () => {
  it("grants exactly what the role allows, scoped to an office", async () => {
    const role = await saveRole(sa, db, { name: "Delhi leave desk", description: null, permissions: ["leave.view", "leave.approve"] });
    const u = await db.query.users.findFirst({ where: eq(s.users.email, "test.alice@impetus-research.com") });
    const del = await branchId(db, "DEL");
    const blr = await branchId(db, "BLR");
    await setUserRoles(sa, db, u!.id, [{ roleId: role.id, branchIds: [del] }]);
    const c = (await buildContext(db, u!.id))!;
    const { can } = await import("@/server/auth/context");
    expect(can(c, "leave.approve", del)).toBe(true);
    expect(can(c, "leave.approve", blr)).toBe(false);
    expect(can(c, "salary.view")).toBe(false);
    await setUserRoles(sa, db, u!.id, []);
  });
});

describe("salary slips", () => {
  it("adds up exactly and blocks a second slip for the same month", async () => {
    const slip = await createDraft(sa, db, { employeeId: ids.alice, periodYear: 2026, periodMonth: 10, ...lines("45000.50", "200.25"), issueDate: "2026-11-01", notes: null });
    expect(slip.totalEarnings).toBe("45000.50");
    expect(slip.netPay).toBe("44800.25");
    await expect(createDraft(sa, db, { employeeId: ids.alice, periodYear: 2026, periodMonth: 10, ...lines("1", "0"), issueDate: "2026-11-01", notes: null })).rejects.toThrow();
    ids.slip = slip.id;
  });

  it("keeps stamp and signature away from people without the permission", async () => {
    const hr = await ctxFor(db, "test.hr@impetus-research.com");
    await expect(publishSlip(hr, db, ids.slip, { applyStamp: true, applySignature: false, confirmOfficial: true, email: "none", emailAt: null })).rejects.toThrow(/stamp/i);
    await expect(publishSlip(hr, db, ids.slip, { applyStamp: false, applySignature: true, confirmOfficial: true, email: "none", emailAt: null })).rejects.toThrow(/signature/i);
  });

  it("needs explicit confirmation, then logs the stamp and signature use", async () => {
    await expect(publishSlip(sa, db, ids.slip, { applyStamp: true, applySignature: true, confirmOfficial: false, email: "none", emailAt: null })).rejects.toThrow();
    await publishSlip(sa, db, ids.slip, { applyStamp: true, applySignature: true, confirmOfficial: true, email: "none", emailAt: null });
    const uses = await db.select().from(s.assetUsageLog).where(eq(s.assetUsageLog.documentId, ids.slip));
    expect(uses.length).toBe(2);
    expect(uses.every((u) => u.employeeId === ids.alice && u.userId === sa.user.id)).toBe(true);
  });

  it("lets the employee read their own published slip and nobody else's", async () => {
    const alice = await ctxFor(db, "test.alice@impetus-research.com");
    const bob = await ctxFor(db, "test.bob@impetus-research.com");
    expect(await readSlipPdf(alice, db, ids.slip)).toBeTruthy();
    expect(await readSlipPdf(bob, db, ids.slip)).toBeNull();
    expect(await getSlip(bob, db, ids.slip)).toBeFalsy();
    const slip = await db.query.salarySlips.findFirst({ where: eq(s.salarySlips.id, ids.slip) });
    expect(await canReadFile(bob, db, slip!.pdfFileId!)).toBe(false);
    expect(await canReadFile(alice, db, slip!.pdfFileId!)).toBe(true);
  });
});

describe("leave balances", () => {
  it("deducts approved days, skips holidays and weekends, and refuses more than is left", async () => {
    const cl = await db.query.leaveTypes.findFirst({ where: eq(s.leaveTypes.code, "CL") });
    const year = (await getBalances(db, ids.alice, "2027-01-04")).find((b) => b.leaveTypeId === cl!.id)!.year;
    await adjustBalance(sa, db, { employeeId: ids.alice, leaveTypeId: cl!.id, year, allocatedOverride: "3", carriedForward: "0", adjustment: "0", reason: "test" });
    const alice = await ctxFor(db, "test.alice@impetus-research.com");
    // Fri 1 Jan 2027 is a holiday in Delhi; Sat/Sun are weekly offs; Mon 4 Jan is a working day.
    const req = await applyLeave(alice, db, { leaveTypeId: cl!.id, startDate: "2027-01-01", endDate: "2027-01-04", startSession: "full", endSession: "full", reason: "test", attachmentFileId: null });
    expect(Number(req.days)).toBeLessThanOrEqual(2);
    await reviewLeave(sa, db, req.id, "approve", null);
    const after = (await getBalances(db, ids.alice, "2027-01-04")).find((b) => b.leaveTypeId === cl!.id)!;
    expect(after.used).toBe(Number(req.days));
    expect(after.available).toBe(3 - Number(req.days));
    await expect(applyLeave(alice, db, { leaveTypeId: cl!.id, startDate: "2027-01-11", endDate: "2027-01-15", startSession: "full", endSession: "full", reason: "too long", attachmentFileId: null })).rejects.toThrow();
  });
});

describe("leave carry-forward", () => {
  it("rolls unused days into the next year up to the limit, unless HR set a figure", async () => {
    const el = await db.query.leaveTypes.findFirst({ where: eq(s.leaveTypes.code, "EL") });
    await db.update(s.leaveTypes).set({ carryForwardMax: "5", resetMonth: 1 }).where(eq(s.leaveTypes.id, el!.id));
    await adjustBalance(sa, db, { employeeId: ids.bob, leaveTypeId: el!.id, year: 2026, allocatedOverride: "8", carriedForward: "0", adjustment: "0", reason: "test" });
    const next = (await getBalances(db, ids.bob, "2027-02-01")).find((b) => b.leaveTypeId === el!.id)!;
    expect(next.carriedForward).toBe(5);
    await adjustBalance(sa, db, { employeeId: ids.bob, leaveTypeId: el!.id, year: 2027, allocatedOverride: null, carriedForward: "2", adjustment: "0", reason: "HR decision" });
    const fixed = (await getBalances(db, ids.bob, "2027-02-01")).find((b) => b.leaveTypeId === el!.id)!;
    expect(fixed.carriedForward).toBe(2);
  });
});

describe("expenses", () => {
  it("parses receipts conservatively and leaves gaps empty", () => {
    const r = parseReceiptText("BLUE TOKAI COFFEE\nInvoice No: BT-48213\nDate: 12/11/2026\nCGST 20.00\nSGST 20.00\nTotal 840.00");
    expect(r.totalAmount).toBe("840.00");
    expect(r.invoiceNumber).toBe("BT-48213");
    const empty = parseReceiptText("");
    expect(empty.totalAmount).toBeNull();
    expect(empty.transactionDate).toBeNull();
  });

  it("allows only legal status changes", () => {
    expect(canTransition("submitted", "approved")).toBe(true);
    expect(canTransition("approved", "reimbursed")).toBe(true);
    expect(canTransition("reimbursed", "reimbursed")).toBe(false);
    expect(canTransition("rejected", "approved")).toBe(false);
    expect(canTransition("draft", "reimbursed")).toBe(false);
  });

  it("blocks self-approval, double payment and other people's claims", async () => {
    const cat = await db.query.expenseCategories.findFirst();
    const alice = await ctxFor(db, "test.alice@impetus-research.com");
    const bob = await ctxFor(db, "test.bob@impetus-research.com");
    const claim = await saveClaim(alice, db, null, { title: "Cab", categoryId: cat!.id, amount: "350", transactionDate: "2026-12-01", merchant: null, purpose: "Client visit", projectRef: null, invoiceNumber: null, taxAmount: null, gstin: null, attachmentFileIds: [await receipt(alice)] }, true);
    expect(await getClaim(bob, db, claim.id)).toBeFalsy();
    await expect(reviewClaim(alice, db, claim.id, { decision: "approve", approvedAmount: null, note: null } as never)).rejects.toThrow();
    await reviewClaim(sa, db, claim.id, { decision: "approve", approvedAmount: null, note: null } as never);
    await markReimbursed(sa, db, claim.id, { paymentDate: "2026-12-05", paymentReference: "UTR1" });
    await expect(markReimbursed(sa, db, claim.id, { paymentDate: "2026-12-06", paymentReference: "UTR2" })).rejects.toThrow();
  });

  it("flags a second claim that looks like the same expense", async () => {
    const cat = await db.query.expenseCategories.findFirst();
    const alice = await ctxFor(db, "test.alice@impetus-research.com");
    const input = { title: "Lunch", categoryId: cat!.id, amount: "500", transactionDate: "2026-12-02", merchant: "Cafe", purpose: "Team", projectRef: null, invoiceNumber: "INV-9", taxAmount: null, gstin: null, attachmentFileIds: [] };
    await saveClaim(alice, db, null, { ...input, attachmentFileIds: [await receipt(alice)] }, true);
    const second = await saveClaim(alice, db, null, { ...input, attachmentFileIds: [await receipt(alice)] }, true);
    const row = await db.query.expenseClaims.findFirst({ where: eq(s.expenseClaims.id, second.id) });
    expect(row!.possibleDuplicateOf).toBeTruthy();
  });
});

describe("confidential grievances", () => {
  it("hides a complaint from the person it names, even a Superadmin, and from ordinary HR", async () => {
    const alice = await ctxFor(db, "test.alice@impetus-research.com");
    const t = await createTicket(alice, db, { category: "grievance", subject: "About a manager", description: "Fictional", priority: "normal", attachmentFileIds: [], concernsUserIds: [sa.user.id], designatedReviewerId: null });
    expect(await getTicket(sa, db, t.id)).toBeNull();
    const hr = await ctxFor(db, "test.hr@impetus-research.com");
    expect(await getTicket(hr, db, t.id)).toBeNull();
    expect((await listTickets(hr, db, "queue")).some((x) => x.id === t.id)).toBe(false);
    const sa2 = await ctxFor(db, SA2);
    expect((await getTicket(sa2, db, t.id))?.access).toBe("handler");
    expect((await getTicket(alice, db, t.id))?.access).toBe("raiser");
  });

  it("refuses to send a complaint nobody is left to read", async () => {
    const alice = await ctxFor(db, "test.alice@impetus-research.com");
    const sa2 = await db.query.users.findFirst({ where: eq(s.users.email, SA2) });
    await expect(
      createTicket(alice, db, { category: "grievance", subject: "x", description: "x", priority: "normal", attachmentFileIds: [], concernsUserIds: [sa.user.id, sa2!.id], designatedReviewerId: null }),
    ).rejects.toThrow(/designated reviewer/i);
  });
});
