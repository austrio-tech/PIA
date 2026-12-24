// A field guide (guide.md, guide.ar.md) cut into its title, opening and parts.

export type Section = { title: string; body: string };

export function splitGuide(text: string): { title: string | null; intro: string; sections: Section[] } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let title: string | null = null;
  const intro: string[] = [];
  const sections: Section[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const h1 = !inFence && line.match(/^#\s+(.+)$/);
    const h2 = !inFence && line.match(/^##\s+(.+)$/);
    if (h1 && title === null && !sections.length) title = h1[1].trim();
    else if (h2) sections.push({ title: h2[1].trim(), body: "" });
    else if (sections.length) sections[sections.length - 1].body += line + "\n";
    else intro.push(line);
  }
  return { title, intro: intro.join("\n"), sections };
}
