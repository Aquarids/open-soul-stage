import { inspectArc } from "./turn-sequence.mjs";
import { alignOutfitViews } from "./outfit-reference.mjs";
import { rebindLegs } from "./footwear.mjs";
import {
  spatialPreview,
  turnReference,
  profilePlate,
  turnProof,
} from "./spatial-preview.mjs";
import { buildPreview, posturePreview } from "./posture-preview.mjs";
import { compileDressing } from "./dressing.mjs";
import { calibrationPreview } from "./calibration.mjs";

import { previewMotion } from "./performance.mjs";
import { handRegion } from "./hand-direction.mjs";
import { verifyAlpha } from "./alpha.mjs";
import {
  faceViews,
  mouthViews,
  poseSheet,
  expressionMotions,
} from "./poses.mjs";
import { landmarkView } from "./locate.mjs";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, readFile, writeFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { useTools } from "../../src/modules/runtimes/service.mjs";
import { zipSync } from "fflate";
import { fullBody } from "./fullbody.mjs";
const run = promisify(execFile);
let active = false;
async function build({
  route,
  image,
  spec,
  sheet,
  mouthSheet,
  faceSheet,
  rearSheet,
  identity,
}) {
  const { java, psd2live } = await useTools("rig");
  const dir = await mkdtemp(resolve(process.env.TMPDIR || "tmp", "job-"));
  try {
    if (route !== "fullbody") throw Error("fullbody required");
    const { file, texture, rig, overlay } = await fullBody(
      Buffer.from(image, "base64"),
      spec,
      {
        identity,
        rearSheet: rearSheet ? Buffer.from(rearSheet, "base64") : null,
        faceSheet: faceSheet ? Buffer.from(faceSheet, "base64") : null,
        mouthSheet: mouthSheet ? Buffer.from(mouthSheet, "base64") : null,
        sheet: sheet ? Buffer.from(sheet, "base64") : null,
      },
    );
    await writeFile(dir + "/character.psd", file);
    await run(
      java,
      [
        "-Djava.awt.headless=true",
        "-Duser.home=" + dir,
        "-Djava.io.tmpdir=" + dir,
        "-Xmx1600m",
        "-jar",
        psd2live,
        "--input",
        "character.psd",
        "--output",
        "model",
        "--atlas",
        "2048",
        "--no-cmo3",
      ],
      { cwd: dir, windowsHide: true, timeout: 120000, killSignal: "SIGKILL" },
    );
    const files = Object.create(null);
    for (const path of await readdir(dir + "/model", { recursive: true })) {
      if (/\.(png|moc3|json)$/.test(path) && !path.endsWith("psd2live.json"))
        files[path.replaceAll("\\", "/")] = await readFile(
          dir + "/model/" + path,
        );
    }
    if (!files["character.moc3"]) throw Error("missing moc");
    const manifest = JSON.parse(files["character.model3.json"].toString());
    expressionMotions(manifest, files);
    manifest.SoulStage = {
      version: 1,
      rig: "dance.json",
      texture: "dance.png",
    };
    files["character.model3.json"] = Buffer.from(JSON.stringify(manifest));
    if (rig.lips?.source === "image")
      files["mouths.png"] = await mouthViews(rig, texture);
    files["face.png"] = await faceViews(
      rig,
      texture,
      Buffer.from(image, "base64"),
    );
    files["poses.png"] = await poseSheet(rig, texture, files["mouths.png"]);
    files["dance.json"] = Buffer.from(JSON.stringify(rig));
    files["dance.png"] = texture;
    files["landmarks.png"] = overlay;
    return zipSync(files, { level: 2 });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const secret = process.env.SOULSTAGE_WORKER_KEY;
if (secret) process.once("disconnect", () => process.exit(0));
const server = createServer(async (req, res) => {
  if (secret) {
    if (!req.url.startsWith("/" + secret + "/")) {
      res.writeHead(403);
      return res.end();
    }
    req.url = req.url.slice(secret.length + 1);
  }
  if (req.method === "GET" && req.url === "/health") return res.end("ok");
  if (
    req.method !== "POST" ||
    ![
      "/build",
      "/view",
      "/alpha",
      "/hands",
      "/performance",
      "/bind-feet",
      "/turn-proof",
      "/inspect-arc",
      "/profile-plate",
      "/turn-reference",
      "/spatial-preview",
      "/whole-preview",
      "/portrait",
      "/wardrobe",
      "/outfit-reference",
      "/calibration",
    ].includes(req.url)
  ) {
    res.writeHead(404);
    return res.end();
  }
  if (active) {
    res.writeHead(409);
    return res.end();
  }
  active = true;
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const data of req) {
      raw += data;
      if (raw.length > 68000000) throw Error("size");
    }
    const data = JSON.parse(raw);
    if (req.url === "/calibration") {
      const png = await calibrationPreview(data);
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(png);
    }
    if (req.url === "/bind-feet") {
      const result = await rebindLegs(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(result));
    }
    if (req.url === "/inspect-arc") {
      const result = await inspectArc(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(result));
    }
    if (req.url === "/turn-proof") {
      const image = await turnProof(data);
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(Buffer.from(image, "base64"));
    }
    if (req.url === "/profile-plate") {
      const output = await profilePlate(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(output));
    }
    if (req.url === "/turn-reference") {
      const pic = await turnReference(data);
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(pic);
    }
    if (req.url === "/spatial-preview") {
      const dataOut = await spatialPreview(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(dataOut));
    }
    if (req.url === "/portrait") {
      const actor = await buildPreview(data);
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(
        actor.render(2, "listen", undefined, true).toBuffer("image/png"),
      );
    }
    if (req.url === "/whole-preview") {
      const png = await posturePreview(data);
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(png);
    }
    if (req.url === "/outfit-reference") {
      const result = await alignOutfitViews(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(result));
    }
    if (req.url === "/wardrobe") {
      const result = await compileDressing(data);
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(result));
    }
    if (req.url === "/performance") {
      const png = await previewMotion(data);
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(png);
    }
    if (req.url === "/hands") {
      const png = await handRegion(data);
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(png);
    }
    if (req.url === "/alpha") {
      const ok = await verifyAlpha(
        Buffer.from(data.image, "base64"),
        data.side === true,
      );
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok }));
    }
    if (req.url === "/view") {
      const view = await landmarkView(
        Buffer.from(data.image, "base64"),
        data.box,
        data.guides !== false,
      );
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(view));
    }
    const output = await build(data);
    res.writeHead(200, { "Content-Type": "application/zip" });
    res.end(output);
  } catch (e) {
    console.error("Rig generation failed", e.code || e.message.slice(0, 60));
    res.writeHead(422);
    res.end(
      JSON.stringify({
        error:
          /^(转身|原画|缺少躯干|服装|invalid face sheet|invalid mouth sheet|off silhouette|empty alpha|unresolved contour|Invalid anchor|Landmark order|A-pose required|hem|invalid part)/.test(
            e.message,
          )
            ? e.message
            : "export",
      }),
    );
  } finally {
    active = false;
  }
});
server.listen(secret ? 0 : 8041, secret ? "127.0.0.1" : "0.0.0.0", () =>
  process.send?.({ port: server.address().port }),
);
