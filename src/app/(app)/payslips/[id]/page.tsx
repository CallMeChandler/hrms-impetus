import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/server/auth/session";
import { getDb } from "@/server/db";
import { can, isSelf } from "@/server/auth/context";
import { getSlip, listTemplates, slipEmployeeOptions, slipVersions } from "@/server/services/salary";
import { activeAssetAvailability } from "@/server/services/official-assets";
import { getSetting } from "@/server/services/settings";
import { smtpConfigured } from "@/server/env";
import { Badge, Card, CardHeader, PageHeader, StatusBadge } from "@/components/ui/primitives";
import { MONTHS, formatDate, formatDateTime } from "@/lib/dates";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PublishedActions, SlipEditor } from "../slip-editor";

export const metadata = { title: "Salary slip" };

export default async function SlipPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireContext();
  const db = await getDb();
  if (!(await getSetting(db, "modules")).salary) notFound();
  const found = await getSlip(ctx, db, id);
  if (!found) notFound();
  const { slip, employee, admin } = found;
  const period = `${MONTHS[slip.periodMonth - 1]} ${slip.periodYear}`;
  const own = isSelf(ctx, employee.id);

  if (slip.status === "draft" && admin && can(ctx, "salary.edit", employee.branchId)) {
    const [employees, templates, avail, mail] = await Promise.all([slipEmployeeOptions(ctx, db), listTemplates(ctx, db), activeAssetAvailability(db), getSetting(db, "mail")]);
    const opts = employees.some((e) => e.id === employee.id) ? employees : [...employees, { id: employee.id, fullName: employee.fullName, employeeCode: employee.employeeCode, designation: slip.designation, branchId: employee.branchId, status: employee.status }];
    const canPublish = can(ctx, "salary.publish", employee.branchId) && (!own || ctx.isSuperadmin);
    return (
      <>
        <PageHeader
          title={`${slip.employeeName}, ${period}`}
          description={`Draft ${slip.refNo}${slip.revision > 1 ? `, revision ${slip.revision}` : ""}`}
          back={{ href: "/payslips", label: "Salary slips" }}
        />
        <SlipEditor
          employees={opts.map((e) => ({ id: e.id, fullName: e.fullName, employeeCode: e.employeeCode, designation: e.designation }))}
          templates={templates.map((t) => ({ id: t.id, name: t.name, earnings: t.earnings, deductions: t.deductions }))}
          publish={
            canPublish
              ? {
                  id: slip.id,
                  employeeName: slip.employeeName,
                  canStamp: can(ctx, "stamp.apply"),
                  canSign: can(ctx, "signature.apply"),
                  stampAvailable: avail.stamp,
                  signatureAvailable: avail.signature,
                  smtpReady: smtpConfigured(),
                  emailDefault: mail.emailSalarySlipOnPublish,
                }
              : null
          }
          initial={{
            id: slip.id,
            employeeId: slip.employeeId,
            periodYear: slip.periodYear,
            periodMonth: slip.periodMonth,
            issueDate: slip.issueDate,
            designation: slip.designation ?? "",
            earnings: slip.earnings,
            deductions: slip.deductions,
            notes: slip.notes ?? "",
            revision: slip.revision,
            revisionReason: slip.revisionReason,
          }}
        />
      </>
    );
  }

  const versions = admin ? await slipVersions(ctx, db, slip) : [];
  const showPdf = slip.status !== "draft" && slip.status !== "voided" && slip.pdfFileId;
  return (
    <>
      <PageHeader
        title={admin && !own ? `${slip.employeeName}, ${period}` : `Salary slip for ${period}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={slip.status} />
            {slip.revision > 1 && <Badge tone="outline">Revision {slip.revision}</Badge>}
            <span className="tnum">{slip.refNo}</span>
          </span>
        }
        back={{ href: "/payslips", label: "Salary slips" }}
        actions={
          <PublishedActions
            id={slip.id}
            status={slip.status}
            label={`${slip.employeeName}'s ${period} slip`}
            canRevise={admin && can(ctx, "salary.edit", employee.branchId)}
            canVoid={admin && can(ctx, "salary.archive", employee.branchId)}
          />
        }
      />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="overflow-hidden">
          {showPdf ? (
            <>
              <div className="flex flex-col items-center gap-3 px-6 py-10 text-center sm:hidden">
                <FileText className="size-8 text-navy-700" aria-hidden />
                <p className="text-[13.5px] text-ink-600">Open the PDF to view the slip.</p>
                <Button asChild>
                  <a href={`/api/payslips/${slip.id}/pdf`} target="_blank" rel="noopener">
                    Open the PDF
                  </a>
                </Button>
              </div>
              <iframe title={`Salary slip for ${period}`} src={`/api/payslips/${slip.id}/pdf#view=FitH`} className="hidden h-[78vh] min-h-[520px] w-full sm:block" />
            </>
          ) : (
            <p className="px-6 py-16 text-center text-[13.5px] text-ink-500">
              {slip.status === "voided" ? `This slip was voided${slip.voidReason ? `: ${slip.voidReason}` : "."}` : "No PDF has been issued for this slip."}
            </p>
          )}
        </Card>
        <aside className="flex flex-col gap-4">
          <Card className="p-5">
            <p className="text-[12.5px] font-medium text-ink-500">Net pay</p>
            <p className="tnum mt-1 text-[28px] font-semibold leading-tight text-ink-900">₹{formatINR(slip.netPay)}</p>
            <dl className="mt-4 flex flex-col gap-2 border-t border-ink-100 pt-4 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-ink-500">Earnings</dt>
                <dd className="tnum">₹{formatINR(slip.totalEarnings)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-500">Deductions</dt>
                <dd className="tnum">₹{formatINR(slip.totalDeductions)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-500">Dated</dt>
                <dd>{formatDate(slip.issueDate, "long")}</dd>
              </div>
              {slip.publishedAt && (
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-500">Published</dt>
                  <dd className="text-right">{formatDateTime(slip.publishedAt)}</dd>
                </div>
              )}
              {admin && (
                <div className="flex justify-between">
                  <dt className="text-ink-500">Official marks</dt>
                  <dd>{[slip.applyStamp && "Stamp", slip.applySignature && "Signature"].filter(Boolean).join(", ") || "None"}</dd>
                </div>
              )}
            </dl>
            {(slip.applyStamp || slip.applySignature) && (
              <p className="mt-4 text-[12px] leading-relaxed text-ink-500">The stamp and signature are images placed on the PDF. They are not a cryptographic digital signature.</p>
            )}
          </Card>
          {admin && versions.length > 1 && (
            <Card className="overflow-hidden">
              <CardHeader title="Versions" description="Every version of this month's slip." />
              <ul className="border-t border-ink-100">
                {versions.map((v) => (
                  <li key={v.id}>
                    <Link href={`/payslips/${v.id}`} className={cn("flex items-center justify-between gap-3 px-5 py-2.5 text-[13px] hover:bg-ink-50", v.id === slip.id && "bg-navy-50/60")}>
                      <span>
                        Revision {v.revision}
                        {v.revisionReason && <span className="block text-[12px] text-ink-500">{v.revisionReason}</span>}
                      </span>
                      <StatusBadge status={v.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {admin && slip.notes && (
            <Card className="p-5">
              <p className="text-[12.5px] font-medium text-ink-500">Internal note</p>
              <p className="mt-1 text-[13px] text-ink-800">{slip.notes}</p>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}
