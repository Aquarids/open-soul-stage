import { MathUtils, Vector3 } from "three";
import type { Town } from "./community";

type Shot = "idle" | "walk" | "speech" | "pair" | "action" | "rest";
type Pose = [number, number, number, number];
export type CameraProgram = {
  lead: number;
  pairRange: number;
  shots: Record<Shot, { from: Pose; to: Pose; seconds: number }>;
};
type Subject = {
  id: string;
  position: Vector3;
  moving: boolean;
  yaw: number;
  speaking: boolean;
  liveSide?: number;
  active: boolean;
  bed?: Vector3;
  flat: boolean;
  seated: number;
};
type Actor = { body: { position: Vector3; visible: boolean } };
type Lens = { distance: number; pitch: number; theta: number };

export function chooseSubject(town: Town, current: string, speaker: string) {
  const present = town.members.find((m) => m.id === current);
  const latest = [...town.events]
    .reverse()
    .find(
      (e) =>
        e.kind === "speech" &&
        e.actor !== "user" &&
        town.now - e.at < 7000 * town.time.rate,
    );
  const rank = (m: Town["members"][number]) => {
    if (m.asleep) return 0;
    if (m.id === speaker) return 7;
    if (m.id === latest?.actor) return 6;
    if (m.trip || (m.state.motion?.end ?? 0) > town.now) return 5;
    if (m.life?.activity?.started || m.responding) return 4;
    return 1;
  };
  return town.members.reduce(
    (best, m) => (!best || rank(m) > rank(best) ? m : best),
    present,
  )?.id;
}

export function cameraDirector() {
  const aim = new Vector3();
  let subject = "",
    shot: Shot = "idle",
    elapsed = 0,
    hold = 0,
    partner = "",
    direction = 1;
  function reset() {
    subject = "";
    partner = "";
    hold = elapsed = 0;
    direction = 1;
  }
  function update(
    program: CameraProgram,
    lead: Subject,
    cast: ReadonlyMap<string, Actor>,
    anchor: Vector3,
    lens: Lens,
    dt: number,
    aspect: number,
    reduced: boolean,
    firstFrame = false,
  ) {
    const { id, position, bed, moving } = lead;
    const changed = subject !== id;
    const single = !!lead.liveSide && !bed && !moving;
    const cut =
      firstFrame ||
      (changed &&
        (single ||
          lens.distance <= 0 ||
          lens.distance > 20 ||
          anchor.distanceToSquared(bed ?? position) > 36));
    if (changed) {
      subject = id;
      partner = "";
      hold = 0;
    }
    let peer: Vector3 | undefined,
      nextPartner = "";
    if (!bed && !moving && !lead.active && !single) {
      let nearest = program.pairRange;
      for (const [key, { body }] of cast) {
        if (key === id || !body.visible) continue;
        const d =
          position.distanceTo(body.position) - (partner === key ? 0.35 : 0);
        if (d < nearest) {
          nearest = d;
          peer = body.position;
          nextPartner = key;
        }
      }
    }
    partner = nextPartner;
    const desired: Shot = bed
      ? "rest"
      : moving
        ? "walk"
        : peer
          ? "pair"
          : single || lead.speaking
            ? "speech"
            : lead.active
              ? "action"
              : "idle";
    hold -= dt;
    if (
      changed ||
      (desired !== shot &&
        (hold <= 0 || bed || moving || single || shot === "rest"))
    ) {
      shot = desired;
      elapsed = 0;
      hold = shot === "speech" ? 2.6 : 1.3;
      if (!changed) direction *= -1;
    }
    const track = program.shots[shot];
    elapsed += dt;
    const u = reduced
      ? 0.5
      : (1 - Math.cos((Math.PI * elapsed) / track.seconds)) / 2;
    const sample = (i: number) => MathUtils.lerp(track.from[i], track.to[i], u);
    let distance = sample(0);
    const width = Math.max(0.32, aspect);
    aim.copy(bed ?? position);
    if (!bed) {
      aim.y += (lead.flat ? 1.12 : 1.02) + 0.08 * lead.seated;
      if (peer && shot === "pair") {
        const gap = position.distanceTo(peer);
        aim.x = (position.x + peer.x) / 2;
        aim.z = (position.z + peer.z) / 2;
        distance = Math.max(
          distance,
          (gap + 1.55) / (width * 0.57),
          4.6 + Math.abs(position.z - peer.z) * 0.55,
        );
      } else if (moving) {
        const ahead = Math.min(program.lead, width * 0.82);
        aim.x += Math.sin(lead.yaw) * ahead;
        aim.z += Math.cos(lead.yaw) * ahead;
      }
    }
    aim.y += sample(3);
    distance = Math.max(distance, (bed ? 2.7 : 1.58) / (width * 0.58));
    const turn = single
      ? (lead.liveSide ?? 0) * (0.22 + sample(1) * 0.5)
      : sample(1) * direction;
    const delta = Math.atan2(
      Math.sin(turn - lens.theta),
      Math.cos(turn - lens.theta),
    );
    const blend = cut
      ? 1
      : 1 - Math.exp(-dt * (distance > lens.distance ? 2.3 : 1.28));
    lens.theta += delta * blend;
    lens.pitch = MathUtils.lerp(lens.pitch, sample(2), blend);
    lens.distance = MathUtils.lerp(lens.distance, distance, blend);
    anchor.lerp(aim, cut ? 1 : 1 - Math.exp(-dt * (moving ? 7 : 2.75)));
    return shot;
  }
  return { update, reset };
}
