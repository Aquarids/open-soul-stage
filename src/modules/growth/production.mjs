export const productionSource = "return {value:input.value};";
export const productionSpec = [
  "制作与恢复",
  "制作流程纠错",
  "复现动作数据、场景坐标或服装分格与领口错误，检验修复代码后继续原任务。",
  {},
  { stage: "scene", value: { floor: 0.85 } },
];
export const productionContract =
  "这是纯数据转换器。输入 input.stage 与 input.value，返回 {value:修复后的对象}。只对指定 stage 和错误结构进行通用修复；其他输入原样返回。不能改检视结论、伪造缺失内容、写死样例或返回固定动作。动作 clip 需 duration 1至8 秒、frames 至少2个有效中间帧，t严格递增且在0到1间。scene 的 floor 是相对地板落点，范围0.62到1，只可修复单位及格式。grid 的投影是各行和列的前景像素数量，根据低谷找等分附近真实透明缝，返回 {value:{x:[内部列分割点],y:[内部行分割点]}}，不得修改原图。collar 是高领外衣被固定定位在打底层下方的问题，需按 alpha 测量的外衣首个可见行 offset 及内层边界 innerY 和重叠余量 overlap，结合 info.diagnosis 里的实测暴露高度和退回原因，推导并返回新的外衣起点 topY。外衣首个可见行必须比内层上边界高出恰好 overlap 像素，坐标向下为正。保持下摆不变，不能写死坐标。layering 是首轮 collar 已完成但视觉仍发现叠领时的图层重排。保留 collar 分支和其他正常输入。返回 {value:{outerY,underY,neckEnd,neckWidth}}。画布 Y 从上向下，0 对应下巴连接区。outerY 是外衣起点，外衣的可见边缘为 outerY+offset；underY 是打底躯干开始显示的位置，不能高于外衣可见边缘。neckEnd 是原始颈部贴图从0延伸到的底端，必须比 underY 更低且保留至少 overlap 的连接余量，不能越过 shoulderY。neckWidth 是使用角色自身颈部的宽度。sourceNeckHeight、sourceNeckWidth 是已换算到同一坐标系的真实颈部尺寸，按其自然尺度为颈部留空。依据样例归因与锚点动态计算，不要写死具体坐标。无法合理修复则返回 unsupported。";
export function productionValue(result) {
  if (
    Object.keys(result).length !== 1 ||
    !result.value ||
    typeof result.value !== "object" ||
    Array.isArray(result.value)
  )
    throw Error("invalid_production_result");
  return result;
}
export const controls = [
  { stage: "scene", value: { floor: 0.86 } },
  {
    stage: "clip",
    value: {
      duration: 2,
      frames: [
        { t: 0.2, smile: 0.45 },
        { t: 0.8, smile: 0.1 },
      ],
    },
  },
  { stage: "unrelated", value: { keep: 1 } },
];
