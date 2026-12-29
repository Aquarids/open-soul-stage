export const memorySkills = {
  recall: {
    lookup: true,
    description:
      '想回忆人物、地点、经历或约定，可单独用 {"name":"recall","query":"想到的名字、地点或关键词"} 沿自己的记忆关系查找。结果里 when 是记录时间，不一定是事件发生时间。没有依据就坦白不记得。',
    run(ctx, call) {
      if (!ctx.memory || typeof call.query !== "string" || !call.query.trim())
        return [];
      return ctx.memory.recall(ctx.owner, call.query.trim().slice(0, 160));
    },
  },
  sleep: {
    description:
      '决定现在睡觉时用 {"name":"sleep"}，可选 minutes 指定时长。可以与 speak 同一步，系统会在告别播放完后入睡。答应现在去睡时不要只说晚安就 wait。对方自己睡、普通告别或只是讨论睡眠时不触发。睡眠会暂停主动思考并整理记忆，期间不收消息，直到用户点唤醒或睡眠时间结束。',
    run(ctx, call) {
      if (!ctx.memory?.sleep || !ctx.memory?.sleeping)
        throw Error("sleep unavailable");
      ctx.sleepFor =
        Number.isInteger(call.minutes) && call.minutes > 0
          ? Math.min(call.minutes, 1440)
          : null;
    },
  },
};
