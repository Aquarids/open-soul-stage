import * as T from "three";
import { assemble, type Model } from "./assembly";
import type { PlacedItem } from "../../../../../src/modules/world/object-motion.mjs";

function setting(item: PlacedItem): Model["parts"] {
  const parts: Model["parts"] = [];
  const shape = (
    form: string,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) => parts.push([form, color, x, y, z, w, h, d, 0, 0, "setting"]);
  const round = (color: string, y: number, r: number, h: number) =>
    shape("cylinder", color, 0, y, 0, r, h, r);
  const cream = "fff0d3";
  if (item.kind === "drink") {
    round("edd3b0", 0.009, 0.178, 0.018);
    round("407890", 0.083, 0.121, 0.133);
    round(cream, 0.149, 0.125, 0.013);
    round("8b4d2a", 0.156, 0.104, 0.004);
    shape("ball", "407890", 0.065, 0.09, 0, 0.05, 0.076, 0.04);
  } else if (item.kind === "snack" || item.kind === "meal") {
    round(cream, 0.012, 0.19, 0.024);
    if (item.kind === "meal") {
      round("ba6846", 0.05, 0.158, 0.067);
      round(cream, 0.085, 0.166, 0.015);
      shape("ball", "edc678", 0, 0.094, 0, 0.146, 0.055, 0.146);
      shape("ball", "619350", 0.013, 0.122, 0.014, 0.06, 0.015, 0.03);
    } else {
      round("f0bd69", 0.064, 0.117, 0.078);
      round("a96535", 0.104, 0.11, 0.011);
      shape("ball", "db6455", 0.01, 0.12, 0, 0.045, 0.041, 0.045);
    }
  } else {
    shape("box", "83a0d7", 0, 0.038, 0, 0.14, 0.076, 0.12);
    shape("box", "b3c3ed", 0, 0.082, 0, 0.147, 0.026, 0.125);
    shape("box", cream, 0, 0.05, 0, 0.028, 0.098, 0.13);
  }
  return parts;
}

export function tabletop(
  scene: T.Scene,
  geo: Map<string, T.BufferGeometry>,
  mats: Map<string, T.Material>,
) {
  const shown = new Map<string, { key: string; group: T.Group }>();
  return (
    id: string,
    items?: PlacedItem[],
    offset?: { x: number; z: number },
  ) => {
    const old = shown.get(id);
    if (!old && !items?.length) return;
    const key = JSON.stringify([items, offset?.x, offset?.z]);
    if (old?.key === key) return;
    if (old) {
      old.group.removeFromParent();
      old.group.traverse((v) => {
        if (v instanceof T.InstancedMesh) v.dispose();
      });
      shown.delete(id);
    }
    if (!items?.length) return;
    const parts: Model["parts"] = [];
    for (const item of items) {
      for (const part of setting(item)) {
        part[2] += item.position[0];
        part[3] += item.position[1];
        part[4] += item.position[2];
        parts.push(part);
      }
    }
    const rig: Record<string, T.Group> = {};
    assemble({ parts }, false, scene, new T.Group(), rig, geo, mats);
    const group = rig["room:setting"];
    if (offset) group.position.set(offset.x, 0, offset.z);
    shown.set(id, { key, group });
  };
}
