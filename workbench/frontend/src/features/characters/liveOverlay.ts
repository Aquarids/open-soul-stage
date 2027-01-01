import type { FeedRow } from "./liveOutput";

const x = 1374,
  width = 504,
  top = 40,
  gap = 20;
const font = 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
const white = "#fffaf4",
  gold = "#ffdbab";
function panel(c: CanvasRenderingContext2D, y: number, height: number) {
  c.beginPath();
  c.roundRect(x, y, width, height, 26);
  c.fillStyle = "#101228ba";
  c.fill();
  c.lineWidth = 1.5;
  c.strokeStyle = "#ffffff33";
  c.stroke();
}
function fit(c: CanvasRenderingContext2D, text: string, limit: number) {
  if (c.measureText(text).width <= limit) return text;
  const chars = Array.from(text);
  let l = 0,
    r = chars.length;
  while (l < r) {
    const mid = Math.ceil((l + r) / 2);
    if (c.measureText(chars.slice(0, mid).join("") + "…").width <= limit)
      l = mid;
    else r = mid - 1;
  }
  return chars.slice(0, l).join("") + "…";
}
function hint(c: CanvasRenderingContext2D, names: string[], time: number) {
  panel(c, top, 188);
  c.font = "600 32px " + font;
  c.fillStyle = white;
  c.fillText("发送弹幕、送礼与角色互动", x + 27, top + 43);
  c.font = "500 26px " + font;
  c.fillStyle = "#e6e5ee";
  c.fillText("默认全体，@名字 对指定角色发言", x + 27, top + 89);
  const offset = (Math.floor(time / 8000) % Math.ceil(names.length / 2)) * 2;
  let left = x + 26;
  for (const name of names.slice(offset, offset + 2)) {
    c.font = "600 27px " + font;
    const text = fit(c, "@" + name, 194);
    const size = Math.ceil(c.measureText(text).width) + 26;
    c.fillStyle = "#ffca8d26";
    c.beginPath();
    c.roundRect(left, top + 116, size, 48, 14);
    c.fill();
    c.fillStyle = gold;
    c.fillText(text, left + 13, top + 140);
    left += size + 12;
  }
}
function wrap(c: CanvasRenderingContext2D, text: string, limit: number) {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const ch of paragraph) {
      if (line && c.measureText(line + ch).width > limit) {
        lines.push(line);
        line = "";
      }
      line += ch;
    }
    lines.push(line);
  }
  return lines;
}
function announcement(c: CanvasRenderingContext2D, y: number, lines: string[]) {
  const height = 76 + lines.length * 36;
  panel(c, y, height);
  c.font = "600 26px " + font;
  c.fillStyle = gold;
  c.fillText("直播公告", x + 26, y + 35);
  c.font = "500 27px " + font;
  c.fillStyle = white;
  lines.forEach((line, i) => c.fillText(line, x + 26, y + 77 + i * 36));
  return y + height + gap;
}
function paintRow(c: CanvasRenderingContext2D, row: FeedRow, y: number) {
  if (row.type === "host") {
    c.font = "600 27px " + font;
    c.fillStyle = "#ffce70";
    const lines = wrap(c, "主播：" + row.text, width - 48);
    for (const [i, line] of lines.entries())
      c.fillText(line, 22, y + 25 + i * 36);
    return 14 + 36 * lines.length;
  }
  const paid = row.type === "sc",
    gift = row.type === "gift";
  let left = 22;
  if (paid || gift) {
    c.fillStyle = paid ? "#ffb0ce" : "#96e8d2";
    c.font = "bold 23px " + font;
    const tag = paid ? "SC" : "礼物";
    c.fillText(tag, left, y + 25);
    left += c.measureText(tag).width + 14;
  }
  c.fillStyle = gold;
  c.font = "600 26px " + font;
  const name = fit(c, row.name, 162);
  c.fillText(name, left, y + 25);
  left += c.measureText(name).width + 14;
  const text = gift ? "送出 " + row.gift + " × " + row.quantity : row.text;
  c.font = "500 27px " + font;
  c.fillStyle = paid ? "#ffd3e1" : gift ? "#c2fff0" : white;
  const avail = width - 25 - left;
  let line = "";
  for (const ch of text) {
    if (c.measureText(line + ch).width > avail) break;
    line += ch;
  }
  c.fillText(line, left, y + 25);
  if (line.length === text.length) return 50;
  c.fillText(fit(c, text.slice(line.length), width - 48), 22, y + 61);
  return 86;
}
export function liveOverlay() {
  const rows = document.createElement("canvas");
  rows.width = width;
  rows.height = 2600;
  const ink = rows.getContext("2d")!;
  ink.textBaseline = "middle";
  let last = "",
    height = 0,
    shift = 0,
    changed = 0,
    scroll = 0,
    until = 0,
    room = "",
    lastNotice = "",
    noticeLines: string[] = [],
    chatTop = top,
    maxHeight = 0;
  function draw(
    c: CanvasRenderingContext2D,
    names: string[],
    session: string,
    feed: FeedRow[],
    interactive: boolean,
    notice: string,
  ) {
    const now = performance.now();
    if (room !== session) {
      room = session;
      last = "";
      height = scroll = shift = 0;
    }
    c.save();
    c.textBaseline = "middle";
    c.textAlign = "left";
    if (interactive) hint(c, names, now);
    chatTop = interactive ? top + 188 + gap : top;
    if (notice) {
      if (lastNotice !== notice) {
        lastNotice = notice;
        c.font = "500 27px " + font;
        noticeLines = wrap(c, notice, width - 52);
      }
      chatTop = announcement(c, chatTop, noticeLines);
    }
    if (!interactive && !feed.length) {
      c.restore();
      maxHeight = 0;
      return notice ? chatTop - gap : 0;
    }
    maxHeight = Math.min(536, 978 - chatTop - 94);
    const start = chatTop + 74;
    const key = feed.map((r) => r.n).join(",");
    if (key !== last) {
      const old = height;
      const added =
        feed.length > 0 &&
        last !== "" &&
        !last.split(",").includes(String(feed.at(-1)!.n));
      last = key;
      ink.clearRect(0, 0, rows.width, rows.height);
      height = 0;
      let step = 0;
      for (const row of feed) {
        step = paintRow(ink, row, height);
        height += step;
      }
      changed = now;
      shift = added
        ? Math.min(step, Math.max(0, old + step - Math.min(maxHeight, height)))
        : 0;
    }
    scroll =
      now > until ? 0 : Math.min(scroll, Math.max(0, height - maxHeight));
    const visible = Math.min(maxHeight, Math.max(100, height));
    panel(c, chatTop, visible + 94);
    c.fillStyle = gold;
    c.beginPath();
    c.arc(x + 34, chatTop + 36, 6, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = white;
    c.font = "600 28px " + font;
    c.fillText("直播消息", x + 54, chatTop + 36);
    c.fillStyle = "#ffffff30";
    c.fillRect(x + 24, chatTop + 67, width - 48, 1);
    if (!feed.length) {
      c.font = "500 26px " + font;
      c.fillStyle = "#d4d5df";
      c.fillText("还没有收到弹幕", x + 25, start + 44);
    } else {
      c.beginPath();
      c.rect(x, start, width, visible);
      c.clip();
      const offset = Math.max(0, height - visible - scroll);
      const ease = shift * Math.pow(Math.max(0, 1 - (now - changed) / 260), 3);
      c.drawImage(rows, x, start - offset + ease);
      if (height > visible) {
        c.fillStyle = "#ffffff62";
        c.fillRect(
          x + width - 10,
          start + (offset * visible) / height,
          4,
          (visible * visible) / height,
        );
      }
    }
    c.restore();
    return chatTop + visible + 94;
  }
  function wheel(e: WheelEvent, canvas?: HTMLCanvasElement) {
    if (!canvas || !maxHeight || height <= maxHeight) return;
    const box = canvas.getBoundingClientRect();
    const scale = Math.min(box.width / 1920, box.height / 1080);
    const px = (e.clientX - box.left - box.width / 2) / scale + 960;
    const py = (e.clientY - box.top - box.height / 2) / scale + 540;
    if (
      px < x ||
      px > x + width ||
      py < chatTop ||
      py > chatTop + maxHeight + 94
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    shift = 0;
    scroll = Math.max(
      0,
      Math.min(
        height - maxHeight,
        scroll - (e.deltaY * (e.deltaMode === 1 ? 30 : 1)) / scale,
      ),
    );
    until = performance.now() + 5000;
  }
  return { draw, wheel };
}
