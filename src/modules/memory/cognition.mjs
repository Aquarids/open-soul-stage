import { localDay } from "../behavior/life.mjs";
import { tool, int, str, bool } from "../../adapters/models/tools.mjs";

function defaultFatigue(input) {
  const { awakeMinutes, events, characters, recentSpeech, actions, stress } =
    input;
  const percent = Math.min(
    100,
    Math.floor(
      awakeMinutes * 0.075 +
        events * 0.14 +
        characters / 600 +
        Math.min(10, Math.max(0, recentSpeech - 4) * 0.5) +
        actions * 0.12 +
        stress * 6,
    ),
  );
  return { percent };
}

function defaultSchedule(input) {
  if (input.phase === "organize")
    return {
      batch: Math.max(8, Math.min(24, input.batch ?? 24)),
      retrySeconds: Math.min(3600, 60 * 2 ** input.attempts),
    };
  const nap = input.hour >= 6 && input.hour < 20 && input.awakeMinutes < 1080;
  return {
    minutes: Math.max(
      15,
      nap ? Math.min(45, input.sleepMinutes) : input.sleepMinutes,
    ),
  };
}

export const memorySources = {
  cognition: "return (" + defaultFatigue.toString() + ")(input);",
  rest: "return (" + defaultSchedule.toString() + ")(input);",
};

export function cognitiveLoad(id, input, policy) {
  const { awakeMinutes } = input;
  const baseline = defaultFatigue(input).percent;
  const percent = Math.floor(
    policy?.(id, "cognition", { ...input, baseline })?.percent ?? baseline,
  );
  const feeling =
    percent >= 90
      ? "需要立刻休息"
      : percent >= 85
        ? "想收尾休息"
        : percent >= 70
          ? "想歇一会儿"
          : percent >= 50
            ? "注意力有些分散"
            : "精力尚可";
  return { percent, feeling, required: percent >= 90, awakeMinutes };
}

export function scheduleRest(
  id,
  at,
  zone,
  sleepMinutes,
  load,
  policy,
  options = {},
) {
  const hour = Math.floor(localDay(at, zone).minute / 60);
  const input = {
    phase: "rest",
    hour,
    percent: load.percent ?? 0,
    awakeMinutes: load.awakeMinutes ?? 0,
    pending: 0,
    attempts: 0,
    offline: false,
    sleepMinutes,
    ...options,
  };
  const plan = { ...defaultSchedule(input), ...policy?.(id, "rest", input) };
  return {
    ...plan,
    hour,
    ...(plan.minutes == null ? {} : { minutes: Math.round(plan.minutes) }),
  };
}

const restTool = (spot) =>
  tool(
    "take_rest",
    "选择现在入睡的时长。可简短告别，也可安静休息。",
    {
      minutes: { ...int, minimum: 15, maximum: 1440 },
      farewell: str,
      ...(spot ? { restHere: bool } : {}),
    },
    ["minutes"],
  );

export async function chooseRest(
  client,
  profile,
  load,
  plan,
  signal,
  message,
  spot,
) {
  let minutes = plan.minutes,
    speech,
    restSpot;
  if (client) {
    try {
      const [call] = await client.tools(
        [
          {
            role: "system",
            content:
              "你已很疲倦，现在要休息。按性格和当地时间决定小睡或长睡，只调用 take_rest。默认回家就寝。若有人正和你说话，可简短自然地收尾。独处可不说话。不要提及系统、数值或工具。" +
              (spot
                ? "你当前的座位可供短休。可选 restHere=true 在此小睡 15 到 60 分钟，或回家就寝。告别应与自己的决定一致。"
                : ""),
          },
          {
            role: "user",
            content: JSON.stringify({
              name: profile.identity?.name,
              personality: profile.personality,
              hour: plan.hour,
              awakeMinutes: load.awakeMinutes,
              suggestedMinutes: plan.minutes,
              seat: spot?.name,
              heard: message?.slice(-240),
            }),
          },
        ],
        [restTool(spot)],
        AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      );
      if (
        call?.name === "take_rest" &&
        Number.isInteger(call.args?.minutes) &&
        call.args.minutes >= 15 &&
        call.args.minutes <= 1440
      ) {
        minutes = call.args.minutes;
        if (call.args.restHere === true && minutes <= 60) restSpot = spot;
        if (typeof call.args.farewell === "string")
          speech = call.args.farewell.trim().slice(0, 100);
      }
    } catch (error) {
      signal.throwIfAborted();
      console.warn("[rest-decision]", profile.id, error.name);
    }
  }
  signal.throwIfAborted();
  return {
    forcedRest: true,
    restSpot,
    sleepFor: minutes,
    speech,
    action: "idle",
    events: [],
    followups: [],
    performed: ["sleep"],
    wait: true,
  };
}
