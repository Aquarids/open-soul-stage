import { turnLead, turnScale } from "../../src/modules/avatar/motion/turn.mjs";
import { bindSideShoulder } from "../../src/modules/avatar/motion/side-binding.mjs";
import { modelBox } from "../../src/modules/avatar/motion/model-space.mjs";
import {
  fitTurnSheet,
  garmentHem,
  shoeFloor,
} from "../../src/modules/avatar/motion/turn-fit.mjs";
import {
  cleanTurnAlpha,
  matchDirection,
} from "../../src/modules/avatar/motion/complexion.mjs";
import { rearFit } from "../../src/modules/avatar/motion/rear-fit.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { buildPreview } from "./posture-preview.mjs";
import { paintMesh } from "../../src/modules/avatar/motion/raster.mjs";
import { createProfileMotion } from "../../src/modules/avatar/motion/profile.mjs";
import { actionPose } from "../../src/modules/avatar/motion/actions.mjs";
import { strideClock } from "../../src/modules/avatar/motion/stride.mjs";
import {
  drawProp,
  bounds,
  pavement,
  prepareSupports,
} from "../../src/modules/world/draw-prop.mjs";
import { inFront, gridLines } from "../../src/modules/world/ground.mjs";
import {
  project,
  footprint,
  samplePath,
} from "../../src/modules/world/spatial.mjs";
const load = (b) => loadImage(Buffer.from(b, "base64"));
const png = (c) => c.toBuffer("image/png").toString("base64");
export async function actorRenderer(actor) {
  if (!actor) return;
  const front = await buildPreview(actor);
  const sheets = await Promise.all(
    actor.sheets.map(async (s, i) => {
      if (!s) return { frames: [], texture: i };
      const im = await load(s.bytes),
        c = createCanvas(im.width, im.height).getContext("2d");
      c.drawImage(im, 0, 0);
      return {
        frames: s.frames,
        texture: i,
        aspect: im.width / im.height,
        w: im.width,
        h: im.height,
        p: c.getImageData(0, 0, im.width, im.height).data,
      };
    }),
  );
  for (const s of sheets.slice(1, 3)) if (s.p) cleanTurnAlpha(s.p);
  for (const s of sheets.slice(3))
    matchDirection(
      { data: s.p, width: s.w, height: s.h },
      front.tone,
      s.frames[1],
    );
  for (const [i, s] of sheets.entries())
    if (i === 3 || (i >= 1 && i < 3 && s.frames.length === 9))
      s.fits = fitTurnSheet(
        { data: s.p, width: s.w, height: s.h },
        s.frames,
        actor.base.rig,
        i,
      );
  for (const s of sheets.slice(3)) {
    s.hem = garmentHem(front.image, actor.base.rig);
    s.sole = shoeFloor({ data: s.p, width: s.w, height: s.h }, s.frames[2]);
  }
  const side = sheets[3];
  bindSideShoulder(
    { width: side.w, height: side.h, data: side.p },
    side.frames,
  );
  const rear = sheets[4];
  if (rear)
    rear.legFit = rearFit(
      front.image,
      { width: rear.w, height: rear.h, data: rear.p },
      rear.frames,
      actor.base.rig,
    );
  const run = createProfileMotion(sheets),
    out = createCanvas(1024, 1536),
    c = out.getContext("2d");
  let wasSide = false;
  return (t, back, elapsed, reference, live) => {
    const moving = elapsed > 0 && elapsed < 4;
    const pose = moving
      ? actionPose(
          actor.base.rig.a,
          "walk",
          elapsed,
          actor.base.rig.bounds,
          actor.base.rig.gestures,
        )
      : undefined;
    let turnRest = false;
    const meshes = run({
      settle: reference
        ? undefined
        : (value) => {
            turnRest = value;
          },
      now: t,
      facing: reference ?? (back ? "back" : "front"),
      reduced: !!reference,
      destination: back ? "window" : "center",
      elapsed,
      path: { elapsed: 0 },
      body: pose,
      ...live,
    });
    if (!meshes) {
      if (wasSide) front.reset();
      wasSide = false;
      return front.render(t, reference ? "relaxed" : undefined, pose, true, {
        turnRest,
      });
    }
    wasSide = true;
    const buf = c.createImageData(1024, 1536);
    for (const m of meshes) {
      const s = sheets[m.texture];
      paintMesh(buf.data, 1024, 1536, s.p, s.w, s.h, m, 512, 1480, 1);
    }
    c.putImageData(buf, 0, 0);
    return out;
  };
}
export async function renderer(payload, width = 1152) {
  const { images, place } = payload,
    bg = await load(payload.background),
    actor = await actorRenderer(payload.actor);
  const w = width,
    h = Math.round((w * bg.height) / bg.width),
    v = { w, h, x: 0, y: 0, iw: w, ih: h };
  const pictures = {};
  for (const [k, b] of Object.entries(images)) pictures[k] = await load(b);
  for (const o of place.objects)
    if (o.support === "floor" && o.motion === "still")
      prepareSupports(pictures[o.img], o, createCanvas(256, 256));
  const ordered = place.objects
    .slice()
    .sort((a, b) => (a.contactY ?? a.y) - (b.contactY ?? b.y));
  const dest = createCanvas(w, h),
    c = dest.getContext("2d");
  const line = (points, color, thick = 1) => {
    c.beginPath();
    for (const [x, y] of points) c.lineTo(w * x, h * y);
    c.strokeStyle = color;
    c.lineWidth = thick;
    c.stroke();
  };
  const label = (text, x, y, color) => {
    c.font = "bold 14px sans-serif";
    c.fillStyle = "#131727dc";
    c.fillRect(x - 2, y - 16, c.measureText(text).width + 7, 20);
    c.fillStyle = color;
    c.fillText(text, x + 1, y);
  };
  function draw(t, guides = false, live) {
    const back = t >= 0.6 && t < 5.6,
      elapsed = Math.max(0, Math.min(4, back ? t - 0.6 : t - 5.6));
    const f = strideClock(elapsed).progress,
      progress = t < 0.6 ? 0 : back ? f : 1 - f;
    const p = place.spatial
      ? samplePath(place.spatial, live ? 0 : progress)
      : { x: 0.5, y: place.floor, height: place.height };
    c.drawImage(bg, 0, 0, w, h);
    if (place.road && live?.path?.offset)
      pavement(c, bg, v, place.road, live.path.offset);
    if (guides) {
      for (const points of gridLines(place.ground))
        line(points, "#44ffc5a8", 1.2);
      if (place.spatial) {
        const cam = place.spatial.camera;
        line(
          [
            [0, cam.horizon - cam.vanish * cam.tilt],
            [1, cam.horizon + (1 - cam.vanish) * cam.tilt],
          ],
          "#83cbff",
          2,
        );
        line(place.spatial.path, "#ff9bf4", 3);
      }
    }
    const layer = (front) => {
      for (const o of ordered)
        if (inFront(o, p.y, place.ground, p.x) === front)
          drawProp(
            c,
            pictures[o.img],
            o,
            v,
            live?.path?.offset ?? 0,
            t,
            0.1,
            1,
          );
    };
    layer(false);
    const size = p.height * h,
      px = p.x * w,
      py = p.y * h;
    c.save();
    c.translate(px, py);
    c.scale(size * 0.115, size * 0.018);
    const shade = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    shade.addColorStop(0, "#150e22a6");
    shade.addColorStop(1, "#150e2200");
    c.fillStyle = shade;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
    const person = actor?.(t, back, live ? 0 : elapsed, undefined, live);
    if (person) {
      const box = modelBox(px, py, size);
      c.drawImage(person, box.left, box.top, box.width, box.height);
    } else {
      line(
        [
          [p.x, p.y],
          [p.x, p.y - p.height],
        ],
        "#ff9bf4",
        6,
      );
      label("scale", px, py - size + 20, "#fff");
    }
    layer(true);
    if (guides) {
      for (const [i, o] of place.objects.entries()) {
        const q = bounds(o, pictures[o.img], v);
        c.strokeStyle = "#ffd072";
        c.lineWidth = 1.5;
        c.strokeRect(q.cx - q.w / 2, q.bottom - q.h, q.w, q.h);
        label(
          "#" + i + (o.metric ? " " + o.metric.heightM + "m" : ""),
          q.cx - q.w / 2,
          q.bottom - q.h + 17,
          "#ffd072",
        );
        if (o.metric) {
          const poly = footprint(o).map(([X, Z]) =>
            project(place.spatial.camera, X, Z),
          );
          line([...poly, poly[0]], "#ff9139", 2);
        }
        const cy = (o.contactY ?? o.y) * h;
        c.fillStyle = "#ef5656";
        c.beginPath();
        c.arc(q.cx, cy, 4, 0, Math.PI * 2);
        c.fill();
      }
      line(
        [
          [p.x, p.y - p.height],
          [p.x, p.y],
        ],
        "#ff9bf4",
        2,
      );
      label(
        "actor " + (place.spatial?.actorM ?? "?") + "m",
        px + 6,
        py - 4,
        "#ffaeed",
      );
    }
    return dest;
  }
  return draw;
}
export async function spatialPreview(payload) {
  const draw = await renderer(payload);
  const guide = png(draw(0, true));
  if (!payload.place.spatial) return { guide, preview: png(draw(0)) };
  const overview = createCanvas(1728, 768),
    ctx = overview.getContext("2d");
  for (const [i, t] of [0, 0.61, 2.25, 4.52, 5.62, 7.38, 9.9].entries()) {
    const image = draw(t);
    if (i === 1 || i === 4) continue;
    const n = [0, 2.25, 4.52, 7.38, 9.9].indexOf(t);
    ctx.drawImage(image, (n % 3) * 576, Math.floor(n / 3) * 384, 576, 384);
  }
  ctx.drawImage(draw(10, true), 1152, 384, 576, 384);
  return { guide, preview: png(overview) };
}
export async function turnReference(actor) {
  const render = await actorRenderer(actor);
  const out = createCanvas(1536, 1024),
    ctx = out.getContext("2d");
  for (const [i, direction] of ["front", "right", "back"].entries()) {
    const frame = render(1 + i, false, 0, direction);
    ctx.drawImage(frame, 128, 0, 768, 1536, 512 * i, 0, 512, 1024);
  }
  return out.toBuffer("image/png");
}

export async function profilePlate({ actor, candidate }) {
  const sheet = actor.sheets[3],
    image = await load(sheet.bytes);
  const [l, t, r, b] = sheet.frames[0],
    x = Math.round(l * image.width),
    y = Math.round(t * image.height),
    w = Math.round((r - l) * image.width),
    h = Math.round((b - t) * image.height);
  const tile = createCanvas(w, h),
    ctx = tile.getContext("2d");
  ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
  function bounds(g, width, height) {
    const { data } = g.getImageData(0, 0, width, height);
    let L = width,
      R = 0,
      T = height,
      B = 0;
    for (let i = 3; i < data.length; i += 4)
      if (data[i] > 100) {
        const u = (i >> 2) % width,
          v = Math.floor((i >> 2) / width);
        L = Math.min(L, u);
        T = Math.min(T, v);
        R = Math.max(R, u);
        B = Math.max(B, v);
      }
    if (B - T < height * 0.48 || R - L < width * 0.25)
      throw Error("empty profile");
    return [L, T, R - L + 1, B - T + 1];
  }
  const target = bounds(ctx, w, h);
  if (!candidate)
    return {
      tile: png(tile),
      ref: Buffer.from(await turnReference(actor)).toString("base64"),
    };
  const replacement = await load(candidate);
  const scratch = createCanvas(
    replacement.width,
    replacement.height,
  ).getContext("2d");
  scratch.drawImage(replacement, 0, 0);
  const src = bounds(scratch, replacement.width, replacement.height);
  if (
    src[2] >= replacement.width * 0.997 &&
    src[3] >= replacement.height * 0.997
  )
    throw Error("missing alpha");
  const out = createCanvas(image.width, image.height),
    g = out.getContext("2d");
  g.drawImage(image, 0, 0);
  g.clearRect(x, y, w, h);
  const [dx, dy, dw, dh] = target;
  g.drawImage(replacement, ...src, x + dx, y + dy, dw, dh);
  sheet.bytes = png(out);
  const draw = await actorRenderer(actor);
  const proof = createCanvas(1536, 900),
    p = proof.getContext("2d");
  p.fillStyle = "#36405a";
  p.fillRect(0, 0, 1536, 900);
  for (let i = 0; i < 3; i++) {
    const person = draw(1 + i * 0.36, false, 0, undefined, {
      facing: "right",
      destination: undefined,
      path: { walking: i > 0, elapsed: i * 0.36, remaining: 2 },
      reduced: !i,
    });
    p.drawImage(person, 112, 0, 800, 1536, i * 512, 0, 450, 864);
  }
  return {
    bytes: sheet.bytes,
    proof: png(proof),
    ref: Buffer.from(await turnReference(actor)).toString("base64"),
  };
}

export async function turnProof(actor) {
  const render = await actorRenderer(actor),
    sheet = createCanvas(1800, 1440),
    g = sheet.getContext("2d");
  g.fillStyle = "#31374d";
  g.fillRect(0, 0, sheet.width, sheet.height);
  const directions = ["right", "back", "left", "front"];
  let n = 0;
  for (const [i, facing] of directions.entries()) {
    const time = 1 + i;
    const target = (t) =>
      render(t, false, 0, undefined, {
        facing,
        destination: undefined,
        path: { elapsed: 0, walking: false },
      });
    target(time);
    for (let k = 0; k < 6; k++) {
      const part = target(
        time + (i === 0 ? turnLead : 0) + (k * 0.27 * turnScale) / 5,
      );
      g.drawImage(
        part,
        48,
        0,
        928,
        1100,
        (n % 6) * 300,
        Math.floor(n / 6) * 360,
        300,
        360,
      );
      n++;
    }
  }
  return png(sheet);
}
