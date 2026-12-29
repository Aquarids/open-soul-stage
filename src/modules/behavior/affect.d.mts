export type Affect = {
  at: number;
  warmth: number;
  energy: number;
  tension: number;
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
};
export function perceive(state: Affect, impulse: Reflex, at?: number): Affect;
export function feeling(state: Affect): string;
