"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import {
  announceMissions,
  deleteLesson,
  resetPassword,
  uploadGenerators,
  uploadLessons,
  type GeneratorUploadResult,
  type UploadResult,
} from "@/app/actions/admin.ts";
import { Notice } from "./AuthForms.tsx";
import { FilePicker } from "./FilePicker.tsx";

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

  function onFolder(files: File[]) {
    setFolderFiles(files.filter((f) => !SKIP.test(f.webkitRelativePath || f.name)));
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
          <FilePicker
            inputRef={folderRef}
            folder
            files={folderFiles}
            onPick={onFolder}
            button="Choose folder"
            empty="No folder chosen"
            label="Lesson folder"
          />
        </div>
        <div className="opt">
          <b>Or pick .zip files</b>
          <span className="muted small">A zip of one lesson folder, or of the whole lessons folder.</span>
          <FilePicker
            inputRef={zipRef}
            accept=".zip"
            files={zips}
            onPick={(files) => {
              setZips(files);
              setResult(null);
            }}
            button="Choose .zip files"
            empty="No zip chosen"
            label="Lesson zip files"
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
        main.py without blanks is refused, so solutions can&apos;t leak. Caches and stray files are skipped. A
        lesson&apos;s <code>guide.md</code> is shown on the portal, never put in the download.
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
          {result.warnings.length > 0 && (
            <ul className="plain warn-list">
              {result.warnings.map((w) => <li key={w}>{w}</li>)}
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

/** The answer generators: _instructor/generators/NN_<slug>.js. Checked in the sandbox, stored, never served. */
export function GeneratorPanel() {
  const pickRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [result, setResult] = useState<GeneratorUploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onPick(picked: File[]) {
    setFiles(picked.filter((f) => /\.js$/i.test(f.name)));
    setResult(null);
    setError(null);
  }

  function submit() {
    setError(null);
    setResult(null);
    if (!files.length) return setError("Pick the generators folder (or some NN_<lesson>.js files) first.");
    const fd = new FormData();
    for (const f of files) {
      fd.append("file", f);
      fd.append("path", f.webkitRelativePath || f.name);
    }
    startTransition(async () => {
      try {
        setResult(await uploadGenerators(fd));
        setFiles([]);
        if (pickRef.current) pickRef.current.value = "";
      } catch {
        setError("Upload failed. Check your connection and try again.");
      }
    });
  }

  const bad = result?.checks.some((c) => !c.ok);
  return (
    <div>
      <div className="dropzone">
        <div className="opt">
          <b>Pick the generators folder</b>
          <span className="muted small">
            <code>_instructor/generators</code>: one <code>NN_lesson.js</code> per lesson.
          </span>
          <FilePicker
            inputRef={pickRef}
            folder
            files={files}
            onPick={onPick}
            button="Choose folder"
            empty="No folder chosen"
            label="Generators folder"
          />
        </div>
      </div>
      {files.length > 0 && (
        <ul className="filelist">
          {files.map((f) => <li key={f.webkitRelativePath || f.name}>{f.webkitRelativePath || f.name}</li>)}
        </ul>
      )}
      <button className="btn btn-primary" onClick={submit} disabled={pending}>
        {pending ? "Checking..." : "Upload generators"}
      </button>
      <p className="hint">
        Each generator is tried on 20 made-up students and against its lesson&apos;s files before it&apos;s kept. They stay on
        the server: students never get them. To change a lesson&apos;s values, raise <code>version</code> in the file;
        students on an older version keep theirs.
      </p>
      {error && <p className="notice error" role="alert">{error}</p>}
      {result && (
        <div className={`notice ${bad ? "error" : "ok"}`} role="status">
          <ul className="plain">
            {result.checks.map((c) => (
              <li key={c.slug}>
                <b>{c.slug}</b>: {c.message}
              </li>
            ))}
          </ul>
          {result.checks.length === 0 && <p style={{ margin: 0 }}>No NN_lesson.js files found.</p>}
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

export function AnnounceForm({ count, room }: { count: number; room: number }) {
  const [state, action, pending] = useActionState(announceMissions, undefined);
  const now = Math.min(count, room);
  return (
    <form action={action} className="announce-form">
      <button className="btn btn-primary" disabled={pending || now === 0}>
        {pending ? "Sending..." : now === 0 ? "Nothing to send" : `Send ${now} email${now === 1 ? "" : "s"}`}
      </button>
      <Notice state={state} />
    </form>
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
