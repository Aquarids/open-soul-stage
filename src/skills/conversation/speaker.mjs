import { requestTrack } from "./request-track.mjs";
const ops = new Set(["play", "pause", "resume", "stop", "next", "volume"]);
export function speakerState(input) {
  return {
    on: input?.on === true,
    paused: input?.paused === true,
    lastResult: [
      "playing",
      "paused",
      "stopped",
      "blocked",
      "missing",
      "error",
    ].includes(input?.lastResult)
      ? input.lastResult
      : undefined,
    localCount: Math.min(
      100,
      Math.max(0, Number.isInteger(input?.localCount) ? input.localCount : 0),
    ),
  };
}
export const speaker = {
  description:
    '打开音箱或随便播放用 {"name":"speaker","operation":"play"}，默认播放当前曲目。支持 pause、resume、stop、next 和 volume（level 为0到1）。指定曲名时用 request_track。音箱上次结果见 speaker.lastResult。',
  run(ctx, call) {
    const operation = call.operation ?? "play";
    if (!ops.has(operation)) throw Error("speaker operation");
    const command = { operation };
    if (operation === "play") {
      const selection =
        typeof call.track === "string" ? call.track.trim().slice(0, 100) : "";
      if (selection) return requestTrack.run(ctx, { title: selection });
    }
    if (operation === "volume") {
      if (!Number.isFinite(call.level)) throw Error("speaker volume");
      command.level = Math.min(1, Math.max(0, call.level));
    }
    ctx.speakerCommand = command;
  },
};
