import { workRule } from "../../modules/world/work.mjs";
import { findItem } from "../../modules/world/supplies.mjs";
import { learningSkills } from "./learn.mjs";
import { repairSkill } from "../avatar/calibrate.mjs";
import { calendarSkill } from "../time/calendar.mjs";
import { memorySkills } from "./memory.mjs";
import { interact } from "./interact.mjs";
import { noteSkill } from "./notebook.mjs";
import { worldSkills } from "./world.mjs";
import { pose } from "./pose.mjs";
import { requestTrack } from "./request-track.mjs";
import { speaker } from "./speaker.mjs";
import { currentTime } from "../time/clock.mjs";
import { creativeSkills } from "./creative.mjs";
export const skills = {
  find_item: {
    description: findItem.description,
    lookup: true,
    run(ctx, call) {
      return ctx.community.findItem(ctx.owner, call, ctx.signal);
    },
  },
  daily_life: {
    description:
      "daily." +
      workRule +
      "优先用 daily.sources 或 find_item 结果里完整的 acquire: 开头的 op，自动先出门或换房，到达后才取物、制作或购买，不必填 target。也可以单独用 travel 去已知地点，再看当地活动决定下一步。daily.activity 是当前进度。可用 intent 和 pace 告知这次活动的做法、分量和节奏，实际耗时由天理裁定。open 活动自己决定何时 finish，可 pause 暂停，回到原地后 resume。give 用 daily.peers 的同场角色 id 为 target，item 填 daily.bag 中的物品名，同名时另填对应的 itemId。自己决定是否接受、恢复、推迟或放弃。op=plan 用 plans 新增或更新自己的打算，更新带 id；collect 用 daily.supplies 的 target 取物，consume 填 daily.edibles 中的 item 吃喝，activity 用 daily.activities 的 target，到达物件后开始，stop 中止。靠近 daily.surfaces 的 target 后，用 place_item 放下或 take_item 拿走一件 item。行动完成前不要声称做完。可用 reconsiderMinutes 约定隔几分钟再考虑。",
    run(ctx, call) {
      ctx.community.personalAction(ctx.owner, call);
      ctx.worldChanged = true;
      ctx.updateWorld?.();
    },
  },
  ...worldSkills,
  ...learningSkills,
  ...memorySkills,
  interact,
  notebook: noteSkill,
  pose,
  speaker,
  request_track: requestTrack,
  calendar: calendarSkill,
  repair_avatar: repairSkill,
  current_time: {
    description: '查询时间用 {"name":"current_time"}。',
    lookup: true,
    run: async (ctx) =>
      currentTime(
        ctx.timeZone,
        new Date(ctx.world?.sharedClock?.(ctx.owner)?.clock.now ?? Date.now()),
      ),
  },
  search_web: {
    description:
      '搜索技能 {"name":"search_web","query":"查询词"}。需要实时资讯或用户希望联网时先检索，query 只写精简的公开搜索词，不包含档案、密钥或私人对话。资料由管理模型检索，收到后用自己的语气回应，来源由系统展示。',
    lookup: true,
    async run(ctx, call) {
      if (
        typeof call.query !== "string" ||
        !call.query.trim() ||
        call.query.length > 200
      )
        throw Error("bad query");
      const query = call.query.trim();
      if (/Bearer\s|sk-[A-Za-z0-9_-]{12,}|[\w.+-]+@[\w.-]+\.\w+/i.test(query))
        throw Error("private query");
      const result = await ctx.search(query, ctx.signal);
      ctx.events.push({
        type: "system",
        content: "已联网检索",
        sources: result.sources,
      });
      return result;
    },
  },
  ...creativeSkills,
  wait: { run() {} },
  still: {
    run(ctx) {
      ctx.action = "idle";
    },
  },
  speak: {
    async run(ctx, call) {
      if (
        typeof call.text !== "string" ||
        !call.text.trim() ||
        call.text.length > 4000
      )
        throw Error("invalid speech");
      ctx.speech = call.text.trim();
      const voice = ctx.voice?.();
      if (voice)
        try {
          ctx.audio = await voice(ctx.speech, ctx.signal);
        } catch (e) {
          ctx.signal.throwIfAborted();
          ctx.events.push({
            type: "system",
            content: "配音暂时不可用，已保留文字。",
          });
        }
    },
  },
};
