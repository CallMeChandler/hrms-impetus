"use client";
import * as React from "react";
import { Camera, FileText, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

export type Uploaded = { id: string; name: string; size: number; mimeType: string; sha256?: string };

/** Set at build time in next.config.ts: 4 MB on Vercel (its request limit), 15 MB elsewhere. */
const MAX_UPLOAD_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB || 15);

export async function uploadOne(file: File, category: string): Promise<Uploaded | null> {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    toast.error(`${file.name} is ${formatSize(file.size)}. Files must be smaller than ${MAX_UPLOAD_MB} MB.`);
    return null;
  }
  const fd = new FormData();
  fd.append("file", file);
  fd.append("category", category);
  try {
    const res = await fetch("/api/files", { method: "POST", body: fd });
    const json = await res.json();
    if (!json.ok) {
      toast.error(json.error ?? "Upload failed.");
      return null;
    }
    return json.data as Uploaded;
  } catch {
    toast.error("The upload didn't go through. Check your connection and try again.");
    return null;
  }
}

function formatSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** Drop zone + file chooser that uploads to private storage and returns file ids. */
export function FileUpload({
  category,
  value,
  onChange,
  multiple = false,
  accept = "image/jpeg,image/png,application/pdf",
  camera = false,
  hint,
  max = 10,
  onUploaded,
  disabled,
}: {
  category: string;
  value: Uploaded[];
  onChange: (files: Uploaded[]) => void;
  multiple?: boolean;
  accept?: string;
  camera?: boolean;
  hint?: string;
  max?: number;
  onUploaded?: (f: Uploaded, raw: File) => void;
  disabled?: boolean;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  const cam = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(0);
  const [over, setOver] = React.useState(false);
  const valueRef = React.useRef(value);
  React.useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const handle = async (list: FileList | null) => {
    if (!list?.length) return;
    const files = [...list].slice(0, Math.max(0, (multiple ? max : 1) - (multiple ? valueRef.current.length : 0)));
    if (!files.length) {
      toast.error(`You can attach up to ${max} files.`);
      return;
    }
    setBusy((b) => b + files.length);
    for (const f of files) {
      const up = await uploadOne(f, category);
      setBusy((b) => b - 1);
      if (up) {
        const next = multiple ? [...valueRef.current, up] : [up];
        valueRef.current = next;
        onChange(next);
        onUploaded?.(up, f);
      }
    }
  };

  const canAdd = !disabled && (multiple ? value.length < max : value.length === 0);

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {value.map((f) => (
            <li key={f.id} className="flex items-center gap-2.5 rounded-[10px] border border-ink-200 bg-white px-3 py-2">
              <FileText className="size-4 shrink-0 text-ink-400" aria-hidden />
              <a href={`/api/files/${f.id}`} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-[13px] text-ink-800 hover:text-navy-700 hover:underline">
                {f.name}
              </a>
              <span className="shrink-0 text-[12px] text-ink-400">{formatSize(f.size)}</span>
              {!disabled && (
                <button type="button" onClick={() => onChange(value.filter((x) => x.id !== f.id))} className="rounded p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700" aria-label={`Remove ${f.name}`}>
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {(canAdd || busy > 0) && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            if (canAdd) handle(e.dataTransfer.files);
          }}
          className={cn(
            "flex flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed px-4 py-5 text-center transition-colors",
            over ? "border-navy-400 bg-navy-50" : "border-ink-300 bg-ink-25",
          )}
        >
          {busy > 0 ? (
            <p className="flex items-center gap-2 text-[13px] text-ink-600">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Uploading{busy > 1 ? ` ${busy} files` : ""}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => input.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-ink-200 bg-white px-3 text-[13px] font-medium text-ink-800 hover:border-ink-300"
                >
                  <Paperclip className="size-3.5" aria-hidden />
                  Choose {multiple ? "files" : "a file"}
                </button>
                {camera && (
                  <button
                    type="button"
                    onClick={() => cam.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-ink-200 bg-white px-3 text-[13px] font-medium text-ink-800 hover:border-ink-300"
                  >
                    <Camera className="size-3.5" aria-hidden />
                    Take a photo
                  </button>
                )}
              </div>
              <p className="text-[12px] text-ink-500">{hint ?? `or drop it here. PDF, JPG or PNG up to ${MAX_UPLOAD_MB} MB.`}</p>
            </>
          )}
        </div>
      )}
      <input ref={input} type="file" hidden accept={accept} multiple={multiple} onChange={(e) => (handle(e.target.files), (e.target.value = ""))} />
      {camera && <input ref={cam} type="file" hidden accept="image/*" capture="environment" onChange={(e) => (handle(e.target.files), (e.target.value = ""))} />}
    </div>
  );
}
