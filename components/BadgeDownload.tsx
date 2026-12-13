"use client";

// Download buttons for a badge drawn by AgentBadge (found on the page by its id): the SVG as it is, or a PNG drawn
// from it on a canvas at print size.

import { useState } from "react";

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
  const [error, setError] = useState<string | null>(null);

  function downloadSvg() {
    const text = svgText(svgId);
    if (!text) return setError("Couldn't find the badge on the page.");
    save(new Blob([text], { type: "image/svg+xml" }), `${fileName}.svg`);
  }

  function downloadPng() {
    const text = svgText(svgId);
    if (!text) return setError("Couldn't find the badge on the page.");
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
      canvas.toBlob((blob) => (blob ? save(blob, `${fileName}.png`) : setError("Couldn't make the PNG.")), "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError("Couldn't make the PNG in this browser. Try the SVG.");
    };
    img.src = url;
  }

  return (
    <div className="badge-actions">
      <button type="button" className="btn btn-small" onClick={downloadPng}>Download PNG</button>
      <button type="button" className="btn btn-small" onClick={downloadSvg}>Download SVG</button>
      {error && <p className="notice error" role="alert">{error}</p>}
    </div>
  );
}
