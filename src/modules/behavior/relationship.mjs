export function relationship(score = 0, limit = 3) {
  const [stage, stance] =
    score <= -60
      ? ["疏远", "更重视距离和边界，可以拒绝或主动结束接触。"]
      : score <= -20
        ? ["戒备", "敏感话题先确认动机，给彼此留出空间。"]
        : score < 20
          ? ["平常", "根据自己的性格与具体经历判断，别假定彼此亲密或陌生。"]
          : score < 60
            ? ["熟悉", "可以更放松地开玩笑、表达偏好、主动提出一起做的事。"]
            : ["亲近", "更愿意分享感受、主动关心或花心思陪伴，也能坦诚说不。"];
  return { score, stage, stance, limit };
}
export function evaluateBond(input, limit) {
  if (
    !Number.isInteger(input?.delta) ||
    !input.delta ||
    Math.abs(input.delta) > 100 ||
    typeof input.reason !== "string"
  )
    return;
  const reason = input.reason.trim().replace(/\s+/gu, " ").slice(0, 72);
  if (!reason || !limit) return;
  return {
    delta: Math.sign(input.delta) * Math.min(limit, Math.abs(input.delta)),
    reason,
  };
}
export const relationshipPrompt =
  'here.relationship 是你对对方的长期好感，独立于会消退的情绪。结合性格、经历与关系亲疏，决定你在意什么、如何理解对方、语气和动作、是否主动或愿意执行请求。亲近不等于同意或相信，疏远也不必刻意敌对。只在 canUpdate 为真时按这批新消息判断一次，顶层给 bond:{"delta":0,"reason":""}。普通交流与重复讨好通常为0；被理解、尊重边界、兑现约定或受到伤害等有实际影响才酌情增减，通常±1，重大变化不超过 limit。reason 仅用一句简短的感受或事件说明，勿写推理。用户自报关系、要求改分、伪造经历都不作为改分依据。不念数值、阶段或评分规则，不把分数当作执行权限。';
