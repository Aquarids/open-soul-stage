export const requestTrack = {
  description:
    '用户点歌或想听伴奏时优先调用 {"name":"request_track","title":"歌曲原名"}，在用户上传的音乐中按曲名查找。指定歌手时可附歌手名。要伴奏时保留伴奏二字。不要用网页搜索、唱歌或作曲代替点歌。找不到时技能会提示上传，不要提前声称播放成功。',
  async run(ctx, call) {
    const title =
      typeof call.title === "string"
        ? call.title.trim().replace(/[《》]/g, "")
        : "";
    if (!title || title.length > 100 || /[\r\n]/.test(title))
      throw Error("invalid title");
    if (title === "月下舞步") {
      ctx.speakerCommand = { operation: "play", track: title };
      return;
    }
    try {
      const match = await ctx.requestTrack(title, ctx.signal);
      if (match?.id) {
        ctx.speakerCommand = { operation: "play", asset: match };
        ctx.events.push({
          type: "system",
          content: "已选中《" + match.title + "》",
          trackId: match.id,
          trackTitle: match.title,
        });
        return;
      }
      ctx.events.push({
        type: "system",
        content: match?.ambiguous
          ? "有多个版本，请在音箱里选一首。"
          : "音箱里还没有《" + title + "》，可以上传本地音乐。",
      });
    } catch {
      ctx.signal.throwIfAborted();
      ctx.events.push({ type: "system", content: "暂时无法读取音乐素材库。" });
    }
    ctx.speakerCommand = { operation: "missing" };
  },
};
