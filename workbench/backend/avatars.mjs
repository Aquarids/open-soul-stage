import {
  adjustFit,
  interpretFeedback,
} from "../../src/modules/avatar/inspection.mjs";
import { generalSettings } from "./general-settings.mjs";
import { buildWithRepair } from "../../src/modules/avatar/repair.mjs";
import { avatarStore } from "../../src/adapters/persistence/avatars.mjs";
import { avatarPipeline } from "../../src/modules/avatar/pipeline.mjs";
import { avatarSkills } from "../../src/skills/avatar/skills.mjs";
import { checkedImage } from "../../src/adapters/models/images.mjs";
const types = {
  png: "image/png",
  json: "application/json",
  moc3: "application/octet-stream",
  wav: "audio/wav",
  mp3: "audio/mpeg",
};
export function avatarApi(
  db,
  models,
  worker,
  running = new Map(),
  dressing,
  initialize,
) {
  const store = avatarStore(db);
  const settings = generalSettings(db);
  const flow = avatarPipeline(avatarSkills(models, worker));
  const locked = db.prepare(
    "SELECT 1 FROM character_voices WHERE profile_id=? AND confirmed=1",
  );
  return async (req, res, next) => {
    if (req.url === "/api/avatars" && req.method === "GET") {
      const summary = Object.fromEntries(
        store
          .overview()
          .map(({ profile, ...row }) => [
            profile,
            { ...row, confirmed: !!locked.get(profile) },
          ]),
      );
      for (const { owner } of db
        .prepare("SELECT owner FROM world_forms WHERE model IS NOT NULL")
        .all())
        summary[owner] = { ...summary[owner], confirmed: !!locked.get(owner) };
      for (const [profile, phase] of running)
        summary[profile] = { ...summary[profile], running: phase };
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      return res.end(JSON.stringify(summary));
    }
    const match = req.url.match(/^\/api\/avatars\/([a-f0-9-]{36})(?:\/(.*))?$/);
    if (!match) return next();
    const [, id, action = ""] = match;
    function send(status, value, type) {
      res.writeHead(status, {
        "Content-Type": type || "application/json",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      });
      res.end(type ? value : JSON.stringify(value));
    }
    const fail = (error, status = 400) => send(status, { error });
    if (req.method === "GET" && action === "progress")
      return send(200, {
        running: running.get(id) || "",
        repair: store.repair(id),
      });
    const p = store.profile(id);
    if (!p?.done) return fail("请先完成角色设定。", 404);
    const state = () => ({
      ...store.state(id),
      initialization: initialize?.("avatar", p),
      repair: store.repair(id),
      repairLimit: settings.values().avatarRepairLimit,
      running: running.get(id) || "",
      configured: Object.fromEntries(
        Object.entries(models).map(([k, v]) => [k, !!v.client()]),
      ),
    });
    if (req.method === "GET") {
      if (!action) return send(200, state());
      if (action === "model.zip") {
        const zip = store.zip(id);
        if (!zip) return fail("没有可下载的模型", 404);
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="avatar.zip"',
        );
        return send(200, zip, "application/zip");
      }
      const [group, key, ...parts] = action.split("/");
      if (group === "images") {
        const ref = store.ref(id, Number(key));
        const data = parts[0] === "source" ? ref?.source : ref?.image;
        if (!data) return fail("找不到参考图", 404);
        const { type, bytes } = checkedImage(data);
        return send(200, bytes, type);
      }
      if (group === "models") {
        let path;
        try {
          path = decodeURIComponent(parts.join("/"));
        } catch {
          return fail("资源路径有误");
        }
        const data =
          dressing?.cached(id, key, path) ?? store.file(id, key, path);
        if (data)
          return send(
            200,
            data,
            types[path.split(".").pop()] || "application/octet-stream",
          );
      }
      return fail("找不到资源", 404);
    }
    if (
      req.method !== "POST" ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return fail("请求来源无效", 403);
    if (locked.get(id)) return fail("角色已确认，不能重新制作。", 409);
    if (running.has(id)) return fail("当前角色正在处理中。", 409);
    if (
      ![
        "import",
        "generate",
        "edit",
        "approve",
        "review",
        "build",
        "rebind",
        "mouth",
        "feedback",
      ].includes(action)
    )
      return fail("未知操作");
    const report = (phase) => running.set(id, phase);
    report(action);
    let conversation;
    try {
      const chunks = [];
      let size = 0;
      for await (const b of req) {
        size += b.length;
        if (size > (action === "import" ? 64 : 24) * 1024 * 1024)
          return fail("上传文件过大。");
        chunks.push(b);
      }
      const data = Buffer.concat(chunks);
      if (action === "import") {
        const model = await flow.importPackage(data);
        store.saveModel(id, "import", data, model);
      } else {
        const {
          revision,
          brief = "",
          input = "",
          change = "",
          clearSource,
          useCurrent,
          buildNow,
        } = JSON.parse(data.toString());
        const ref = Number.isSafeInteger(revision)
          ? store.ref(id, revision)
          : null;
        if (!ref && action !== "generate") return fail("请先选择参考图。");
        if (ref?.rawUpload && action !== "generate")
          return fail("请先根据原图生成全身立绘，再确认建模。");
        if (action === "review") {
          store.review(id, revision, await flow.review(ref.image));
          store.focus(id, "reference", revision);
        } else if (
          ["build", "approve", "feedback", "rebind", "mouth"].includes(action)
        ) {
          const revisit =
            action === "rebind" || action === "feedback" || action === "mouth";
          let reused = revisit ? store.readMaterials(revision) : null;
          let instruction = change;
          if (revisit) {
            const published = store.state(id);
            if (published.workspace?.modelRef !== revision || !reused)
              return fail("请打开当前已确认的模型后再修正。");
            instruction = "";
            if (action === "mouth") {
              if (typeof change !== "string" || change.length > 1200)
                return fail("请简短描述需要调整的嘴型。");
              delete reused.spec.mouthSheet;
              reused.spec.mouthNote = change.trim();
            }
            if (action === "feedback") {
              if (
                typeof change !== "string" ||
                !change.trim() ||
                change.length > 1200
              )
                return fail("请用 1200 字以内描述问题。");
              const manager = models.management?.client();
              if (!manager) return fail("请先配置管理模型。");
              conversation = revision;
              store.say(id, revision, "user", change.trim());
              const plan = await interpretFeedback(
                manager,
                published.feedback,
                change.trim(),
              );
              store.say(id, revision, "assistant", plan.reply);
              if (plan.mode === "clarify") {
                running.delete(id);
                return send(200, state());
              }
              if (plan.mode === "face") {
                delete reused.spec.faceSheet;
                reused.spec.faceNote = change.trim();
              } else if (plan.mode === "mouth") {
                delete reused.spec.mouthSheet;
                reused.spec.mouthNote = change.trim();
              } else if (plan.mode === "redraw") {
                instruction = plan.instruction;
                reused = null;
              } else if (plan.mode === "direction") {
                delete reused.spec.handDirections;
              } else {
                const fit = reused.spec.handFit ?? {};
                reused.spec.handFit =
                  plan.mode === "reset"
                    ? {}
                    : adjustFit(
                        adjustFit(fit, { part: "wrist", factor: plan.wrist }),
                        { part: "palm", factor: plan.palm },
                      );
              }
            }
          }
          if (
            typeof change !== "string" ||
            change.length > 1200 ||
            (action === "approve" && change)
          )
            return fail("修改意见请控制在 1200 字以内。");
          if (action === "approve") store.approve(id, revision);
          else if (!revisit && !ref.approved)
            return fail("请先通过全身参考图。");
          if (!revisit) store.focus(id, "build", revision);
          if (action === "build" || revisit || buildNow === true) {
            const limit = settings.values().avatarRepairLimit;
            let selected = revision;
            const {
              zip,
              model,
              revision: built,
            } = await buildWithRepair({
              ref,
              limit,
              feedback: instruction.trim(),
              progress: (used, budget, kind) =>
                store.recordRepair(id, selected, used, budget, kind),
              repairFace(reason) {
                if (!reused) throw Error("请先生成角色部件。");
                if (reason.includes("眼白中心")) reused.spec.fixEye = true;
                else delete reused.spec.faceSheet;
                reused.spec.faceNote = [reused.spec.faceNote, reason]
                  .filter(Boolean)
                  .join(" ")
                  .slice(-1200);
              },
              repairMouth(reason) {
                if (!reused) throw Error("请先生成角色部件。");
                delete reused.spec.mouthSheet;
                reused.spec.mouthNote = [reused.spec.mouthNote, reason]
                  .filter(Boolean)
                  .join(" ")
                  .slice(-1400);
              },
              async repairHand(id) {
                if (!reused?.sheet) throw Error("请先生成角色手势素材。");
                report("repairHand");
                reused.sheet = await flow.replaceHand(reused.sheet, id);
                delete reused.spec.handDirections;
              },
              adjust(adjustment) {
                if (!reused) return false;
                const previous = reused.spec.handFit ?? {};
                const next = adjustFit(previous, adjustment);
                if (next[adjustment.part] === previous[adjustment.part])
                  return false;
                reused.spec.handFit = next;
                return true;
              },
              build(current, hint) {
                if (reused && !hint)
                  return flow.assemble(
                    current.image,
                    reused.spec,
                    reused.sheet,
                    report,
                  );
                return flow.build(
                  current.image,
                  report,
                  hint,
                  (spec, sheet) => {
                    store.materials(current.id, spec, sheet);
                    reused = { spec, sheet };
                  },
                );
              },
              async redraw(current, instruction, used) {
                if (!models.image?.client() || !models.management?.client())
                  throw Error("请配置管理和图像生成模型后再修正立绘。");
                const result = await flow.reference(
                  p,
                  current.brief,
                  current.source,
                  current,
                  instruction,
                  report,
                );
                const next = store.saveCorrection(
                  id,
                  current,
                  used ? "自动修正 " + used + " · " + instruction : instruction,
                  result,
                  used,
                  limit,
                );
                reused = null;
                selected = next.id;
                return next;
              },
            });
            report("saving");
            store.saveModel(id, "fullbody", zip, model, built, reused);
            if (conversation)
              store.say(
                id,
                built,
                "assistant",
                "已更新模型并通过动作复查。可以试播看看，或继续告诉我哪里需要调整。",
              );
          }
        } else {
          if (!models.image.client())
            return fail("请先测试并保存「图像生成」配置。");
          if (
            typeof brief !== "string" ||
            brief.length > 2000 ||
            typeof change !== "string" ||
            change.length > 1200
          )
            return fail("请缩短描述。");
          const edit = action === "edit";
          if (edit && !change.trim()) return fail("请填写修改意见。");
          if (
            typeof input !== "string" ||
            (input && checkedImage(input).bytes.length > 10 * 1024 * 1024)
          )
            return fail("请上传 10 MB 以内的参考图。");
          const source = edit
            ? ref.source
            : input ||
              (clearSource
                ? null
                : useCurrent === true || ref?.rawUpload
                  ? ref?.image
                  : ref?.source);
          if (source) checkedImage(source);
          const note = edit ? change : "";
          const description = edit ? ref.brief : brief;
          const result = await flow.reference(
            p,
            description,
            source,
            edit ? ref : null,
            note,
            report,
          );
          const added = store.add(id, description, source, note, result);
          store.focus(id, "reference", added.lastInsertRowid);
        }
      }
      running.delete(id);
      send(200, state());
    } catch (e) {
      const safe = /^(请|视觉|建模|部件|模型包|图像服务)/.test(e.message);
      const message = safe
        ? e.message
        : e.status
          ? "模型服务返回 HTTP " + e.status + "，请核对配置。"
          : e.format
            ? "图像接口需返回 b64_json。"
            : e.name === "TimeoutError"
              ? "请求超时，请稍后再试。"
              : "处理失败，请检查输入、接口配置和服务状态。";
      if (conversation)
        store.say(
          id,
          conversation,
          "assistant",
          "本次修正未通过，原模型仍可使用。" + message,
        );
      store.failure(id, message);
      fail(message, 422);
    } finally {
      running.delete(id);
    }
  };
}
