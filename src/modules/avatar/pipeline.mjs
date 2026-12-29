import { checkWidths } from "./inspection.mjs";
export function avatarPipeline(skills) {
  async function reference(
    profile,
    brief,
    input,
    previous,
    change,
    report = () => {},
  ) {
    report("design");
    const design = await skills.design(
      profile,
      brief,
      previous?.design || "",
      change,
    );
    const prompt = [
      "为全身骨骼绑定绘制一张高精度原创日系二次元全身立绘。精细线稿、多层赛璐璐阴影、通透眼睛、精美发饰、层次清晰的衣褶、袖口、手指和有设计感的鞋靴。正面平视单人站姿，头顶发梢到双脚鞋底完整入镜，身体居中，占画布高度约94%，画幅2:3。标准 A 字站姿，双臂伸直向左右斜下展开约38度，手掌和手指清晰，双手、手臂与衣服间明显留白；双腿分开直立，膝盖、脚踝、鞋底分明。双眼睁开，五官无遮挡。只输出有真实 Alpha 通道的透明背景 PNG，发丝和衣缘半透明抗锯齿，无白边、无描白、无白底、无棋盘格，无地面阴影、道具、裁切、字、边框。",
      design,
      brief,
      change
        ? "以当前图为基础，只修改以下内容，保留其他细节：" + change
        : input
          ? "以参考图为人物外观的首要依据，保留脸型、五官、发型、发色、服装配色、纹样与标志性配饰。重新绘制全身，不沿用原姿势、构图、遮挡或背景。"
          : "",
      "绑定要求优先于原图姿势和文字描述：正面大字站姿，双臂对称向侧下方伸直，手腕低于肘、肘低于肩，双手空着，不提裙。双腿自然分开站稳，双膝和鞋面清晰可见。长裙、围裙、长外套改为同款膝上长度，保留花边和纹样。长发、尾巴与飘带避开四肢，四肢与躯干之间留出完全透明的间隙。",
    ].join("\n");
    report("drawing");
    const image = await skills.draw(prompt, previous?.image || input);
    return { design, image };
  }
  async function build(image, report = () => {}, feedback, onMaterials) {
    report("body");
    const spec = await skills.analyze(image, report, feedback);
    report("layers");
    const sheet = await skills.completeLayers?.(image);
    if (sheet) onMaterials?.(spec, sheet);
    return assemble(image, spec, sheet, report);
  }
  async function assemble(image, spec, sheet, report = () => {}, onCandidate) {
    if (sheet && skills.inspectHands && !spec.handDirections) {
      report("handDirection");
      spec.handDirections = await skills.inspectHands(sheet, spec.pointStyle);
    }
    if (!spec.identity && sheet && skills.generateMouth && !spec.mouthSheet) {
      report("mouth");
      spec.mouthSheet = await skills.generateMouth(image, spec.mouthNote);
    }
    if (spec.identity) {
      spec.features ??= await skills.locateFeatures(image, spec, report);
    } else if (skills.generateFace) {
      if (!sheet) throw Error("请配置图像生成模型以制作独立底脸和五官。");
      if (!spec.features)
        spec.features = await skills.locateFeatures(image, spec, report);
      if (!spec.rearSheet && skills.generateRear) {
        report("rearHair");
        spec.rearSheet = await skills.generateRear(image);
      }
      if (spec.fixEye && spec.faceSheet) {
        report("faceParts");
        spec.faceSheet = await skills.repairEye(
          spec.faceSheet,
          image,
          spec.boxes?.head,
        );
        delete spec.fixEye;
      }
      if (!spec.faceSheet) {
        report("faceParts");
        spec.faceSheet = await skills.generateFace(
          image,
          spec.faceNote,
          spec.boxes?.head,
        );
      }
    }
    report("rigging");
    const zip = await skills.rig(image, spec, sheet);
    report("validating");
    const model = await skills.unpack(zip);
    if (model.files["poses.png"])
      onCandidate?.(Buffer.from(model.files["poses.png"], "base64"));
    if (skills.inspectPoses) {
      const poses = model.files["poses.png"];
      if (!poses) throw Error("建模服务没有返回动作预览，请更新建模服务。");
      report("poses");
      const rig = model.files["dance.json"];
      if (rig) checkWidths(JSON.parse(Buffer.from(rig, "base64")).handCheck);
      if (skills.inspectFace && spec.faceSheet)
        await skills.inspectFace(model.files["face.png"]);
      const attire = await skills.inspectPoses(poses, spec.pointStyle);
      if (typeof attire === "string" && attire.trim()) model.attire = attire;
    }
    return { zip, model };
  }
  return {
    reference,
    build,
    assemble,
    replaceHand: skills.replaceHand,
    review: skills.review,
    importPackage: skills.unpack,
  };
}
