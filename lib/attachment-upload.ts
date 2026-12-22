// Uploads one file to /api/attachment. The file is the raw body and the
// metadata travels as query params (see app/api/attachment/route.ts).

export type UploadResult<T = unknown> = { ok: true; body: T } | { ok: false; error: string };

export async function uploadAttachment<T = unknown>(args: {
  referenceType: string;
  referenceId: string;
  file: File;
  description: string;
}): Promise<UploadResult<T>> {
  const qs = new URLSearchParams({
    referenceType: args.referenceType,
    referenceId: args.referenceId,
    description: args.description,
    filename: args.file.name,
  });
  const res = await fetch(`/api/attachment?${qs.toString()}`, {
    method: "POST",
    headers: { "Content-Type": args.file.type || "application/octet-stream" },
    body: args.file,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
    return { ok: false, error: [body.error, body.detail].filter(Boolean).join(" — ") || `Status ${res.status}` };
  }
  return { ok: true, body: (await res.json()) as T };
}

/** Deletes one attachment; the error message when refused. */
export async function deleteAttachment(id: number): Promise<string | null> {
  const res = await fetch(`/api/attachment/${id}`, { method: "DELETE" });
  if (res.ok) return null;
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error ?? `Status ${res.status}`;
}
