const W = 768,
  H = 512;
export function paint(base, rgba, o) {
  const [l, t, r, b] = o.src,
    h = o.height * H,
    w = ((r - l) * W * h) / ((b - t) * H),
    left = o.x * W - w / 2,
    top = o.y * H - h;
  for (let y = Math.max(0, Math.ceil(top)); y < Math.min(H, top + h); y++)
    for (let x = Math.max(0, Math.ceil(left)); x < Math.min(W, left + w); x++) {
      const i =
          4 *
          (Math.floor((t + ((y - top) / h) * (b - t)) * H) * W +
            Math.floor((l + ((x - left) / w) * (r - l)) * W)),
        j = 4 * (y * W + x),
        a = rgba[i + 3] / 255;
      for (let k = 0; k < 3; k++)
        base[j + k] = Math.round(rgba[i + k] * a + base[j + k] * (1 - a));
      base[j + 3] = Math.round(255 * a + base[j + 3] * (1 - a));
    }
}
export function mountOf(o) {
  if (
    /吊灯|吊扇|悬吊|天花板悬挂|吊线|吊顶|垂吊|pendant light|chandelier/i.test(
      o.name + " " + (o.detail ?? ""),
    )
  )
    return "ceiling";
  if (/壁挂|壁灯|墙挂|挂画/.test(o.name)) return "wall";
  if (["ceiling", "wall", "floor"].includes(o.mount)) return o.mount;
  return o.motion === "hang" ? "wall" : "floor";
}
export function sourceBounds(rgba, mount) {
  let l = W,
    t = H,
    r = 0,
    b = 0,
    count = 0;
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 24) continue;
    const x = (i >> 2) % W,
      y = Math.floor((i >> 2) / W);
    l = Math.min(l, x);
    t = Math.min(t, y);
    r = Math.max(r, x + 1);
    b = Math.max(b, y + 1);
    count++;
  }
  if (count < 64 || count > W * H * 0.65 || r - l < 3 || b - t < 3)
    throw Error("图层缺失或背景不透明");
  return [
    Math.max(0, l - 2) / W,
    (mount === "ceiling" ? t : Math.max(0, t - 2)) / H,
    Math.min(W, r + 2) / W,
    b / H,
  ];
}
export function measuredProp(object, rgba) {
  const mount = mountOf(object),
    src = sourceBounds(rgba, mount);
  const [l, t, r, b] = object.box;
  const height = Math.min(
    b - t,
    ((r - l) * (src[3] - src[1])) / (src[2] - src[0]),
  );
  const x = (l + r) / 2,
    y = mount === "ceiling" ? height : b;
  const width = (height * (src[2] - src[0])) / (src[3] - src[1]);
  return {
    ...object,
    mount,
    src,
    x,
    y,
    height,
    box: [x - width / 2, y - height, x + width / 2, y],
  };
}
export function sceneProp(o, indoor) {
  return {
    ...o,
    uid: String(o.index),
    mount: mountOf(o),
    src: o.src ?? o.box,
    on: o.on ?? true,
    x: o.x ?? (o.box[0] + o.box[2]) / 2,
    y: o.y ?? o.box[3],
    height: o.height ?? o.box[3] - o.box[1],
    rate: indoor ? 0 : o.depth === "front" ? 1.25 : 0.72,
  };
}

export function checkSuspension(item, rgba) {
  if (item.support !== "ceiling" || Math.abs(item.y - item.height) > 1e-6)
    throw Error("缺少顶部支撑");
  const [l, t, r, b] = item.src;
  const rows = new Uint8Array(H);
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 24) continue;
    const x = (i >> 2) % W,
      y = Math.floor((i >> 2) / W);
    if (x < l * W || x >= r * W || y < t * H || y >= b * H)
      throw Error("物件边缘被截断");
    rows[y] = 1;
  }
  if (rows.slice(Math.round(t * H), Math.round(b * H)).some((v) => !v))
    throw Error("吊挂部件中断");
  return "顶部已固定，吊挂连续，主体边缘完整（本地几何检查）。";
}
