export const handPrompt =
  '观察透明素材底行的两个手势（如果只有一行就看这一行），左为握拳 paw，右为竖食指 point。逐个描述原图，不要猜测预期姿势。surface 取 palm（看到掌纹、大鱼际、弯曲指尖指甲）、back（看到掌骨、指根关节、伸直手指的指甲）、unknown。thumb 取画面中拇指根所在一侧 left、right、unknown，参考食指相对小指的位置。竖食指若指腹朝镜头且可见掌纹是 palm。通过工具提交 {"paw":{"surface":"...","thumb":"..."},"point":{"surface":"...","thumb":"..."}}，按实际观察替换省略号。';
export const handRequirement =
  "第三行的两只手必须是角色自己的左手，腕在下方。左格握拳展示掌心，大拇指在画面左边；右格嘘手势展示手背，指腹朝向角色的嘴，食指指甲面向镜头，伸直的食指位于画面右侧，其他三指弯曲露出指背和指根关节，拇指根在画面右边，禁止露出掌纹。";
export function classifyHands(raw, pointStyle) {
  const result = raw;
  const directions = {};
  for (const id of ["paw", "point"]) {
    const { surface, thumb } = result?.[id] ?? {};
    if (
      !["palm", "back"].includes(surface) ||
      !["left", "right"].includes(thumb)
    )
      throw Error("视觉检查无法确认手势的掌背或拇指方向，请重新检查。");
    const palmOut = id === "point" && pointStyle === "mirror-palm";
    const expected = id === "point" && !palmOut ? "back" : "palm";
    if (surface !== expected) {
      if (palmOut)
        throw Error("视觉检查无法确认已选的掌心手势，已保留原模型。");
      const e = Error(
        "部件方向错误：" +
          (id === "point"
            ? "嘘动作的掌心朝外，需改成手背朝外。"
            : "握拳需要掌心朝外。"),
      );
      e.redrawHands = id;
      throw e;
    }
    directions[id] = {
      surface,
      thumb,
      mirror: thumb !== (surface === "palm" ? "left" : "right"),
    };
  }
  return directions;
}
