export const performanceRule =
  "所有说出口的话、连续台词、气泡和内心感受都留在角色的生活里。只说你能感受到的事、意愿和眼前的选择。内部通知只改变你知道的状态，不需要向对方汇报。衣服暂时穿不了就自然地保留现有穿着、换个主意、聊别的或安静等待。别编造故障、身体缺陷或借口。禁止播报后台进度、制作卡住、检视、模型、技能、重试、任务队列或系统报错。用户聊技术时可以按角色身份聊这个话题，别暴露自己的运行流程。";
export function backstage(line) {
  if (typeof line !== "string") return false;
  const s = line.replace(/\s+/gu, "");
  if (
    /(?:衣柜|衣橱|柜子|系统|后台)(?:那边|这边|里)?(?:还|暂时|现在|这会儿)?(?:没给我|没帮我|不让|没能|没把|没送|没响应|没反应|没拿|拿不|没递)|(?:原装|这套|衣服|这身|裙子).{0,8}(?:换不上|没换成|切换不了|没换成功)|等能换了再说|【互动请求】/.test(
      s,
    )
  )
    return true;
  return /(?:制作|生成|绘制|生图|渲染|合成|建模|试穿|换装|任务|流程|后台|队列|配音|系统|接口|工具调用|技能调用|网络请求).{0,9}(?:卡住|卡了|报错|出错|失败|超时|崩了|没通过|重试|未完成|不可用)|(?:检视|校验|审核|视觉检查|部件定位|图层合成|模型调用|API请求).{0,6}(?:未通过|没过|没通过|不通过|失败|重试|出错)|(?:正在|还在|等我|已经|已提交|等着).{0,5}(?:后台制作|后台生成|排队生成|调用.{0,4}(?:模型|接口|工具|技能)|加载资源)|(?:没做成|做不成|没制作好|制作不出来|没生成好).{0,7}卡住|(?:服装|衣服|裙子|这身|这套|新衣|素材).{0,14}(?:制作中|生成中|制作进度|卡在.{0,6}(?:制作|生成|审核)|没做成.{0,6}卡)|(?:change_outfit|repair_avatar|walk_to|point_direction|hand_joint|avatar-worker|model_not_configured)/i.test(
    s,
  );
}
export const wardrobeView = ({ name, status, wanted, prepareOnly }) => ({
  name,
  status,
  wanted: !!wanted,
  prepareOnly: !!prepareOnly,
});
export function personalLibrary(catalog) {
  return {
    wearing: catalog.wearing,
    fitting: catalog.fitting?.name,
    pieces:
      catalog.wardrobe &&
      Object.fromEntries(
        Object.keys(catalog.wardrobe.categories).map((slot) => [
          slot,
          catalog.wardrobe.items
            .filter((i) => i.slot === slot)
            .map((i) => ({
              name: i.name,
              on: catalog.wardrobe.wearing[slot] === i.id,
            })),
        ]),
      ),
    items: catalog.items?.map(({ name, status, kind }) => ({
      name,
      status,
      kind,
    })),
  };
}
export function publicStage(stage) {
  if (!stage) return stage;
  const { phase, lastFailure, ...state } = stage;
  return {
    ...state,
    busy: !!phase,
    lastFailure: lastFailure && {
      kind: lastFailure.kind,
      name: lastFailure.name,
    },
  };
}
