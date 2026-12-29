import { presets, presetFor } from "../../modules/avatar/motion/presets.mjs";
import { worldSkills } from "./world.mjs";
import { actions } from "../../modules/avatar/motion/actions.mjs";
const builtins = new Map(
  actions.flatMap(({ id, label }) => [
    [id, id],
    [label, id],
  ]),
);
builtins.set("dance", "dance");
builtins.set("跳舞", "dance");
const choices = (kind) =>
  presets
    .filter((p) => p.kind === kind)
    .map((p) => p.label)
    .join("、");
function playPreset(ctx, name) {
  const action = builtins.get(name?.trim());
  if (action) {
    ctx.action = action;
    return true;
  }
  const p = presetFor(name);
  if (!p) return false;
  const personal =
    ctx.here?.form !== "3d" &&
    ctx.studio
      ?.catalog?.(ctx.owner)
      ?.items?.find(
        (i) => i.kind === p.kind && i.status === "ready" && i.name === name,
      );
  if (personal) return false;
  ctx.clip = p.clip;
  ctx.action = p.label;
  return true;
}
function request(ctx, kind, name, description, options = {}) {
  if (ctx.here?.form === "3d") {
    ctx.unavailable = true;
    return;
  }
  if (!ctx.studio) throw Error("studio_unavailable");
  const result = ctx.studio.use(ctx.owner, kind, name, description, {
    ...options,
    retryFailed:
      options.retryFailed ||
      (kind !== "outfit" &&
        ctx.learningRequest &&
        /重试|再试|重新|再做/.test(ctx.report ?? "")),
  });
  if (result.message)
    ctx.events.push({ type: "system", content: result.message });
  if (result.missing) {
    ctx.unavailable = true;
    ctx.events.push({ type: "unavailable", content: kind + "：" + name });
  }
  if (result.clip) {
    ctx.clip = result.clip;
    ctx.action = result.action;
  }
  if (result.action?.startsWith("dress:")) ctx.action = result.action;
  if (result.changed) ctx.changed = true;
}
export const creativeSkills = {
  act: {
    description:
      '做动作 {"name":"act","action":"动作名称","description":"动作要领"}。优先用内置动作和个人库中已有的名字。也可以主动尝试一个新动作，缺失时会异步制作。' +
      "内置动作还有：" +
      choices("action") +
      "。",
    run(ctx, call) {
      if (
        call.action === "walk" &&
        ["window", "center", "left", "right", "near", "far"].includes(
          call.target,
        )
      ) {
        return worldSkills.walk_to.run(ctx, call);
      }
      if (call.action === "idle") ctx.action = call.action;
      else if (!playPreset(ctx, call.action))
        request(ctx, "action", call.action, call.description);
    },
  },
  express: {
    description:
      '做表情 {"name":"express","expression":"表情名称","description":"神态、视线变化"}。可以主动想象并提出库里没有的新表情。' +
      "可直接使用：微笑、媚眼、卖萌、" +
      choices("expression") +
      "。可配合说话，情绪合适时自然使用。",
    run(ctx, c) {
      if (!playPreset(ctx, c.expression))
        request(ctx, "expression", c.expression, c.description);
    },
  },
  generate_action: {
    description:
      '要给以后准备动作或表情，用 {"name":"generate_action","kind":"action 或 expression","title":"名称","description":"具体变化"}，只安排制作，不立即表演。',
    run(ctx, c) {
      request(
        ctx,
        c.kind === "expression" ? "expression" : "action",
        c.title,
        c.description,
        { generateOnly: true },
      );
    },
  },
  change_outfit: {
    description:
      "换已有套装只填 library.items 中的原名 title，原装也可选。fitting 是对方邀请试穿的临时搭配，可用其名称接受或按性格拒绝。替换现有单品只填 pieces，按 library.pieces 中的单品名选择 top、bottom、legs、shoes、headwear、vest、shorts，未指定的部位保留，头饰和裙摆可填 null 摘下。临时调整不取新名字、不创建套装。缺少单品时可另选或暂缓。只有确实要设计全新整套造型时才用 createSet:true、title 和完整设计 description。prepareOnly:true 仅准备。完成后按原名选用。等换装完成回执再说换好了。已失败的整套可用原名和 retry:true 重试。",
    async run(ctx, c) {
      if (c.pieces && Object.keys(c.pieces).length) {
        if (c.prepareOnly) return;
        const look = await ctx.studio.mix(ctx.owner, c.pieces);
        ctx.expected = { kind: "wear", target: look.name };
        request(ctx, "outfit", look.name);
        return;
      }
      request(ctx, "outfit", c.title, c.description, {
        generateOnly: c.prepareOnly === true,
        partial: c.partial === true,
        slots: c.slots,
        retryFailed: c.retry === true,
        createSet: c.createSet === true,
      });
    },
  },
  look: {
    lookup: true,
    description:
      '主动观察用 {"name":"look","target":"scene","question":"想看清什么"}。scene 查看当前场景，self 查看自己的穿着和形象，attachment 看对方分享的图片。',
    run: (ctx, c) => sense(ctx, c, "sight"),
  },
  listen: {
    lookup: true,
    description:
      '主动倾听用 {"name":"listen","target":"scene","question":"想听清什么"}。scene 听场景环境音，attachment 听对方分享的录音。不能听到对方的麦克风。',
    run: (ctx, c) => sense(ctx, c, "hearing"),
  },
};
async function sense(ctx, call, kind) {
  const target =
    call.target ??
    (ctx.media?.[kind] ? "attachment" : kind === "sight" ? "self" : "scene");
  let input;
  if (target === "attachment") {
    input = ctx.media?.[kind];
    if (!input) return "本轮没有分享对应素材。";
  } else if (
    target === "scene" ||
    (target === "self" && ctx.here?.dimension === "3d" && kind === "sight")
  ) {
    input = await ctx.sense?.(kind, ctx.signal);
    if (!input)
      return {
        here: ctx.here,
        observation:
          kind === "sight" ? "现场画面暂不可用。" : "没有可采集的场景音轨。",
      };
  } else if (target !== "self" || kind !== "sight") return "没有该感知来源。";
  const question =
    target === "scene"
      ? (kind === "sight"
          ? ctx.here?.dimension === "3d"
            ? "这是用户眼前的 3D 场景与角色。"
            : "这是当前场景背景，不含角色。"
          : "这是场景环境音，不含音箱和人声。") + (call.question ?? "")
      : call.question;
  const answer = await ctx.studio.observe(
    ctx.owner,
    kind,
    input,
    question,
    ctx.signal,
  );
  return target === "scene" ? { here: ctx.here, observation: answer } : answer;
}
