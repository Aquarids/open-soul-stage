export function gesture(c, arm, pose, rig, atlas) {
  const id = arm.gesture,
    sprite = rig.sprite[id],
    anchors = rig.gestures?.[id];
  if (!sprite || !anchors) return false;
  const [x, y, w, h] = sprite,
    { wrist, tip } = anchors;
  if (
    ![wrist, tip].every(
      (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
    )
  )
    return false;
  const [u, v] = arm.wrist,
    sign = arm.side === "L" ? -1 : 1;
  const stretch = Math.max(0.5, Math.min(4, anchors.stretch || 1));
  const dx = (tip[0] - wrist[0]) * sign * stretch,
    dy = tip[1] - wrist[1];
  const target =
    id === "point"
      ? [pose.mouth[0] - u, pose.mouth[1] - v]
      : [sign * arm.size * 0.16, -arm.size * 0.95];
  const length =
    arm.size *
    (id === "point" ? Math.hypot(0.14, 1.28) : Math.hypot(0.16, 0.95));
  const scale = length / Math.max(1, Math.hypot(dx, dy));
  c.save();

  c.translate(u, v);
  const targetAngle = Math.atan2(target[1], target[0]);
  const start = arm.elbow
    ? Math.atan2(v - arm.elbow[1], u - arm.elbow[0])
    : targetAngle;
  const diff = targetAngle - start;
  const angle =
    arm.palmAngle ??
    start + Math.atan2(Math.sin(diff), Math.cos(diff)) * (arm.turn ?? 1);
  const project = ([x, y]) => {
    const theta = angle - Math.atan2(dy, dx),
      px = (x - wrist[0]) * sign * scale * stretch,
      py = (y - wrist[1]) * scale;
    return [
      u + px * Math.cos(theta) - py * Math.sin(theta),
      v + px * Math.sin(theta) + py * Math.cos(theta),
    ];
  };
  arm.tip = project(tip);
  if (
    Array.isArray(anchors.palm) &&
    anchors.palm.length === 2 &&
    anchors.palm.every(Number.isFinite)
  )
    arm.palm = project(anchors.palm);
  c.rotate(angle - Math.atan2(dy, dx));
  c.scale(sign * scale * stretch, scale);
  c.drawImage(atlas, x, y, w, h, -wrist[0], -wrist[1], w, h);
  c.restore();
  return true;
}

const cuffs = new WeakMap();
export function cuffPart(ctx, rig, atlas, arm) {
  const side = arm.side,
    a = rig.a,
    elbow = a["elbow" + side],
    wrist = a["wrist" + side];
  let records = cuffs.get(atlas);
  if (!records) {
    records = {};
    cuffs.set(atlas, records);
  }
  if (!Object.hasOwn(records, side))
    records[side] = measureCuff(ctx, rig, atlas, side, elbow, wrist);
  return records[side];
}
export function openSocket(ctx, rig, atlas, arm, tilt) {
  const { x, y, baseX, cy } = cuffPart(ctx, rig, atlas, arm);
  return [
    arm.wrist[0] + (x - baseX) * Math.cos(tilt) - (y - cy) * Math.sin(tilt),
    arm.wrist[1] + (x - baseX) * Math.sin(tilt) + (y - cy) * Math.cos(tilt),
  ];
}
export function wristBacking(ctx, rig, atlas, arm, socket) {
  const part = cuffPart(ctx, rig, atlas, arm);
  const { x, y, open, width } = part;
  const [u, v] = socket;
  const angle = Math.atan2(v - arm.elbow[1], u - arm.elbow[0]) + Math.PI / 2;
  const overlap = rig.wristJoins?.[arm.side]?.overlap ?? width * 0.48;
  const depth =
    Math.min(width, Math.max(5, overlap)) +
    Math.abs(Math.sin(arm.flex ?? 0)) * width * 0.5;
  ctx.save();
  ctx.translate(u, v);
  ctx.rotate(angle);
  const extra = Math.min(0.36, Math.max(0, overlap / width - 0.5));
  const strip = width * (0.78 + 0.42 * extra);
  const ontoHand = width * (0.26 + 0.48 * extra);
  const sample = width * (0.74 - 0.38 * extra);
  ctx.drawImage(
    open,
    x - sample / 2,
    y - width * (0.27 + 0.26 * extra),
    sample,
    Math.max(3, width * 0.14),
    -strip / 2,
    -ontoHand,
    strip,
    depth + ontoHand,
  );
  ctx.restore();
}
export function wristProfile(ctx, rig, atlas, side) {
  const { width, x, y, baseX, cy } = cuffPart(ctx, rig, atlas, { side });
  return {
    width,
    offset: [x - baseX, y - cy],
    overlap: Math.ceil(width * 0.48),
  };
}
export function sleeve(ctx, rig, atlas, arm, pose) {
  const side = arm.side;
  const part = cuffPart(ctx, rig, atlas, arm);
  if (!part) return false;
  const { canvas, x, y, baseX, baseY } = part;
  const [ex, ey] = arm.elbow;
  let [wx, wy] = arm.wrist;
  let openFold = 0;
  if (pose) {
    const f = arm.grip,
      theta = Math.atan2(wy - ey, wx - ex) + Math.PI / 2;
    const offX = x - baseX,
      offY = ((y - part.cy) * Math.hypot(wy - ey, wx - ex)) / (baseY - part.cy);
    wx += (1 - f) * (offX * Math.cos(theta) - offY * Math.sin(theta));
    wy += (1 - f) * (offX * Math.sin(theta) + offY * Math.cos(theta));
    wristBacking(ctx, rig, atlas, arm, [wx, wy]);
    if (f < 0.5) {
      openFold = 1 - f * (arm.gesture === "paw" ? 0.8 : 0.45);
    } else {
      const actual = { ...arm, wrist: [wx, wy] };
      gesture(ctx, actual, pose, rig, atlas);
      arm.tip = actual.tip;
      arm.palm = actual.palm;
    }
    arm.socket = [wx, wy];
  }
  ctx.save();
  ctx.translate(wx, wy);
  const a = -Math.atan2(baseY - y, baseX - x),
    b = Math.atan2(ey - wy, ex - wx);
  const k = Math.hypot(wy - ey, wx - ex) / Math.hypot(baseX - x, baseY - y);
  ctx.rotate(b);
  ctx.scale(k, 1);
  ctx.rotate(a);
  if (openFold) {
    const cut = Math.round(y - part.lip);
    const open = rig.openHands?.[side];
    if (open && Array.isArray(open.palm) && Array.isArray(open.tip)) {
      const world = ([dx, dy]) => {
        const localX = dx + baseX - x,
          localY = dy + part.cy - y;
        const folded =
          localY < cut - y ? cut - y + (localY + y - cut) * openFold : localY;
        const u = (localX * Math.cos(a) - folded * Math.sin(a)) * k,
          v = localX * Math.sin(a) + folded * Math.cos(a);
        return [
          wx + u * Math.cos(b) - v * Math.sin(b),
          wy + u * Math.sin(b) + v * Math.cos(b),
        ];
      };
      arm.palm = world(open.palm);
      arm.tip = world(open.tip);
    }
    ctx.drawImage(
      part.open,
      0,
      0,
      canvas.width,
      cut,
      -x,
      cut - y - cut * openFold,
      canvas.width,
      cut * openFold,
    );
    ctx.drawImage(
      part.open,
      0,
      cut - 1,
      canvas.width,
      canvas.height - cut + 1,
      -x,
      cut - y - 1,
      canvas.width,
      canvas.height - cut + 1,
    );
  } else ctx.drawImage(canvas, -x, -y);
  ctx.restore();
  return true;
}
function measureCuff(ctx, rig, tex, side, el, wr) {
  const len = Math.hypot(wr[0] - el[0], wr[1] - el[1]);
  const w = 240,
    h = Math.ceil(len) + 270,
    cx = w / 2,
    cy = 195;
  const canvas =
    ctx.canvas.ownerDocument?.createElement("canvas") ??
    new ctx.canvas.constructor(w, h);
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext("2d");
  c.save();
  c.translate(cx, cy);
  c.rotate(-Math.PI / 2 - Math.atan2(wr[1] - el[1], wr[0] - el[0]));
  for (const name of ["fore", "hand"]) {
    const [x, y, width, height, left, top] = rig.sprite[name + side];
    c.drawImage(
      tex,
      x,
      y,
      width,
      height,
      left - wr[0],
      top - wr[1],
      width,
      height,
    );
  }
  c.restore();
  const pixels = c.getImageData(0, 0, w, cy + 30).data;
  const rows = [];
  for (let y = cy - 45; y <= cy + 20; y++) {
    let count = 0,
      total = 0;
    for (let x = cx - 46; x <= cx + 46; x++) {
      const i = 4 * (y * w + x),
        r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2];
      if (
        pixels[i + 3] > 175 &&
        r > 96 &&
        r > g + 10 &&
        r > b + 9 &&
        g >= b - 12
      ) {
        count++;
        total += x;
      }
    }
    rows.push({ y, count, x: total / count });
  }
  let best;
  for (let i = 6; i < rows.length - 4; i++) {
    const before = rows.slice(i - 6, i).filter((p) => p.count >= 8);
    if (before.length < 5) continue;
    const total = before.reduce((n, p) => n + p.count, 0),
      drop =
        total / 6 - rows.slice(i, i + 4).reduce((n, p) => n + p.count, 0) / 4;
    if (drop > 5 && (!best || drop > best.drop))
      best = {
        drop,
        x: before.reduce((n, p) => n + p.x * p.count, 0) / total,
        y: rows[i].y,
        width: total / before.length,
      };
  }
  const x = best?.x ?? cx,
    y = best?.y ?? cy;
  const open =
    ctx.canvas.ownerDocument?.createElement("canvas") ??
    new ctx.canvas.constructor(w, h);
  open.width = w;
  open.height = h;
  const width = Math.max(
    14,
    Math.min(
      72,
      rig.handCheck?.base?.wrist ??
        best?.width ??
        Math.hypot(wr[0] - el[0], wr[1] - el[1]) * 0.18,
    ),
  );
  const oc = open.getContext("2d");
  const half = width * 0.52,
    lip = width * 0.32;
  oc.drawImage(canvas, 0, 0);
  c.globalCompositeOperation = "destination-out";
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(w, 0);
  c.lineTo(w, y - lip);
  c.lineTo(x + half + 2, y - lip);
  c.quadraticCurveTo(x + half, y + lip * 0.55, x, y + lip * 0.07);
  c.quadraticCurveTo(x - half, y + lip * 0.55, x - half - 2, y - lip);
  c.lineTo(0, y - lip);
  c.closePath();
  c.fill();
  return { canvas, open, cy, x, y, width, lip, baseX: cx, baseY: cy + len };
}
