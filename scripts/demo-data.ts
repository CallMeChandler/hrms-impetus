/**
 * Fills a DEVELOPMENT database with clearly fictional people and activity so the dashboards and
 * charts have something to show. Refuses to run in production.
 *   npm run db:demo
 *
 * Every person created is named "Demo …" with an email like demo.employee01@impetus-research.com.
 * Accounts are created inactive, so nobody can sign in as them and no email is ever sent to them.
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();

const FIRST = ["Aarav", "Diya", "Kabir", "Meera", "Rohan", "Sana", "Vikram", "Isha", "Arjun", "Nisha", "Tara", "Dev"];
const LAST = ["Mehta", "Rao", "Kapoor", "Iyer", "Gupta", "Nair", "Singh", "Das", "Joshi", "Menon", "Bose", "Khan"];

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Demo data is for development databases only.");
  const { getDb, closeDb } = await import("../src/server/db");
  const s = await import("../src/server/db/schema");
  const { eq, like } = await import("drizzle-orm");
  const { addDays, eachDay, todayIn, weekdayOf } = await import("../src/lib/dates");
  const { holidayDatesForBranch } = await import("../src/server/services/holidays");
  const db = await getDb();

  const existing = await db.select({ id: s.employees.id }).from(s.employees).where(like(s.employees.officialEmail, "demo.employee%"));
  if (existing.length) {
    console.log(`Demo data already present (${existing.length} people). Nothing to do.`);
    await closeDb();
    return;
  }

  const branches = await db.select().from(s.branches);
  const depts = await db.select().from(s.departments);
  const designations = await db.select().from(s.designations);
  const employeeRole = await db.query.roles.findFirst({ where: eq(s.roles.key, "employee") });
  const leaveTypes = await db.select().from(s.leaveTypes);
  const cats = await db.select().from(s.expenseCategories);
  const today = todayIn();
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

  const people: { id: string; branchId: string; joiningDate: string }[] = [];
  for (let i = 0; i < 12; i++) {
    const branch = branches[i % branches.length];
    const n = String(i + 1).padStart(2, "0");
    const joiningDate = addDays(today, -Math.floor(60 + rand() * 900));
    const [e] = await db
      .insert(s.employees)
      .values({
        employeeCode: `DEMO_${branch.code}_${n}`,
        fullName: `Demo ${FIRST[i]} ${LAST[i]}`,
        officialEmail: `demo.employee${n}@impetus-research.com`,
        joiningDate,
        dateOfBirth: `19${90 + (i % 9)}-${String((i % 12) + 1).padStart(2, "0")}-${String(5 + i).padStart(2, "0")}`,
        branchId: branch.id,
        departmentId: depts.length ? pick(depts).id : null,
        designationId: designations.length ? pick(designations).id : null,
      })
      .returning();
    const [u] = await db.insert(s.users).values({ email: e.officialEmail, displayName: e.fullName, employeeId: e.id, status: "inactive" }).returning();
    if (employeeRole) await db.insert(s.userRoles).values({ userId: u.id, roleId: employeeRole.id });
    people.push({ id: e.id, branchId: branch.id, joiningDate });
  }

  // Attendance for the last 75 days, on each office's working days.
  const from = addDays(today, -75);
  const yesterday = addDays(today, -1);
  let records = 0;
  for (const b of branches) {
    const hol = await holidayDatesForBranch(db, b.id, from, yesterday);
    const days = eachDay(from, yesterday).filter((d) => b.workingDays.includes(weekdayOf(d)) && !hol.has(d));
    for (const p of people.filter((x) => x.branchId === b.id)) {
      for (const d of days) {
        if (d < p.joiningDate) continue;
        const r = rand();
        const status = r < 0.04 ? "absent" : "present";
        const late = status === "present" && rand() < 0.12;
        const inMin = 9 * 60 + 15 + (late ? 20 + Math.floor(rand() * 40) : Math.floor(rand() * 15) - 10);
        const worked = status === "present" ? 8 * 60 + Math.floor(rand() * 90) : null;
        const at = (m: number) => new Date(`${d}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00+05:30`);
        await db.insert(s.attendanceRecords).values({
          employeeId: p.id,
          date: d,
          status,
          workMode: status === "present" && rand() < 0.2 ? "wfh" : "office",
          isLate: late,
          checkInAt: status === "present" ? at(inMin) : null,
          checkOutAt: status === "present" ? at(inMin + (worked ?? 0)) : null,
          workedMinutes: worked,
          source: "manual",
          note: "Demo data",
        }).onConflictDoNothing();
        records++;
      }
    }
  }

  // A few approved leaves in the past, marked on the attendance too.
  const paidTypes = leaveTypes.filter((t) => !t.unlimited);
  for (const p of people.slice(0, 8)) {
    const t = pick(paidTypes.length ? paidTypes : leaveTypes);
    const start = addDays(today, -Math.floor(5 + rand() * 60));
    const end = addDays(start, Math.floor(rand() * 2));
    if (start < p.joiningDate) continue;
    const days = eachDay(start, end).filter((d) => weekdayOf(d) !== 0 && weekdayOf(d) !== 6);
    if (!days.length) continue;
    await db.insert(s.leaveRequests).values({ employeeId: p.id, leaveTypeId: t.id, startDate: start, endDate: end, days: String(days.length), reason: "Demo data", status: "approved", reviewedAt: new Date() });
    for (const d of days) {
      await db
        .insert(s.attendanceRecords)
        .values({ employeeId: p.id, date: d, status: "leave", source: "manual", note: "Demo data" })
        .onConflictDoUpdate({ target: [s.attendanceRecords.employeeId, s.attendanceRecords.date], set: { status: "leave", checkInAt: null, checkOutAt: null, workedMinutes: null, isLate: false } });
    }
  }

  // Expense claims across the last three months.
  const states = ["submitted", "approved", "reimbursed", "reimbursed", "rejected"] as const;
  for (let i = 0; i < 18; i++) {
    const p = pick(people);
    const status = pick([...states]);
    const amount = (200 + Math.floor(rand() * 4800)).toFixed(2);
    const date = addDays(today, -Math.floor(3 + rand() * 85));
    await db.insert(s.expenseClaims).values({
      refNo: `DEMO/EXP/${String(i + 1).padStart(3, "0")}`,
      employeeId: p.id,
      categoryId: pick(cats).id,
      title: "Demo expense",
      amount,
      transactionDate: date,
      merchant: "Demo merchant",
      purpose: "Demo data",
      status,
      approvedAmount: status === "approved" || status === "reimbursed" ? amount : null,
      submittedAt: new Date(`${date}T12:00:00+05:30`),
      reimbursedAt: status === "reimbursed" ? new Date(`${addDays(date, 6)}T12:00:00+05:30`) : null,
      paymentDate: status === "reimbursed" ? addDays(date, 6) : null,
      paymentReference: status === "reimbursed" ? "DEMO-PAYMENT" : null,
    });
  }

  console.log(`Created 12 demo people, ${records} attendance days, leave and 18 expense claims.`);
  await closeDb();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
