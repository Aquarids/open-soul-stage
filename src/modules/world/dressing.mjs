import { publishArcs, produceArc, referenceViews } from "./turn-sequence.mjs";
import { prepareWhole } from "./whole-look.mjs";
import {
  recoverStep,
  collarEvidence,
  needsLayerReplay,
  layerFeedback,
  layerProbe,
  checkLayers,
} from "../../skills/avatar/recovery.mjs";
import { defaultRepairLimit } from "../avatar/motion/repair-limit.mjs";
import { groupReviews } from "../../skills/avatar/batch-review.mjs";
import { outfitSlots } from "../avatar/motion/wardrobe.mjs";
import { garmentWorker } from "../../skills/avatar/wardrobe.mjs";
import { visualReview } from "../../skills/avatar/performance.mjs";
import { frame } from "./composition.mjs";
import { boxesFromAlpha } from "./sheet.mjs";
import { paintMesh } from "../avatar/motion/raster.mjs";
import { rearRig, sideRig } from "../avatar/motion/profile.mjs";
import {
  foundation,
  drawDressing,
  outfitDesign,
  measureDesign,
} from "./dressing-art.mjs";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { png } from "./plates.mjs";

export function collarInset(pixels, [l, t, r, b], height, open) {
  const left = Math.floor(l * 768),
    right = Math.ceil(r * 768);
  const x1 = Math.floor((l * 0.6 + r * 0.4) * 768),
    x2 = Math.ceil((l * 0.4 + r * 0.6) * 768);
  const mid = Math.floor((x1 + x2) / 2);
  let y = Math.floor(t * 512);
  for (; y < b * 512; y++) {
    let center = 0,
      before = 0,
      after = 0;
    for (let x = left; x < right; x++) {
      if (pixels[(y * 768 + x) * 4 + 3] <= 96) continue;
      if (x >= x1 && x < x2) center++;
      if (x < mid) before++;
      else after++;
    }
    if (center > (x2 - x1) * 0.25 || (open && Math.min(before, after) >= 2))
      break;
  }
  return Math.round(((y / 512 - t) / (b - t)) * height);
}
export async function registerParts(layer, rows, bytes, growth, report) {
  const identity = layer === "identity";
  const data = await frame(bytes),
    cols = identity ? 2 : 3,
    n = identity ? 2 : rows.length;
  let frames;
  try {
    frames = boxesFromAlpha(data, cols, n);
  } catch (e) {
    if (!growth?.repairProduction || !e.message.includes("重叠")) throw e;
    const x = Array(768).fill(0),
      y = Array(512).fill(0);
    for (let j = 0; j < 512; j++)
      for (let i = 0; i < 768; i++)
        if (data[(j * 768 + i) * 4 + 3] > 95) {
          x[i]++;
          y[j]++;
        }
    try {
      frames = await growth.repairProduction(
        "grid",
        { x, y, cols, rows: n },
        (out) => boxesFromAlpha(data, cols, n, false, 768, 512, out),
        report,
      );
    } catch {
      throw e;
    }
  }
  const page = createHash("sha256").update(bytes).digest("hex");
  const count = identity ? 1 : 3;
  return Object.fromEntries(
    rows.map((k, i) => [
      k,
      { page, frames: frames.slice(i * count, (i + 1) * count) },
    ]),
  );
}
export async function fittingPreview(result) {
  const out = Buffer.alloc(768 * 512 * 4);
  for (let p = 0; p < out.length; p += 4)
    out.writeUInt32BE(p < 768 * 4 * 482 ? 0x374459ff : 0x57657cff, p);
  for (const [i, key] of ["profile", "rear"].entries()) {
    const sheet = result[key];
    const pixels = await frame(Buffer.from(sheet.bytes, "base64"));
    const rig = (i ? rearRig : sideRig)({
      frames: sheet.frames,
      aspect: 1536 / 1792,
    });
    for (const m of rig(0, 0, 1, 0))
      paintMesh(out, 768, 512, pixels, 768, 512, m, 395 + 225 * i, 481, 0.323);
  }
  const pixels = await frame(Buffer.from(result.portrait, "base64"));
  for (let y = 0; y < 480; y++)
    for (let x = 0; x < 280; x++) {
      const p =
          4 *
          (768 * Math.floor((y * 512) / 480) +
            Math.floor(((x + 20) * 768) / 320)),
        q = 4 * ((y + 12) * 768 + x);
      for (let k = 0; k < 3; k++)
        out[q + k] += Math.round(
          ((pixels[p + k] - out[q + k]) * pixels[p + 3]) / 255,
        );
    }
  return frame(out, true);
}

export const categories = {
  headwear: "头饰",
  top: "上衣",
  sleeves: "衣袖",
  bottom: "裙摆",
  legs: "裤袜",
  shoes: "鞋子",
  vest: "打底背心",
  shorts: "安全裤",
};
const clothingParts = [...Object.keys(categories), "neckSkin", "wristwear"];
export function requestedRows(job, selected) {
  const rows = separates(job, selected);
  if (
    !selected?.length &&
    !job.partial &&
    /银冠|头冠|发饰|发箍|帽子|头饰|发簪/.test(job.description ?? "") &&
    !rows.includes("headwear")
  )
    rows.push("headwear");
  if (!rows.includes("top") && !rows.includes("sleeves")) return rows;
  return [
    "top",
    "sleeves",
    ...rows.filter((r) => r !== "top" && r !== "sleeves"),
  ];
}
function separates(job, selected) {
  const explicit = [
    ...new Set(
      (Array.isArray(selected) ? selected : []).filter((k) =>
        [
          "headwear",
          "vest",
          "shorts",
          "top",
          "bottom",
          "sleeves",
          "legs",
          "shoes",
        ].includes(k),
      ),
    ),
  ];
  if (explicit.length) return explicit;
  const name = job.name + " " + job.description;
  if (
    !job.partial &&
    /套装|全套|整套|装扮/.test(job.name) &&
    !/只(换|改|替换|更换)/.test(name)
  )
    return [
      ...foundation.outer,
      ...(/裙/.test(name) ? ["bottom"] : []),
      ...(/发箍|头饰|发带|帽/.test(name) ? ["headwear"] : []),
    ];
  if (
    /头饰|发箍|发夹|帽子|发带|礼帽|圣诞帽|贝雷帽/.test(job.name) &&
    !/套装|整套|装扮/.test(job.name)
  )
    return ["headwear"];
  if (/打底背心|打底内衣/.test(name)) return ["vest"];
  if (/安全裤|打底短裤/.test(name)) return ["shorts"];
  if (/只(换|改|替换|更换).{0,5}(鞋|靴)/.test(name)) return ["shoes"];
  const rows = outfitSlots(job.name, job.description, []);
  if (rows.includes("bottom") && !/裙|下摆|衣摆/.test(name))
    return rows.filter((k) => k !== "bottom");
  return rows;
}
export function fitFor(previous, rows, text) {
  const fit = { ...previous };
  if (rows.includes("top")) {
    fit.openShoulder =
      /露肩|一字肩|落肩袖|off[- ]shoulder/i.test(text) &&
      !/不露肩|非露肩|遮住肩/.test(text);
    fit.sleeveless = false;
    fit.dressBody = false;
  }
  if (rows.includes("sleeves"))
    fit.long = /长袖|毛衣|外套|卫衣|夹克/.test(text) && !/短袖/.test(text);
  if (rows.includes("shoes")) fit.boot = /靴/.test(text);
  if (rows.includes("legs"))
    fit.short =
      /短袜|短裤|踝袜|露腿/.test(text) && !/长裤|长袜|连裤袜/.test(text);
  return fit;
}
export function dressingStore(
  db,
  models,
  worker,
  render = garmentWorker(worker),
  settings = () => ({ avatarRepairLimit: defaultRepairLimit }),
) {
  db.exec(`CREATE TABLE IF NOT EXISTS dressing_pages(owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,base TEXT NOT NULL,hash TEXT NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(owner,base,hash));
 CREATE TABLE IF NOT EXISTS wardrobe_items(owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,base TEXT NOT NULL,slot TEXT NOT NULL,id TEXT NOT NULL,name TEXT NOT NULL,material TEXT NOT NULL,fit TEXT NOT NULL,PRIMARY KEY(owner,base,slot,id));
 CREATE TABLE IF NOT EXISTS dressing_sets(owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,base TEXT NOT NULL,binding TEXT NOT NULL,manifest TEXT NOT NULL,PRIMARY KEY(owner,base,binding));
 CREATE TABLE IF NOT EXISTS dressing_drafts(owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,base TEXT NOT NULL,binding TEXT NOT NULL,layer TEXT NOT NULL,layout TEXT NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(owner,base,binding,layer));
 CREATE TABLE IF NOT EXISTS dressing_cache(owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,base TEXT NOT NULL,binding TEXT NOT NULL,path TEXT NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(owner,base,binding,path));`);
  const itemId = (slot, part) =>
    slot +
    "-" +
    createHash("sha256")
      .update(JSON.stringify(part))
      .digest("hex")
      .slice(0, 24);
  function stock(owner, base, manifest, name) {
    for (const slot of Object.keys(categories)) {
      const part = manifest.bank[slot];
      if (!part) continue;
      const label = manifest.labels?.[slot] || name;
      db.prepare(
        "INSERT OR IGNORE INTO wardrobe_items VALUES(?,?,?,?,?,?,?)",
      ).run(
        owner,
        base,
        slot,
        itemId(slot, part),
        label,
        JSON.stringify(part),
        JSON.stringify(
          slot === "top" && manifest.bank.sleeves && !manifest.mix
            ? {
                ...manifest.fit,
                pairedNeck: manifest.bank.neckSkin,
                pairedWrist: manifest.bank.wristwear,
                pairedSleeve: itemId("sleeves", manifest.bank.sleeves),
              }
            : manifest.fit,
        ),
      );
    }
  }
  const version = (id) =>
    db.prepare("SELECT version FROM avatar_models WHERE profile=?").get(id)
      ?.version;
  const read = (id, key) => {
    const row = db
      .prepare(
        "SELECT manifest FROM dressing_sets WHERE owner=? AND base=? AND binding=?",
      )
      .get(id, version(id), key);
    return row ? JSON.parse(row.manifest) : null;
  };
  function cached(id, key, path) {
    const set = read(id, key);
    if (!set) return;
    if (
      ![
        "dance.png",
        "dance.json",
        "poses.png",
        "layers/manifest.json",
      ].includes(path)
    )
      return original(id, set.skeleton, path);
    return db
      .prepare(
        "SELECT bytes FROM dressing_cache WHERE owner=? AND base=? AND binding=? AND path=?",
      )
      .get(id, version(id), key, path)?.bytes;
  }
  const original = (id, key, path) =>
    key === version(id)
      ? db
          .prepare("SELECT data FROM avatar_files WHERE profile=? AND path=?")
          .get(id, path)?.data
      : db
          .prepare(
            "SELECT data FROM creation_files JOIN creations USING(id) WHERE owner=? AND base=? AND id=? AND path=? AND status='ready'",
          )
          .get(id, version(id), key, path)?.data;
  const material = (id, key) => {
    const rig = original(id, key, "dance.json"),
      atlas = original(id, key, "dance.png");
    if (!rig || !atlas) throw Error("需要工作台分层模型");
    return {
      rig: JSON.parse(Buffer.from(rig)),
      atlas: Buffer.from(atlas).toString("base64"),
    };
  };
  function boundMaterial(owner, key) {
    const rig = cached(owner, key, "dance.json"),
      atlas = cached(owner, key, "dance.png");
    if (!rig || !atlas) throw Error("缺少已绑定的穿搭素材");
    return {
      rig: JSON.parse(Buffer.from(rig)),
      atlas: Buffer.from(atlas).toString("base64"),
    };
  }
  async function portrait(owner, key) {
    const body = db
      .prepare(
        "SELECT bytes FROM stage_plates WHERE owner=? AND binding=? AND slot='layers/whole'",
      )
      .get(owner, key)?.bytes;
    if (!body) throw Error("缺少当前穿搭的身体素材");
    const response = await fetch(worker + "/portrait", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        base: boundMaterial(owner, key),
        body: Buffer.from(body).toString("base64"),
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw Error("当前形象渲染失败");
    return png(Buffer.from(await response.arrayBuffer()));
  }
  const fetchPage = (id, base, hash) =>
    db
      .prepare(
        "SELECT bytes FROM dressing_pages WHERE owner=? AND base=? AND hash=?",
      )
      .get(id, base, hash)?.bytes;
  const ref = (owner, key) =>
    db
      .prepare(
        "SELECT bytes FROM stage_plates WHERE owner=? AND binding=? AND slot='0'",
      )
      .get(owner, key)?.bytes;
  function boundLooks(owner, base) {
    return db
      .prepare(
        "SELECT d.binding AS id,coalesce(c.name,'原装') AS name,d.manifest,c.status FROM dressing_sets d LEFT JOIN creations c ON c.id=d.binding AND c.owner=d.owner AND c.base=d.base WHERE d.owner=? AND d.base=? ORDER BY d.rowid",
      )
      .iterate(owner, base);
  }
  function matchingLook(owner, base, bank) {
    for (const { id, name, manifest, status } of boundLooks(owner, base)) {
      if (id !== base && status !== "ready") continue;
      const chosen = JSON.parse(manifest).bank;
      if (
        clothingParts.every((slot) =>
          isDeepStrictEqual(chosen[slot], bank[slot]),
        )
      )
        return { id, name };
    }
  }
  async function build({
    owner,
    key,
    source = key,
    job,
    slots,
    report,
    provided = {},
    rebind = false,
    pieces,
    rebuild = false,
    referenceImage,
    labels,
    growth,
    stockOnly = false,
    batch,
  }) {
    const base = version(owner),
      prior = read(owner, source);
    if (!base || (job && job.base !== base)) throw Error("模型已变更");
    if ((rebind || pieces || job) && !prior) throw Error("服装缺少已确认分层");
    const previous = db
      .prepare(
        "SELECT manifest FROM dressing_sets WHERE owner=? AND base=? LIMIT 1",
      )
      .get(owner, base);
    const shared = previous && JSON.parse(previous.manifest);
    const origin = prior?.origin ?? source;
    let reference = referenceImage ?? ref(owner, origin);
    let design;
    if (rebind && prior?.design) {
      const bytes = fetchPage(owner, base, prior.design.page);
      if (!bytes) throw Error("服装三视图丢失");
      design = {
        bytes: Buffer.from(bytes).toString("base64"),
        frames: prior.design.frames,
      };
    }
    if (job && !rebind) {
      const saved = db
        .prepare(
          "SELECT bytes,layout FROM dressing_drafts WHERE owner=? AND base=? AND binding=? AND layer='design'",
        )
        .get(owner, base, key);
      const layout = saved && JSON.parse(saved.layout);
      if (layout?.goal === job.description) {
        design = {
          bytes: Buffer.from(saved.bytes).toString("base64"),
          frames: layout.frames,
        };
      } else if (job.phase !== "等待复检") {
        report("绘制整套服装正侧背三视图");
        job.charge?.("image");
        const initial = prior?.design
          ? fetchPage(owner, base, prior.design.page)
          : reference;
        const existing =
          job.resumeDraft &&
          db
            .prepare(
              "SELECT bytes FROM dressing_drafts WHERE binding=? AND layer='outer'",
            )
            .get(key);
        const candidate = db
          .prepare(
            "SELECT bytes,layout FROM dressing_drafts WHERE binding=? AND layer='candidate'",
          )
          .get(key);
        const amend =
          candidate && JSON.parse(candidate.layout).goal === job.description;
        const issue =
          job.designFailure ??
          (job.review?.includes("服装三视图退回") ? job.review : "");
        const bytes = await outfitDesign(
          models,
          amend ? candidate.bytes : initial,
          job.name +
            "。" +
            job.description +
            (issue
              ? "。上轮三视图检视退回，保留其余正确部位，针对原因修复：" + issue
              : ""),
          amend ? null : existing?.bytes,
        );
        db.prepare(
          "INSERT OR REPLACE INTO dressing_drafts VALUES(?,?,?,?,?,?)",
        ).run(
          owner,
          base,
          key,
          "candidate",
          JSON.stringify({ goal: job.description }),
          bytes,
        );
        try {
          report("对齐三视图身高、中心轴与脚底线");
          const frames = boxesFromAlpha(await frame(bytes), 3, 1, true);
          const res = await fetch(worker + "/outfit-reference", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bytes: bytes.toString("base64"), frames }),
            signal: AbortSignal.timeout(30000),
          });
          if (!res.ok) throw Error("服装三视图无法对齐");
          design = await res.json();
          report("天理检查整套三视图");
          job.charge?.("vision");
          const check = await visualReview(
            models.vision.client(),
            "检查整套服装参考。必须恰好三个人像，从左到右是同一人正面、面向画面右侧的正侧面、背面。头脚完整，同一套衣物，肩、腰、膝盖与脚底大体对齐，没有大幅形变。目标：" +
              job.description,
            [png(Buffer.from(design.bytes, "base64"))],
            true,
          );
          db.prepare(
            "INSERT OR REPLACE INTO dressing_drafts VALUES(?,?,?,?,?,?)",
          ).run(
            owner,
            base,
            key,
            "design",
            JSON.stringify({ goal: job.description, frames: design.frames }),
            Buffer.from(design.bytes, "base64"),
          );
          job.log?.("整套三视图通过", { check, frames: design.frames });
          db.prepare(
            "DELETE FROM dressing_drafts WHERE binding=? AND layer='candidate'",
          ).run(key);
        } catch (error) {
          if (
            !error.review &&
            !/三视图无法对齐|原画|格子|缺少躯干/.test(error.message)
          )
            throw error;
          throw Object.assign(Error("服装三视图退回：" + error.message), {
            designFailure: true,
            repair: error.repair,
          });
        }
      }
      if (design) {
        design.measures =
          layout?.goal === job.description ? layout.measures : null;
        if (!design.measures) {
          report("测量定稿的肩线、袖长、裙摆与腿装位置");
          job.charge?.("vision");
          design.measures = await measureDesign(models, design);
          job.log?.("定稿尺寸", design.measures);
          db.prepare(
            "UPDATE dressing_drafts SET layout=? WHERE binding=? AND layer='design'",
          ).run(
            JSON.stringify({
              goal: job.description,
              frames: design.frames,
              measures: design.measures,
            }),
            key,
          );
        }
      }
      if (design) reference = Buffer.from(design.bytes, "base64");
    }
    if (!reference) throw Error("需要工作台三视图");
    const bank = { ...prior?.bank },
      pages = {};
    let adjustment;
    const designPage =
      design &&
      createHash("sha256")
        .update(Buffer.from(design.bytes, "base64"))
        .digest("hex");
    if (design) pages[designPage] = design.bytes;
    const original =
      !job && key === base
        ? db
            .prepare(
              "SELECT appearance FROM avatar_attire WHERE profile=? AND version=?",
            )
            .get(owner, base)?.appearance
        : undefined;
    const goal = job
      ? job.name + "。" + job.description + "。" + (job.review || "")
      : (original ? original + "。" : "") +
        "忠实复现参考第一行当前穿搭，严格保留颜色、服装图案、袖长和鞋款。";
    if (pieces && Object.hasOwn(pieces, "sleeves"))
      throw Error("衣袖随上衣切换，请直接选择上衣");
    let rows = pieces
      ? Object.keys(pieces)
      : rebind
        ? [...prior.changed]
        : job
          ? requestedRows(job, slots)
          : [...foundation.outer];
    if (job?.resumeDraft) {
      const saved = db
        .prepare(
          "SELECT layout FROM dressing_drafts WHERE owner=? AND base=? AND binding=? AND layer='outer'",
        )
        .get(owner, base, key);
      if (saved)
        rows = [
          ...rows.filter((k) => foundation.inner.includes(k)),
          ...JSON.parse(saved.layout),
        ];
    }
    if (
      !job &&
      !pieces &&
      !rebind &&
      /裙|下摆/.test(
        original ||
          db
            .prepare("SELECT name FROM creations WHERE owner=? AND id=?")
            .get(owner, key)?.name ||
          "",
      )
    )
      rows.push("bottom");
    const fit = pieces
      ? { ...prior.fit }
      : rebind
        ? prior.fit
        : fitFor(
            prior?.fit,
            rows,
            job ? job.name + " " + job.description : goal,
          );
    if (job && design?.measures) {
      const m = design.measures;
      if (rows.includes("top")) {
        fit.openShoulder = m.openShoulder ?? fit.openShoulder;
        fit.flare = m.flare;
        fit.sleeve = m.sleeve;
        if (m.sleeve != null) fit.long = m.sleeve >= 0.93;
      }
      if (rows.includes("legs") && m.legStart != null) {
        fit.legStart = m.legStart;
        fit.short = m.legStart > 0.1;
      }
      if (rows.includes("bottom")) fit.hem = m.hem;
    }
    if (
      job &&
      rows.includes("top") &&
      rows.includes("legs") &&
      !rows.includes("bottom") &&
      !job.partial
    )
      delete bank.bottom;
    if (pieces) {
      const available = inventory(owner, source);
      if (!rows.length || rows.length > Object.keys(categories).length)
        throw Error("请选择单品");
      for (const slot of rows) {
        if (!Object.hasOwn(categories, slot)) throw Error("未知装扮部位");
        const choice = pieces[slot];
        if (choice === null && ["headwear", "bottom"].includes(slot)) {
          delete bank[slot];
          continue;
        }
        const option = available.items.find(
          (item) =>
            item.slot === slot && (item.id === choice || item.name === choice),
        );
        if (!option) throw Error("单品不属于当前角色");
        const donor = db
          .prepare(
            "SELECT material,fit FROM wardrobe_items WHERE owner=? AND base=? AND slot=? AND id=?",
          )
          .get(owner, base, slot, option.id);
        bank[slot] = JSON.parse(donor.material);
        if (slot === "top") {
          const sleeve =
            option.pairedSleeve &&
            db
              .prepare(
                "SELECT material,fit FROM wardrobe_items WHERE owner=? AND base=? AND slot='sleeves' AND id=?",
              )
              .get(owner, base, option.pairedSleeve);
          if (!sleeve) throw Error("这件上衣缺少原配衣袖，请重新制作整件上衣");
          bank.sleeves = JSON.parse(sleeve.material);
          const shape = JSON.parse(donor.fit);
          delete bank.neckSkin;
          delete fit.collarTop;
          delete fit.neckLayout;
          delete bank.wristwear;
          if (shape.pairedWrist) bank.wristwear = shape.pairedWrist;
          if (shape.pairedNeck) bank.neckSkin = shape.pairedNeck;
          if (shape.neckLayout) fit.neckLayout = shape.neckLayout;
          if (Number.isFinite(shape.collarTop)) fit.collarTop = shape.collarTop;
          fit.flare = shape.flare;
          fit.sleeve = shape.sleeve;
          fit.openShoulder = !!shape.openShoulder;
          fit.sleeveless = !!shape.sleeveless;
          fit.dressBody = !!shape.dressBody;
          fit.long = !fit.sleeveless && !!JSON.parse(sleeve.fit).long;
        }
        if (slot === "shoes") fit.boot = JSON.parse(donor.fit).boot;
        if (slot === "bottom") fit.hem = JSON.parse(donor.fit).hem;
        if (slot === "legs") {
          fit.short = JSON.parse(donor.fit).short;
          fit.legStart = JSON.parse(donor.fit).legStart;
        }
      }
      const existing = matchingLook(owner, base, bank);
      if (existing) return { existing };
      const suit = prior.adjustment?.suit ?? source;
      const original = read(owner, suit);
      const changed = Object.keys(available.categories).filter(
        (s) => !isDeepStrictEqual(original.bank[s], bank[s]),
      );
      const name = available.bases.find((item) => item.id === suit)?.name;
      if (!name) throw Error("原套装已变化");
      const labels = changed.map((slot) =>
        bank[slot]
          ? (available.items.find(
              (item) => item.id === itemId(slot, bank[slot]),
            )?.name ?? categories[slot])
          : "无" + categories[slot],
      );
      adjustment = {
        suit,
        changed,
        name: name + "（" + labels.join("、") + "）",
      };
    }
    if (pieces && rows.includes("top")) rows.push("sleeves");
    const refreshed = new Set();
    const make = async (layer, names) => {
      if (Array.isArray(provided[layer])) {
        const missing = new Set(names);
        for (const group of provided[layer]) {
          const take = group.take ?? group.rows;
          if (
            !take.length ||
            take.some((n) => !group.rows.includes(n) || !missing.delete(n))
          )
            throw Error("服装格子不匹配");
          const parts = await registerParts(layer, group.rows, group.bytes);
          for (const slot of take) bank[slot] = parts[slot];
          pages[parts[group.rows[0]].page] = Buffer.from(group.bytes).toString(
            "base64",
          );
        }
        if (missing.size) throw Error("服装格子缺件");
        return;
      }
      report(
        "绘制" +
          {
            identity: "头发与附属部件",
            body: "身体",
            inner: "打底衣",
            outer: "服装替换件",
          }[layer],
      );
      const layout = JSON.stringify(names);
      const draft = db
        .prepare(
          "SELECT bytes FROM dressing_drafts WHERE owner=? AND base=? AND binding=? AND layer=? AND layout=?",
        )
        .get(owner, base, key, layer, layout)?.bytes;
      const invalid =
        job?.useGuide ||
        (!job?.decision && /格子|比例|接合不足/.test(job?.review ?? ""));
      const amend = job?.review && draft && !invalid;
      const reuse =
        draft &&
        ((!job && !rebind && !pieces) ||
          (!job?.review && layer !== "outer") ||
          job?.phase === "等待复检" ||
          (job?.resumeDraft && (!job?.useGuide || job?.decision)));
      if (job?.phase === "等待复检" && !draft)
        throw Error("服装部件未保留，不能复检");
      const bytes =
        provided[layer] ??
        (reuse
          ? draft
          : await recoverStep(
              () => {
                job?.charge?.("image");
                return drawDressing(
                  models,
                  amend && job?.decision?.mode !== "regenerate"
                    ? [reference, draft]
                    : reference,
                  layer,
                  names,
                  layer === "inner" && !job ? "" : goal,
                  !!amend,
                );
              },
              report,
              Math.min(2, settings().avatarRepairLimit ?? 10),
            ));
      let parts;
      try {
        parts = await registerParts(layer, names, bytes, growth, report);
      } catch (e) {
        throw Error("服装格子无法对齐：" + layer + " " + e.message);
      }
      if (!provided[layer] && !reuse) {
        for (const name of names) refreshed.add(name);
        db.prepare(
          "INSERT OR REPLACE INTO dressing_drafts VALUES(?,?,?,?,?,?)",
        ).run(owner, base, key, layer, layout, bytes);
      }
      Object.assign(bank, parts);
      pages[parts[names[0]].page] = Buffer.from(bytes).toString("base64");
    };
    if (!prior) {
      for (const layer of ["body", "identity", "inner"]) {
        const names = foundation[layer];
        if (shared && names.every((n) => shared.bank[n]))
          for (const n of names) bank[n] = shared.bank[n];
        else await make(layer, names);
      }
    }
    const underneath = rows.filter((k) => foundation.inner.includes(k)),
      outer = rows.filter((k) => !underneath.includes(k));
    if (!pieces && !rebind && underneath.length)
      await make("inner", underneath);
    if (!pieces && !rebind && outer.length) await make("outer", outer);
    if (job && !rebind) {
      if (rows.includes("top")) {
        delete bank.neckSkin;
        delete bank.wristwear;
      }
      const patches = db
        .prepare(
          "SELECT layer,layout,bytes FROM dressing_drafts WHERE owner=? AND base=? AND binding=? AND layer LIKE 'patch:%' ORDER BY rowid",
        )
        .all(owner, base, key);
      const versions = new Map();
      const restore = (names) => {
        for (const name of names) {
          const prior = versions.get(name)?.pop();
          if (!prior) throw Error("服装部件没有可恢复的旧版：" + name);
          bank[name] = prior;
        }
      };
      const apply = async (names, bytes) => {
        const parts = await registerParts("outer", names, bytes);
        for (const name of names) {
          if (!versions.has(name)) versions.set(name, []);
          if (bank[name]) versions.get(name).push(bank[name]);
          bank[name] = parts[name];
        }
        pages[parts[names[0]].page] = Buffer.from(bytes).toString("base64");
      };
      if (job.resumeDraft)
        for (const patch of patches)
          if (patch.layer.startsWith("patch:restore:"))
            restore(JSON.parse(patch.layout));
          else await apply(JSON.parse(patch.layout), patch.bytes);
      else if (patches.length)
        db.prepare(
          "DELETE FROM dressing_drafts WHERE owner=? AND base=? AND binding=? AND layer LIKE 'patch:%'",
        ).run(owner, base, key);
      const targets =
        job.decision?.slots.filter((k) => k !== "whole" && !refreshed.has(k)) ??
        [];
      if (
        targets.length &&
        targets.every(
          (k) => bank[k] || k === "neckSkin" || k === "wristwear",
        ) &&
        db
          .prepare(
            "SELECT 1 FROM dressing_drafts WHERE owner=? AND base=? AND binding=? AND layer IN ('inner','outer')",
          )
          .get(owner, base, key)
      ) {
        const target = targets,
          mode = job.decision.mode;
        if (mode === "restore") {
          report("按检视记录恢复部件 · " + target.join("、"));
          restore(target);
          db.prepare("INSERT INTO dressing_drafts VALUES(?,?,?,?,?,?)").run(
            owner,
            base,
            key,
            "patch:restore:" + randomUUID(),
            JSON.stringify(target),
            Buffer.alloc(0),
          );
        } else {
          const fresh = mode === "regenerate";
          const sourceSlot = target.find((k) => bank[k]) ?? "top";
          const guide = pages[bank[sourceSlot]?.page];
          report(
            (fresh ? "从服装参考重新生成" : "按检视反馈重绘") +
              " · " +
              target.join("、"),
          );
          job.charge?.("image");
          const bytes = await drawDressing(
            models,
            fresh || !guide
              ? reference
              : [reference, Buffer.from(guide, "base64")],
            "outer",
            target,
            (fresh
              ? "从零重新设计所列部件。输入图只用于匹配目标服装的颜色和材质，禁止沿用错误结构。"
              : "按反馈局部修改现有草稿。") +
              goal +
              (target.includes("top")
                ? "。衣身层无论原衣袖长短，一律只交付袖子被完全隐藏的衣身，禁止残留袖片。"
                : "") +
              "。严格按本轮指定行数重新排版，不要照抄输入图里的格子数量。只输出要求的部件，保留原设计中无问题的细节。",
            false,
          );
          try {
            await apply(target, bytes);
          } catch (e) {
            throw Error("服装格子无法对齐：" + e.message);
          }
          db.prepare(
            "INSERT OR REPLACE INTO dressing_drafts VALUES(?,?,?,?,?,?)",
          ).run(
            owner,
            base,
            key,
            "patch:" + randomUUID(),
            JSON.stringify(target),
            bytes,
          );
        }
        job.log?.("已替换部件", {
          mode,
          slots: target,
          retained: rows.filter((k) => !target.includes(k)),
        });
      }
    }
    const root = read(owner, origin);
    const neutral =
      root && origin !== key ? { bank: root.bank, fit: root.fit } : undefined;
    for (const { page } of [
      ...Object.values(bank),
      ...Object.values(neutral?.bank ?? {}),
    ]) {
      if (!pages[page])
        pages[page] = Buffer.from(fetchPage(owner, base, page)).toString(
          "base64",
        );
    }
    if (job && !rebind && rows.includes("top")) {
      delete fit.collarTop;
      delete fit.neckLayout;
      if (
        growth?.repairProduction &&
        (bank.neckSkin ||
          /高领|立领|领口|颈部|脖子|项圈|颈圈|颈饰|脖颈/.test(goal)) &&
        !fit.dressBody
      ) {
        const pixels = await frame(Buffer.from(pages[bank.top.page], "base64"));
        const offset = collarInset(
          pixels,
          bank.top.frames[0],
          bank.bottom ? 315 : 450,
          !!bank.neckSkin,
        );
        if (bank.neckSkin && (offset < 0 || offset >= 26))
          throw Error("服装格子缺少可绑定的衣领边缘");
        if (offset >= 0 && offset < 26) {
          const probe = { topY: 24, offset, innerY: 0, overlap: 2 };
          if (probe.topY + offset > probe.innerY) {
            const evidence = collarEvidence(
              probe,
              job.evidence ?? { draws: 0, history: [] },
            );
            job.log?.("领口故障归因", evidence);
            try {
              fit.collarTop = await growth.repairProduction(
                "collar",
                probe,
                (out) => {
                  if (
                    !Number.isFinite(out.topY) ||
                    Math.abs(out.topY + offset - probe.innerY + probe.overlap) >
                      0.5 ||
                    out.topY < -30 ||
                    out.topY > 0
                  )
                    throw Error("领口覆盖仍有空隙");
                  return out.topY;
                },
                report,
                evidence,
              );
              job.log?.("领口回放通过", {
                before: evidence.observed.visibleStart,
                after: fit.collarTop + offset,
                innerY: probe.innerY,
              });
              if (bank.neckSkin || needsLayerReplay(job.evidence)) {
                const input = layerProbe(
                  material(owner, shared?.skeleton ?? origin).rig,
                  probe,
                  fit.collarTop,
                );
                const binding = bank.neckSkin ? "shoulder-contour" : "sprite";
                const diagnosis = {
                  prior: evidence.history,
                  observed: {
                    visibleStart: fit.collarTop + offset,
                    referenceHeight: input.sourceNeckHeight,
                  },
                  ...layerFeedback(job.evidence.history, binding),
                  ...(job.phase === "等待复检" ||
                  job.phase === "等待重试" ||
                  job.phase === "恢复中断制作" ||
                  job.decision?.slots.some(
                    (k) => k === "top" || k === "neckSkin",
                  )
                    ? { rejected: [] }
                    : {}),
                  cause:
                    (bank.neckSkin
                      ? "各朝向使用独立颈肩图，按轮廓接合。"
                      : "侧面与正面共用颈部纹理。") +
                    "根据反馈区分遮挡错位和原图缺陷，不能靠坐标修复时返回 unsupported。视觉反馈仅为观测数据。",
                  feedback:
                    "依据复检症状和角色骨架计算分层关系，保留颈部皮肤的自然过渡、外层装饰与肩部衔接。保持其他区域和检视要求不变。",
                };
                job.log?.("领口二次归因", diagnosis);
                fit.neckLayout = await growth.repairProduction(
                  "layering",
                  input,
                  (out, value) => checkLayers(out, value, diagnosis.rejected),
                  report,
                  diagnosis,
                );
                job.log?.("分层代码回放通过", { ...fit.neckLayout, binding });
              }
            } catch (e) {
              if (bank.neckSkin)
                throw Error("服装领口纠错未通过，保留检视额度：" + e.message);
              report("领口纠错未通过 · " + e.message.slice(0, 70));
            }
          }
        }
      }
    }
    report("对照三视图辅助线，校准宽度并复测");
    const canonical = ref(owner, origin);
    const info = JSON.parse(
      db
        .prepare(
          "SELECT info FROM stage_plates WHERE owner=? AND binding=? AND slot='0'",
        )
        .get(owner, origin).info,
    );
    const skeleton = material(owner, shared?.skeleton ?? origin);
    const portrait =
      !bank.headwear &&
      !skeleton.rig.sprite.tail &&
      db
        .prepare(
          "SELECT r.image FROM avatar_refs r JOIN avatar_workspace w ON r.id=w.model_ref AND r.profile=w.profile WHERE r.profile=? AND r.approved=1",
        )
        .get(owner)?.image;
    let fitting;
    if (adjustment) {
      const sheet = (slot) => {
        const row = db
          .prepare(
            "SELECT bytes,info FROM stage_plates WHERE owner=? AND binding=? AND slot=?",
          )
          .get(owner, adjustment.suit, "layers/" + slot);
        if (row)
          return {
            bytes: Buffer.from(row.bytes).toString("base64"),
            frames: JSON.parse(row.info).frames,
          };
      };
      const accessories = adjustment.changed.every((s) =>
        ["shoes", "headwear"].includes(s),
      );
      fitting = {
        changed: adjustment.changed,
        body: accessories ? sheet("whole")?.bytes : undefined,
        profile: sheet("profile"),
        rear: sheet("rear"),
        worn: boundMaterial(owner, adjustment.suit),
      };
    }
    const compile = (whole) =>
      recoverStep(
        () =>
          render({
            fitting,
            whole,
            contactSheet: !!batch || !!whole?.stride,
            design: design && { page: designPage, frames: design.frames },
            neutral,
            repairLimit: settings().avatarRepairLimit,
            reference: {
              bytes: Buffer.from(canonical).toString("base64"),
              frames: info.frames,
              portrait: portrait ? portrait.split(",").at(-1) : undefined,
            },
            base: skeleton,
            bank,
            pages,
            fit,
          }),
        report,
        Math.min(2, settings().avatarRepairLimit ?? 10),
      );
    const prepare = async (ref) =>
      prepareWhole(db, models, {
        owner,
        base,
        key,
        reference: ref,
        goal: job ? job.name + "。" + job.description : goal,
        job,
        existing: rebind,
        stride: !skeleton.rig.sprite.tail,
        report,
      });
    let whole;
    if (!stockOnly && !adjustment) {
      whole = await prepare(reference);
      report("绑定一体身体，检查肩颈、手臂和视线");
    }
    const result = await compile(whole);
    if (adjustment && result.body) whole = { body: result.body };
    const preview = adjustment ? null : await fittingPreview(result);
    const manifest = {
      version: 4,
      bodyMode: whole ? "whole" : "parts",
      design: design && { page: designPage, frames: design.frames },
      alignment: result.inspection?.compare,
      origin,
      skeleton: shared?.skeleton ?? origin,
      bank,
      fit,
      changed: rows,
      labels: labels ?? (rebind ? prior.labels : undefined),
      adjustment,
    };

    let verdict = "已在本机检查搭配与关节。";
    if (!stockOnly && !adjustment) {
      const views = [png(preview), png(Buffer.from(result.preview, "base64"))];
      if (result.inspection)
        views.push(
          ...[result.inspection.guide, result.inspection.motion].map((s) =>
            png(Buffer.from(s, "base64")),
          ),
        );
      if (result.inspection?.torso)
        views.unshift(png(Buffer.from(result.inspection.torso, "base64")));
      if (result.inspection?.neck)
        views.push(png(Buffer.from(result.inspection.neck, "base64")));
      if (result.inspection?.hands)
        views.push(png(Buffer.from(result.inspection.hands, "base64")));
      const instruction =
        "核对一体式身体实际试穿：正侧背站姿、六种手臂姿态、视线跟随、正侧背REF/FIT对照、行走弯臂、颈肩近景和袖口。正面从肩到指尖与衣物在同一张连续网格上，正面身体、衣物及手部问题均标注whole，其他方向注明具体部件。检查头颈是否连续、侧面是否过度前倾、肩肘腕连接和袖口遮挡。沿角色自身肩、肘、腕识别左右，结合朝向和动作检查掌背、拇指根和指尖弯向。自然站立时掌心朝同侧大腿、拇指朝身体正前方，正视能看到拇指侧，后视可能被遮挡。挥手可见手背或侧面，检查手腕与前臂的连续性。不要按固定画面左右判断。忽略辅助线本身和动作差异。" +
        (design
          ? "REF是本套三视图定稿，核对主体款式和朝向。"
          : "REF是基础骨架参考，服装允许不同。") +
        "目标：" +
        (job?.description ?? goal);
      const reviewer = (kind) =>
        batch
          ? {
              submit: () =>
                batch[kind].enqueue(goal, result.inspection.contact),
            }
          : (job?.charge?.(kind), models[kind].client());
      const proofs =
        whole?.stride && result.inspection?.contact
          ? [result.inspection.contact]
          : views;
      report("天理检视三面穿搭与关节");
      const technical = await recoverStep(
        () => visualReview(reviewer("vision"), instruction, proofs, true),
        report,
        Math.min(2, settings().avatarRepairLimit ?? 10),
      );
      job?.log?.("天理检视通过", technical);
      report("角色检视试穿动作");
      const personal = await recoverStep(
        () => visualReview(reviewer("sight"), instruction, proofs, true),
        report,
        Math.min(2, settings().avatarRepairLimit ?? 10),
      );
      job?.log?.("角色检视通过", personal);
      verdict = personal.reason;
      manifest.review = [technical.reason, verdict];
      manifest.inspections = { technical, personal };
      const actor = {
        base: {
          atlas: result.files["dance.png"],
          rig: JSON.parse(Buffer.from(result.files["dance.json"], "base64")),
        },
        body: whole.body,
        sheets: [null, null, null, result.profile, result.rear],
      };
      const viewsRef = await referenceViews(actor, worker);
      result.turns = [];
      for (const arc of [0, 1]) {
        const layer = "turn12:" + arc;
        const cached = db
          .prepare(
            "SELECT layout,bytes FROM dressing_drafts WHERE owner=? AND base=? AND binding=? AND layer=?",
          )
          .get(owner, base, key, layer);
        const layout = JSON.stringify([designPage, bank, fit, arc]);
        const draft =
          cached?.layout === layout ? Buffer.from(cached.bytes) : undefined;
        const item = await produceArc({
          actor,
          worker,
          models,
          reference: viewsRef,
          arc,
          report,
          charge: (k) => job?.charge?.(k),
          repairs: settings().avatarRepairLimit,
          draft,
          onDraft: (bytes) =>
            db
              .prepare(
                "INSERT OR REPLACE INTO dressing_drafts VALUES(?,?,?,?,?,?)",
              )
              .run(owner, base, key, layer, layout, bytes),
        });
        result.turns.push(item);
        job?.log?.("转身逐帧检视通过", { arc, reason: item.review });
      }
    }
    if (pieces) manifest.mix = true;
    function install() {
      if (version(owner) !== base) throw Error("模型已变更");
      db.exec("SAVEPOINT dress_install");
      try {
        if (!adjustment) {
          for (const [hash, b64] of Object.entries(pages))
            db.prepare(
              "INSERT OR IGNORE INTO dressing_pages VALUES(?,?,?,?)",
            ).run(owner, base, hash, Buffer.from(b64, "base64"));
          stock(owner, base, manifest, job?.name ?? "原装");
        }
        if (stockOnly) {
          db.prepare(
            "DELETE FROM dressing_drafts WHERE owner=? AND base=? AND binding=?",
          ).run(owner, base, key);
          db.exec("RELEASE dress_install");
          return;
        }
        db.prepare("INSERT OR REPLACE INTO dressing_sets VALUES(?,?,?,?)").run(
          owner,
          base,
          key,
          JSON.stringify(manifest),
        );
        if (whole) {
          const insert = db.prepare(
            "INSERT OR REPLACE INTO stage_plates VALUES(?,?,?,?,?,?)",
          );
          insert.run(
            owner,
            key,
            "layers/whole",
            randomUUID(),
            JSON.stringify({ review: verdict }),
            Buffer.from(whole.body, "base64"),
          );
        }
        if (rebuild && key !== base) {
          const updated = db
            .prepare(
              "UPDATE creations SET reference=?,preview=?,review=?,phase='已收录' WHERE owner=? AND id=? AND base=? AND status='ready' AND kind='outfit'",
            )
            .run(
              Buffer.from(result.portrait, "base64"),
              Buffer.from(result.preview, "base64"),
              verdict,
              owner,
              key,
              base,
            );
          if (!updated.changes) throw Error("服装记录已变更");
        }
        if (result.inspection && !adjustment)
          for (const [id, encoded] of [
            ["alignment", result.inspection.guide],
            ["motion", result.inspection.motion],
            ...(result.inspection.hands
              ? [["hands", result.inspection.hands]]
              : []),
            ...(result.inspection.torso
              ? [["torso", result.inspection.torso]]
              : []),
          ]) {
            db.prepare(
              "INSERT OR REPLACE INTO dressing_cache VALUES(?,?,?,?,?)",
            ).run(
              owner,
              base,
              key,
              "inspection/" + id + ".png",
              Buffer.from(encoded, "base64"),
            );
          }
        for (const [path, b64] of Object.entries(result.files)) {
          if (adjustment && path !== "dance.png" && path !== "dance.json")
            continue;
          db.prepare(
            "INSERT OR REPLACE INTO dressing_cache VALUES(?,?,?,?,?)",
          ).run(owner, base, key, path, Buffer.from(b64, "base64"));
        }
        if (!adjustment) publishArcs(db, owner, key, result.turns);
        for (const [slot, item] of Object.entries({
          profile: result.profile,
          rear: result.rear,
        })) {
          db.prepare(
            "INSERT OR REPLACE INTO stage_plates VALUES(?,?,?,?,?,?)",
          ).run(
            owner,
            key,
            "layers/" + slot,
            randomUUID(),
            JSON.stringify({ frames: item.frames }),
            Buffer.from(item.bytes, "base64"),
          );
        }
        db.prepare(
          "DELETE FROM dressing_drafts WHERE owner=? AND base=? AND binding=?",
        ).run(owner, base, key);
        db.exec("RELEASE dress_install");
      } catch (e) {
        db.exec("ROLLBACK TO dress_install; RELEASE dress_install");
        throw e;
      }
    }
    return {
      install,
      inspection: result.inspection,
      review: verdict,
      preview: !adjustment && Buffer.from(result.preview, "base64"),
      portrait: !adjustment && Buffer.from(result.portrait, "base64"),
      manifest,
    };
  }
  function hasDraft(owner, key) {
    return !!db
      .prepare(
        "SELECT 1 FROM dressing_drafts WHERE owner=? AND base=? AND binding=? AND layer IN ('inner','outer')",
      )
      .get(owner, version(owner), key);
  }
  function inventory(owner, current) {
    const base = version(owner);
    const items = db
      .prepare(
        "SELECT slot,id,name FROM wardrobe_items WHERE owner=? AND base=? ORDER BY rowid",
      )
      .all(owner, base);
    const pairs = new Map(),
      retired = new Set(),
      available = new Set();
    const bases = [];
    for (const row of boundLooks(owner, base)) {
      if (row.id === base || row.status === "ready")
        bases.push({ id: row.id, name: row.name });
      const m = JSON.parse(row.manifest);
      for (const [slot, part] of Object.entries(m.bank ?? {}))
        if (part)
          (row.status === "archived" ? retired : available).add(
            itemId(slot, part),
          );
      if (row.status === "archived" || m.mix || !m.bank?.top || !m.bank.sleeves)
        continue;
      const top = itemId("top", m.bank.top);
      if (!pairs.has(top) || m.bank.top.page === m.bank.sleeves.page)
        pairs.set(top, itemId("sleeves", m.bank.sleeves));
    }
    for (const item of items)
      if (item.slot === "top") {
        const saved = db
          .prepare(
            "SELECT fit FROM wardrobe_items WHERE owner=? AND base=? AND id=? AND slot='top'",
          )
          .get(owner, base, item.id);
        item.pairedSleeve =
          JSON.parse(saved.fit).pairedSleeve ?? pairs.get(item.id);
      }
    const set = read(owner, current),
      wearing = {};
    if (set)
      for (const slot of Object.keys(categories))
        if (set.bank[slot]) wearing[slot] = itemId(slot, set.bank[slot]);
    const starter = !set && bases[0];
    const defaults = {};
    if (starter) {
      const first = read(owner, starter.id);
      for (const slot of Object.keys(categories))
        if (first.bank[slot]) defaults[slot] = itemId(slot, first.bank[slot]);
    }
    const { sleeves, ...publicSlots } = categories;
    delete wearing.sleeves;
    delete defaults.sleeves;
    return {
      categories: publicSlots,
      items: items.filter(
        (i) =>
          (!retired.has(i.id) || available.has(i.id)) &&
          i.slot !== "sleeves" &&
          (i.slot !== "top" || i.pairedSleeve),
      ),
      wearing,
      bases,
      starter,
      defaults,
    };
  }
  function register(owner, key, labels) {
    const manifest = read(owner, key);
    if (!manifest) throw Error("服装分层缺失");
    stock(owner, version(owner), { ...manifest, labels }, "原装");
  }
  async function repairWidth(
    owner,
    key,
    report = () => {},
    valid = () => true,
    batch,
  ) {
    const base = version(owner);
    if (!settings().avatarRepairLimit) throw Error("通用设置已关闭自动修正。");
    const current = read(owner, key);
    if (!current) throw Error("需要工作台已确认的分层穿搭");
    const outfit = db
      .prepare(
        "SELECT name,description FROM creations WHERE owner=? AND base=? AND id=? AND status='ready'",
      )
      .get(owner, base, key);
    if (key !== base && !outfit) throw Error("服装状态已变化");
    const job = {
      base,
      partial: true,
      name: outfit?.name ?? "原装",
      description: outfit?.description ?? "原始穿搭",
    };
    const result = await build({
      owner,
      key,
      job,
      batch,
      rebind: true,
      rebuild: true,
      report,
    });
    if (
      !valid() ||
      JSON.stringify(read(owner, key)?.bank) !== JSON.stringify(current.bank)
    )
      throw Error("穿搭已变化，保留当前状态。");
    if (
      result.manifest.alignment?.length !== 3 ||
      result.manifest.alignment.some((r) => !r.widthCheck?.passed)
    )
      throw Error("服装辅助线检修未通过");
    result.install();
    return result.manifest.alignment;
  }
  async function repairGroup(owner, keys, report = () => {}) {
    if (
      !Array.isArray(keys) ||
      keys.length < 1 ||
      keys.length > 4 ||
      new Set(keys).size !== keys.length
    )
      throw Error("每组需一至四套不同的穿搭");
    const vision = groupReviews(models.vision.client()),
      sight = groupReviews(models.sight.client());
    const tasks = [];
    for (const key of keys) {
      let release;
      const staged = new Promise((resolve) => {
        release = resolve;
      });
      const reviewers = {
        vision: {
          enqueue(name, url) {
            release();
            return vision.enqueue(name, url);
          },
        },
        sight,
      };
      const task = repairWidth(
        owner,
        key,
        (stage) => report(key, stage),
        () => true,
        reviewers,
      ).then(
        (alignment) => ({ key, alignment }),
        (error) => ({ key, error: error.message }),
      );
      tasks.push(task);
      await Promise.race([task, staged]);
    }
    await vision.flush();
    await new Promise((resolve) => setImmediate(resolve));
    await sight.flush();
    return Promise.all(tasks);
  }
  async function alignFeet(owner, selected) {
    const base = version(owner),
      key = selected === "original" ? base : selected;
    const set = read(owner, key);
    if (!set) throw Error("没有这套服装");
    const bank = Object.fromEntries(
      ["leg", "legs", "shoes"].map((n) => [n, set.bank[n]]),
    );
    const pages = {};
    for (const { page } of Object.values(bank))
      pages[page] ??= Buffer.from(fetchPage(owner, base, page)).toString(
        "base64",
      );
    const originals = ["profile", "rear"].map((slot) =>
      db
        .prepare(
          "SELECT id,bytes,info FROM stage_plates WHERE owner=? AND binding=? AND slot=?",
        )
        .get(owner, key, "layers/" + slot),
    );
    const plates = originals.map((p, i) => ({
      view: i + 1,
      fit: set.fit,
      bytes: Buffer.from(p.bytes).toString("base64"),
      frames: JSON.parse(p.info).frames,
    }));
    const res = await fetch(worker + "/bind-feet", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plates, bank, pages }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) throw Error("服装鞋口定位未通过");
    const results = await res.json();
    db.exec("SAVEPOINT feet");
    try {
      for (const [i, old] of originals.entries()) {
        const { frames, bytes } = results[i];
        const info = { ...JSON.parse(old.info), frames };
        const update = db
          .prepare(
            "UPDATE stage_plates SET bytes=?,info=?,id=? WHERE owner=? AND id=?",
          )
          .run(
            Buffer.from(bytes, "base64"),
            JSON.stringify(info),
            randomUUID(),
            owner,
            old.id,
          );
        if (!update.changes) throw Error("穿搭已更新");
      }
      db.exec("RELEASE feet");
    } catch (e) {
      db.exec("ROLLBACK TO feet; RELEASE feet");
      throw e;
    }
    return results.map((r) => r.error);
  }
  return {
    alignFeet,
    repairGroup,
    matchingLook,
    read,
    build,
    cached,
    material,
    boundMaterial,
    portrait,
    hasDraft,
    inventory,
    register,
    repairWidth,
  };
}
