import { generate } from "./music-request.mjs";
export const sing = {
  description:
    '唱歌用 {"name":"sing","lyrics":"原创短句"}，只为用户创作新的中文歌词，最多四行、60字。不复刻现有歌曲，不指定歌手，不用括号和表演指令。可同时做动作，不能同时说话或开音箱。',
  async run(ctx, call) {
    if (ctx.muted) {
      ctx.events.push({ type: "system", content: "开启角色声音后才能唱歌。" });
      return;
    }
    const lyrics = typeof call.lyrics === "string" ? call.lyrics.trim() : "";
    if (
      !lyrics ||
      lyrics.length > 60 ||
      lyrics.split("\n").length > 4 ||
      /[\[\]{}<>]/.test(lyrics)
    ) {
      ctx.events.push({
        type: "system",
        content: "歌词需要一到四行简短的原创文字。",
      });
      return;
    }
    const preference = ctx.addon?.config.style;
    const style =
      preference && preference !== "auto"
        ? preference
        : ctx.affect.sadness > 0.22 || ctx.night
          ? "gentle"
          : ctx.affect.energy > 0.18
            ? "bright"
            : "soft";
    const audio = await generate(ctx, {
      kind: "song",
      lyrics,
      style,
      vocal: ctx.vocal,
    });
    if (!audio) return;
    ctx.audio = audio;
    ctx.speech = lyrics;
    ctx.performance = "sing";
  },
};
