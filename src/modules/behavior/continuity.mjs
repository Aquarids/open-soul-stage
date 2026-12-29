const clean = (text) =>
  String(text ?? "")
    .replace(/^【历史 [^】]+】/, "")
    .replace(/[\s，。！？、…：,.!?~～—“”]/gu, "");
const simple = (name) => name.replace(/^一[个份杯盘碗锅块]/, "");
const grams = (s, n) =>
  new Set(
    Array.from({ length: Math.max(0, s.length - n + 1) }, (_, i) =>
      s.slice(i, i + n),
    ),
  );
const recall = /上次|曾经|之前|记得|刚才|回忆|昨天|当时|那天|刚刚|刚吃|刚喝/;
const liveClaim =
  /桌上|手里|眼前|旁边|厨房|面前|桌边|搁着|放着|留着|还有|还剩|没喝完|没吃完|还温|正吃|正喝|正在|刚喝|刚吃|再喝|再吃|喝一口|吃一口|端起|递给|拿起|分你|给你吃|给你喝/;
export function continuity(history, query, absent = [], autonomous = false) {
  const text = clean(query);
  const missing = [...new Set(absent.map(simple).filter((k) => k.length >= 2))];
  const unrequested = missing.filter((k) => !text.includes(k));
  const assistant = history
    .filter((r) => r.role === "assistant" && r.id !== -1)
    .slice(-12)
    .map((r) => clean(r.content));
  const phrases = new Map();
  for (const line of assistant)
    for (const word of grams(line, 4))
      phrases.set(word, (phrases.get(word) ?? 0) + 1);
  const repeats = (line) => {
    const x = clean(line);
    if (!x || text.includes(x) || recall.test(text)) return false;
    if (x.length >= 6 && assistant.slice(-5).includes(x)) return true;
    const seen = [...grams(x, 4)].filter(
      (word) => !text.includes(word) && (phrases.get(word) ?? 0) >= 2,
    );
    return seen.length >= 2 || (autonomous && seen.length > 0);
  };
  const stale = (line) =>
    !recall.test(text) &&
    unrequested.some((k) => typeof line === "string" && line.includes(k));
  function filter(rows) {
    return rows?.flatMap((row) => {
      const field =
        typeof row.text === "string"
          ? "text"
          : typeof row.content === "string"
            ? "content"
            : "request";
      const original = row[field];
      if (!stale(original)) return [row];
      const kept = original
        .split(/(?<=[。！？；\n])/u)
        .filter((s) => !stale(s))
        .join("")
        .trim();
      return kept ? [{ ...row, [field]: kept }] : [];
    });
  }
  return {
    history: history.flatMap((r) => (r.role === "user" ? [r] : filter([r]))),
    filter,
    issue(lines) {
      for (const line of lines.filter(Boolean)) {
        if (
          missing.some((k) => line.includes(k)) &&
          liveClaim.test(line) &&
          !/(?:已经|早就|刚才|上次|之前|昨天|当时|如果|再做|重新|想喝|想吃|喝完了|吃完了|没有了|不在了)/.test(
            line,
          )
        )
          return "absent";
        if (
          (stale(line) &&
            !/(想喝|想吃|重新做|再做一|要不要来|打算做)/.test(line)) ||
          repeats(line)
        )
          return "repeat";
      }
    },
  };
}
