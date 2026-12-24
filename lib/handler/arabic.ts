// Arabic questions to the Handler: turns the words that name a mission or a part into the English ones that
// detectMission and detectParts (mission.ts) look for. "القفل الثالث", "القفل ثلاثة" and "قفل ٣" all become "lock 3". Only used for
// finding the mission and part: the model gets the student's own words.

const NOUNS: [english: string, arabic: string][] = [
  ["mission", "مهمة|مهمه"],
  ["lesson", "درس"],
  ["lock", "قفل"],
  ["station", "محطة|محطه"],
  ["step", "خطوة|خطوه"],
  ["layer", "طبقة|طبقه"],
  ["stage", "مرحلة|مرحله"],
  ["module", "وحدة|وحده"],
  ["zone", "منطقة|منطقه"],
  ["room", "غرفة|غرفه"],
  ["bench", "طاولة|طاوله"],
  ["breaker", "قاطع"],
  ["check", "فحص"],
  ["desk", "مكتب"],
  ["door", "باب"],
  ["evidence", "دليل"],
  ["exhibit", "معروضة|معروضه"],
  ["gate", "بوابة|بوابه"],
  ["leg", "مقطع"],
  ["mirror", "مرآة|مراة|مرآه"],
  ["plate", "لوحة|لوحه"],
  ["roof", "سطح"],
  ["scene", "مشهد"],
  ["screen", "شاشة|شاشه"],
  ["shelf", "رف"],
  ["wave", "موجة|موجه"],
];

const ORDINALS = [
  "أول|اول|أولى|اولى", "ثاني|ثانية|ثانيه", "ثالث|ثالثة|ثالثه", "رابع|رابعة|رابعه", "خامس|خامسة|خامسه",
  "سادس|سادسة|سادسه", "سابع|سابعة|سابعه", "ثامن|ثامنة|ثامنه", "تاسع|تاسعة|تاسعه", "عاشر|عاشرة|عاشره",
];

// Spoken: "القفل ثلاثة", "قفل رقم ثلاثة". Only after "the" or "number", so "مهمة واحدة" (one mission) isn't mission 1.
const CARDINALS = [
  "واحد|واحدة|واحده|وحدة|وحده", "اثنين|إثنين|ثنين|ثنتين|اثنينه", "ثلاثة|ثلاثه|ثلاث", "أربعة|اربعة|أربعه|اربعه|أربع|اربع",
  "خمسة|خمسه|خمس", "ستة|سته|ست", "سبعة|سبعه|سبع", "ثمانية|ثمانيه|ثمنية|ثمنيه|ثمان", "تسعة|تسعه|تسع", "عشرة|عشره|عشر",
];

const START = "(?<![\\p{L}\\p{N}])(?:[وفبلك]{0,2}ال|لل|[وفبلك])?"; // "the", "in the", "for the"... stuck to the noun
const THE = "(?<![\\p{L}\\p{N}])(?:[وفبلك]{0,2}ال|لل)";
const END = "(?![\\p{L}\\p{N}])";

export function arabicToEnglish(question: string): string {
  let text = question
    .replace(/[\u064B-\u0652\u0640]/g, "") // vowel marks and stretching
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  for (const [english, arabic] of NOUNS) {
    text = text.replace(new RegExp(`${START}(?:${arabic})\\s*(?:رقم)?\\s*#?\\s*(\\d{1,3})${END}`, "gu"), ` ${english} $1 `);
    ORDINALS.forEach((o, i) => {
      text = text.replace(new RegExp(`${START}(?:${arabic})\\s+(?:ال)?(?:${o})${END}`, "gu"), ` ${english} ${i + 1} `);
    });
    CARDINALS.forEach((c, i) => {
      const spoken = `${THE}(?:${arabic})\\s+(?:رقم\\s+)?(?:${c})|${START}(?:${arabic})\\s+رقم\\s+(?:${c})`;
      text = text.replace(new RegExp(`(?:${spoken})${END}`, "gu"), ` ${english} ${i + 1} `);
    });
  }
  return text;
}
