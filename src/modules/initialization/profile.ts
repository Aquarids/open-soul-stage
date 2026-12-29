export type Character = {
  identity: {
    gender: string;
    age: string;
    birthday: string;
    name: string;
    nickname: string;
  };
  life: { hometown: string; occupation: string; interests: string };
  personality: { description: string; speechStyle: string; flaws: string };
  relationship: { userName: string; initialRelation: string };
};
type Field = {
  [K in keyof Character]: `${K}.${keyof Character[K] & string}`;
}[keyof Character];
export type Question = { title: string; options: string[] };
export type DynamicAnswer = Question & { id: string; answer: string };
export type Profile = Character & {
  background: string;
  id: string;
  step: string;
  extraAnswers?: Record<string, { title: string; answer: string }>;
  dynamicAnswers: DynamicAnswer[];
  needsFollowups: boolean;
  created: number;
  done: boolean;
};
export type Fixed = Question & {
  key: Field | "background" | `custom.${string}`;
  kind?: "ask" | "notice";
  label: string;
  multi?: boolean;
  placeholder?: string;
};
import { questions } from "./questions.mjs";
export const fixed: Fixed[] = questions;
export type Initialization = {
  fixed: Fixed[];
  followupAt: number;
  reactive: boolean;
  documents: boolean;
  followups: number;
};
export function baseFields({
  identity,
  life,
  personality,
  relationship,
}: Character): Character {
  return { identity, life, personality, relationship };
}
type Step = Question & {
  kind?: "ask" | "notice";
  key: string;
  label: string;
  multi?: boolean;
  placeholder?: string;
  answer: string;
};
export function interviewSteps(
  p: Profile,
  questions = fixed,
  at = questions.length - 1,
): Step[] {
  const steps = questions.map((item) => {
    const [group, key] = item.key.split(".");
    const record: Record<string, string> = p[group as keyof Character];
    return {
      ...item,
      key: String(item.key),
      get answer() {
        if (item.kind) return p.extraAnswers?.[item.key]?.answer ?? "";
        return item.key === "background" ? p.background : record[key];
      },
      set answer(v: string) {
        if (item.kind === "notice") return;
        if (item.kind === "ask") {
          (p.extraAnswers ??= {})[item.key] = { title: item.title, answer: v };
          return;
        }
        if (item.key === "background") p.background = v;
        else record[key] = v;
      },
    };
  });
  const followups = p.dynamicAnswers.map((item) => ({
    key: item.id,
    title: item.title,
    label: item.title,
    options: item.options,
    get answer() {
      return item.answer;
    },
    set answer(v: string) {
      item.answer = v;
    },
  }));
  return at < 0
    ? steps
    : [...steps.slice(0, at), ...followups, ...steps.slice(at)];
}
export function blank(questions = fixed): Profile {
  return {
    id: crypto.randomUUID(),
    identity: { gender: "", age: "", birthday: "", name: "", nickname: "" },
    life: { hometown: "", occupation: "", interests: "" },
    personality: { description: "", speechStyle: "", flaws: "" },
    relationship: { userName: "", initialRelation: "" },
    background: "",
    step: questions[0].key,
    dynamicAnswers: [],
    needsFollowups: true,
    created: Date.now(),
    done: false,
  };
}

export function creationPath(
  p: Profile,
  state?: { confirmed?: boolean; version?: string },
) {
  return (
    "/characters/" +
    p.id +
    (!p.done
      ? ""
      : state?.confirmed
        ? "/chat"
        : state?.version
          ? "/voice"
          : "/generation")
  );
}
export function followupAnswers(items: Question[]) {
  return items.map((item) => ({
    ...item,
    id: crypto.randomUUID(),
    answer: "",
  }));
}
export function initialStep(
  p: Profile,
  questions: Fixed[],
  at = questions.length - 1,
) {
  if (p.done) return p.step;
  const steps = interviewSteps(p, questions, at);
  const current =
    p.step === "review" || !steps.some((s) => s.key === p.step)
      ? steps.length
      : steps.findIndex((s) => s.key === p.step);
  return (
    steps
      .slice(0, current)
      .find(
        (s) =>
          s.kind !== "notice" && s.key !== "background" && !s.answer.trim(),
      )?.key ??
    steps[current]?.key ??
    "review"
  );
}
