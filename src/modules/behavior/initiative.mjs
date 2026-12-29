import { heldBack } from "./judgment.mjs";
export function checkInitiative(turn, event, services) {
  const { scene } = event;
  if (!scene) return "";
  const said = [
    turn.skills.find((s) => s.name === "speak")?.text,
    ...turn.followups,
  ]
    .filter(Boolean)
    .join(" ");
  const input = scene.fresh && !scene.viewerMovement ? event.message : "";
  const text = [input, said].join(" ");
  const due = [];
  const changed = scene.done?.some(
    (d) => d.action?.startsWith("dress:") && d.result === "played",
  );
  if (
    services.studio &&
    !changed &&
    /(换好(?:了|啦|咯)|已经换|换完了|穿好了|我换上了|我穿上了)/.test(said)
  ) {
    return "没有本次换装完成回执，不能说已换好。想换就用 change_outfit，衣服准备中就继续聊天或等待，也可以如实拒绝。";
  }
  const has = (name) => turn.skills.some((s) => s.name === name);
  const done = (name) => event.projects?.has(name);
  if (heldBack(turn) || has("rejoin")) return "";
  if (
    turn.choice === "accept" &&
    services.world &&
    !has("arrange") &&
    !done("arrange") &&
    /拿走|移走|撤走|挪走|搬走|撤掉/.test(input) &&
    !/(?:别|不要|不用)(?:拿|搬|挪|移|撤)/.test(input) &&
    !scene.done?.some((d) => d.skills?.includes("arrange"))
  )
    due.push(
      "场景内的物件用 arrange，拿走填 op=remove 和准确的 uid，不能用家具购买或手持物品工具；目标不清先询问",
    );
  if (
    turn.choice === "accept" &&
    event.mediaSet?.sight &&
    /这个表情|这张图|这套|照着|模仿/.test(input) &&
    !event.observations?.some(
      (o) => o.skill === "look" && o.target === "attachment",
    ) &&
    !scene.done?.some((d) => d.skills?.includes("look")) &&
    !event.used?.has("look:attachment") &&
    !event.used?.has("look:default") &&
    services.models?.().sight?.available
  )
    return "先用 look，target=attachment 核对参考图，再决定要用的表情或衣物。";

  if (
    services.world &&
    !scene.viewerMovement &&
    !has("interact") &&
    !done("travel") &&
    !has("travel") &&
    /(?:去|回|进|带我|逛逛|换个|画个|布置|到了|抵达).{0,16}(?:房|室|厅|店|馆|园|场|海边|山顶|学校|街|楼|家|景|门口|阳台|厨房|图书馆)|(?:带我|一起|跟我|陪我|咱们)去|去洗澡|去洗个澡|我进去了|门关上了/.test(
      text,
    )
  )
    due.push("跨地点包括家中不同房间要用 travel，walk_to 只能在原地走动");
  if (
    services.studio &&
    !has("interact") &&
    !changed &&
    !scene.wardrobe?.length &&
    !done("change_outfit") &&
    !has("change_outfit") &&
    /(?:我|那|就|可以|这就|好吧).{0,9}换(?:成|上|套|件|身)|换(?:身|套|双|件|衣|鞋)|换(?:上|成|下|一|个|掉|好|回).{0,10}(?:鞋|裙|装|衫|服|裤|帽|衣|袜|外套|围巾|泳装|配饰|干的)|(?:穿|戴|脱|做|设计|画).{0,12}(?:鞋|裙|装|衫|服|裤|帽|衣|袜|外套|围巾|泳装|配饰)/.test(
      text,
    )
  )
    due.push(
      "换装用 change_outfit，已有搭配用原名，临时换单品只用 pieces。只有设计全新套装才填 createSet:true",
    );
  if (
    services.interaction &&
    !has("change_outfit") &&
    !has("travel") &&
    !has("interact") &&
    ![...(event.projects ?? [])].some((k) => k.startsWith("interact:")) &&
    /(?:做|煮|烤|泡|倒|拿|端|捧|递)(?:[一两]?餐|[一两]?[盘碗杯份壶束块支本瓶]|给|来|出|起|过)|喂我|送到.*嘴边|递到.*面前|我去忙/.test(
      text,
    )
  )
    due.push(
      "真实制作、拿取、递送与离镜请提交 interact；拿好后先回应；递整件用 offer 的 whole，只有取一部分才用 portion",
    );
  const commitment =
    /(那换成|这就换|我就换|我去换|这就去|那走吧|这就做|我来做|我给你|我去拿|我去做|已经到|我进去了|门关上了|这就来|换好了|穿上了)/.test(
      said,
    );
  if (!due.length || (!commitment && turn.choice !== "accept") || turn.support)
    return "";
  return (
    due.join("。") +
    "。请按性格重新决定，若愿意现在做就单独提交相应技能，已有的直接使用，缺少的填写新名称与描述。若只是讨论、拒绝或想稍后再做，顶层 choice 填 discuss、decline 或 later，不能虚构已行动。"
  );
}
