"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { deleteLesson, resetPassword, uploadLessons, type UploadResult } from "@/app/actions/admin.ts";
import { Notice } from "./AuthForms.tsx";

const SKIP = /(^|\/)(__pycache__|\.pytest_cache|\.git|\.venv|venv|__MACOSX)(\/|$)|\.pyc$|\.zip$|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i;
const MAX_BYTES = 4 * 1024 * 1024;

export function UploadPanel() {
  const folderRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const [folderFiles, setFolderFiles] = useState<File[]>([]);
  const [zips, setZips] = useState<File[]>([]);
  const [publish, setPublish] = useState(true);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const total = [...folderFiles, ...zips].reduce((n, f) => n + f.size, 0);

  function onFolder(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []).filter((f) => !SKIP.test(f.webkitRelativePath || f.name));
    setFolderFiles(picked);
    setResult(null);
    setError(null);
  }

  function submit() {
    setError(null);
    setResult(null);
    if (!folderFiles.length && !zips.length) return setError("Pick a lesson folder or a .zip first.");
    if (total > MAX_BYTES) return setError("That's more than 4 MB. Upload fewer lessons at a time.");
    const fd = new FormData();
    for (const f of folderFiles) {
      fd.append("file", f);
      fd.append("path", f.webkitRelativePath || f.name);
    }
    for (const z of zips) fd.append("zip", z);
    fd.append("publish", String(publish));
    startTransition(async () => {
      try {
        setResult(await uploadLessons(fd));
        setFolderFiles([]);
        setZips([]);
        if (folderRef.current) folderRef.current.value = "";
        if (zipRef.current) zipRef.current.value = "";
      } catch {
        setError("Upload failed. Check your connection and try again.");
      }
    });
  }

  return (
    <div>
      <div className="dropzone">
        <div className="opt">
          <b>Pick a folder</b>
          <span className="muted small">
            One lesson folder (like <code>01_variables_and_data_types</code>) or the whole <code>lessons</code> folder
            to add or update them all.
          </span>
          <input
            ref={(el) => {
              folderRef.current = el;
              el?.setAttribute("webkitdirectory", "");
            }}
            type="file"
            multiple
            onChange={onFolder}
            aria-label="Lesson folder"
          />
        </div>
        <div className="opt">
          <b>Or pick .zip files</b>
          <span className="muted small">A zip of one lesson folder, or of the whole lessons folder.</span>
          <input
            ref={zipRef}
            type="file"
            accept=".zip"
            multiple
            onChange={(e) => {
              setZips(Array.from(e.target.files ?? []));
              setResult(null);
            }}
            aria-label="Lesson zip files"
          />
        </div>
      </div>

      {(folderFiles.length > 0 || zips.length > 0) && (
        <ul className="filelist">
          {folderFiles.map((f) => <li key={f.webkitRelativePath}>{f.webkitRelativePath}</li>)}
          {zips.map((z) => <li key={z.name}>{z.name}</li>)}
        </ul>
      )}

      <label className="check">
        <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
        Publish new lessons right away (updates keep their current setting)
      </label>
      <button className="btn btn-primary" onClick={submit} disabled={pending}>
        {pending ? "Uploading..." : `Upload${total ? ` (${Math.max(1, Math.round(total / 1024))} KB)` : ""}`}
      </button>
      <p className="hint">
        Only lesson folders are accepted. Anything from <code>_instructor/</code>, a <code>solutions</code> folder or a
        main.py without blanks is refused, so solutions can't leak. Caches and stray files are skipped.
      </p>

      {error && <p className="notice error" role="alert">{error}</p>}
      {result && (
        <div className={`notice ${result.errors.length ? "error" : "ok"}`} role="status">
          {result.saved.length > 0 && (
            <>
              Saved {result.saved.length} lesson{result.saved.length > 1 ? "s" : ""}:
              <ul className="plain">
                {result.saved.map((s) => (
                  <li key={s.slug}>
                    {s.slug} ({s.title}) {s.isNew ? "new" : "updated"}
                  </li>
                ))}
              </ul>
            </>
          )}
          {result.errors.length > 0 && (
            <ul className="plain">
              {result.errors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          )}
          {result.ignored.length > 0 && (
            <p className="small" style={{ margin: "8px 0 0" }}>Skipped: {result.ignored.join(", ")}</p>
          )}
        </div>
      )}
    </div>
  );
}

export function DeleteLessonForm({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState(deleteLesson, undefined);
  return (
    <details className="danger">
      <summary>Delete</summary>
      <form action={action}>
        <input type="hidden" name="slug" value={slug} />
        <input name="confirm" type="text" placeholder={`type ${slug}`} aria-label={`Type ${slug} to confirm`} />
        <button className="btn btn-small btn-danger" disabled={pending}>Delete for good</button>
      </form>
      <Notice state={state} />
    </details>
  );
}

export function ResetPasswordForm({ userId }: { userId: number }) {
  const [state, action, pending] = useActionState(resetPassword, undefined);
  return (
    <form action={action}>
      <input type="hidden" name="userId" value={userId} />
      <button className="btn btn-small" disabled={pending}>Reset password</button>
      <Notice state={state} />
    </form>
  );
}
