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
const HAS_OTHER_MARK = new RegExp(`[${OTHER_MARKS}]`);

export function splitIntoParagraphs(text: string, sentencesPerParagraph = 2): string[] {
  const hasOtherMark = HAS_OTHER_MARK.test(text);
  const matches: string[] = [];
  let sentenceStart = 0;
  for (const piece of text.matchAll(PIECE)) {
    if (!piece[1]) continue;
    const end = piece.index + piece[0].length;
    // Nur mit . ? ! bleibt es beim bisherigen Ergebnis: Ein Stück ohne Satzende
    // ("3." in "3.16") gehört dort nicht zum folgenden Satz.
    matches.push(hasOtherMark ? text.slice(sentenceStart, end) : piece[0]);
    sentenceStart = end;
  }

  if (matches.length === 0) {
    return [text];
  }

  const paragraphs: string[] = [];
  for (let i = 0; i < matches.length; i += sentencesPerParagraph) {
    const chunk = matches.slice(i, i + sentencesPerParagraph).join("").trim();
    if (chunk) {
      paragraphs.push(chunk);
    }
  }

  const matchedText = matches.join("");
  if (matchedText.length < text.length) {
    const remaining = text.slice(matchedText.length).trim();
    if (remaining) {
      if (paragraphs.length > 0) {
        // Chinesisch und Japanisch trennen Sätze nicht durch Leerzeichen.
        const gap = hasOtherMark && !/\s$/.test(matchedText) ? "" : " ";
        paragraphs[paragraphs.length - 1] += gap + remaining;
      } else {
        paragraphs.push(remaining);
      }
    }
  }

  return paragraphs;
}
