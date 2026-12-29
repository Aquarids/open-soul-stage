import { measuredFace } from "./face.mjs";
import { drawDancer } from "../../src/modules/avatar/motion/dance.mjs";
import { inspectDynamics } from "./motion-check.mjs";
import { createDynamics } from "../../src/modules/avatar/motion/dynamics.mjs";
import { checkWristJoins } from "./wrist-check.mjs";
import { handChain, wrap } from "../../src/modules/avatar/motion/skeleton.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import {
  actions,
  drawAction,
  actionPose,
  sampleAction,
  bakeClip,
} from "../../src/modules/avatar/motion/actions.mjs";
export async function mouthViews(rig, texture) {
  const atlas = await loadImage(texture),
    sheet = createCanvas(1040, 230),
    c = sheet.getContext("2d");
  c.fillStyle = "#302d43";
  c.fillRect(0, 0, 1040, 230);
  const scale = 74 / (rig.a.eyeR[0] - rig.a.eyeL[0]);
  for (const [i, key] of [
    "mouth",
    "mouthSmile",
    "mouthOpen",
    "mouthHush",
  ].entries()) {
    const pose = sampleAction(rig, "smile", 0);
    pose.mouthKey = key;
    c.save();
    c.translate(i * 260, 0);
    c.beginPath();
    c.rect(0, 0, 260, 230);
    c.clip();
    c.translate(130, 162);
    c.scale(scale, scale);
    c.translate(-pose.mouth[0], -pose.mouth[1]);
    drawDancer(c, rig, atlas, 0, pose);
    c.restore();
  }
  return sheet.toBuffer("image/png");
}
export async function poseSheet(rig, texture, mouths) {
  const atlas = await loadImage(texture),
    canvas = createCanvas(
      1050,
      (rig.handCheck ? 1420 : 900) + (mouths ? 230 : 0),
    ),
    c = canvas.getContext("2d");
  c.fillStyle = "#302d43";
  c.fillRect(0, 0, canvas.width, canvas.height);
  rig.restVersion = 4;
  rig.actions = actions.map((clip) =>
    bakeClip(rig.a, clip, rig.bounds, rig.gestures),
  );
  if (rig.secondary) rig.secondary.check = inspectDynamics(rig);
  const joins = rig.wardrobe?.strip ? {} : checkWristJoins(rig, atlas);
  if (Object.values(joins).some((j) => j.failed))
    throw Error("invalid part wrist seam");
  const highRes =
    rig.wardrobe?.version === 4
      ? createCanvas(1372, 1764).getContext("2d")
      : null;
  actions.forEach(({ id, peak }, i) => {
    c.save();
    c.translate((i % 3) * 350, Math.floor(i / 3) * 450);
    c.beginPath();
    c.rect(0, 0, 350, 450);
    c.clip();
    c.translate(175 - rig.a.waist[0] * 0.255, 48);
    c.scale(0.255, 0.255);
    const dynamics = createDynamics(rig).sample(peak, (t) =>
      sampleAction(rig, id, t),
    );
    if (highRes) {
      highRes.resetTransform();
      highRes.clearRect(0, 0, 1372, 1764);
      highRes.translate(686 - rig.a.waist[0], 188);
    }
    const pose = drawAction(
      highRes ?? c,
      rig,
      atlas,
      id,
      peak,
      false,
      dynamics,
    );
    if (highRes) {
      c.imageSmoothingQuality = "high";
      c.drawImage(highRes.canvas, rig.a.waist[0] - 686, -188);
    }
    c.restore();
    if (!pose.legs.every((leg) => leg.knee.every(Number.isFinite)))
      throw Error("invalid part pose");
  });
  if (rig.handCheck) {
    for (const [row, id] of ["cute", "hush"].entries()) {
      const clip = actions.find((clip) => clip.id === id);
      const motion = createDynamics(rig);
      for (const [col, t] of [0.095, 0.127, 0.146, 0.18, 0.44].entries()) {
        const time = clip.duration * t;
        const [x, y] = actionPose(rig.a, id, time, rig.bounds, rig.gestures)
          .arms[1].wrist;
        c.save();
        c.translate(col * 210, 900 + row * 260);
        c.beginPath();
        c.rect(0, 0, 210, 260);
        c.clip();
        c.translate(105, 130);
        c.scale(0.8, 0.8);
        c.translate(-x, -y);
        drawAction(
          c,
          rig,
          atlas,
          id,
          time,
          false,
          motion.sample(time, (t) => sampleAction(rig, id, t)),
        );
        c.restore();
      }
    }
  }
  if (mouths) c.drawImage(await loadImage(mouths), 5, canvas.height - 230);
  rig.skeletonCheck = measureMotion(rig, atlas);
  return canvas.toBuffer("image/png");
}

export function expressionMotions(manifest, files) {
  const motions = (manifest.FileReferences.Motions ??= {});
  const presets = {
    cute: {
      ParamMouthForm: 0.85,
      ParamMouthOpenY: 0.24,
      ParamEyeLSmile: 0.7,
      ParamEyeRSmile: 0.7,
      ParamAngleZ: 3,
    },
    smile: {
      ParamMouthForm: 1,
      ParamMouthOpenY: 0.15,
      ParamEyeLSmile: 1,
      ParamEyeRSmile: 1,
    },
    wink: {
      ParamEyeLOpen: 0,
      ParamMouthForm: 0.86,
      ParamEyeRSmile: 0.55,
      ParamAngleZ: -2,
    },
  };
  for (const [id, values] of Object.entries(presets)) {
    const { duration } = actions.find((v) => v.id === id);
    const curves = Object.entries(values).map(([Id, value]) => {
      const neutral = Id.endsWith("Open") ? 1 : 0;
      return {
        Target: "Parameter",
        Id,
        Segments: [
          0,
          neutral,
          0,
          duration * 0.3,
          value,
          0,
          duration * 0.69,
          value,
          0,
          duration,
          neutral,
        ],
      };
    });
    const file = "character." + id + ".motion3.json";
    files[file] = Buffer.from(
      JSON.stringify({
        Version: 3,
        Meta: {
          Duration: duration,
          Fps: 30,
          Loop: false,
          AreBeziersRestricted: true,
          CurveCount: curves.length,
          TotalSegmentCount: 3 * curves.length,
          TotalPointCount: 4 * curves.length,
          UserDataCount: 0,
          TotalUserDataSize: 0,
        },
        Curves: curves,
      }),
    );
    motions[id[0].toUpperCase() + id.slice(1)] = [{ File: file }];
  }
}

export function measureMotion(rig, atlas) {
  const ctx = createCanvas(1, 1).getContext("2d");
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const checks = {};
  for (const clip of rig.actions) {
    let flex = 0,
      reach = 0,
      error = 0,
      contacts = 0,
      frames = 0;
    for (let i = 0; i < clip.frames.length; i++) {
      const pose = drawAction(
        ctx,
        rig,
        atlas,
        clip.id,
        Math.min(clip.duration, i / clip.fps),
      );
      frames++;
      for (const arm of pose.arms) {
        const { wrist, palm, tip } = handChain(arm);
        const s = arm.side;
        reach = Math.max(
          reach,
          dist(arm.elbow, arm.shoulder) /
            (dist(rig.a["elbow" + s], rig.a["shoulder" + s]) *
              (rig.bounds?.armReach ?? 1)),
          dist(arm.wrist, arm.elbow) /
            (dist(rig.a["wrist" + s], rig.a["elbow" + s]) *
              (rig.bounds?.armReach ?? 1)),
        );
        if (arm.grip >= 0.5 && arm.tip) {
          flex = Math.max(
            flex,
            (Math.abs(wrap(angle(wrist, palm) - angle(arm.elbow, wrist))) *
              180) /
              Math.PI,
          );
          if (arm.contact) {
            contacts++;
            error = Math.max(error, dist(tip, arm.target));
          }
        }
      }
    }
    if (
      ![flex, reach, error].every(Number.isFinite) ||
      reach > 1.015 ||
      flex > 22 ||
      error > Math.max(6, dist(rig.a.eyeL, rig.a.eyeR) * 0.1)
    )
      throw Error("invalid part wrist skeleton");
    checks[clip.id] = { frames, contacts, flex, reach, error };
  }
  return checks;
}

import { drawFaceGuides } from "../../src/modules/avatar/motion/skeleton.mjs";
export async function faceViews(rig, texture, source) {
  const [atlas, original] = await Promise.all([
    loadImage(texture),
    loadImage(source),
  ]);
  const out = createCanvas(1296, 864),
    c = out.getContext("2d");
  c.fillStyle = "#302d43";
  c.fillRect(0, 0, out.width, out.height);
  const { a } = rig,
    span = a.eyeR[0] - a.eyeL[0],
    scale = 432 / (span * 4.3);
  let measured;
  if (rig.faceVersion && a.features) {
    const map = createCanvas(atlas.width, atlas.height);
    map.getContext("2d").drawImage(atlas, 0, 0);
    measured = measuredFace(rig, map);
  }
  for (let i = 0; i < 3; i++)
    for (let row = 0; row < 2; row++) {
      c.save();
      c.translate(i * 432, row * 432);
      c.beginPath();
      c.rect(0, 0, 432, 432);
      c.clip();
      c.translate(216, 432 * 0.64);
      c.scale(scale, scale);
      c.translate(-(a.eyeR[0] + a.eyeL[0]) / 2, -a.eyeL[1]);
      if (i === 0) c.drawImage(original, 0, 0, 1024, 1536);
      else {
        const pose = sampleAction(rig, "smile", 0);
        pose.neck = a.neck;
        pose.headAngle = 0;
        pose.eyeOpenness = i === 1 ? { L: 1, R: 1 } : { L: 0, R: 0 };
        drawDancer(c, rig, atlas, 0, pose);
      }
      if (row)
        drawFaceGuides(c, i === 0 ? a.features : (measured ?? a.features));
      c.restore();
    }
  if (measured) auditRegistration(c, a, scale, measured);
  return out.toBuffer("image/png");
}

function auditRegistration(ctx, a, scale, measured) {
  const rgba = ctx.getImageData(0, 0, 1296, 432).data;
  const span = (a.eyeR[0] - a.eyeL[0]) * scale;
  const y0 = 432 * 0.64;
  function difference(from, to, x, y, r, h) {
    let delta = 0,
      count = 0;
    for (let j = Math.max(0, Math.round(y - h)); j < Math.min(432, y + h); j++)
      for (
        let i = Math.max(0, Math.round(x - r));
        i < Math.min(432, x + r);
        i++
      ) {
        const p = (j * 1296 + i) * 4;
        for (let k = 0; k < 3; k++)
          delta += Math.abs(
            rgba[p + from * 1728 + k] - rgba[p + to * 1728 + k],
          );
        count++;
      }
    return Math.round((delta / (3 * count)) * 10) / 10;
  }
  const lower = difference(
    0,
    1,
    216,
    y0 + 0.68 * span,
    0.48 * span,
    0.34 * span,
  );
  const target = a.features;
  const error = (key, axis) =>
    Math.abs(measured[key][axis] - target[key][axis]) * scale;
  const distance = (key) => Math.hypot(error(key, 0), error(key, 1));
  if (
    ["nose", "mouth", "chin"].some((k) => !(distance(k) <= span * 0.06)) ||
    ["jawL", "jawR"].some((k) => !(error(k, 0) <= span * 0.09))
  )
    failRegistration("下颌或嘴鼻与辅助线不符");
  const eyes = ["L", "R"].map((side) => {
    const [x, y] = target["eye" + side];
    const width = (points) =>
      Math.abs(points["inner" + side][0] - points["outer" + side][0]);
    const height = (points) =>
      points["lower" + side][1] - points["upper" + side][1];
    if (
      !(distance("eye" + side) <= span * 0.035) ||
      ["inner", "outer"].some(
        (key) => !(error(key + side, 0) <= span * 0.05),
      ) ||
      ["upper", "lower"].some(
        (key) => !(error(key + side, 1) <= span * 0.045),
      ) ||
      !(Math.abs(width(measured) - width(target)) <= width(target) * 0.1) ||
      !(Math.abs(height(measured) - height(target)) <= height(target) * 0.12)
    )
      failRegistration("眼角、眼缘或瞳孔中心与辅助线不符");

    const u = 216 + (x - (a.eyeL[0] + a.eyeR[0]) / 2) * scale,
      v = y0 + (y - a.eyeL[1]) * scale;
    return {
      reference: difference(0, 1, u, v, 0.4 * span, 0.255 * span),
      blink: difference(1, 2, u, v, 0.4 * span, 0.255 * span),
    };
  });
  if (!Number.isFinite(lower) || lower > 22)
    failRegistration("下颌或嘴鼻位置与绑定参考图不符");
  if (eyes.some((e) => !(e.reference < e.blink)))
    failRegistration(
      "睁眼后眼形或虹膜与参考图偏差过大，请重新定位眼角和上下眼睑",
    );
  if (eyes.some((e) => !(e.blink >= 5)))
    failRegistration("睁闭眼变化过小，请检查前发遮挡和眼部图层");
  return { lower, eyes };
}
function failRegistration(reason) {
  throw Error("invalid face sheet " + reason);
}
