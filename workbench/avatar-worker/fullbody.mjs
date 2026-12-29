import { isolateClothing } from "../../src/modules/avatar/motion/occlusion.mjs";
import { alignArms } from "../../src/modules/avatar/motion/seams.mjs";
import { reuseIdentity } from "./identity.mjs";
import { faceParts, rearPlate } from "./face.mjs";
import { mouthParts } from "./mouth.mjs";
import { bindSecondary } from "../../src/modules/avatar/motion/dynamics.mjs";
import { fitHands } from "./hand-width.mjs";
import { measureBrows } from "./brows.mjs";
import { transparent } from "./alpha.mjs";
import { readPlates, splitLayers, handArt } from "./layers.mjs";
import { refine, boundsOf, annotation } from "./locate.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { writePsdBuffer, initializeCanvas } from "ag-psd";
initializeCanvas(createCanvas);
const W = 1024,
  H = 1536;
const clamp = (t, a, b) => Math.max(a, Math.min(t, b));
function stripWhite(ctx) {
  const im = ctx.getImageData(0, 0, W, H),
    p = im.data,
    queue = new Int32Array(W * H);
  let n = 0;
  function push(i) {
    if (i < 0 || i >= W * H || !p[i * 4 + 3]) return;
    const j = i * 4;
    if (Math.min(p[j], p[j + 1], p[j + 2]) < 235) return;
    p[j + 3] = 0;
    queue[n++] = i;
  }
  for (let x = 0; x < W; x++) {
    push(x);
    push(x + W * (H - 1));
  }
  for (let y = 0; y < H; y++) {
    push(y * W);
    push(y * W + W - 1);
  }
  for (let k = 0; k < n; k++) {
    const i = queue[k];
    if (i % W) push(i - 1);
    if ((i + 1) % W) push(i + 1);
    push(i - W);
    push(i + W);
  }
  ctx.putImageData(im, 0, 0);
}
function removeDetachedScraps(part) {
  const ctx = part.canvas.getContext("2d"),
    { w, h } = part;
  const im = ctx.getImageData(0, 0, w, h),
    data = im.data;
  const seen = new Uint8Array(w * h),
    q = new Int32Array(w * h);
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] || data[4 * i + 3] < 64) continue;
    let count = 1,
      low = h,
      high = 0;
    q[0] = i;
    seen[i] = 1;
    for (let j = 0; j < count; j++) {
      const k = q[j],
        y = Math.floor(k / w);
      low = Math.min(low, y);
      high = Math.max(high, y);
      for (const n of [k - w, k + w, k - 1, k + 1]) {
        if (
          n < 0 ||
          n >= seen.length ||
          seen[n] ||
          Math.abs((n % w) - (k % w)) > 1 ||
          data[4 * n + 3] < 64
        )
          continue;
        seen[n] = 1;
        q[count++] = n;
      }
    }
    if (count > w * h * 0.07 || high - low > h * 0.4) continue;
    for (let j = 0; j < count; j++) data[4 * q[j] + 3] = 0;
  }
  ctx.putImageData(im, 0, 0);
}

function anchors(spec) {
  const result = {};
  for (const name of [
    "neck",
    "waist",
    "mouth",
    "eyeL",
    "eyeR",
    "shoulderL",
    "shoulderR",
    "elbowL",
    "elbowR",
    "wristL",
    "wristR",
    "hipL",
    "hipR",
    "kneeL",
    "kneeR",
    "ankleL",
    "ankleR",
  ]) {
    const v = spec[name];
    if (
      !Array.isArray(v) ||
      v.length !== 2 ||
      v.some((x) => !Number.isFinite(x) || x <= 0 || x >= 1)
    )
      throw Error("Invalid anchor " + name);
    result[name] = [Math.round(v[0] * W), Math.round(v[1] * H)];
  }
  for (const side of ["L", "R"]) {
    const [sh, el, wr, hip, knee, ankle] = [
      "shoulder",
      "elbow",
      "wrist",
      "hip",
      "knee",
      "ankle",
    ].map((n) => result[n + side]);
    if (!(
      sh[1] < el[1] &&
      el[1] < wr[1] &&
      hip[1] < knee[1] &&
      knee[1] < ankle[1] &&
      Math.abs(wr[0] - result.waist[0]) > 160
    ))
      throw Error("A-pose required");
  }
  if (!(
    result.eyeL[0] < result.eyeR[0] &&
    result.neck[1] < result.waist[1] &&
    result.shoulderL[0] < result.shoulderR[0] &&
    result.hipL[0] < result.hipR[0]
  ))
    throw Error("Landmark order");
  if (!Number.isFinite(spec.hem) || spec.hem < 0.34 || spec.hem > 0.65)
    throw Error("hem");
  return result;
}
export async function fullBody(bytes, spec, options) {
  const img = await loadImage(bytes);
  if (img.height < img.width || img.height / img.width > 2.5)
    throw Error("Expected full portrait");
  const a = anchors(spec);
  const source = createCanvas(W, H),
    src = source.getContext("2d");
  src.drawImage(img, 0, 0, W, H);
  const hasAlpha = transparent(src);
  if (!hasAlpha) stripWhite(src);
  const {
    boxes,
    spans,
    internal = new Set(),
  } = spec.boxes ? refine(src, a, spec) : { boxes: {}, spans: {} };
  if (spec.garment)
    for (const side of ["L", "R"]) {
      const sh = a["shoulder" + side],
        wr = a["wrist" + side],
        el = "elbow" + side;
      if (spans[el] && !internal.has(el))
        spans[el] *=
          Math.abs(wr[1] - sh[1]) / Math.hypot(wr[0] - sh[0], wr[1] - sh[1]);
    }
  const radius = (key, base) =>
    spans[key] ? clamp(spans[key] * 0.445, base * 0.68, base * 1.38) : base;
  const brows = measureBrows(src, a);
  const parts = [];
  function piece(id, name, points, draw) {
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const socket = /^(fore|hand)(L|R)$/.exec(id);
    const joint = socket && a["wrist" + socket[2]];
    const overlap = socket ? radius("wrist" + socket[2], 22) : 0;
    if (joint) {
      xs.push(joint[0] - overlap, joint[0] + overlap);
      ys.push(joint[1] - overlap, joint[1] + overlap);
    }
    const x = Math.max(0, Math.floor(Math.min(...xs))),
      y = Math.max(0, Math.floor(Math.min(...ys)));
    const w = Math.min(W, Math.ceil(Math.max(...xs))) - x,
      h = Math.min(H, Math.ceil(Math.max(...ys))) - y;
    if (w < 1 || h < 1) throw Error("Empty part " + id);
    const canvas = createCanvas(w, h),
      ctx = canvas.getContext("2d");
    ctx.save();
    ctx.translate(-x, -y);
    if (draw) draw(ctx);
    else {
      const box = boxes[id];
      if (box) {
        const pad = id === "head" ? 22 : 30;
        ctx.beginPath();
        ctx.rect(
          box[0] - pad,
          box[1] - pad,
          box[2] - box[0] + 2 * pad,
          box[3] - box[1] + 2 * pad,
        );
        ctx.clip();
      }
      ctx.beginPath();
      for (const p of points) ctx.lineTo(...p);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(source, 0, 0);
    }
    ctx.restore();
    if (joint) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(joint[0] - x, joint[1] - y, overlap, 0, Math.PI * 2);
      ctx.clip();
      ctx.globalCompositeOperation = "destination-over";
      ctx.drawImage(source, -x, -y);
      ctx.restore();
    }
    const item = { id, name, canvas, x, y, w, h };
    parts.push(item);
    return item;
  }
  function ellipse(id, name, [x, y], rx, ry, fill) {
    return piece(
      id,
      name,
      [
        [x - rx - 1, y - ry - 1],
        [x + rx + 1, y + ry + 1],
      ],
      (c) => {
        c.beginPath();
        c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        c.fillStyle = fill;
        c.fill();
      },
    );
  }
  function socket(id, name, [x, y], rx, ry) {
    return piece(
      id,
      name,
      [
        [x - rx, y - ry],
        [x + rx, y + ry],
      ],
      (c) => {
        c.beginPath();
        c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        c.clip();
        c.drawImage(source, 0, 0);
      },
    );
  }
  const [cx, wy] = a.waist,
    ny = a.neck[1],
    hem = Math.round(H * spec.hem);
  const waistWidth = (a.shoulderR[0] - a.shoulderL[0]) * 0.36;
  const skirtTop = wy + 14;
  const edgeSkirt = hem + 3;
  const legWidth = (a.hipR[0] - a.hipL[0]) * 0.36;
  const sample = (x, y) =>
    "rgb(" + [...src.getImageData(x, y, 1, 1).data.slice(0, 3)].join(",") + ")";
  const upperBody = [],
    arms = [],
    legs = [],
    headParts = [];
  for (const [side, s] of [
    ["L", -1],
    ["R", 1],
  ]) {
    const label = s < 0 ? "右" : "左";
    const sh = a["shoulder" + side],
      el = a["elbow" + side],
      wr = a["wrist" + side],
      hip = a["hip" + side],
      knee = a["knee" + side],
      ankle = a["ankle" + side];
    const outside = s < 0 ? 0 : W;
    const ax = sh[0] - s * 20;
    const elbowRadius = radius("elbow" + side, 24),
      kneeRadius = radius("knee" + side, 37);
    const armEdge = [
      [ax, sh[1] - 74],
      [ax + s * 8, sh[1] + 78],
      [el[0] - s * 66, el[1] + 26],
      [wr[0] - s * 70, wr[1] - 8],
      [wr[0] - s * 46, wr[1] + 240],
    ];
    const kneeColor = sample(...knee);
    const shinTop =
      knee[1] - (spec.garment ? Math.round(kneeRadius * 0.9) : 17);
    const bootTop = ankle[1] - 22;
    const outsideHip = hip[0] + s * legWidth;
    const insideHip = hip[0] - s * legWidth;
    const thighBox = boxes["thigh" + side];
    const thighWidth =
      spec.garment && thighBox
        ? Math.max(legWidth + 20, (thighBox[2] - thighBox[0]) * 0.56)
        : legWidth + 20;
    const outerKnee = knee[0] + s * thighWidth,
      innerKnee = knee[0] - s * thighWidth;
    const pants = sample(knee[0], Math.round((hem + knee[1]) / 2));
    const inset = ((knee[0] - hip[0]) * (hem - hip[1])) / (knee[1] - hip[1]);
    legs.push(
      ellipse(
        "hipCap" + side,
        label + "大腿补面",
        [hip[0] + inset, hem - 48],
        Math.max(28, legWidth + 1),
        clamp(hem - hip[1] + 12, 62, 70),
        pants,
      ),
    );
    legs.push(
      piece(
        "thigh" + side,
        label + "大腿",
        spec.garment
          ? [
              [cx, hem - legWidth * 0.67],
              [hip[0] + s * thighWidth, hem - legWidth * 0.67],
              [outerKnee, knee[1] + 24],
              [innerKnee, knee[1] + 24],
              [cx, hem + legWidth],
            ]
          : [
              [insideHip, edgeSkirt],
              [outsideHip, edgeSkirt - 12],
              [outerKnee, hem],
              [outerKnee, knee[1] + 14],
              [innerKnee, knee[1] + 14],
              [insideHip - s * 14, hem + 58],
            ],
      ),
    );
    legs.splice(
      legs.length - 1,
      0,
      ellipse(
        "joint" + side,
        label + "膝盖",
        knee,
        kneeRadius,
        kneeRadius + 1,
        kneeColor,
      ),
    );
    legs.push(
      piece("calf" + side, label + "小腿", [
        [innerKnee, shinTop],
        [outerKnee, shinTop],
        [outside, ankle[1] + 27],
        [cx, ankle[1] + 27],
      ]),
    );
    legs.push(
      piece("shoe" + side, label + "靴子", [
        [outside, bootTop],
        [cx, bootTop],
        [cx, H],
        [outside, H],
      ]),
    );
    const armColor = sample(...el);
    arms.push(
      spec.garment
        ? socket(
            "shoulderCap" + side,
            label + "肩部",
            sh,
            waistWidth * 0.68,
            waistWidth * 0.67,
          )
        : ellipse(
            "shoulderCap" + side,
            label + "肩垫",
            [sh[0] - s * 12, sh[1] - 8],
            41,
            39,
            sample(sh[0] + s * 24, sh[1] + 31),
          ),
    );
    arms.push(
      piece("upper" + side, label + "上臂", [
        armEdge[0],
        [outside, sh[1] - 74],
        [outside, el[1] + 24],
        [el[0] + s * 22, el[1] + 24],
        [el[0] - s * 30, el[1] - 8],
        armEdge[1],
      ]),
    );
    arms.push(
      ellipse(
        "elbowCap" + side,
        label + "手肘",
        el,
        elbowRadius,
        elbowRadius,
        armColor,
      ),
    );
    arms.push(
      piece("fore" + side, label + "前臂", [
        [el[0] - s * 42, el[1] - 13],
        [el[0] + s * 22, el[1] - 40],
        [outside, el[1] - 40],
        [outside, wr[1] - 4],
        [wr[0] + s * 26, wr[1] + 18],
        [wr[0] - s * 52, wr[1] - 16],
        armEdge[2],
      ]),
    );
    arms.push(
      piece("hand" + side, label + "手掌", [
        [wr[0] - s * 45, wr[1] - 24],
        [wr[0] + s * 40, wr[1] - 5],
        [outside, wr[1] - 6],
        [outside, wr[1] + 220],
        armEdge[4],
      ]),
    );
  }
  const L = a.shoulderL,
    R = a.shoulderR;
  const collar = ny + 5;
  const collarTop = spec.garment
    ? ny + Math.round(waistWidth * 0.07)
    : Math.min(ny + 10, Math.max(ny, spec.features?.chin?.[1] ?? ny) + 4);
  const bodyPoints = [
    [cx - waistWidth * 0.32, collarTop],
    [cx + waistWidth * 0.32, collarTop],
    [cx + 56, collar + 27],
    [R[0] + 20, R[1] - 73],
    [R[0] - 3, R[1] + 66],
    [R[0] + 47, wy + 34],
    [L[0] - 47, wy + 34],
    [L[0] + 5, L[1] + 66],
    [L[0] - 20, L[1] - 73],
    [cx - 54, collar + 27],
  ];
  const torso = piece("torso", "身体", bodyPoints);
  const neck = spec.garment
    ? piece(
        "neck",
        "脖子",
        [
          [cx - waistWidth, ny - waistWidth * 0.23],
          [cx + waistWidth, collarTop + 3],
        ],
        (c) => {
          const band = 2;
          c.drawImage(
            source,
            cx - waistWidth,
            collarTop,
            2 * waistWidth,
            band,
            cx - waistWidth,
            ny - waistWidth * 0.23,
            2 * waistWidth,
            collarTop - ny + waistWidth * 0.23 + 2,
          );
        },
      )
    : ellipse(
        "neck",
        "脖子",
        a.neck,
        Math.min(34, waistWidth * 0.29),
        30,
        sample(cx, collarTop + 3),
      );
  upperBody.push(neck, torso);
  const l = a.hipL[0],
    r = a.hipR[0],
    extentL = boxes.skirt
      ? boxes.skirt[0] + 10
      : (a.wristL[0] + a.kneeL[0]) / 2,
    extentR = boxes.skirt
      ? boxes.skirt[2] - 10
      : (a.wristR[0] + a.kneeR[0]) / 2;
  const mergedArms = internal.has("elbowL") || internal.has("elbowR");
  const skirt = piece(
    "skirt",
    "下装",
    spec.garment
      ? [
          [extentL - 20, skirtTop - 32],
          [extentR + 20, skirtTop - 32],
          [extentR + 20, hem],
          [extentL - 20, hem],
        ]
      : [
          [cx - waistWidth - 12, skirtTop - 32],
          [cx + waistWidth + 12, skirtTop - 32],
          [cx + waistWidth + 18, skirtTop + 14],
          [mergedArms ? cx + waistWidth + 50 : extentR, skirtTop + 35],
          [extentR + 42, hem + 8],
          [r + legWidth, hem + 8],
          [r + legWidth, hem - 30],
          [r - legWidth, hem - 7],
          [cx, hem + 8],
          [l + legWidth, hem - 8],
          [l - legWidth - 25, hem - 28],
          [l - legWidth - 25, hem + 5],
          [extentL - 42, hem + 5],
          [mergedArms ? cx - waistWidth - 50 : extentL, skirtTop + 30],
          [cx - waistWidth - 18, skirtTop + 14],
        ],
  );
  const skirtCtx = skirt.canvas.getContext("2d");
  const skirtPixels = skirtCtx.getImageData(0, 0, skirt.w, skirt.h);
  if (!spec.garment)
    for (let x = 0; x < skirt.w; x++) {
      const center = x + skirt.x;
      if (Math.min(Math.abs(center - l), Math.abs(center - r)) > legWidth * 1.6)
        continue;
      for (let y = skirt.h - 1; y >= skirt.h - 54; y--) {
        const i = (y * skirt.w + x) * 4;
        const c = skirtPixels.data;
        if (c[i + 3] > 100 && c[i] + c[i + 1] + c[i + 2] > 360) break;
        c[i + 3] = 0;
      }
    }
  skirtCtx.putImageData(skirtPixels, 0, 0);
  upperBody.push(skirt);
  const plates = await readPlates(options.sheet);
  if (!spec.features) throw Error("invalid face sheet 缺少五官定位");
  a.features = spec.features;
  for (const key of ["eyeL", "eyeR", "mouth"]) a[key] = spec.features[key];
  if (options.rearSheet) plates[0] = await rearPlate(options.rearSheet);
  if (spec.garment) {
    plates[2] = plates[3] = null;
    if (!options.rearSheet) plates[0] = null;
  }
  const span = a.eyeR[0] - a.eyeL[0];
  const identity = options.identity
    ? await reuseIdentity(options.identity, a)
    : null;
  const lipArt =
    identity?.lips ??
    (await mouthParts(
      options.mouthSheet,
      a.mouth,
      boxes.mouth,
      span,
      a.features,
    ));
  if (identity) headParts.push(...identity.pieces);
  else {
    if (!lipArt) throw Error("invalid mouth sheet");
    const generated = await faceParts(
      options.faceSheet,
      plates[1],
      a,
      boxes,
      brows,
    );
    headParts.push(...generated.pieces, lipArt.mouth, generated.fringe);
  }
  for (const part of parts) {
    const side = part.id.slice(-1);
    const key = part.id.slice(0, -1);
    const joints = {
      upper: ["elbow", "shoulder", 25],
      fore: ["elbow", "wrist", 25],
      thigh: ["knee", "hip", 38],
      calf: ["knee", "ankle", 38],
    };
    if (!Object.hasOwn(joints, key)) continue;
    const [tip, parent, base] = joints[key],
      r = radius(tip + side, base),
      pt = a[tip + side],
      other = a[parent + side];
    const theta = Math.atan2(other[1] - pt[1], other[0] - pt[0]);
    const dx = Math.cos(theta),
      dy = Math.sin(theta);
    const merged = tip === "elbow" && internal.has(tip + side);
    const boneLength = Math.hypot(other[0] - pt[0], other[1] - pt[1]);
    const context = part.canvas.getContext("2d"),
      data = context.getImageData(0, 0, part.w, part.h);
    for (let y = 0; y < part.h; y++)
      for (let x = 0; x < part.w; x++) {
        const ex = x + part.x - pt[0],
          ey = y + part.y - pt[1];
        const d = ex * dx + ey * dy;
        if (merged) {
          const f = clamp(d / boneLength, 0, 1);
          const width = key === "upper" ? 36 + 26 * f : 36 + 8 * f;
          const i = 4 * (y * part.w + x) + 3;
          data.data[i] *=
            clamp(width - Math.abs(ex * dy - ey * dx) + 0.5, 0, 1) *
            clamp(boneLength + width * 0.75 - d, 0, 1);
        }
        if (spec.garment && key === "upper") {
          const distance = Math.hypot(
            ex - other[0] + pt[0],
            ey - other[1] + pt[1],
          );
          const t = clamp(
            (distance - waistWidth * 0.29) / (waistWidth * 0.35),
            0,
            1,
          );
          const along = clamp(
            (boneLength - d + waistWidth * 0.26) / (waistWidth * 0.43),
            0,
            1,
          );
          data.data[4 * (y * part.w + x) + 3] *= t * t * (3 - 2 * t) * along;
        }
        if (spec.garment && key === "fore" && d > boneLength) {
          const shoulderRadius = radius("elbow" + side, 24);
          data.data[4 * (y * part.w + x) + 3] *= clamp(
            shoulderRadius -
              Math.hypot(x + part.x - other[0], y + part.y - other[1]) +
              0.5,
            0,
            1,
          );
        }
        if (d < 0) {
          const i = 4 * (y * part.w + x) + 3;
          data.data[i] *= clamp(r - Math.hypot(ex, ey) + 0.5, 0, 1);
        }
      }
    context.putImageData(data, 0, 0);
  }
  const ordered = [...legs, ...arms, ...upperBody, ...headParts];
  if (spec.boxes && !spec.garment) {
    const remaining = createCanvas(W, H),
      mask = remaining.getContext("2d");
    mask.drawImage(source, 0, 0);
    mask.globalCompositeOperation = "destination-out";
    for (const part of ordered) mask.drawImage(part.canvas, part.x, part.y);
    function extend(part, top, bottom) {
      const from = Math.max(0, Math.floor(top)),
        to = Math.min(H, Math.ceil(bottom));
      if (to <= from) return;
      const recovered = mask.getImageData(0, from, W, to - from);
      const pixels = recovered.data;
      for (let i = 3; i < pixels.length; i += 4) {
        const x = ((i - 3) / 4) % W,
          y = from + Math.floor((i - 3) / (4 * W));
        if (
          pixels[i] < 70 ||
          (part === skirt &&
            y >= hem &&
            x > a.kneeL[0] - legWidth * 1.4 &&
            x < a.kneeR[0] + legWidth * 1.4)
        )
          pixels[i] = 0;
      }
      mask.putImageData(recovered, 0, from);
      let count = 0,
        left = part.x,
        right = part.x + part.w,
        y0 = part.y,
        y1 = part.y + part.h;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 128) continue;
        const x = (i / 4) % W,
          y = from + Math.floor(i / 4 / W);
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y + 1);
        count++;
      }
      if (count < 1200) return;
      const canvas = createCanvas(right - left, y1 - y0),
        ctx = canvas.getContext("2d");
      ctx.drawImage(
        remaining,
        left,
        from,
        right - left,
        to - from,
        0,
        from - y0,
        right - left,
        to - from,
      );
      ctx.drawImage(part.canvas, part.x - left, part.y - y0);
      Object.assign(part, {
        canvas,
        x: left,
        y: y0,
        w: canvas.width,
        h: canvas.height,
      });
    }
    if (mergedArms) {
      const limit = Math.min(hem, Math.max(a.wristL[1], a.wristR[1]) + 76);
      for (const sign of [-1, 1]) {
        mask.beginPath();
        mask.moveTo(cx + sign * (waistWidth + 56), wy + 18);
        mask.lineTo(cx + sign * (waistWidth + 56 + (limit - wy) * 0.6), limit);
        mask.lineTo(cx + sign * W, limit);
        mask.lineTo(cx + sign * W, wy + 18);
        mask.closePath();
        mask.fill();
      }
    }
    extend(skirt, wy + 18, Math.max(a.kneeL[1], a.kneeR[1]) + 60);
  }

  const hands = handArt(plates, spec.handDirections);
  if (identity?.back && spec.garment) {
    const { x, y, w, h } = identity.back;
    spec.identityBack = [x, y, x + w, y + h];
  }
  if (spec.garment && identity?.tail) {
    const polygon = spec.contours?.tail;
    if (polygon?.length)
      for (const part of [...legs, skirt]) {
        const ctx = part.canvas.getContext("2d");
        ctx.save();
        ctx.globalCompositeOperation = "destination-out";
        ctx.beginPath();
        for (const [u, v] of polygon)
          ctx.lineTo(u * W - part.x, v * H - part.y);
        ctx.closePath();
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.fill();
        ctx.restore();
      }
    const tail = identity.tail,
      dir = tail.x + tail.w / 2 > cx ? 1 : -1;
    const anchor = a[dir > 0 ? "hipR" : "hipL"];
    tail.x = Math.round(anchor[0] - dir * span * 0.18 - (dir > 0 ? 0 : tail.w));
    tail.y = Math.round(hem - tail.h * 0.4);
    ordered.unshift(tail);
    spec.contours = { ...spec.contours, tail: null };
  }
  const layers = splitLayers(ordered, a, boxes, spec, plates, source);
  if (identity) {
    const back = ordered.find((p) => p.id === "hairBack");
    if (back && identity.back && !options.rearSheet)
      Object.assign(back, identity.back);
    if (!back && identity.back) ordered.unshift(identity.back);
    layers.parts = [
      ...new Set([...layers.parts, ...identity.pieces.map((p) => p.id)]),
    ].filter((key) => ordered.some((p) => p.id === key));
  }
  const variants = [lipArt.mouthOpen, lipArt.mouthSmile, lipArt.mouthHush];
  if (spec.garment)
    alignArms(a, (id) => {
      const part = ordered.find((p) => p.id === id);
      if (!part) return;
      const ctx = part.canvas.getContext("2d");
      const pixels = ctx.getImageData(0, 0, part.w, part.h);
      return {
        x: part.x,
        y: part.y,
        pixels,
        commit() {
          ctx.putImageData(pixels, 0, 0);
        },
      };
    });
  if (!spec.garment) {
    const visible = boundsOf(ordered);
    isolateClothing({ a }, (id) => {
      const p = ordered.find((item) => item.id === id),
        box = visible[id];
      if (!p || !box) return;
      const [x, y, r, b] = box;
      if (x >= r || y >= b) return;
      const context = p.canvas.getContext("2d");
      const pixels = context.getImageData(x - p.x, y - p.y, r - x, b - y);
      return {
        x,
        y,
        pixels,
        commit() {
          context.putImageData(pixels, x - p.x, y - p.y);
        },
      };
    });
  }
  if (!spec.garment) removeDetachedScraps(skirt);
  const bounds = boundsOf([...ordered, ...variants]);
  const packing = { ...bounds };
  for (const p of hands.pieces) packing[p.id] = [0, 0, p.w, p.h];
  const atlas = createCanvas(2048, 2048),
    ac = atlas.getContext("2d");
  let tx = 0,
    ty = 0,
    row = 0;
  const sprite = {};
  for (const part of [...ordered, ...variants, ...hands.pieces].sort(
    (a, b) =>
      packing[b.id][3] -
      packing[b.id][1] -
      (packing[a.id][3] - packing[a.id][1]),
  )) {
    const { id, canvas } = part;
    const [x, y, right, bottom] = packing[id];
    const w = right - x,
      h = bottom - y;
    if (tx + w > 2048) {
      tx = 0;
      ty += row + 4;
      row = 0;
    }
    if (ty + h > 2048) throw Error("atlas overflow");
    ac.drawImage(canvas, x - part.x, y - part.y, w, h, tx, ty, w, h);
    sprite[id] = [tx, ty, w, h, x, y];
    tx += w + 4;
    row = Math.max(row, h);
  }
  const rig = {
    version: 1,
    ...(spec.garment ? { armFit: 1 } : { clothingSeparated: true }),
    ...(identity
      ? { faceVersion: options.identity.rig.faceVersion }
      : { faceVersion: 1 }),
    lips: { source: "image", version: 1 },
    hasAlpha,
    brows,
    gestures: hands.anchors,
    handDirections: spec.handDirections,
    a,
    sprite,
    bounds,
    boxes,
    layers,
    skin: sample(a.neck[0], (a.eyeL[1] + a.mouth[1]) / 2),
  };
  fitHands(rig, atlas, spec.handFit);
  bindSecondary(rig, ac);
  const composite = createCanvas(W, H),
    cc = composite.getContext("2d");
  const children = ordered.map(({ canvas, x, y, name, id }) => {
    if (id === "mouth") ({ canvas, x, y } = lipArt.mouthOpen);
    if (id.startsWith("lid")) return { canvas, left: x, top: y, name };
    cc.drawImage(canvas, x, y);
    return { canvas, left: x, top: y, name };
  });
  const file = writePsdBuffer(
    { width: W, height: H, canvas: composite, children },
    { trimImageData: true },
  );
  return {
    file,
    overlay: annotation(source, a, bounds, boxes),
    rig,
    texture: atlas.toBuffer("image/png"),
    still: composite.toBuffer("image/png"),
  };
}
