import { runCode } from "../growth/javascript.mjs";
const ensure = (condition, reason) => {
  if (!condition) throw Error(reason);
};
const color = (s) => typeof s === "string" && /^#[a-f\d]{6}$/i.test(s);
export function assetSpec(input) {
  const { theme } = input;
  ensure(
    theme &&
      [
        "wood",
        "edge",
        "grid",
        "accent",
        "first",
        "second",
        "firstLight",
        "secondLight",
      ].every((k) => color(theme[k])),
    "素材需要完整的六位十六进制色板",
  );
  ensure(
    Array.isArray(theme.marks) &&
      theme.marks.length <= 32 &&
      theme.marks.every((n) => Number.isInteger(n) && n >= 0 && n < 625),
    "标记点无效",
  );
  ensure(
    Number.isFinite(theme.pitch) && theme.pitch >= 80 && theme.pitch <= 1800,
    "音效频率无效",
  );
  return {
    theme: Object.fromEntries(
      [
        "wood",
        "edge",
        "grid",
        "accent",
        "first",
        "second",
        "firstLight",
        "secondLight",
        "marks",
        "pitch",
      ].map((k) => [k, theme[k]]),
    ),
  };
}
export function activitySpec(input) {
  const { size, asset, rules, analyze, keywords, usage } = input;
  ensure(
    Number.isInteger(size) && size >= 3 && size <= 25,
    "棋盘尺寸应在3到25之间",
  );
  ensure(
    typeof asset === "string" && Object.hasOwn(input.requires ?? {}, asset),
    "缺少素材依赖",
  );
  ensure(
    [rules, analyze].every(
      (s) => typeof s === "string" && s.trim() && s.length <= 6000,
    ),
    "rules 和 analyze 各限6000字符",
  );
  ensure(
    Array.isArray(keywords) &&
      keywords.length > 0 &&
      keywords.length <= 16 &&
      keywords.every((k) => typeof k === "string" && k.length <= 40) &&
      typeof usage === "string" &&
      usage.length <= 200,
    "请填写触发词和用法",
  );
  const spec = { size, asset, rules, analyze, keywords, usage };
  if (input.layout != null) {
    ensure(
      ["territory", "river"].includes(input.layout) && size === 9,
      "棋局布局不支持",
    );
    spec.layout = input.layout;
    const start = startBoard(spec);
    suggestions(spec, advance(spec, start, start.legal[0]));
    return spec;
  }
  const board = advance(spec, emptyBoard(size), Math.floor((size * size) / 2));
  suggestions(spec, board);
  return spec;
}
export function emptyBoard(size) {
  return {
    cells: Array(size * size).fill(0),
    turn: 1,
    winner: 0,
    line: [],
    moves: [],
  };
}
export function startBoard(spec) {
  return spec.layout ? transition(spec) : emptyBoard(spec.size);
}
function transition(spec, state, index) {
  const river = spec.layout === "river",
    n = river ? 90 : 81;
  const history = state?.history ?? [];
  const { cells, turn, winner, options, detail } = runCode(
    "extension",
    spec.rules,
    {
      cells: state?.cells,
      turn: state?.turn,
      index,
      last: state?.moves.at(-1),
      history,
    },
  );
  ensure(
    Array.isArray(cells) &&
      cells.length === n &&
      cells.every(
        (p) => Number.isInteger(p) && p >= 0 && p <= (river ? 14 : 2),
      ) &&
      turn === (state ? 3 - state.turn : 1) &&
      [0, 1, 2, 3].includes(winner),
    "棋局结果无效",
  );
  ensure(
    Array.isArray(options) &&
      options.length <= 512 &&
      (winner || options.length) &&
      options.every(
        (o) =>
          Number.isInteger(o.index) &&
          o.index >= 0 &&
          o.index < (river ? n * n : n + 1) &&
          Number.isFinite(o.score) &&
          typeof o.reason === "string" &&
          o.reason.length <= 60,
      ),
    "合法走法无效",
  );
  return {
    layout: spec.layout,
    cells,
    turn,
    winner,
    line: [],
    detail: typeof detail === "string" ? detail.slice(0, 80) : "",
    moves: state ? [...state.moves, index] : [],
    history: [...history, cells.join(",")],
    legal: winner ? [] : options.map((o) => o.index),
    options: winner ? [] : options,
  };
}
export function advance(spec, state, index) {
  if (spec.layout) {
    ensure(!state.winner && state.legal.includes(index), "当前局面不能这样走");
    return transition(spec, state, index);
  }
  ensure(
    !state.winner && Number.isInteger(index) && state.cells[index] === 0,
    "落点无效或已占用",
  );
  const { cells, turn, winner, line } = runCode("extension", spec.rules, {
    size: spec.size,
    cells: state.cells,
    turn: state.turn,
    index,
  });
  ensure(
    Array.isArray(cells) &&
      cells.length === state.cells.length &&
      cells.every((n, i) => n === (i === index ? state.turn : state.cells[i])),
    "落子结果不符合单步规则",
  );
  ensure(
    turn === 3 - state.turn &&
      [0, 1, 2, 3].includes(winner) &&
      Array.isArray(line) &&
      line.length <= cells.length &&
      line.every((i) => Number.isInteger(i) && cells[i] === winner),
    "回合或胜负格式错误",
  );
  return { cells, turn, winner, line, moves: [...state.moves, index] };
}
export function suggestions(spec, state) {
  if (state.winner) return [];
  const { candidates } = runCode("extension", spec.analyze, {
    ...(spec.layout
      ? { options: state.options, pass: spec.layout === "territory" ? 81 : -1 }
      : {}),
    size: spec.size,
    cells: state.cells,
    turn: state.turn,
  });
  ensure(
    Array.isArray(candidates) &&
      candidates.length > 0 &&
      candidates.length <= 8,
    "需要返回1到8个候选",
  );
  const seen = new Set();
  return candidates.map(({ index, reason, score }) => {
    ensure(
      Number.isInteger(index) &&
        (spec.layout
          ? state.legal.includes(index)
          : state.cells[index] === 0) &&
        !seen.has(index) &&
        typeof reason === "string" &&
        reason.length <= 60 &&
        Number.isFinite(score),
      "候选落点重复、无效或缺少评分理由",
    );
    seen.add(index);
    return { index, reason, score };
  });
}
export function checkActivity(spec, tests) {
  return tests.map(({ moves, winner, first }, i) => {
    const board = moves.reduce((s, n) => advance(spec, s, n), startBoard(spec));
    if (winner !== undefined)
      ensure(
        board.winner === winner,
        "样例" + i + " 胜负应为" + winner + " 实际" + board.winner,
      );
    const offered = suggestions(spec, board);
    if (first)
      ensure(
        first.includes(offered[0]?.index),
        "样例" +
          i +
          " 首选应在" +
          first +
          " 实际" +
          JSON.stringify(offered.slice(0, 2)),
      );
    return { winner: board.winner, first: offered[0]?.index };
  });
}
export const activityContract = `为工作台的通用双人落子互动框架开发一个完整技能和对应的主题素材包。通过工具提交：
{"activity":{"name":"中文名","description":"简述","keywords":["触发词"],"usage":"如何玩","size":整数,"rules":"JS函数体","analyze":"JS函数体"},"asset":{"name":"中文主题名","description":"简述","theme":{"wood":"#......","edge":"#......","grid":"#......","accent":"#......","first":"#......","second":"#......","firstLight":"#......","secondLight":"#......","marks":[星位索引],"pitch":落子音效主频80至1800}}}
主题的棋盘底色、边框、线条、强调色、双方棋子暗色和高光均为6位十六进制，呈现精致温暖质感。无需文件名或ID，平台负责打包。两段纯JS函数体各不超过6000字符，仅有input变量，直接return对象，不带Markdown和注释，不能用网络、文件、模块、宿主、时间、随机数。每次仅4MB和约4百万条指令，不深搜。
rules输入input={size,cells,turn,index}，cells为size*size行优先一维数字数组，0空1先手2后手，index从0开始，为已校验的空位。返回{cells:更新后完整数组,turn:3-input.turn,winner:0未结束或1或2胜或3和棋,line:胜利连线的数字索引数组无则[]}。结束也要切换turn。
analyze输入input={size,cells,turn}，只在未结束时运行，返回{candidates:[{index:数字,score:数字,reason:"60字内说明"}]}。给当前方按强度降序最多6个不同的合法落点，覆盖赢棋、阻挡、进攻和平缓走法，留给角色依据性格自主选择。不可为样例硬编码。修正时根据错误重写，返回完整对象。`;
