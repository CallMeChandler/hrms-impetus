"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Download, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Badge } from "@/components/ui/primitives";
import { FileUpload, type Uploaded } from "@/components/ui/file-upload";
import { Switch } from "@/components/ui/form";
import { useAction } from "@/components/ui/use-action";
import { formatDate } from "@/lib/dates";
import { commitEmployeeImportAction, previewEmployeeImportAction } from "../actions";

type Preview = Extract<Awaited<ReturnType<typeof previewEmployeeImportAction>>, { ok: true }>["data"];

export function ImportFlow() {
  const router = useRouter();
  const [file, setFile] = React.useState<Uploaded[]>([]);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [activate, setActivate] = React.useState(true);
  const check = useAction(previewEmployeeImportAction, { refresh: false, onSuccess: (d) => setPreview(d) });
  const commit = useAction(commitEmployeeImportAction, { refresh: false, onSuccess: () => router.push("/employees") });

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader
          title="1. Choose the file"
          description="Use our template so the columns match. Full name, official email, joining date and branch are required."
          action={
            <Button variant="secondary" size="sm" asChild>
              <a href="/api/templates/employees">
                <Download />
                Template
              </a>
            </Button>
          }
        />
        <div className="px-5 pb-5">
          <FileUpload
            category="import"
            accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            hint="or drop it here. Excel (.xlsx) or CSV."
            value={file}
            onChange={(f) => {
              setFile(f);
              setPreview(null);
              if (f[0]) check.run({ fileId: f[0].id });
            }}
          />
          {check.pending && <p className="mt-3 text-[13px] text-ink-500">Checking every row</p>}
        </div>
      </Card>

      {preview && (
        <Card className="overflow-hidden">
          <CardHeader
            title="2. Review"
            description={`${preview.valid} ready to add${preview.invalid ? `, ${preview.invalid} with problems that will be skipped` : ""}.`}
          />
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-y border-ink-100 text-left text-[12px] text-ink-500">
                  <th className="px-4 py-2 font-medium">Row</th>
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-4 py-2 font-medium">Email</th>
                  <th className="px-4 py-2 font-medium">Branch</th>
                  <th className="px-4 py-2 font-medium">Joining</th>
                  <th className="px-4 py-2 font-medium">Check</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.row} className="border-b border-ink-100 align-top last:border-0">
                    <td className="tnum px-4 py-2.5 text-ink-500">{r.row}</td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-ink-900">{r.fullName || <span className="text-ink-400">Missing</span>}</p>
                      <p className="text-[12px] text-ink-500">{[r.designation, r.department].filter(Boolean).join(", ")}</p>
                    </td>
                    <td className="px-4 py-2.5 text-ink-700">{r.officialEmail}</td>
                    <td className="px-4 py-2.5 text-ink-700">{r.branchLabel}</td>
                    <td className="tnum px-4 py-2.5 text-ink-700">{r.joiningDate ? formatDate(r.joiningDate) : ""}</td>
                    <td className="px-4 py-2.5">
                      {r.errors.length ? (
                        <ul className="flex flex-col gap-1">
                          {r.errors.map((e) => (
                            <li key={e} className="flex items-start gap-1.5 text-[12.5px] text-red-700">
                              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                              {e}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="flex flex-col gap-1">
                          <Badge tone="ok">
                            <CircleCheck className="size-3" aria-hidden />
                            Ready
                          </Badge>
                          {r.warnings.map((w) => (
                            <p key={w} className="flex items-start gap-1.5 text-[12px] text-warn-700">
                              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                              {w}
                            </p>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-col gap-4 border-t border-ink-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-md">
              <Switch checked={activate} onCheckedChange={setActivate} label="Allow sign-in now" description="Turn this off if some people haven't joined yet. You can allow sign-in later from their profile." />
            </div>
            <Button disabled={!preview.valid} loading={commit.pending} onClick={() => commit.run({ fileId: file[0].id, activateAccounts: activate })}>
              Add {preview.valid} {preview.valid === 1 ? "employee" : "employees"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
