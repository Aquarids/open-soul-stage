export type Affect = {
  at: number;
  warmth: number;
  energy: number;
  tension: number;
  irritation: number;
  familiarity: number;
  novelty: number;
  weariness: number;
  anticipation: number;
  engagement: number;
  drift: number;
  sadness: number;
};
export function settle(state?: Affect, at?: number): Affect;
export type Reflex = {
  id: number;
  gesture: "none" | "nod" | "tilt" | "recoil" | "avert" | "shake";
  face:
    | "none"
    | "smile"
    | "blink"
    | "wink"
    | "squint"
    | "happy"
    | "angry"
    | "sad"
    | "laugh"
    | "surprised";
  strength: number;
  emotion: string;
  attention?: "stay" | "drift" | "drawn" | "neutral";
};
export function perceive(
  state: Affect | undefined,
  impulse: Reflex | null,
  at?: number,
  sensation?: {
    familiarity: number;
    weariness: number;
    affinity?: number;
    saturation?: number;
    contrast?: number;
  },
): Affect;
export function feeling(state: Affect): string;
