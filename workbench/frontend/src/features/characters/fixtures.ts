import * as T from "three";
import type { Model } from "./assembly";
import type { tabletop } from "./tabletop";
import type {
  ObjectState,
  sampleObject,
} from "../../../../../src/modules/world/object-motion.mjs";

export type FixtureActor = {
  body: T.Group;
  bones: Record<string, T.Group>;
  frame?: ReturnType<typeof sampleObject> | null;
};

export function sceneFixtures(
  model: Model | null,
  rig: Record<string, T.Group>,
  showItems: ReturnType<typeof tabletop>,
  illuminate: (uid: string, group: string, on?: boolean) => void,
) {
  const down = new T.Vector3(0, -1, 0);
  function reach(actor: FixtureActor, point: T.Vector3, weight: number) {
    const arm = actor.bones["body:armR"];
    if (!arm || !weight) return;
    const dir = actor.body.worldToLocal(point).sub(arm.position);
    arm.scale.y = T.MathUtils.lerp(
      1,
      T.MathUtils.clamp(dir.length() / 0.375, 0.88, 1.52),
      weight,
    );
    arm.quaternion.slerp(
      new T.Quaternion().setFromUnitVectors(down, dir.normalize()),
      weight,
    );
  }
  return (
    values: (district?: string) => ObjectState["values"] | undefined,
    lookup: (id: string) => FixtureActor | undefined,
    solo?: string,
  ) => {
    for (const o of model?.objects ?? []) {
      const uid = o.source ?? o.uid,
        v = values(o.district)?.[uid];
      if (o.surface != null)
        showItems(
          o.uid,
          v?.placed,
          o.district ? model?.layout?.places[o.district] : undefined,
        );
      const owner = v?.acting ?? v?.owner ?? solo;
      const actor = owner ? lookup(owner) : undefined;
      const frame = actor?.frame?.uid === uid ? actor.frame : undefined;
      const visible = frame?.values[uid] ?? v;
      illuminate(o.uid, o.group, visible?.on ?? o.on);
      if (actor && o.control && frame?.reach)
        reach(actor, new T.Vector3(...o.control), frame.reach);
      if (!o.position || !o.actions.includes("pick_up")) continue;
      const group = rig["room:" + o.group];
      const grip = frame?.grip ?? (visible?.held ? 1 : 0),
        sip = frame?.drink ?? 0;
      group.position.fromArray(o.position);
      if (actor) {
        const hand = new T.Vector3(0.27, 0.81, 0.44).lerp(
          new T.Vector3(0.045, 1.02, 0.476),
          sip,
        );
        group.position.lerp(actor.body.localToWorld(hand), grip);
        reach(
          actor,
          new T.Vector3(0.11, 0, 0)
            .applyQuaternion(actor.body.quaternion)
            .add(group.position),
          Math.max(grip, frame?.reach ?? 0),
        );
      }
      group.rotation.set(
        -0.99 * sip,
        (actor?.body.rotation.y ?? 0) * grip,
        0,
        "YXZ",
      );
      const water = o.contents && rig["room:" + o.contents];
      if (water && o.amount) {
        const level = (visible?.amount ?? o.amount) / o.amount;
        water.visible = level > 0;
        water.rotation.copy(group.rotation);
        water.position
          .set(0, (level - 1) * 0.16, 0)
          .applyQuaternion(group.quaternion)
          .add(group.position);
      }
    }
  };
}
