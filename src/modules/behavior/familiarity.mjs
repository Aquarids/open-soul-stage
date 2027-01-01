import { terms, normalize } from "../memory/graph.mjs";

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

export const attentionRule =
  "attention 是一闪而过的感受。聊过的事可以记在心里，接着做就好。还没进展时，也可以先搁下、聊别的或安静一会儿。有人追问、有了新发现，或你自己还想聊，就自然接着说。";

export function topicFeeling(focus, statements, now, profile, names = []) {
  if (!focus) return;
  const current = features(focus);
  const anchors = terms(focus).filter(
    (word) =>
      current.tokens.has(word) && !names.some((name) => name?.includes(word)),
  );
  if (!anchors.length) return;
  const evidence = new Map();
  for (const s of statements.slice(-48)) {
    const age = now - s.at;
    if (!Number.isFinite(age) || age < 0 || age > 48 * hour) continue;
    const text = normalize(s.text);
    const matching = anchors.filter((word) => text.includes(word));
    const specificity = Math.min(1, matching.length ** 2 / anchors.length);
    const weight = specificity * 2 ** (-age / (6 * hour));
    for (const word of matching) {
      const hit = evidence.get(word) ?? { word, weight: 0, shared: 0, last: 0 };
      hit.weight += weight;
      if (s.shared) hit.shared += weight;
      hit.last = Math.max(hit.last, s.at);
      evidence.set(word, hit);
    }
  }
  let strongest;
  for (const entry of evidence.values())
    if (!strongest || entry.weight > strongest.weight) strongest = entry;
  if (!strongest) return;
  const { word, weight, shared, last } = strongest;
  const affinity = interestMatch(features(word), profile);
  const saturation = (1 - Math.exp(-weight / 3)) * (1 - 0.55 * affinity);
  if (saturation >= 0.25)
    return { word, anchors, saturation, shared: shared >= 0.5, last };
}

function related(topic, text) {
  const normalized = normalize(text);
  return topic.anchors.some((word) => normalized.includes(word));
}

function sample(profile, text, now) {
  let seed = Math.floor(now / 180000);
  for (const c of String(profile.id) + text)
    seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
  return (seed >>> 0) / 4294967296;
}

export function attentionCue(affect, profile, here, now = Date.now(), topic) {
  const fading = topic?.saturation ?? 0;
  const drift = Math.max(affect?.drift ?? 0, fading);
  if (!drift) return;
  const cues = [
    ...(here.notices ?? here.shared?.notices ?? []).map((v) => v.fact),
    ...(here.activities ?? []).map((v) => v.title ?? v.name),
    ...(here.daily?.activities ?? []).map((v) => v.title),
    ...(here.objects ?? []).map((v) => v.name),
    ...(here.life?.plans ?? here.shared?.life?.plans ?? [])
      .filter((v) => v.state !== "active" || !topic || !related(topic, v.goal))
      .map((v) => v.nextStep || v.goal),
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
    const overlap = topic && related(topic, text) ? fading : 0;
    const score =
      (1 - overlap) *
      (1 + attraction * 2) *
      (1 - 0.8 * familiarity) *
      (0.6 + 0.4 * sample(profile, text, now));
    if (score > best) {
      best = score;
      attention = text;
    }
  }
  const result = {};
  if (topic) {
    result.familiar = topic.shared
      ? "刚聊到的事，对方听我提过"
      : "这件事我之前提过";
    if (fading >= 0.55) result.feeling = "再聊相同的细节有点提不起劲";
  }
  if (attention && best * drift >= 0.05) {
    result.noticed = attention;
    result.strength = Math.round(Math.min(1, best * drift) * 100) / 100;
  }
  if (Object.keys(result).length) return result;
}

export function worldAttention(
  affect,
  profile,
  here,
  now,
  events,
  heard,
  idle,
  previousThought = 0,
) {
  const plan = here.life.plans.find((p) => p.state === "active");
  const focus = heard?.text ?? here.dialogue.goal ?? plan?.goal;
  const query = focus ?? here.place?.name;
  const topic =
    focus &&
    topicFeeling(
      focus,
      events
        .filter((e) => e.actor === profile.id && e.kind === "speech")
        .map((e) => ({
          text: e.text,
          at: e.at,
          shared: heard && e.audience.includes(heard.actor),
        })),
      now,
      profile,
      here.residents.map((r) => r.name),
    );
  const fresh =
    topic &&
    (here.activityUpdates?.length ||
      plan?.due ||
      events.some(
        (e) =>
          e.at > Math.max(topic.last, previousThought) &&
          e.audience.includes(profile.id) &&
          ["gift", "environment"].includes(e.kind) &&
          related(topic, e.text),
      ));
  const attention = attentionCue(
    affect,
    profile,
    here,
    now,
    fresh ? undefined : topic,
  );
  const alternative = attention?.noticed;
  const shift =
    topic &&
    !fresh &&
    idle &&
    !heard &&
    !here.dialogue.goal &&
    plan &&
    plan.priority !== "high" &&
    alternative &&
    alternative !== plan.goal &&
    alternative !== plan.nextStep &&
    !related(topic, alternative) &&
    sample(profile, topic.word, now) < topic.saturation * 0.75;
  return { query, attention, recallQuery: shift ? alternative : query };
}
