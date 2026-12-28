import { strict as assert } from "node:assert";
import { test } from "node:test";
const modulePath = "./caption-paragraphs.ts";
const { splitIntoParagraphs } = await import(modulePath) as typeof import("./caption-paragraphs");

// Frühere Fassung als Maßstab: Für Texte mit . ? ! bleiben die Absätze gleich.
function previousSplit(text: string, sentencesPerParagraph = 2): string[] {
  const matches = text.match(/[^.!?]+[.!?]+(?:\s+|$)/g);
  if (!matches) return [text];
  const paragraphs: string[] = [];
  for (let i = 0; i < matches.length; i += sentencesPerParagraph) {
    const chunk = matches.slice(i, i + sentencesPerParagraph).join("").trim();
    if (chunk) paragraphs.push(chunk);
  }
  const remaining = text.slice(matches.join("").length).trim();
  if (remaining) {
    if (paragraphs.length > 0) paragraphs[paragraphs.length - 1] += " " + remaining;
    else paragraphs.push(remaining);
  }
  return paragraphs;
}

// Fester Startwert, damit ein Fehlschlag wiederholbar ist.
function randomTexts(parts: string[], count: number, maxParts: number): string[] {
  let state = 42;
  const next = (limit: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return (state >>> 16) % limit;
  };
  return Array.from({ length: count }, () =>
    Array.from({ length: next(maxParts) }, () => parts[next(parts.length)]).join("")
  );
}

const ascii = ["a", "Wort", "Größe", "дар", "3.5", "„Ja“", " ", " ", "  ", "\n", ".", ". ", "!", "? ", "?!", "...", "…", ",", ";", ":", "\"", ")"];

test("texts with . ? ! keep their paragraphs", () => {
  for (const text of randomTexts(ascii, 50_000, 30)) {
    assert.deepEqual(splitIntoParagraphs(text), previousSplit(text), JSON.stringify(text));
  }
});

test("two sentences make a paragraph in every script", () => {
  const cases: [string, string[]][] = [
    ["Eins. Zwei! Drei?", ["Eins. Zwei!", "Drei?"]],
    ["一。二！三？四", ["一。二！", "三？四"]],
    ["他说：“来。”我去。好。", ["他说：“来。”我去。", "好。"]],
    ["はい。いいえ。「そう。」", ["はい。いいえ。", "「そう。」"]],
    ["एक। दो। तीन।", ["एक। दो।", "तीन।"]],
    ["واحد؟ اثنان. ثلاثة؟", ["واحد؟ اثنان.", "ثلاثة؟"]],
    ["ایک۔ دو۔ تین؟", ["ایک۔ دو۔", "تین؟"]],
    ["Մեկ։ Երկու։ Երեք։", ["Մեկ։ Երկու։", "Երեք։"]],
    ["አንድ። ሁለት፧ ሦስት።", ["አንድ። ሁለት፧", "ሦስት።"]],
    ["တစ်။ နှစ်။ သုံး။", ["တစ်။ နှစ်။", "သုံး။"]],
    ["មួយ។ ពីរ។ បី។", ["មួយ។ ពីរ។", "បី។"]],
  ];
  for (const [text, expected] of cases) assert.deepEqual(splitIntoParagraphs(text), expected);
});

test("texts with other sentence marks lose nothing", () => {
  assert.deepEqual(splitIntoParagraphs("约翰福音3.16说神爱世人。阿们。"), ["约翰福音3.16说神爱世人。阿们。"]);
  const other = [...ascii, "神", "爱", "。", "！", "？", "”", "」", "है", "।", "؟", "۔", "។"];
  for (const text of randomTexts(other, 50_000, 30)) {
    if (!/[。！？।؟۔។]/.test(text)) continue;
    const compact = (value: string) => value.replace(/\s/g, "");
    assert.equal(compact(splitIntoParagraphs(text).join("")), compact(text), JSON.stringify(text));
  }
});

// Mit quadratischem Aufwand dauert jeder dieser Texte viele Sekunden.
test("long texts stay fast with and without sentence marks", () => {
  const length = 200_000;
  for (const part of ["神的恩典是礼物，", "神的恩典是礼物。", "ขอบคุณพระเจ้า ", "word ", "a.a", "a!", " ", "。", "."]) {
    const text = part.repeat(length / part.length);
    const start = performance.now();
    splitIntoParagraphs(text);
    const duration = performance.now() - start;
    assert.ok(duration < 1000, `${JSON.stringify(part)}: ${Math.round(duration)} ms`);
  }
});
