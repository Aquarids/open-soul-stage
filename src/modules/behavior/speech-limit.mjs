const sentences = new Intl.Segmenter("zh", { granularity: "sentence" });
const parts = (text) =>
  Array.from(sentences.segment(text), (s) => s.segment).filter((s) => s.trim());
export const countSpeech = (text) =>
  text ? Math.max(1, parts(text).length) : 0;
export function fitLines(lines, remaining) {
  const result = [];
  for (const text of lines) {
    if (remaining <= 0) break;
    const accepted = parts(text).slice(0, remaining);
    if (accepted.length) result.push(accepted.join("").trim());
    remaining -= accepted.length;
  }
  return result;
}
