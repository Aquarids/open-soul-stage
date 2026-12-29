<script setup lang="ts">
import { defineAsyncComponent } from "vue";
const StoneLayer = defineAsyncComponent(() => import("./StoneLayer.vue"));
import { computed, ref, watch, onBeforeUnmount, useId } from "vue";
import {
  Maximize2,
  Minimize2,
  Undo2,
  Pause,
  Play,
  Flag,
  X,
  RotateCcw,
} from "lucide-vue-next";
export type ActivityState = {
  layout?: "river" | "territory";
  history?: string[];
  legal?: number[];
  detail?: string;
  id: string;
  name: string;
  revision: string;
  size: number;
  cells: number[];
  turn: number;
  winner: number;
  line: number[];
  moves: number[];
  paused: boolean;
  unavailable: boolean;
  dimension?: string;
  score: number[];
  theme: Record<string, string> & { pitch: number; marks: number[] };
};
const props = defineProps<{
  state: ActivityState;
  name: string;
  busy: boolean;
  subtitle?: string;
  audio: boolean;
}>();
const emit = defineEmits<{
  command: [op: string, index?: number];
  invite: [text: string];
  expand: [value: boolean];
}>();
const big = ref(false),
  confirm = ref("");
const s = computed(() => props.state);
const river = computed(() => s.value.layout === "river");
const rows = computed(() => (river.value ? 10 : s.value.size));
const selected = ref<number>();
const symbols = "·车马相仕帅炮兵車馬象士将砲卒";
const choice = (i: number) =>
  selected.value !== undefined &&
  s.value.legal?.includes(selected.value * 90 + i);
function pick(i: number) {
  if (!river.value) return move(i);
  if (choice(i)) return move(selected.value! * 90 + i);
  selected.value = selected.value === i ? undefined : i;
}
const cursor = ref<number>();
watch(
  () => s.value.revision,
  () => {
    selected.value = undefined;
    cursor.value = undefined;
    confirm.value = "";
  },
);
const step = computed(() => cursor.value ?? s.value.moves.length);
const uid = useId();
const center = (i: number) => i + 0.5;
const xOf = (i: number) => center(i % s.value.size);
const yOf = (i: number) => center(Math.floor(i / s.value.size));
const percent = (position: number) => (100 * position) / s.value.size + "%";
const last = computed(() => {
  const n = s.value.moves[step.value - 1];
  return n == null ? undefined : river.value ? n % 90 : n;
});
const board = computed(() => {
  if (step.value === s.value.moves.length) return s.value.cells;
  if (s.value.history)
    return s.value.history[step.value].split(",").map(Number);
  const cells = s.value.cells.map(() => 0);
  s.value.moves
    .slice(0, step.value)
    .forEach((point, i) => (cells[point] = 1 + (i % 2)));
  return cells;
});
const label = (i: number) =>
  String.fromCharCode(65 + (i % s.value.size)) +
  (1 + Math.floor(i / s.value.size));
const status = computed(() =>
  s.value.unavailable
    ? "互动包已变化"
    : s.value.winner
      ? ["", "你赢了", props.name + "赢了", "和棋"][s.value.winner]
      : s.value.paused
        ? "已暂停"
        : s.value.turn === 1
          ? "轮到你了"
          : props.name + (river.value ? "执黑" : "执白"),
);
function ask(op: string) {
  if (!s.value.winner && !s.value.unavailable && confirm.value !== op) {
    confirm.value = op;
    return;
  }
  confirm.value = "";
  emit("command", op);
}
let ctx: AudioContext | undefined;
function move(i: number) {
  confirm.value = "";
  if (props.audio)
    try {
      ctx ??= new AudioContext();
      void ctx.resume().catch(() => {});
    } catch {}
  emit("command", "move", i);
}
watch(
  () => s.value.moves.length,
  (n, old) => {
    if (!ctx || !props.audio || n <= old || !s.value.theme) return;
    const start = ctx.currentTime;
    for (const harmonic of [1, 1.64, 2.76]) {
      const osc = ctx.createOscillator(),
        gain = ctx.createGain();
      osc.frequency.value = s.value.theme.pitch * harmonic * (n % 2 ? 1 : 0.91);
      gain.gain.setValueAtTime(0.075 / harmonic, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.115 / harmonic);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(start + 0.13);
    }
  },
);
onBeforeUnmount(() => {
  void ctx?.close();
  emit("expand", false);
});
</script>
<template>
  <div class="board-space" :class="{ big }">
    <section
      class="table"
      :class="{ big }"
      :aria-label="s.name"
      @keydown.esc="confirm = ''"
    >
      <div class="game-head">
        <div>
          <b>{{ s.name }}</b><small
            >你执{{ river ? "红" : "黑" }} · 第 {{ step }} 手
            {{
              last == null
                ? ""
                : last === 81 && !river && s.layout === "territory"
                  ? "停一手"
                  : label(last)
            }}
            · {{ s.score[1] }} 胜 {{ s.score[2] }} 负 {{ s.score[3] }} 和</small
          >
        </div>
        <button
          :title="big ? '返回同屏' : '专注棋盘'"
          @click="
            big = !big;
            emit('expand', big);
          "
        >
          <component :is="big ? Minimize2 : Maximize2" />
        </button>
        <button :disabled="busy" title="离开棋盘" @click="ask('leave')">
          <X />
        </button>
      </div>
      <div class="field" v-if="!s.unavailable">
        <div
          class="wood"
          :class="{ river }"
          :style="{
            '--wood': s.theme.wood,
            '--edge': s.theme.edge,
            '--grid': s.theme.grid,
            '--accent': s.theme.accent,
            '--n': s.size,
            '--rows': rows,
          }"
        >
          <div class="board-plane">
            <span
              v-for="n in s.size"
              :key="'col' + n"
              class="axis col"
              :style="{ left: percent(center(n - 1)) }"
              >{{ String.fromCharCode(64 + n) }}</span
            >
            <span
              v-for="n in rows"
              :key="'row' + n"
              class="axis row"
              :style="{ top: (100 * center(n - 1)) / rows + '%' }"
              >{{ n }}</span
            >
            <svg
              class="surface"
              :class="{ raised: river }"
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              :viewBox="'0 0 ' + s.size + ' ' + rows"
            >
              <defs>
                <radialGradient :id="uid + '-ivory'" cx="35%" cy="26%" r="78%">
                  <stop stop-color="#fff2d4" />
                  <stop offset=".8" stop-color="#f9d59d" />
                  <stop offset="1" stop-color="#c08951" />
                </radialGradient>
                <radialGradient
                  v-for="(key, n) in ['first', 'second']"
                  :key="key"
                  :id="uid + '-stone-' + (n + 1)"
                  cx="33%"
                  cy="25%"
                  r="75%"
                >
                  <stop offset="0" :stop-color="s.theme[key + 'Light']" />
                  <stop offset=".84" :stop-color="s.theme[key]" />
                  <stop offset="1" :stop-color="s.theme[key]" />
                </radialGradient>
              </defs>
              <g
                :stroke="s.theme.grid"
                stroke-width=".034"
                stroke-linecap="square"
              >
                <g v-if="river" fill="none">
                  <line
                    v-for="n in 10"
                    :key="n"
                    x1=".5"
                    x2="8.5"
                    :y1="n - 0.5"
                    :y2="n - 0.5"
                  />
                  <path
                    v-for="n in 9"
                    :key="'v' + n"
                    :d="'M' + (n - 0.5) + ' .5V4.5 M' + (n - 0.5) + ' 5.5V9.5'"
                  />
                  <path
                    d="M.5 4.5V5.5M8.5 4.5V5.5M3.5 .5L5.5 2.5M5.5 .5L3.5 2.5M3.5 7.5L5.5 9.5M5.5 7.5L3.5 9.5"
                  />
                  <text
                    x="4.5"
                    y="5.18"
                    stroke="none"
                    :fill="s.theme.grid"
                    font-size=".49"
                    font-family="serif"
                    text-anchor="middle"
                  >
                    楚 河　　　汉 界
                  </text>
                </g>
                <template v-else>
                  <template v-for="n in s.size" :key="n">
                    <line
                      :x1="center(n - 1)"
                      :x2="center(n - 1)"
                      y1=".5"
                      :y2="s.size - 0.5"
                    />
                    <line
                      :y1="center(n - 1)"
                      :y2="center(n - 1)"
                      x1=".5"
                      :x2="s.size - 0.5"
                    />
                  </template>
                </template>
              </g>
              <circle
                v-for="i in s.theme.marks"
                :key="'star' + i"
                :cx="xOf(i)"
                :cy="yOf(i)"
                r=".085"
                :fill="s.theme.grid"
              />
              <template v-for="(stone, i) in board" :key="i">
                <g
                  v-if="river"
                  :transform="'translate(' + xOf(i) + ' ' + yOf(i) + ')'"
                >
                  <g
                    v-if="stone"
                    :fill="stone <= 7 ? s.theme.first : s.theme.second"
                  >
                    <circle cy=".05" r=".449" fill="#633721" />
                    <circle
                      :r="s.dimension === '3d' ? 0.412 : 0.445"
                      :fill="
                        selected === i
                          ? '#ffcc68'
                          : s.dimension === '3d'
                            ? 'url(#' + uid + '-ivory)'
                            : '#ffe1a4'
                      "
                      :stroke="last === i ? '#fc853d' : '#955f35'"
                      stroke-width=".038"
                    />
                    <circle
                      r=".378"
                      fill="none"
                      :stroke="stone <= 7 ? s.theme.first : s.theme.second"
                      stroke-width=".022"
                    />
                    <text
                      text-anchor="middle"
                      y=".187"
                      font-family="serif"
                      font-weight="bold"
                      font-size=".546"
                    >
                      {{ symbols[stone] }}
                    </text>
                  </g>
                  <circle
                    v-if="choice(i)"
                    :r="stone ? 0.44 : 0.12"
                    :fill="stone ? 'none' : '#197f65'"
                    stroke="#197f65"
                    stroke-width=".065"
                  />
                </g>
                <g
                  v-else-if="stone"
                  :transform="'translate(' + xOf(i) + ' ' + yOf(i) + ')'"
                  :class="{ latest: last === i }"
                >
                  <circle
                    cy=".048"
                    cx=".02"
                    r=".45"
                    fill="#311b10"
                    fill-opacity=".32"
                  />
                  <circle
                    class="stone"
                    :data-index="i"
                    :data-player="stone"
                    r=".447"
                    :fill="'url(#' + uid + '-stone-' + stone + ')'"
                    :stroke="
                      step === s.moves.length && s.line.includes(i)
                        ? s.theme.accent
                        : stone === 1
                          ? s.theme.first
                          : '#b5aa94'
                    "
                    :stroke-width="
                      step === s.moves.length && s.line.includes(i)
                        ? 0.067
                        : 0.017
                    "
                  />
                  <ellipse
                    v-if="s.dimension === '3d'"
                    cx="-.132"
                    cy="-.204"
                    rx=".103"
                    ry=".055"
                    fill="#fff"
                    :opacity="stone === 1 ? 0.18 : 0.72"
                  />
                  <path
                    v-if="last === i"
                    d="M-.46 -.24V-.46H-.24M.24 -.46H.46V-.24M.46 .24V.46H.24M-.24 .46H-.46V.24"
                    fill="none"
                    :stroke="s.theme.accent"
                    stroke-width=".065"
                    stroke-linecap="round"
                  />
                </g>
              </template>
            </svg>
            <StoneLayer
              v-if="s.dimension === '3d'"
              :key="[s.id, s.size, s.theme.first, s.theme.second].join('/')"
              :rows="rows"
              :river="river"
              :cells="board"
              :size="s.size"
              :black="s.theme.first"
              :white="s.theme.second"
              :accent="s.theme.accent"
              :line="step === s.moves.length ? s.line : []"
              :last="last"
            />
            <button
              v-for="(stone, i) in board"
              :key="i"
              class="point"
              :style="{
                left: percent(xOf(i)),
                top: (100 * yOf(i)) / rows + '%',
              }"
              :aria-label="
                label(i) +
                (river ? symbols[stone] : [' 空位', ' 黑子', ' 白子'][stone])
              "
              :title="label(i)"
              :disabled="
                (river
                  ? !choice(i) && !(stone > 0 && stone <= 7)
                  : !!stone || (!!s.legal && !s.legal.includes(i))) ||
                s.turn !== 1 ||
                busy ||
                s.paused ||
                !!s.winner
              "
              @click="pick(i)"
            ></button>
          </div>
        </div>
      </div>
      <input
        v-if="s.winner && s.moves.length"
        type="range"
        aria-label="复盘手数"
        min="0"
        :max="s.moves.length"
        :value="step"
        @input="cursor = Number(($event.target as HTMLInputElement).value)"
      />
      <div class="game-foot">
        <b aria-live="polite"
          >{{ status }}{{ s.detail ? " · " + s.detail : "" }}</b
        >
        <template v-if="confirm"
          ><button @click="ask(confirm)">
            确认{{ confirm === "leave" ? "离开" : "认输" }}</button
          ><button @click="confirm = ''">取消</button></template
        >
        <button v-else-if="s.unavailable" @click="ask('leave')">退出</button>
        <button
          v-else-if="s.winner"
          :disabled="busy"
          @click="emit('invite', '一起玩「' + s.name + '」，再来一局')"
        >
          <RotateCcw />再来一局
        </button>
        <template v-else>
          <button
            v-if="s.layout === 'territory'"
            :disabled="busy || s.paused || s.turn !== 1"
            @click="move(81)"
          >
            停一手
          </button>
          <button
            v-if="!s.paused && s.turn === 2"
            :disabled="busy"
            @click="emit('invite', '接着下吧，轮到你了')"
          >
            提醒落子
          </button>
          <button
            :disabled="busy || s.paused || !s.moves.length"
            @click="emit('invite', '我想悔一步棋，你同意吗？')"
          >
            <Undo2 />悔棋
          </button>
          <button
            :disabled="busy"
            @click="emit('command', s.paused ? 'resume' : 'pause')"
          >
            <component :is="s.paused ? Play : Pause" />{{
              s.paused ? "继续" : "暂停"
            }}
          </button>
          <button :disabled="busy" @click="ask('resign')"><Flag />认输</button>
        </template>
      </div>
    </section>
    <p v-if="subtitle" class="board-caption" aria-live="polite">
      {{ subtitle }}
    </p>
  </div>
</template>
<style scoped>
.board-space {
  position: relative;
  width: 100%;
  flex: 1;
  min-height: 0;
  container-type: size;
  z-index: 1;
  pointer-events: none;
}
.board-caption {
  position: absolute;
  bottom: 0;
  right: 2%;
  width: 38%;
  max-height: min(28cqh, 10rem);
  margin: 0;
  padding: 10px 15px;
  box-sizing: border-box;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  pointer-events: auto;
  font-size: 14px;
  line-height: 1.6;
  color: #fff2dc;
  background: #151528ed;
  border: 1px solid #ffffff24;
  border-radius: 18px;
}
.board-space.big .table {
  bottom: 56px;
}
.board-space.big .board-caption {
  width: 96%;
  max-height: 50px;
  padding: 4px 12px;
  font-size: 13px;
}
@container (max-width: 720px) {
  .board-space .table {
    bottom: 56px;
    left: 50%;
    transform: translateX(-50%);
    width: min(96%, 100cqh);
  }
  .board-space .board-caption {
    width: 96%;
    max-height: 50px;
    padding: 4px 12px;
    font-size: 13px;
  }
}
.table {
  pointer-events: auto;
  position: absolute;
  inset: 0 auto 0 2%;
  width: min(55%, calc(100cqh - 68px));
  min-width: min(96%, 285px);
  display: flex;
  flex-direction: column;
  overflow: auto;
  padding: 12px;
  border-radius: 22px;
  border: 1px solid #ffffff24;
  background: #151528ef;
  box-shadow: 0 18px 70px #10101d77;
  box-sizing: border-box;
  color: #fff2dc;
}
.table.big {
  left: 50%;
  transform: translateX(-50%);
  width: min(96%, 100cqh);
}
.field {
  flex: 1;
  min-height: 134px;
  display: grid;
  place-items: center;
  container-type: size;
}
.game-head,
.game-foot,
button {
  display: flex;
  align-items: center;
  gap: 5px;
}
.game-head {
  margin: 0 3px 12px;
}
.game-head div,
.game-foot b {
  margin-right: auto;
}
small {
  display: block;
  margin-top: 4px;
  color: #c9c6d7;
}
input[type="range"] {
  min-height: 16px;
  height: 16px;
  padding: 0;
  flex: none;
  width: 100%;
  accent-color: #ffdaa9;
  margin: 10px 0 0;
}
.game-foot {
  margin-top: 12px;
  flex-wrap: wrap;
  font-size: 13px;
}
.game-foot b {
  color: #ffdaa9;
}
button {
  background: transparent;
  color: inherit;
  border: 0;
  cursor: pointer;
  padding: 6px;
  border-radius: 9px;
  font: inherit;
}
button:not(.point):hover {
  background: #ffffff14;
}
button:disabled {
  cursor: default;
}
.game-foot button:disabled {
  opacity: 0.4;
}
svg {
  width: 16px;
  height: 16px;
}
.wood {
  width: min(100cqw, 100cqh);
  box-sizing: border-box;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background:
    repeating-linear-gradient(
      3deg,
      #fff1 0,
      transparent 2px,
      transparent 6px,
      #5e2d100d 8px
    ),
    linear-gradient(110deg, #fff2, transparent, #33120012), var(--wood);
  box-shadow:
    inset 0 0 0 3px var(--edge),
    inset 0 0 25px #42190340;
  touch-action: manipulation;
}
.axis {
  position: absolute;
  color: var(--grid);
  font: 600 clamp(8px, 0.72vw, 12px) system-ui;
  pointer-events: none;
}
.col {
  top: -3.3%;
  transform: translateX(-50%);
}
.row {
  left: -3.1%;
  transform: translateY(-50%);
}
.board-plane {
  position: relative;
  width: 92%;
  aspect-ratio: var(--n) / var(--rows);
}
.wood.river {
  width: min(100cqw, 90cqh);
  aspect-ratio: 9/10;
}
svg.surface.raised {
  z-index: 1;
}
button.point {
  z-index: 2;
}
svg.surface {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
button.point {
  position: absolute;
  width: calc(100% / var(--n));
  height: calc(100% / var(--rows));
  transform: translate(-50%, -50%);
  padding: 0;
  min-width: 0;
  min-height: 0;
  outline-offset: -2px;
  opacity: 1;
  background: transparent;
  box-shadow: none;
}
.point:enabled:hover:before {
  content: "";
  position: absolute;
  inset: 6%;
  border-radius: 50%;
  background: #17182050;
}
@keyframes drop {
  from {
    transform: scale(1.12);
  }
}
@media (prefers-reduced-motion: no-preference) {
  .latest .stone {
    animation: drop 0.16s ease-out;
  }
}
@media (max-width: 720px) {
  .table,
  .table.big {
    width: min(96%, 100cqh);
    left: 50%;
    transform: translateX(-50%);
    padding: 10px;
  }
  .game-foot {
    gap: 0;
  }
  button {
    padding: 5px;
  }
  .game-head {
    font-size: 14px;
  }
}
</style>
