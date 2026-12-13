"use client";

// A themed file picker. The browser's own control can't be styled, so it is hidden: a button-styled label opens it,
// and a line next to it says what's picked. The parent keeps the picked files (so it can filter and clear them).

import { useId, type RefObject } from "react";

type Props = {
  inputRef: RefObject<HTMLInputElement | null>;
  files: File[];
  onPick: (files: File[]) => void;
  button: string;
  empty: string;
  label: string;
  folder?: boolean; // pick a whole folder (webkitdirectory)
  accept?: string;
};

function summary(files: File[], folder: boolean, empty: string): string {
  if (!files.length) return empty;
  const n = `${files.length} file${files.length === 1 ? "" : "s"}`;
  const top = folder ? (files[0].webkitRelativePath || "").split("/")[0] : "";
  if (top) return `${top}/ (${n})`;
  return files.length === 1 ? files[0].name : n;
}

export function FilePicker({ inputRef, files, onPick, button, empty, label, folder = false, accept }: Props) {
  const id = useId();
  return (
    <div className="filepick">
      <input
        id={id}
        ref={(el) => {
          inputRef.current = el;
          if (folder) el?.setAttribute("webkitdirectory", "");
        }}
        className="filepick-input"
        type="file"
        multiple
        accept={accept}
        aria-label={label}
        onChange={(e) => onPick(Array.from(e.target.files ?? []))}
        onClick={(e) => {
          // So picking the same folder again (after editing it) still counts as a new pick.
          (e.target as HTMLInputElement).value = "";
        }}
      />
      <label htmlFor={id} className="btn btn-small filepick-btn">{button}</label>
      <span className={`filepick-name${files.length ? " picked" : ""}`}>{summary(files, folder, empty)}</span>
    </div>
  );
}
