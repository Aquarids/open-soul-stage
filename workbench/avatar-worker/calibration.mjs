import { createCanvas, loadImage } from "@napi-rs/canvas";
import { drawDancer } from "../../src/modules/avatar/motion/dance.mjs";
import { customPose } from "../../src/modules/avatar/motion/custom.mjs";
import { presetFor } from "../../src/modules/avatar/motion/presets.mjs";
import { stroll } from "../../src/modules/avatar/motion/actions.mjs";
import { stabilize } from "../../src/modules/avatar/motion/calibration.mjs";
import { alignAtlas } from "../../src/modules/avatar/motion/seams.mjs";
export async function calibrationPreview({ rig, atlas, before, after, areas }) {
  const source = await loadImage(Buffer.from(atlas, "base64"));
  const tex = createCanvas(source.width, source.height),
    ctx = tex.getContext("2d");
  ctx.drawImage(source, 0, 0);
  alignAtlas(ctx, rig);
  const views = {
    face: [
      ["angry", 0.4],
      ["confused", 0.44],
      ["shy", 0.34],
    ],
    arms: [
      ["wave", 0.4],
      ["stretch", 0.44],
      ["shrug", 0.5],
    ],
    legs: [
      ["walk", 0.7],
      ["walk", 1.3],
      ["walk", 2.23],
    ],
  };
  const canvas = createCanvas(900, areas.length * 600),
    c = canvas.getContext("2d");
  c.fillStyle = "#28283f";
  c.fillRect(0, 0, canvas.width, canvas.height);
  for (const [section, area] of areas.entries()) {
    for (const [col, [id, at]] of views[area].entries())
      for (const [row, fit] of [before, after].entries()) {
        const clip = presetFor(id)?.clip;
        const pose = stabilize(
          rig,
          clip
            ? customPose(rig, clip, at * clip.duration)
            : stroll(rig, at, 340),
          fit,
        );
        const a = rig.a;
        const focus =
          area === "face"
            ? [a.neck[0], a.eyeL[1], 1.1]
            : area === "arms"
              ? [a.waist[0], a.shoulderL[1] + 110, 0.31]
              : [a.waist[0], (a.hipL[1] + a.ankleL[1]) / 2, 0.34];
        c.save();
        c.translate(col * 300, section * 600 + row * 300);
        c.beginPath();
        c.rect(0, 0, 300, 300);
        c.clip();
        c.translate(150, 150);
        c.scale(focus[2], focus[2]);
        c.translate(-focus[0], -focus[1]);
        drawDancer(c, rig, tex, 0, pose);
        c.restore();
      }
  }
  return canvas.toBuffer("image/png");
}
