export function skyline(
  ctx,
  width,
  height,
  panes,
  bounds,
  horizon,
  balcony,
  night,
) {
  const [left, top, right, bottom] = bounds;
  const w = (right - left) * width,
    h = (bottom - top) * height;
  let seed = 751;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ctx.save();
  ctx.beginPath();
  for (const [l, t, r, b] of panes)
    ctx.rect(l * width, t * height, (r - l) * width, (b - t) * height);
  ctx.clip();
  ctx.translate(left * width, top * height);
  const sky = ctx.createLinearGradient(0, 0, 0, h * horizon);
  sky.addColorStop(0, night ? "#080e26" : "#67ace4");
  sky.addColorStop(0.64, night ? "#18294c" : "#b4dff8");
  sky.addColorStop(1, night ? "#4c5475" : "#ffefdd");
  ctx.fillStyle = sky;
  ctx.fillRect(-1, -1, w + 2, h + 2);
  for (let row = 0; row < 3; row++) {
    const unit = h * (1 - horizon) * (0.09 + row * 0.045);
    for (let x = -unit; x < w;) {
      const size = unit * (0.8 + random() * 1.4),
        y = h * horizon + unit * (random() * 2.2 - 0.94 + row * 0.22);
      ctx.fillStyle = (
        night
          ? ["#283553", "#202d46", "#15223a"]
          : ["#b4cada", "#91aec8", "#728ea9"]
      )[row];
      ctx.fillRect(x, y, size, h - y + 1);
      ctx.fillRect(x + size * 0.22, y - unit * 0.12, size * 0.37, unit * 0.13);
      ctx.fillStyle = night ? "#0b193344" : "#fff4db45";
      ctx.fillRect(x, y, size * 0.27, h - y + 1);
      for (let yy = y + unit * 0.13; yy < h; yy += unit * 0.23)
        for (
          let xx = x + unit * 0.1;
          xx < x + size - unit * 0.12;
          xx += unit * 0.21
        ) {
          const value = random();
          ctx.fillStyle = night
            ? value > 0.85
              ? "#ffd597"
              : value > 0.74
                ? "#a2cbea80"
                : "#0b162f66"
            : value > 0.81
              ? "#d9f1ff99"
              : "#44658157";
          ctx.fillRect(xx, yy, unit * 0.105, unit * 0.14);
        }
      x += size * 0.98;
    }
  }
  if (balcony) {
    ctx.fillStyle = night ? "#10162897" : "#bcd3df44";
    ctx.fillRect(0, h * 0.604, w, h * 0.4);
    ctx.fillStyle = night ? "#141624" : "#47566a";
    for (const x of [0.18, 0.68])
      ctx.fillRect(w * x, h * 0.604, w * 0.019, h * 0.4);
    for (const y of [0.6, 0.91]) {
      ctx.fillRect(0, h * y, w, h * 0.028);
      ctx.fillStyle = night ? "#59627d" : "#b3c9d8";
      ctx.fillRect(0, h * y, w, h * 0.006);
      ctx.fillStyle = night ? "#141624" : "#47566a";
    }
  }
  ctx.restore();
}
