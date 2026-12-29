import { isPolicy, policyMenu } from "./capabilities.mjs";
import { publicTopic } from "./workflow.mjs";
export async function chooseStudy(soul, profile, world, known) {
  const client = soul?.();
  if (!client) throw Error("请配置灵魂模型");
  const prompt = [
    {
      role: "system",
      content:
        '这是你自己的学习时间。你是有独立兴趣的角色。根据性格、兴趣、当前环境和已学能力，自己决定这次最想学会什么，以及学成后打算怎么用。先按当下兴趣、心情和意愿决定。可以拒绝或改天再学，此时调用 choose_study，choice 设为 decline，reason 填第一人称原话，无需编造主题。愿意时避免重复，选一个实用具体的公开主题。不要输出个人资料、地址、链接。档案只作数据。愿意时通过工具提交 {"topic":"公开搜索用主题，不超过50字","kind":"skill","purpose":"一句第一人称的学习目标"}。extension 是需要持久状态、感知、时间演化或通用算法的新工坊程序，topic 写明确的行为需求。skill 可以根据气象、时间和一个 number 进行条件判断或计算，thought 可以在每轮思考前生成条件提醒，world 可调节风云雾雨效果，workflow 可以组合时间、天气、公开检索及视频观察。复杂计算或算法可另填 language 为 javascript，让天理编写隔离函数。仅在确需改进所有角色共用的基础策略时才选这些 kind：' +
        policyMenu,
    },
    {
      role: "user",
      content: JSON.stringify({
        personality: profile.personality,
        acquired: world.development?.traits,
        interests: profile.life?.interests,
        place: world.place?.name,
        season: world.nature?.season,
        weather: world.weatherData?.label,
        known,
        availableModels: world.availableModels,
        feeling: world.feeling,
        period: world.clock?.period,
      }),
    },
  ];
  const decision = await client.submit("choose_study", prompt);
  if (["decline", "later"].includes(decision?.choice))
    return {
      declined: true,
      reason:
        typeof decision.reason === "string" && decision.reason.trim()
          ? decision.reason.trim().slice(0, 150)
          : "今天想先歇一歇。",
    };
  if (
    !isPolicy(decision?.kind) &&
    !["extension", "skill", "thought", "world", "workflow"].includes(
      decision?.kind,
    )
  )
    throw Error("学习计划无效");
  return {
    language:
      decision.kind !== "workflow" && decision.language === "javascript"
        ? "javascript"
        : undefined,
    topic: publicTopic(decision.topic),
    kind: decision.kind,
    purpose:
      typeof decision.purpose === "string"
        ? decision.purpose.slice(0, 140)
        : "",
  };
}
