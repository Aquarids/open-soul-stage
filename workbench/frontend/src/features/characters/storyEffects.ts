import * as T from "three";
import { fireworks as createShow } from "./fireworks";
import type { WorldNotice } from "./environment";
import type { Model } from "./assembly";

export function storyEffects(scene: T.Scene, model: Model | null) {
  let display: ReturnType<typeof createShow> | undefined;
  const count = 180;
  let points: T.Points<T.BufferGeometry, T.PointsMaterial> | undefined;
  const positions = new Float32Array(3 * count);
  const colors = new Float32Array(3 * count);
  const palette = [0xffce79, 0x91eaff, 0xffadad].map((v) => new T.Color(v));
  return (events: WorldNotice[] | undefined, now: number) => {
    const lots = model?.layout?.places;
    const event = events?.find(
      (e) => e.effect && e.until > now && (!lots || lots[e.room]),
    );
    if (event?.show && model && !model.indoor) {
      const center = lots?.[event.room];
      display ??= createShow(scene);
      display(
        event.show,
        Math.max(0, now - (event.startedAt ?? now)) / 1000,
        center?.x,
        center?.z,
      );
      if (points) points.visible = false;
      return;
    }
    display?.();
    if (!model || model.indoor || !event) {
      if (points) points.visible = false;
      return;
    }
    if (!points) {
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.BufferAttribute(positions, 3));
      geo.setAttribute("color", new T.BufferAttribute(colors, 3));
      points = new T.Points(
        geo,
        new T.PointsMaterial({
          size: 0.06,
          transparent: true,
          depthWrite: false,
          vertexColors: true,
          blending: T.AdditiveBlending,
        }),
      );
      points.frustumCulled = false;
      scene.add(points);
    }
    const lot = lots?.[event.room];
    const t = now / 1000;
    points.position.set(lot?.x ?? 0, 0, lot?.z ?? 0);
    points.visible = true;
    const fireworks = event.effect === "fireworks";
    points.material.size = fireworks ? 0.093 : 0.038;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.399963;
      const k = 3 * i;
      if (fireworks) {
        const burst = i % 3;
        const age = (t + burst * 1.32) % 6;
        const up = 1 - (2 * (i + 0.5)) / count;
        const r = Math.sqrt(1 - up * up);
        const radius = (1 - Math.exp(-1.65 * age)) * 1.86;
        positions[k] = (burst - 1) * 3.6 + radius * r * Math.cos(angle);
        positions[k + 1] =
          4.2 + (burst % 2) * 1.5 + radius * up - 0.21 * age * age;
        positions[k + 2] = -3 + radius * r * Math.sin(angle);
        palette[burst].toArray(colors, k);
        colors[k] *= Math.max(0, 1 - age / 3);
        colors[k + 1] *= Math.max(0, 1 - age / 3);
        colors[k + 2] *= Math.max(0, 1 - age / 3);
      } else {
        const summer = event.effect === "fireflies";
        positions[k] = ((i * 2.97) % 10) - 5 + Math.sin(t * 0.7 + angle) * 0.55;
        positions[k + 1] = summer
          ? 1.2 + Math.cos(t * 0.46 + angle) * 0.84
          : 4 - ((i * 0.77 + t * 0.55) % 4);
        positions[k + 2] = ((i * 1.31) % 11) - 3;
        const light = summer ? (1 + Math.sin(t * 2 + angle)) * 0.5 : 0.95;
        colors[k] = light;
        colors[k + 1] = light * (summer ? 1 : 0.55);
        colors[k + 2] = light * (summer ? 0.25 : 0.72);
      }
    }
    points.geometry.attributes.position.needsUpdate = true;
    points.geometry.attributes.color.needsUpdate = true;
  };
}
