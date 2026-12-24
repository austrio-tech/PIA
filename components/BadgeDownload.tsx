"use client";

// Download buttons for a badge drawn by AgentBadge (found on the page by its id): the SVG as it is, or a PNG drawn
// from it on a canvas at print size.

import { useState } from "react";
import { useI18n } from "./LangProvider.tsx";

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function svgText(svgId: string): string | null {
  const svg = document.getElementById(svgId);
  return svg ? new XMLSerializer().serializeToString(svg) : null;
}

export function BadgeDownload({ svgId, fileName }: { svgId: string; fileName: string }) {
  const t = useI18n().t.account;
  const [error, setError] = useState<string | null>(null);

  function downloadSvg() {
    const text = svgText(svgId);
    if (!text) return setError(t.badgeMissing);
    save(new Blob([text], { type: "image/svg+xml" }), `${fileName}.svg`);
  }

  function downloadPng() {
    const text = svgText(svgId);
    if (!text) return setError(t.badgeMissing);
    const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
    const img = new Image();
    img.onload = () => {
      const w = 1400; // the badge is drawn at 560 x 520, so 2.5 x: sharp enough to print
      const h = 1300;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => (blob ? save(blob, `${fileName}.png`) : setError(t.pngFailed)), "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError(t.pngUnsupported);
    };
    img.src = url;
  }

  return (
    <div className="badge-actions">
      <button type="button" className="btn btn-small" onClick={downloadPng}>{t.downloadPng}</button>
      <button type="button" className="btn btn-small" onClick={downloadSvg}>{t.downloadSvg}</button>
      {error && <p className="notice error" role="alert">{error}</p>}
    </div>
  );
}
