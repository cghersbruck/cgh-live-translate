import { strict as assert } from "node:assert";
import { test } from "node:test";
const modulePath = "./caption-paragraphs.ts";
const { splitIntoParagraphs } = await import(modulePath) as typeof import("./caption-paragraphs");

// Frühere Fassung als Maßstab. Sie übersprang Text, wenn ein Satzzeichen in einem Wort stand.
// Für solche Texte liefert sie hier null.
function previousSplit(text: string, sentencesPerParagraph = 2): string[] | null {
  const found = [...text.matchAll(/[^.!?]+[.!?]+(?:\s+|$)/g)];
  if (found.length === 0) return [text];
  let end = 0;
  for (const match of found) {
    if (match.index !== end) return null;
    end += match[0].length;
  }
  const matches = found.map((match) => match[0]);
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

const withoutSpaces = (value: string) => value.replace(/\s/g, "");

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
  let compared = 0;
  for (const text of randomTexts(ascii, 50_000, 30)) {
    const previous = previousSplit(text);
    if (!previous) continue;
    compared++;
    assert.deepEqual(splitIntoParagraphs(text), previous, JSON.stringify(text));
  }
  assert.ok(compared > 5_000, `${compared} texts compared`);
});

test("a mark inside a word does not end a sentence", () => {
  const cases: [string, string[]][] = [
    ["Der Gottesdienst beginnt um 10.30 Uhr. Danach gibt es Kaffee.", ["Der Gottesdienst beginnt um 10.30 Uhr. Danach gibt es Kaffee."]],
    ["Read John 3.16 with me. God loved the world.", ["Read John 3.16 with me. God loved the world."]],
    ["Paulus schreibt z.B. an die Römer. Das ist wichtig. Amen.", ["Paulus schreibt z.B. an die Römer.", "Das ist wichtig. Amen."]],
    ["Es kamen 1.000 Menschen. Alle sangen. Amen.", ["Es kamen 1.000 Menschen. Alle sangen.", "Amen."]],
    ["...und dann kam er. Er blieb. Wir", ["...und dann kam er. Er blieb. Wir"]],
    ["约翰福音3.16说神爱世人。阿们。", ["约翰福音3.16说神爱世人。阿们。"]],
  ];
  for (const [text, expected] of cases) assert.deepEqual(splitIntoParagraphs(text), expected);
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

test("no text is lost or doubled", () => {
  const other = [...ascii, "神", "爱", "。", "！", "？", "”", "」", "है", "।", "؟", "۔", "។"];
  for (const text of [...randomTexts(ascii, 50_000, 30), ...randomTexts(other, 50_000, 30)]) {
    assert.equal(withoutSpaces(splitIntoParagraphs(text).join("")), withoutSpaces(text), JSON.stringify(text));
  }
});

// Mit quadratischem Aufwand dauert jeder dieser Texte viele Sekunden.
test("long texts stay fast with and without sentence marks", () => {
  const length = 1_000_000;
  for (const part of ["神的恩典是礼物，", "神的恩典是礼物。", "ขอบคุณพระเจ้า ", "word ", "a.a.", "a!", "a. ", " ", "。", "."]) {
    const text = part.repeat(Math.ceil(length / part.length));
    const start = performance.now();
    splitIntoParagraphs(text);
    const duration = performance.now() - start;
    assert.ok(duration < 1000, `${JSON.stringify(part)}: ${Math.round(duration)} ms`);
  }
});
