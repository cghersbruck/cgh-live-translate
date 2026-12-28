// Satzzeichen neben . ? !: Chinesisch, Japanisch, Hindi, Arabisch, Persisch, Urdu,
// Armenisch, Amharisch, Birmanisch, Khmer. Sie beenden einen Satz auch ohne Leerzeichen
// danach. Nach . ? ! ist eines nötig, sonst würde "3.16" getrennt.
const OTHER_MARKS = "。！？।॥؟۔։።፧။។៕";

// Gruppe 1 ist nur bei einem vollständigen Satz belegt. Endet ein Textstück nicht als Satz,
// passt der Ausdruck trotzdem. Sonst sucht er ab jedem Zeichen neu und braucht bei langen
// Texten ohne Satzzeichen quadratisch viel Zeit.
const PIECE = new RegExp(
  `[^.!?${OTHER_MARKS}]+(?:([.!?]*[${OTHER_MARKS}][.!?${OTHER_MARKS}”’」』）]*\\s*|[.!?]+(?:\\s+|$))|[.!?]+)?`,
  "g"
);

export function splitIntoParagraphs(text: string, sentencesPerParagraph = 2): string[] {
  const sentences: string[] = [];
  let sentenceStart = 0;
  for (const piece of text.matchAll(PIECE)) {
    if (!piece[1]) continue;
    // Ab dem Ende des vorigen Satzes, damit ein Satzzeichen im Wort ("10.30") keinen Text kostet.
    const end = piece.index + piece[0].length;
    sentences.push(text.slice(sentenceStart, end));
    sentenceStart = end;
  }

  if (sentences.length === 0) {
    return [text];
  }

  const paragraphs: string[] = [];
  for (let i = 0; i < sentences.length; i += sentencesPerParagraph) {
    paragraphs.push(sentences.slice(i, i + sentencesPerParagraph).join("").trim());
  }

  const remaining = text.slice(sentenceStart).trim();
  if (remaining) {
    // Chinesisch und Japanisch trennen Sätze nicht durch Leerzeichen.
    const gap = /\s/.test(text[sentenceStart - 1]) ? " " : "";
    paragraphs[paragraphs.length - 1] += gap + remaining;
  }

  return paragraphs;
}
