const hour = 3600000;
const words = new Intl.Segmenter("zh", { granularity: "word" });
const features = (text) => {
  const s = text.normalize("NFKC").toLowerCase().slice(0, 240);
  const tokens = new Set();
  for (const { segment, isWordLike } of words.segment(s)) {
    if (isWordLike && segment.length > 1) tokens.add(segment);
  }
  const plain = s.replace(/[\s\p{P}]/gu, "");
  const pairs = new Set(
    Array.from({ length: Math.max(0, plain.length - 1) }, (_, i) =>
      plain.slice(i, i + 2),
    ),
  );
  return { plain, pairs, tokens };
};
function strength(a, b) {
  if (!a.plain || !b.plain) return 0;
  if (a.plain === b.plain) return 1;
  let overlap = 0,
    shared = 0;
  for (const pair of a.pairs) if (b.pairs.has(pair)) overlap++;
  for (const token of a.tokens) if (b.tokens.has(token)) shared += token.length;
  const fraction = overlap / Math.max(1, Math.min(a.pairs.size, b.pairs.size));
  return Math.max(fraction, 1 - Math.exp(-shared / 8));
}
function interestMatch(current, profile) {
  const interests = profile?.life?.interests;
  if (!interests) return 0;
  return strength(current, features(interests));
}
function impression(text, prior, now, activity, profile) {
  if (!text?.trim()) return;
  const current = features(text);
  let recognition = 0,
    load = 0,
    repetition = 0,
    contrast = 0,
    proximity = 0;
  for (const row of prior.slice(-32)) {
    const age = now - row.at;
    if (age < 0 || age > 48 * hour || !row.text) continue;
    const past = features(row.text);
    const similarity = strength(current, past);
    const exposure = Math.max(
      similarity,
      activity && row.activity === activity ? 0.15 : 0,
    );
    const recent = 2 ** (-age / (45 * 60000));
    repetition += exposure * recent;
    contrast += recent * (1 - similarity);
    proximity += recent;
    if (row.other) continue;
    recognition += exposure * 2 ** (-age / (6 * hour));
    load += exposure * 2 ** (-age / (20 * 60000));
  }
  return {
    familiarity: 1 - Math.exp(-recognition),
    saturation: 1 - Math.exp(-repetition / 2.8),
    contrast: contrast / Math.max(1, proximity),
    affinity: interestMatch(current, profile),
    weariness: 1 - Math.exp(-load / 4),
  };
}
export function localImpression(rows, role, text, now, except, profile) {
  return impression(
    text,
    rows
      .filter(
        (r) =>
          r.id !== except &&
          ["user", "assistant"].includes(r.role) &&
          r.content_type === "text",
      )
      .map((r) => ({
        text: r.content,
        at: r.created_at,
        other: r.role !== role,
      })),
    now,
    undefined,
    profile,
  );
}
export function socialImpression(events, id, event, now, profile) {
  const prior = events.filter(
    (e) =>
      e.kind === event.kind &&
      e.n < event.n &&
      (event.kind === "speech" || e.actor === event.actor) &&
      e.audience.includes(id) &&
      (event.kind === "action"
        ? e.room === event.room
        : e.actor !== event.actor ||
          event.actor !== id ||
          (event.to && event.to !== "all"
            ? e.to === event.to
            : event.audience.every((p) => e.audience.includes(p)))),
  );
  return impression(
    event.text,
    prior.slice(-32).map((e) => ({
      text: e.text,
      at: e.at,
      activity: e.activity,
      other: e.actor !== event.actor,
    })),
    now,
    event.activity,
    profile,
  );
}

export function attentionCue(affect, profile, here, now = Date.now()) {
  if (!affect?.drift) return;
  const cues = [
    ...(here.notices ?? here.shared?.notices ?? []).map((v) => v.fact),
    ...(here.activities ?? []).map((v) => v.title ?? v.name),
    ...(here.daily?.activities ?? []).map((v) => v.title),
    ...(here.objects ?? []).map((v) => v.name),
    ...(here.life?.plans ?? here.shared?.life?.plans ?? []).map(
      (v) => v.nextStep || v.goal,
    ),
  ].filter((v) => typeof v === "string" && v.trim());
  const recent = (here.recent ?? here.shared?.recent ?? [])
    .slice(-8)
    .map((v) => features(v.text ?? ""));
  let best = -1,
    attention;
  for (const text of new Set(cues)) {
    const current = features(text);
    const familiarity = Math.max(0, ...recent.map((v) => strength(current, v)));
    const attraction = interestMatch(current, profile);
    let seed = Math.floor(now / 180000);
    for (const c of String(profile.id) + text)
      seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    const score =
      (1 + attraction * 2) *
      (1 - 0.8 * familiarity) *
      (0.6 + 0.4 * ((seed >>> 0) / 4294967296));
    if (score > best) {
      best = score;
      attention = text;
    }
  }
  if (attention && best * affect.drift >= 0.05)
    return {
      noticed: attention,
      strength: Math.round(Math.min(1, best * affect.drift) * 100) / 100,
    };
}
