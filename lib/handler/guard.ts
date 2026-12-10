// Safety net for the Handler's replies: the prompt tells the model never to
// fill in a blank, and this catches the times it does anyway. Any line that
// assigns a value to one of the mission's blanks (vault_code = ..., in code or
// in prose) is turned back into a blank, unless the student wrote that exact
// line in their own message.

const PLACEHOLDER = /^(?:|\.\.\.|…|_+|\?+|<[^>]*>|Ellipsis)$/;

const squash = (s: string) => s.replace(/\s+/g, "");

export type GuardResult = { text: string; redacted: string[] };

export function redactBlanks(reply: string, blanks: string[], studentMessage = ""): GuardResult {
  const own = squash(studentMessage);
  const redacted: string[] = [];
  let text = reply;
  for (const name of blanks) {
    // name = value   (not ==), up to the end of the line or a closing backtick
    const re = new RegExp(`(^|[^\\w.])(${name})([ \\t]*(?::[^=\\n]*)?=(?!=)[ \\t]*)([^\\n\`]*)`, "gm");
    text = text.replace(re, (whole, pre: string, n: string, _eq: string, rhs: string) => {
      const value = rhs.replace(/\s+#.*$/, "").trim();
      if (PLACEHOLDER.test(value)) return whole;
      if (own && own.includes(squash(`${n}=${value}`))) return whole; // the student's own line
      if (!redacted.includes(n)) redacted.push(n);
      return `${pre}${n} = ...`;
    });
  }
  if (redacted.length) {
    text +=
      "\n\n> The handler blanked out a finished line. Filling in the blanks is your job, agent: " +
      "the hints above should get you there.";
  }
  return { text, redacted };
}
