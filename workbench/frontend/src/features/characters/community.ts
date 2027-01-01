import type {
  ObjectState,
  Fixture,
  Point,
} from "../../../../../src/modules/world/object-motion.mjs";
export type LivingTask = {
  kind: string;
  name: string;
  mode: "open" | "finite";
  paused: boolean;
  started: boolean;
  phase?: string;
  intent?: string;
  reason?: string;
  estimating: boolean;
  remainingSeconds?: number;
  elapsedSeconds: number;
  progress?: number;
  reviewInSeconds?: number;
};
export type Member = {
  life?: {
    senses: string[];
    needs: Record<string, number>;
    feelings: Record<string, number>;
    plans: {
      id: number;
      goal: string;
      progress?: string;
      nextStep?: string;
      state: "active" | "later" | "paused";
      due?: boolean;
      revisitMinutes?: number;
    }[];
    closed?: {
      id: number;
      goal: string;
      state: "done" | "drop";
      progress?: string;
    }[];
    typicalAroundNow: { activity: string; around: string; days: number }[];
    activity?: LivingTask;
    pausedActivity?: LivingTask;
    recent: { title: string; minutesAgo: number; offline?: boolean }[];
    sleepingMinutes?: number;
    lastSleepMinutes?: number;
    minutesSinceMeal?: number;
    minutesSinceDrink?: number;
  };
  id: string;
  name: string;
  room: string;
  bag: string[];
  inventory: {
    remaining?: number;
    id: string;
    name: string;
    stage?: "draft" | "ready";
    condition?: string;
  }[];
  gesture?: { id: string; at: number };
  impulse?: import("../../../../../src/modules/behavior/affect.mjs").Reflex & {
    at: number;
  };
  state: ObjectState;
  trip?: { path: ObjectState; target: string };
  busy: boolean;
  responding: boolean;
  asleep: boolean;
  error?: string;
  due: number;
  requests: { from: string }[];
  objects: (Fixture & { owner?: string; offer?: string; approach: Point })[];
  stations: string[];
};
export type Town = import("./environment").Environment & {
  cameraProgram?: import("./cameraDirector").CameraProgram;
  crowd?: import("./crowd").Crowd;
  narrative: {
    mode: "free" | "story" | "auto";
    intensity: "gentle" | "normal" | "busy";
    id?: string;
    name?: string;
    startsOn?: string;
    day?: number;
    days?: number;
    chapterDays?: number;
    storyDate?: string;
    channel?: string;
    milestones?: { id: string; chapter: number; fact: string }[];
    version?: string;
    finished?: boolean;
    busy: boolean;
    error?: string;
    options: {
      id: string;
      name: string;
      description: string;
      version: string;
    }[];
    active: import("./environment").WorldNotice[];
    history: { at: number; room: string; fact: string }[];
  };
  roomValues: Record<string, ObjectState["values"]>;
  lightsOff: Record<string, boolean>;
  universe: {
    current: {
      id: string;
      name: string;
      setting: string;
      rules: string[];
      entry: string;
      saveId: number;
      saveName: string;
    };
    packs: { id: string; name: string; version?: string }[];
    saves: { id: number; name: string; worldId: string }[];
  };
  table?: CardTable;
  tableSkills: { id: string; name: string }[];
  map: {
    title: string;
    version: string;
    bounds: number[];
    places: Record<string, { x: number; z: number; view?: number[] }>;
    doors: Record<string, { district: string }>;
    houses: { x: number; z: number; room: string; name: string }[];
  };
  running: boolean;
  ready: boolean;
  period: number;
  now: number;
  received: number;
  time: {
    now: number;
    rate: number;
    zone: string;
    local: string;
    period: string;
    userZone: string;
    override: string | null;
    offset: string;
  };
  members: Member[];
  contacts: {
    id: string;
    name: string;
    native: boolean;
    branch?: string;
    eligible: boolean;
    joinIssue?: string;
    solid: boolean;
    form: string;
    voice: boolean;
    affect?: import("../../../../../src/modules/behavior/affect.mjs").Affect;
    look?: import("./environment").World;
    selected?: { id: string; entry: string; name: string } | null;
    wearing?: string;
    model?: { entry: string; version: string; route: string };
  }[];
  rooms: {
    id: string;
    name: string;
    indoor?: boolean;
    host?: string;
    homeRoom?: string;
    description?: string;
    code: string;
  }[];
  events: {
    n: number;
    at: number;
    room: string;
    actor: string;
    channel?: string;
    to?: string;
    interrupt?: boolean;
    name: string;
    text: string;
    kind: string;
  }[];
};

export function chatLocation(
  town: Town,
  inside: string,
  following: string,
  district: string,
  preferred: string,
) {
  const outdoor = town.rooms.filter((r) => !r.indoor);
  const residents = town.members.filter((m) => !m.trip);
  const occupied = new Set(residents.map((m) => m.room));
  const target =
    inside ||
    (following ? residents.find((m) => m.id === following)?.room : undefined);
  const room =
    inside || following
      ? town.rooms.find((r) => r.id === target)
      : (outdoor.find((r) => r.id === district) ??
        outdoor.find((r) => r.id === preferred && occupied.has(r.id)) ??
        outdoor.find((r) => occupied.has(r.id)) ??
        outdoor[0]);
  return {
    room,
    outdoor,
    audience: residents.filter((m) => m.room === room?.id),
  };
}
type HandPlay = { kind: string; cards: number[]; seat: number };
export type CardTable = {
  id: string;
  name: string;
  room: string;
  revision: string;
  reason?: string;
  phase: string;
  seats: { id: string; name: string; status: string; reply?: string }[];
  theme: {
    felt: string;
    rail: string;
    gold: string;
    paper: string;
    red: string;
    ink: string;
    suits: string[];
    ranks: string[];
    badge: string;
  };
  hint?: number[];
  game?: {
    phase: string;
    turn: number;
    bid: number;
    landlord: number | null;
    multiplier: number;
    hand: number[];
    bottom: number[];
    remaining: number[];
    actions: (HandPlay | null)[];
    last: HandPlay | null;
    winner: number;
    spring: boolean;
  };
};
