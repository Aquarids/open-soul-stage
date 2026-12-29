import { generate } from "./music-request.mjs";
export const compose = {
  description:
    '只有需要创作新配乐时用 {"name":"compose","prompt":"描述乐器、氛围和节奏"}，生成一段原创纯音乐并在音箱播放。不传歌手、已有歌曲、个人信息或聊天原文。单纯放音乐优先用 speaker。',
  async run(ctx, call) {
    const prompt = typeof call.prompt === "string" ? call.prompt.trim() : "";
    if (!prompt || prompt.length > 400) throw Error("invalid brief");
    const audio = await generate(ctx, {
      kind: "instrumental",
      prompt: [ctx.addon?.config.prefix, prompt]
        .filter(Boolean)
        .join(" ")
        .slice(0, 400),
    });
    if (audio)
      ctx.events.push({ type: "system", content: "原创配乐", music: audio });
  },
};
