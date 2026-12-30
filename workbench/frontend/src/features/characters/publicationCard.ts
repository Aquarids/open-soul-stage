import coast from "./coast.svg";

export type Entry = {
  name: string;
  at: number;
  time: string;
  text: string;
  kind: string;
  progress?: string;
};
export type Edition = {
  name: string;
  accent: string;
  title: string;
  day: string;
  zone: string;
  personal: boolean;
  stats: [string, number][];
  status: "missing" | "writing" | "ready" | "failed" | "upgrade";
  hasMaterial: boolean;
  article: { title: string; paragraphs: string[]; by: string } | null;
  rows: Entry[];
  works: {
    name: string;
    content: string;
    time: string;
    version: number;
    delivered: boolean;
  }[];
};
type Extras = { quote?: Entry; work?: Edition["works"][number] };
const ink = "#183b53",
  body = "#293e50",
  muted = "#647480",
  paper = "#f7f6f1";
const sans =
  '-apple-system,"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
const serif = 'Georgia,"Songti SC","STSong","Noto Serif CJK SC",serif';

const width = 900,
  pad = 54;
function layout(
  g: CanvasRenderingContext2D,
  image: HTMLImageElement,
  issue: Edition,
  extras: Extras,
) {
  const accent = issue.accent;
  function text(
    s: string,
    x: number,
    y: number,
    font: string,
    color = ink,
    max = width - pad - x,
  ) {
    g.fillStyle = color;
    g.font = font;
    g.fillText(s, x, y, max);
  }
  function lines(s: string, font: string, w: number, limit: number) {
    g.font = font;
    const list: string[] = [];
    let line = "";
    for (const c of Array.from(s.replace(/\n{2,}/g, "\n").trim())) {
      if (c === "\n" || g.measureText(line + c).width > w) {
        list.push(line);
        if (list.length === limit) {
          list[limit - 1] = Array.from(line).slice(0, -1).join("") + "…";
          return list;
        }
        line = c === "\n" ? "" : c;
      } else line += c;
    }
    if (line) list.push(line);
    return list;
  }
  function rect(
    x: number,
    y: number,
    w: number,
    h: number,
    fill: string,
    r = 0,
  ) {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  }
  function rule(y: number) {
    rect(pad, y, width - pad * 2, 1.4, "#d8ddd8");
  }
  rect(0, 0, width, g.canvas.height, paper);
  rect(0, 0, width, 230, "#152e46");
  g.drawImage(image, width - 500, 0, 500, 230);
  if (issue.personal) {
    const gradient = g.createLinearGradient(0, 0, 900, 160);
    gradient.addColorStop(0, "rgba(55,34,86,.85)");
    gradient.addColorStop(1, "rgba(87,53,110,.16)");
    g.fillStyle = gradient;
    g.fillRect(0, 0, width, 230);
  }
  const heading = issue.personal ? issue.title + "的日记" : issue.title;
  text(
    "S O U L   S T A G E   /   " + issue.name,
    pad,
    53,
    "600 17px " + sans,
    "#ffce90",
    515,
  );
  text(heading, pad, 136, "600 54px " + serif, "#fffaf0", 526);
  const date = new Date(issue.day + "T12:00:00Z");
  const weekday = new Intl.DateTimeFormat("zh-CN", {
    weekday: "long",
    timeZone: "UTC",
  }).format(date);
  text(
    issue.day.replaceAll("-", ".") + "    " + weekday,
    pad,
    190,
    "22px " + sans,
    "#d9e7ed",
  );
  const column = (width - 2 * pad) / issue.stats.length;
  issue.stats.forEach(([label, value], i) => {
    const x = pad + column * i;
    if (i) rect(x - 25, 267, 1.5, 65, "#dadfdc");
    text(String(value), x, 302, "500 47px " + serif, ink, column - 22);
    text(label, x, 337, "20px " + sans, muted, column - 20);
  });
  let y = 375;
  function note(
    label: string,
    copy: string,
    footer: string,
    stamp: string,
    max: number,
  ) {
    const font = "25px " + serif;
    const parts = lines(copy, font, width - 2 * pad - 64, max);
    const height = 127 + parts.length * 42;
    rect(pad + 1, y + 5, width - pad * 2, height, "#e7e5dd", 14);
    rect(pad, y, width - 2 * pad, height, "#fffcf3", 14);
    rect(pad, y, width - 2 * pad, 5, accent, 3);
    text(label, pad + 32, y + 52, "600 23px " + sans, accent, 510);
    if (stamp) {
      g.save();
      g.translate(width - pad - 91, y + 43);
      g.rotate(-0.07);
      g.strokeStyle = "#ba654b";
      g.lineWidth = 1.6;
      g.strokeRect(-48, -21, 96, 41);
      text(stamp, -33, 8, "22px " + serif, "#a95037", 70);
      g.restore();
    }
    parts.forEach((s, i) => {
      const base = y + 103 + 42 * i;
      rect(pad + 32, base + 10, width - pad * 2 - 64, 1, "#dbe3e0");
      text(s, pad + 32, base, font, body);
    });
    text(footer, pad + 32, y + height - 24, "18px " + sans, muted);
    y += height + 38;
  }
  const article = issue.article;
  if (!article) throw Error("未撰写");
  rule(y - 5);
  y += 53;
  for (const line of lines(
    article.title,
    "600 36px " + serif,
    width - 2 * pad,
    4,
  )) {
    text(line, pad, y, "600 36px " + serif, ink);
    y += 48;
  }
  text(article.by + "　撰", pad, y - 5, "600 21px " + sans, accent);
  y += 46;
  for (const paragraph of article.paragraphs) {
    const font = "26px " + (issue.personal ? serif : sans);
    for (const line of lines(paragraph, font, width - 2 * pad, Infinity)) {
      text(line, pad, y, font, body);
      y += 46;
    }
    y += 14;
  }
  if (extras.work) {
    const w = extras.work;
    note(
      w.name,
      w.content,
      w.time + "   /   第 " + w.version + " 版",
      w.delivered ? "已交付" : "已保存",
      12,
    );
  }
  if (extras.quote) {
    const q = extras.quote;
    note(
      issue.personal ? "我说过的话" : "街角的声音",
      "「" + q.text + "」",
      q.name + "    ·    " + q.time,
      "",
      5,
    );
  }
  y += 10;
  rule(y);
  text(
    issue.name + "   /   " + issue.zone,
    pad,
    y + 39,
    "18px " + sans,
    muted,
    560,
  );
  text("SOUL STAGE", width - pad - 134, y + 39, "600 18px " + sans, accent);
  return Math.ceil(y + 72);
}
export async function paintEdition(
  canvas: HTMLCanvasElement,
  issue: Edition,
  extras: Extras,
) {
  const image = new Image();
  image.src = coast;
  await Promise.all([document.fonts.ready, image.decode()]);
  const ctx = canvas.getContext("2d")!;
  const height = layout(ctx, image, issue, extras);
  canvas.width = width * 2;
  canvas.height = height * 2;
  ctx.scale(2, 2);
  layout(ctx, image, issue, extras);
}
