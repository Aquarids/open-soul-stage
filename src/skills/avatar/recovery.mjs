import { setTimeout as pause } from "node:timers/promises";
export function failureReason(e) {
  if (e.status) return "HTTP " + e.status;
  if (e.name === "TimeoutError" || e.name === "AbortError") return "服务超时";
  if (e instanceof SyntaxError || e.format) return "模型返回格式不正确";
  if (e.code?.startsWith("SQLITE")) return "数据库写入失败 " + e.code;
  if (e.message === "fetch failed") return "服务连接失败";
  if (e.message === "empty response") return "服务返回空结果";
  if (
    e.review ||
    e.garmentFault ||
    /^(需要|请|缺少|没有|动作|试演|服装|原画|部件|模型|视觉|角色|图像|阶段|检视|关键帧|渲染)/.test(
      e.message,
    )
  )
    return String(e.message).slice(0, 220);
  return e.name + " " + (e.code ?? "内部异常");
}
export function temporary(e) {
  return (
    [408, 409, 425, 429, 500, 502, 503, 504].includes(e.status) ||
    ["TimeoutError", "AbortError"].includes(e.name) ||
    e instanceof SyntaxError ||
    e.format ||
    ["fetch failed", "empty response"].includes(e.message)
  );
}
export async function recoverStep(fn, report, limit = 2) {
  for (let n = 0; ; n++) {
    try {
      return await fn(n);
    } catch (e) {
      if (!temporary(e) || n >= limit) throw e;
      report(
        "重试当前步骤 " + (n + 1) + "/" + limit + " · " + failureReason(e),
      );
      if (!(e instanceof SyntaxError))
        await pause(Math.min(15000, Math.max(e.retryAfter || 0, 600 * 2 ** n)));
    }
  }
}

export function repairEvidence(rows) {
  const history = [];
  let draws = 0,
    layout;
  for (const { phase, detail } of rows.slice().reverse()) {
    if (phase === "准备制作") layout = undefined;
    if (phase === "请求服务" && detail === "image") {
      draws++;
      layout = undefined;
      for (const entry of history) delete entry.layout;
    }
    if (phase === "分层代码回放通过") layout = JSON.parse(detail);
    if (phase === "检视退回") {
      const item = JSON.parse(detail);
      history.push({
        step: "visual",
        area: item.slot,
        layout,
        reason: item.reason,
        repair: item.repair,
      });
    } else if (/^修正衣物 /.test(phase)) {
      const reason = phase.split(" · ").slice(1).join(" · ");
      const areas = [];
      if (/下巴|颈部|领口|项圈/.test(reason)) areas.push("neckline");
      if (/shoulder|肩部断|肩部错/.test(reason)) areas.push("shoulder");
      history.push({
        step: /接合不足/.test(reason) ? "joint" : "visual",
        areas,
        incomplete: !/[。！]$/.test(reason),
        exposure: /露出|露底|露边/.test(reason),
      });
    }
  }
  return { draws, history: history.slice(-8) };
}
export function collarEvidence(probe, previous) {
  const { topY, offset, innerY, overlap } = probe;
  const history = previous.history.map(
    ({ step, areas, area, exposure, incomplete, reason, repair }) => ({
      step,
      areas: areas ?? [
        ...new Set(
          [
            /领口|项圈|脖|下巴|颈部/.test(reason + repair) ? "neckline" : null,
            /肩/.test(reason + repair) ? "shoulder" : null,
            ["top", "sleeves", "body", "arms"].includes(area) ? area : null,
          ].filter(Boolean),
        ),
      ],
      exposure: exposure ?? /露出|露底|露边|打底/.test(reason + repair),
      incomplete: !!incomplete,
    }),
  );
  return {
    history,
    priorDraws: previous.draws,
    observed: {
      visibleStart: topY + offset,
      exposedHeight: Math.max(0, topY + offset - innerY),
      requiredOverlap: overlap,
    },
    cause:
      "合成时打底躯干从内层边界开始可见，外衣固定偏下且素材上缘存在透明留白，导致两者之间露出打底层。单独重画外衣不会改变固定对齐逻辑。",
    constraints:
      "只修正外衣与内层的通用对齐，保持衣摆、关节和构图。历史中的肩部接合属于另一轮，不是本次领口偏差。incomplete 表示记录被截断，不能推断缺失内容。",
  };
}
export function layerFeedback(history, binding) {
  const latest = history.findLast((row) => row.reason);
  const relevant = (text) =>
    (typeof text === "string" ? text : JSON.stringify(text ?? ""))
      .split(/[。；\n]/)
      .filter((line) => /颈|脖|领|下巴|下颌|打底|内衬/.test(line))
      .join("。")
      .slice(0, 500);
  return {
    findings: relevant(latest?.reason),
    suggestion: relevant(latest?.repair),
    rejected: history
      .filter(
        (row) =>
          row.layout &&
          (!binding || (row.layout.binding ?? "sprite") === binding),
      )
      .map((row) => row.layout),
  };
}
export function needsLayerReplay(evidence) {
  const latest = evidence?.history?.findLast((h) => h.reason);
  return (
    !!latest &&
    /颈|脖|领|下巴|下颌/.test(latest.reason) &&
    (!!latest.layout || /高领|内领|打底|内层|封闭领面/.test(latest.reason))
  );
}
export function layerProbe(rig, probe, topY) {
  const neck = rig.sprite.neck,
    torso = rig.sprite.torso,
    skirt = rig.sprite.skirt;
  if (!neck || !torso || !skirt) throw Error("服装缺少原始颈部锚点");
  const yScale = 474 / (skirt[5] + skirt[3] - torso[5]);
  return {
    sourceNeckHeight: neck[3] * yScale,
    sourceNeckWidth: (neck[2] * 344) / torso[2],
    shoulderY: (rig.a.shoulderL[1] - torso[5]) * yScale,
    topY,
    offset: probe.offset,
    overlap: probe.overlap,
    innerY: probe.innerY,
    hemY: skirt[5] + skirt[3] - torso[5],
  };
}
export function checkLayers(out, v, rejected = []) {
  if (
    rejected.some((old) =>
      ["outerY", "underY", "neckEnd", "neckWidth"].every(
        (key) => Math.round(old[key]) === Math.round(out[key]),
      ),
    )
  )
    throw Error("分层方案与此前视觉退回结果相同");
  const { outerY, underY, neckEnd, neckWidth } = out;
  const exposed = outerY + v.offset;
  if (![outerY, underY, neckEnd, neckWidth].every(Number.isFinite))
    throw Error("服装图层排布不完整");
  if (
    exposed < v.sourceNeckHeight * 0.5 ||
    exposed > Math.min(v.shoulderY * 0.6, v.sourceNeckHeight * 2)
  )
    throw Error("外领与下巴之间的颈部空间不足或过长");
  if (
    underY < exposed ||
    neckEnd < underY + v.overlap ||
    neckEnd > v.shoulderY ||
    underY > v.shoulderY * 0.7
  )
    throw Error("打底层仍然露出或颈部连接不足");
  if (
    neckWidth < v.sourceNeckWidth * 0.75 ||
    neckWidth > v.sourceNeckWidth * 1.25
  )
    throw Error("颈部宽度偏离角色原始锚点");
  return { outerY, underY, neckEnd, neckWidth };
}
