const schema = {
  identity: { gender: 1, age: 32, birthday: 10, name: 24, nickname: 24 },
  life: { hometown: 512, occupation: 512, interests: 512 },
  personality: { description: 6000, speechStyle: 512, flaws: 512 },
  relationship: { userName: 160, initialRelation: 512 },
};
export const fields = Object.entries(schema).flatMap(([group, keys]) =>
  Object.keys(keys).map((key) => group + "." + key),
);

export function validAge(text) {
  if (typeof text !== "string" || !/^\d+\s*岁?$/.test(text)) return false;
  const years = Number.parseInt(text, 10);
  return Number.isSafeInteger(years) && years >= 16;
}
export function validBirthday(text) {
  if (typeof text !== "string") return false;
  const match = /^([1-9]|1[0-2])月([1-9]|[12]\d|3[01])日$/.exec(text);
  return (
    !!match && +match[2] <= new Date(Date.UTC(2000, +match[1], 0)).getUTCDate()
  );
}
const text = (v, max, required = true) =>
  typeof v === "string" && v.length <= max && (!required || !!v.trim());
export function validCharacter(data, required = true) {
  for (const [group, keys] of Object.entries(schema)) {
    const values = data?.[group];
    if (!values || Object.keys(values).length !== Object.keys(keys).length)
      return false;
    for (const [key, max] of Object.entries(keys)) {
      if (!text(values[key], max, required)) return false;
    }
  }
  const { gender, age, birthday } = data.identity;
  return (
    (!gender || ["男", "女"].includes(gender)) &&
    (!age || validAge(age)) &&
    (!birthday || validBirthday(birthday))
  );
}

export function characterDetails({
  identity,
  life,
  personality,
  relationship,
  extraAnswers,
}) {
  return {
    identity,
    life,
    personality,
    relationship,
    ...(extraAnswers ? { extraAnswers } : {}),
  };
}

export function validExtras(extras = {}) {
  return (
    !!extras &&
    typeof extras === "object" &&
    !Array.isArray(extras) &&
    Object.keys(extras).length <= 40 &&
    Object.entries(extras).every(
      ([key, q]) =>
        /^custom\.[a-z][a-z0-9_-]{0,39}$/.test(key) &&
        text(q?.title, 240) &&
        text(q?.answer, 512, false),
    )
  );
}
export function validProfile(p, id) {
  if (
    p?.id !== id ||
    typeof p.done !== "boolean" ||
    !Number.isSafeInteger(p.created) ||
    typeof p.needsFollowups !== "boolean" ||
    !validCharacter(p, false) ||
    !validExtras(p.extraAnswers) ||
    (p.done && (!p.identity.name.trim() || !validAge(p.identity.age))) ||
    !text(p.background, 6000, false) ||
    !Array.isArray(p.dynamicAnswers) ||
    p.dynamicAnswers.length > 7
  )
    return false;
  const steps = new Set([...fields, "background", "review"]);
  for (const q of p.dynamicAnswers) {
    if (
      !text(q?.id, 60) ||
      steps.has(q.id) ||
      !text(q.title, 120) ||
      !text(q.answer, 512, p.done) ||
      !Array.isArray(q.options) ||
      q.options.length < 2 ||
      q.options.length > 5 ||
      q.options.some((v) => !text(v, 60))
    )
      return false;
    steps.add(q.id);
  }
  return (
    (steps.has(p.step) || /^custom\.[a-z][a-z0-9_-]{0,39}$/.test(p.step)) &&
    (!p.done || p.step === "review")
  );
}
