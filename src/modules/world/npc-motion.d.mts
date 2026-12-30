export type NpcTrack = {
  id: string;
  asset: string;
  room: string;
  name: string;
  variant: number;
  start: number;
  end: number;
  frames: {
    at: number;
    point: number[];
    yaw: number;
    distance: number;
    moving?: boolean;
    action?: string;
  }[];
  line?: { text: string; until: number };
};
export function sampleNpc(
  track: NpcTrack,
  now: number,
):
  | {
      position: number[];
      yaw: number;
      moving: boolean;
      distance: number;
      opacity: number;
      action?: string;
    }
  | undefined;
