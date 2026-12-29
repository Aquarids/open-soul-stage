import { legIK, fitSupport } from "./legs.mjs";
import { actionPose } from "./actions.mjs";
import { faceFrame } from "./skeleton.mjs";
const bounds = {
  bend: [0, 1],
  shift: [-1, 1],
  liftL: [0, 1],
  liftR: [0, 1],
  stepL: [0, 1],
  stepR: [0, 1],
  head: [-20, 20],
  lean: [-10, 10],
  nod: [-1, 1],
  smile: [0, 1],
  open: [0, 1],
  closeL: [0, 1],
  closeR: [0, 1],
  gazeX: [-1, 1],
  gazeY: [-1, 1],
  brow: [-1, 1],
  scowl: [-1, 1],
  frown: [0, 1],
  pout: [0, 1],
  upperL: [-15, 105],
  upperR: [-15, 105],
  foreL: [-35, 180],
  foreR: [-35, 180],
  wristL: [-32, 32],
  wristR: [-32, 32],
};
const rad = Math.PI / 180;
export const clipInstructions =
  '设计一段正面 Live2D 的关键帧动画。通过工具提交 {"duration":2.8,"frames":[{"t":0.25,"head":5},{"t":0.55,"smile":1}]}。时长1到8秒，frames中2到12帧。t是0到1之间严格递增的进度，首尾自动回到原位。每帧填写该时刻的绝对偏移，省略项为0。画面左L右R。head歪头、lean侧倾是顺时针角度，nod正值低头，smile微笑，open张嘴，closeL/closeR闭眼比例，gazeX向右看，gazeY向上看，brow挑眉，scowl正值皱眉、负值忧伤，frown嘴角下垂，pout抿嘴。动作可用bend屈膝下沉、shift左右移重心、liftL/liftR抬脚、stepL/stepR向外迈脚，均为比例。还可用upperL/upperR上臂和foreL/foreR前臂各自相对自然下垂向外抬起的角度，wristL/wristR手腕偏转。挥手宜上臂约40度，前臂约140到165度，反复摆腕。表情只用头和脸。每帧范围：' +
  JSON.stringify(bounds) +
  "。不要写程序或其他字段。";
export function validateClip(data, kind) {
  const fail = () => {
    throw Error("动作关键帧格式不正确");
  };
  if (
    !["action", "expression"].includes(kind) ||
    !Number.isFinite(data?.duration) ||
    data.duration < 1 ||
    data.duration > 8 ||
    !Array.isArray(data.frames) ||
    data.frames.length < 2 ||
    data.frames.length > 14
  )
    fail();
  const frames = [{ t: 0 }];
  let moved = false;
  for (const row of data.frames) {
    if (!Number.isFinite(row?.t) || row.t < 0 || row.t > 1) fail();
    if (row.t === 0 || row.t === 1) continue;
    if (row.t <= frames.at(-1).t) fail();
    const out = { t: row.t };
    for (const [key, value] of Object.entries(row)) {
      if (key === "t") continue;
      if (!Object.hasOwn(bounds, key) || !Number.isFinite(value)) fail();
      if (
        kind === "expression" &&
        /^(upper|fore|wrist|bend|shift|lift|step)/.test(key)
      )
        continue;
      const [lo, hi] = bounds[key];
      out[key] = Math.max(lo, Math.min(hi, value));
      if (Math.abs(out[key]) > 0.05) moved = true;
    }
    frames.push(out);
  }
  if (!moved || frames.length > 13) fail();
  frames.push({ t: 1 });
  return { duration: data.duration, kind, frames };
}
function rotate([x, y], [u, v], [a, b], angle) {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return [a + (x - u) * c - (y - v) * s, b + (x - u) * s + (y - v) * c];
}
export function customPose(rig, clip, time) {
  const t = Math.min(1, Math.max(0, time / clip.duration));
  const k = clip.frames.findIndex((f, i) => i && f.t >= t);
  const left = clip.frames[k - 1],
    right = clip.frames[k],
    u = (t - left.t) / (right.t - left.t),
    s = u * u * (3 - 2 * u);
  const value = (key) => (left[key] ?? 0) * (1 - s) + (right[key] ?? 0) * s;
  const { a } = rig,
    p = actionPose(a, "smile", 0, rig.bounds, rig.gestures);
  const lean = value("lean") * rad;
  const origin = p.waist;
  if (
    ["bend", "shift", "liftL", "liftR", "stepL", "stepR"].some(
      (key) => value(key) !== 0,
    )
  ) {
    const stride = a.hipR[0] - a.hipL[0];
    for (const leg of p.legs) {
      const lift = value("lift" + leg.side),
        step = value("step" + leg.side);
      leg.ankle = [
        leg.ankle[0] + (leg.side === "L" ? -1 : 1) * step * stride * 0.7,
        leg.ankle[1] - lift * leg.lower * 0.36,
      ];
      leg.weight = 1 - lift;
      leg.toe = (leg.side === "L" ? -1 : 1) * lift * 0.24;
    }
    p.waist = fitSupport(
      [
        a.waist[0] + value("shift") * stride * 0.36,
        a.waist[1] + value("bend") * stride * 0.65,
      ],
      p.legs,
    );
    for (const leg of p.legs) {
      leg.hip = leg.offset.map((offset, i) => p.waist[i] + offset);
      Object.assign(
        leg,
        legIK(
          leg.hip,
          leg.ankle,
          leg.upper,
          leg.lower,
          leg.side === "L" ? -1 : 1,
          1 - leg.weight,
        ),
      );
    }
  }
  p.lean = lean;
  p.swing = lean * 0.58;
  p.headAngle = lean + value("head") * rad;
  p.neck = rotate(a.neck, a.waist, p.waist, lean);
  p.neck[1] += value("nod") * (a.eyeR[0] - a.eyeL[0]) * 0.115;
  p.face = faceFrame(a, p.neck, p.headAngle);
  p.mouth = p.face.mouth;
  for (const arm of p.arms) {
    const side = arm.side,
      sign = side === "L" ? 1 : -1;
    const upper = lean + sign * value("upper" + side) * rad,
      fore = lean + sign * value("fore" + side) * rad;
    const sh = rotate(arm.shoulder, origin, p.waist, lean);
    const elbow = rotate(arm.elbow, arm.shoulder, sh, upper);
    arm.wrist = rotate(arm.wrist, arm.elbow, elbow, fore);
    arm.elbow = elbow;
    arm.shoulder = sh;
    arm.hand += fore + sign * value("wrist" + side) * rad;
  }
  p.expression.smile = value("smile");
  p.expression.frown = value("frown");
  p.expression.hush = value("pout");
  p.expression.scowl = value("scowl");
  if (clip.kind === "expression") p.armBlend = 1;
  p.eyeOpenness = { L: 1 - value("closeL"), R: 1 - value("closeR") };
  const span = a.eyeR[0] - a.eyeL[0];
  p.gaze = [value("gazeX"), value("gazeY")];
  p.eyeShift = [p.gaze[0] * span * 0.108, -p.gaze[1] * span * 0.061];
  p.brow = value("brow");
  p.open = value("open");
  if (p.open > 0.2 && rig.sprite?.mouthOpen) p.mouthKey = "mouthOpen";
  return p;
}
