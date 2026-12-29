import { headFrame } from "../../src/modules/avatar/motion/neck.mjs";
import {
  cheekSample,
  matchSkin,
} from "../../src/modules/avatar/motion/complexion.mjs";
import { loadImage, createCanvas } from "@napi-rs/canvas";
import { bindPerformer } from "../../src/modules/avatar/motion/performer.mjs";
import { actionPose } from "../../src/modules/avatar/motion/actions.mjs";
import { drawDancer } from "../../src/modules/avatar/motion/dance.mjs";
import { paintMesh } from "../../src/modules/avatar/motion/raster.mjs";
async function pixels(bytes) {
  const im = await loadImage(Buffer.from(bytes, "base64")),
    c = createCanvas(im.width, im.height).getContext("2d");
  c.drawImage(im, 0, 0);
  return c.getImageData(0, 0, im.width, im.height);
}
export async function buildPreview({ base, body }) {
  const rig = base.rig,
    tex = await loadImage(Buffer.from(base.atlas, "base64")),
    image = await pixels(body);
  const face = createCanvas(tex.width, tex.height).getContext("2d");
  face.drawImage(tex, 0, 0);
  const tone = cheekSample(face.getImageData(0, 0, tex.width, tex.height), rig);
  matchSkin(image, tone);
  let perform = bindPerformer(rig, image, 0);
  const sprite = { ...rig.sprite };
  for (const key of ["tail", "hairBack", "neck", "torso", "skirt", "accessory"])
    delete sprite[key];
  const head = { ...rig, sprite, wardrobe: null };
  function render(t, stance, bodyPose, transparent = false, follow) {
    const pose =
      bodyPose ?? actionPose(rig.a, "smile", 0.69, rig.bounds, rig.gestures);

    const driver = {
      breath: Math.sin(2 * t),
      parameters: { ParamMouthOpenY: 0.12 },
      ...follow,
    };
    if (!bodyPose) {
      const skull = headFrame(rig.a, driver);
      pose.neck = skull.neck;
      pose.headAngle = skull.angle;
    }
    if (t % 3.6 < 0.105) pose.eyeOpenness = { L: 0, R: 0 };
    const canvas = createCanvas(1024, 1536),
      c = canvas.getContext("2d");
    c.fillStyle = "#34394d";
    if (!transparent) c.fillRect(0, 0, 1024, 1536);
    for (const key of ["tail", "hairBack"]) {
      if (!rig.sprite[key]) continue;
      const [x, y, w, h, l, b] = rig.sprite[key];
      c.drawImage(tex, x, y, w, h, l, b, w, h);
    }
    const out = c.getImageData(0, 0, 1024, 1536);
    const paint = (p, mesh) =>
      paintMesh(
        out.data,
        1024,
        1536,
        p.data,
        p.width,
        p.height,
        mesh,
        512,
        1480,
        1,
      );
    const meshes = perform(t * 1000, bodyPose, driver, {}, stance);
    paint(image, meshes.torso);
    c.putImageData(out, 0, 0);
    drawDancer(c, head, tex, 0, { ...pose, legs: [], arms: [] });
    return canvas;
  }

  return {
    tone,
    image,
    render,
    reset() {
      perform = bindPerformer(rig, image, 0);
    },
  };
}
export async function posturePreview(input, bound) {
  const { render, reset } = bound ?? (await buildPreview(input));
  const montage = createCanvas(1800, 2520),
    ctx = montage.getContext("2d");
  for (const [i, stance] of [
    "listen",
    "together",
    "folded",
    "offer",
    "greet",
    "think",
  ].entries()) {
    reset();
    ctx.drawImage(
      render(2, stance),
      600 * (i % 3),
      900 * Math.floor(i / 3),
      600,
      900,
    );
  }
  for (let i = 0; i < 6; i++) {
    const yaw = (i % 3) - 1,
      pitch = i < 3 ? 1 : -1;
    const face = render(1.5, "relaxed", undefined, false, {
      yaw,
      pitch,
      roll: yaw,
      breath: 0,
    });
    const [nx, ny] = input.base.rig.a.neck;
    ctx.drawImage(
      face,
      nx - 200,
      ny - 136,
      400,
      240,
      (i % 3) * 600,
      1800 + Math.floor(i / 3) * 360,
      600,
      360,
    );
  }
  return montage.toBuffer("image/png");
}
