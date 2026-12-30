export type Point = [number, number, number];
export type PlacedItem = {
  name: string;
  kind: string;
  position: Point;
  slot: number;
};
export interface Fixture {
  uid: string;
  district?: string;
  source?: string;
  name: string;
  group: string;
  style?: { name?: string };
  actions: string[];
  activity?: { kind: string; title: string; mode: "finite" | "open" };
  contents?: string;
  position?: Point;
  control?: Point;
  label?: Point;
  yaw?: number;
  bounds?: [number, number, number, number];
  amount?: number;
  on?: boolean;
  held?: boolean;
  occupied?: boolean;
  parent?: string;
  surface?: number;
  placed?: PlacedItem[];
}
export type ObjectState = {
  pose: { position: Point; yaw: number; seated?: string };
  values: Record<
    string,
    {
      owner?: string;
      acting?: string;
      held?: boolean;
      amount?: number;
      occupied?: boolean;
      on?: boolean;
      placed?: PlacedItem[];
    }
  >;
  motion?: { start: number; end: number; op: string; uid?: string };
};
export function facingAt(yaw: number): "front" | "back" | "left" | "right";
export function sampleObject(
  state: ObjectState,
  now: number,
): {
  position: Point;
  yaw: number;
  sit: number;
  moving: boolean;
  values: ObjectState["values"];
  uid?: string;
  op?: string;
  reach?: number;
  grip?: number;
  drink?: number;
};
