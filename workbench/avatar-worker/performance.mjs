import { createCanvas, loadImage } from "@napi-rs/canvas";
import {
  customPose,
  validateClip,
} from "../../src/modules/avatar/motion/custom.mjs";
import { drawDancer } from "../../src/modules/avatar/motion/dance.mjs";
export async function previewMotion({ rig, atlas, clip }) {
  const track = validateClip(clip, clip.kind);
  const src = await loadImage(Buffer.from(atlas, "base64"));
  const texture = createCanvas(src.width, src.height),
    g = texture.getContext("2d");
  g.drawImage(src, 0, 0);
  const portrait = track.kind === "expression";
  const w = portrait ? 260 : 310,
    h = portrait ? 260 : 352;
  const times = track.frames.map((f) => f.t);
  const cols = times.length > 9 ? 4 : 3;
  while (times.length % cols) {
    let k = 1;
    for (let j = 2; j < times.length; j++)
      if (times[j] - times[j - 1] > times[k] - times[k - 1]) k = j;
    times.splice(k, 0, (times[k - 1] + times[k]) / 2);
  }
  const canvas = createCanvas(w * cols, (h * times.length) / cols),
    ctx = canvas.getContext("2d");
  ctx.fillStyle = "#232138";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const [i, t] of times.entries()) {
    const time = t * track.duration,
      pose = customPose(rig, track, time);
    const scale = portrait
      ? w / (3.75 * (rig.a.eyeR[0] - rig.a.eyeL[0]))
      : Math.min(w / 1024, h / 1536);
    ctx.save();
    ctx.translate((i % cols) * w, Math.floor(i / cols) * h);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.translate(w / 2, portrait ? h * 0.58 : 0);
    ctx.scale(scale, scale);
    ctx.translate(
      portrait ? -rig.a.mouth[0] : -512,
      portrait ? -rig.a.eyeL[1] : 0,
    );
    drawDancer(ctx, rig, texture, time, pose);
    ctx.restore();
  }
  return canvas.toBuffer("image/png");
}
