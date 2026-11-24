/**
 * US01522: vendor test report uploads ("a test upload page where vendors upload the test reports for the raw materials
 * they supply"). Each upload is validated (file type and size, required metadata, checksum), stored as a record, and
 * waits for the company's quality check, which accepts or rejects it. Reports older than the validity window are flagged.
 * TODO_OWNER: which tests each raw material needs and how long a report stays valid (default 180 days).
 */

export const ALLOWED_TYPES: Record<string, string> = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };
export const MAX_BYTES = 10 * 1024 * 1024;
export const VALID_DAYS = 180;

export interface UploadInput {
  vendorId: string; rawMaterial: string; batchNo: string; labName: string; reportDate: string; // YYYY-MM-DD
  fileName: string; sizeBytes: number; sha256: string; results: Record<string, string>;
}
export type ReportStatus = "pending_review" | "accepted" | "rejected";
export interface TestReport extends UploadInput { id: string; status: ReportStatus; uploadedAt: string; reviewNote?: string; reviewer?: string }

/** Problems with an upload (empty when it is acceptable). */
export function validateUpload(u: UploadInput, today: Date): string[] {
  const p: string[] = [];
  for (const k of ["vendorId", "rawMaterial", "batchNo", "labName", "reportDate", "fileName", "sha256"] as const) if (!String(u[k] ?? "").trim()) p.push(`${k} is required`);
  const ext = (u.fileName.match(/\.[a-z0-9]+$/i)?.[0] ?? "").toLowerCase();
  if (u.fileName && !ALLOWED_TYPES[ext]) p.push(`file type ${ext || "(none)"} is not allowed (PDF, JPG or PNG)`);
  if (!(u.sizeBytes > 0)) p.push("the file is empty");
  if (u.sizeBytes > MAX_BYTES) p.push("the file is larger than 10 MB");
  if (u.sha256 && !/^[0-9a-f]{64}$/i.test(u.sha256)) p.push("sha256 must be 64 hex characters");
  const d = new Date(`${u.reportDate}T00:00:00Z`);
  if (u.reportDate && Number.isNaN(d.getTime())) p.push("reportDate must be YYYY-MM-DD");
  else if (d.getTime() > today.getTime()) p.push("reportDate is in the future");
  if (!Object.keys(u.results ?? {}).length) p.push("at least one test result is required");
  return p;
}

export class TestReportStore {
  private reports = new Map<string, TestReport>();
  private seq = 0;

  upload(u: UploadInput, today: Date): TestReport {
    const problems = validateUpload(u, today);
    if (problems.length) throw new Error(`upload refused: ${problems.join("; ")}`);
    if ([...this.reports.values()].some((r) => r.sha256 === u.sha256)) throw new Error("this file was already uploaded");
    const r: TestReport = { ...u, id: `TR-${String(++this.seq).padStart(5, "0")}`, status: "pending_review", uploadedAt: today.toISOString() };
    this.reports.set(r.id, r);
    return { ...r };
  }

  review(id: string, decision: "accepted" | "rejected", reviewer: string, note = ""): TestReport {
    const r = this.reports.get(id); if (!r) throw new Error(`unknown report ${id}`);
    if (r.status !== "pending_review") throw new Error(`${id} is already ${r.status}`);
    if (decision === "rejected" && !note.trim()) throw new Error("a rejection needs a note for the vendor");
    Object.assign(r, { status: decision, reviewer, reviewNote: note });
    return { ...r };
  }

  forVendor(vendorId: string): TestReport[] { return [...this.reports.values()].filter((r) => r.vendorId === vendorId).map((r) => ({ ...r })); }

  /** Accepted reports whose report date is older than the validity window: the vendor must send a new one. */
  expired(today: Date, validDays = VALID_DAYS): TestReport[] {
    const cut = today.getTime() - validDays * 86_400_000;
    return [...this.reports.values()].filter((r) => r.status === "accepted" && new Date(`${r.reportDate}T00:00:00Z`).getTime() < cut).map((r) => ({ ...r }));
  }
}
