<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { Minus, X } from "lucide-vue-next";
import type { CardTable, Member } from "./community";
const props = defineProps<{
  table: CardTable;
  members: Member[];
  pending: boolean;
}>();
const emit = defineEmits<{
  command: [cmd: Record<string, unknown>];
  minimize: [];
}>();
const selected = ref<number[]>([]),
  leaving = ref(false);
const g = computed(() => props.table.game);
const theme = computed(() => props.table.theme);
const myTurn = computed(
  () => g.value?.turn === 0 && props.table.phase !== "over",
);
const labels: Record<string, string> = {
  pending: "考虑中…",
  declined: "不参加",
  accepted: "已入座",
  error: "暂未回应",
  left: "已离开",
};
const rank = (n: number) =>
  theme.value.ranks[n >= 52 ? n - 39 : Math.floor(n / 4)];
const suit = (n: number) => (n >= 52 ? "" : theme.value.suits[n % 4]);
const red = (n: number) => n === 53 || (n < 52 && [1, 2].includes(n % 4));
function toggle(n: number) {
  selected.value = selected.value.includes(n)
    ? selected.value.filter((v) => v !== n)
    : [...selected.value, n];
}
function send(data: Record<string, unknown>) {
  emit("command", {
    op: "table_move",
    revision: props.table.revision,
    ...data,
  });
}
watch(
  () => props.table.revision,
  () => (selected.value = []),
);
const choices = computed(() =>
  props.members.filter(
    (a) =>
      !a.asleep &&
      (props.table.room === "@world" ||
        (!a.trip && a.room === props.table.room)) &&
      !props.table.seats.some((s) => s.id === a.id),
  ),
);
</script>
<template>
  <section
    class="table"
    :style="{
      '--gold': theme?.gold,
      '--felt': theme?.felt,
      '--rail': theme?.rail,
      '--ink': theme?.ink,
      '--paper': theme?.paper,
      '--red': theme?.red,
    }"
  >
    <header>
      <b>{{ table.name }}</b><span v-if="g"
        >{{ g.bid }} 分 · ×{{ g.multiplier }}</span
      ><button title="收起" @click="emit('minimize')">
        <Minus :size="16" /></button
      ><button title="离开牌桌" @click="leaving = true">
        <X :size="16" />
      </button>
    </header>
    <div v-if="leaving" class="buttons">
      结束本桌？<button @click="leaving = false">取消</button
      ><button @click="send({ op: 'table_close' })">确认离桌</button>
    </div>
    <p v-if="table.reason">{{ table.reason }}</p>
    <div v-else class="felt">
      <div class="opponents">
        <div v-for="i in [1, 2]" :key="i" :class="{ active: g?.turn === i }">
          <strong>{{ table.seats[i].name }}</strong>
          <template v-if="!g">
            <small>{{ labels[table.seats[i].status] }}</small>
            <p>{{ table.seats[i].reply }}</p>
            <template
              v-if="
                ['declined', 'error', 'left'].includes(table.seats[i].status)
              "
            >
              <button
                v-if="table.seats[i].status === 'error'"
                @click="
                  send({
                    op: 'table_replace',
                    seat: i,
                    player: table.seats[i].id,
                  })
                "
              >
                重试邀请
              </button>
              <button
                v-for="m in choices"
                :key="m.id"
                @click="send({ op: 'table_replace', seat: i, player: m.id })"
              >
                改邀{{ m.name }}
              </button>
              <small v-if="!choices.length">暂无其他可邀请的居民</small>
            </template></template
          >
          <template v-else
            ><small
              >{{
                g.landlord === i
                  ? theme.badge
                  : g.landlord === null
                    ? "待定"
                    : "农民"
              }}
              · 余 {{ g.remaining[i] }} 张</small
            >
            <p>{{ g.actions[i]?.kind }}</p></template
          >
        </div>
      </div>
      <template v-if="g">
        <div class="bottomCards">
          底牌
          <span
            v-for="i in 3"
            :key="i"
            :class="{
              back: !g.bottom.length,
              red: g.bottom.length && red(g.bottom[i - 1]),
            }"
            >{{
              g.bottom.length
                ? rank(g.bottom[i - 1]) + suit(g.bottom[i - 1])
                : "✦"
            }}</span
          >
        </div>
        <div class="lead" v-if="g.last">
          <small>{{ table.seats[g.last.seat].name }} · {{ g.last.kind }}</small>
          <div class="spread" :style="{ '--n': g.last.cards.length }">
            <span v-for="c in g.last.cards" :key="c" :class="{ red: red(c) }"
              >{{ rank(c) }}<br />{{ suit(c) }}</span
            >
          </div>
        </div>
        <p aria-live="polite" class="turn">
          {{
            table.phase === "over"
              ? (g.spring ? "春天 · " : "") +
                (g.winner === g.landlord ? "地主" : "农民") +
                "获胜 · " +
                ((g.winner === g.landlord) === (g.landlord === 0)
                  ? "你赢了"
                  : "你输了")
              : myTurn
                ? g.phase === "bid"
                  ? "轮到你叫分"
                  : g.last
                    ? "轮到你出牌"
                    : "你先出牌"
                : "等待" + table.seats[g.turn].name
          }}
        </p>
        <div class="mine">
          你 ·
          {{
            g.landlord === null
              ? "待叫分"
              : g.landlord === 0
                ? theme.badge
                : "农民"
          }}
          · {{ g.hand.length }} 张
          <small v-if="g.actions[0]">上手 {{ g.actions[0].kind }}</small>
        </div>
        <div class="spread hand" :style="{ '--n': Math.max(1, g.hand.length) }">
          <button
            v-for="c in g.hand"
            :key="c"
            :class="{ red: red(c), chosen: selected.includes(c) }"
            :aria-pressed="selected.includes(c)"
            :disabled="g.phase !== 'play'"
            @click="toggle(c)"
          >
            {{ rank(c) }}<br />{{ suit(c) }}
          </button>
        </div>
        <div class="buttons" v-if="table.phase === 'over'">
          <button @click="send({ op: 'table_close' })">结束</button
          ><button
            class="primary"
            @click="
              send({
                op: 'table_open',
                skill: table.id,
                room: table.room,
                players: table.seats.slice(1).map((s) => s.id),
              })
            "
          >
            再邀一局
          </button>
        </div>
        <div class="buttons" v-else-if="g.phase === 'bid'">
          <button
            v-for="n in [0, 1, 2, 3]"
            :key="n"
            :disabled="!myTurn || pending || (n > 0 && n <= g.bid)"
            @click="send({ bid: n })"
          >
            {{ n ? n + " 分" : "不叫" }}
          </button>
        </div>
        <div class="buttons" v-else>
          <button
            :disabled="!myTurn || pending || !g.last"
            @click="send({ pass: true })"
          >
            不出</button
          ><button
            :disabled="!myTurn || !table.hint?.length"
            @click="selected = table.hint ?? []"
          >
            提示</button
          ><button @click="selected = []">清空</button
          ><button
            class="primary"
            :disabled="!myTurn || pending || !selected.length"
            @click="send({ cards: selected })"
          >
            出牌
          </button>
        </div>
      </template>
      <p v-else>三人都同意后发牌</p>
    </div>
  </section>
</template>
<style scoped>
.table {
  position: absolute;
  z-index: 3;
  top: 76px;
  left: 16px;
  width: min(650px, calc(100% - 32px));
  max-height: calc(100% - 180px);
  overflow: auto;
  padding: 12px;
  background: #15162af5;
  border: 1px solid #ffffff30;
  border-radius: 22px;
  color: #fff5e2;
  font-size: 14px;
  box-sizing: border-box;
  container-type: inline-size;
}
header,
.buttons,
.bottomCards {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}
header {
  padding: 0 3px 10px;
}
header b {
  margin-right: auto;
  font-size: 17px;
}
button {
  font: inherit;
  color: inherit;
  background: #ffffff14;
  border: 1px solid #ffffff30;
  border-radius: 12px;
  padding: 8px 12px;
  cursor: pointer;
}
button:disabled {
  opacity: 0.44;
  cursor: default;
}
.felt {
  border: 4px solid var(--rail);
  background: radial-gradient(ellipse at top, var(--felt), var(--rail));
  border-radius: 16px;
  padding: 13px;
  text-align: center;
}
.opponents {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.opponents > div {
  background: #0002;
  border-radius: 12px;
  padding: 9px;
  border: 1px solid transparent;
}
.opponents .active {
  border-color: var(--gold);
}
small {
  display: block;
  opacity: 0.85;
}
p {
  margin: 6px 0;
  overflow-wrap: anywhere;
}
.turn {
  color: var(--gold);
  font-weight: bold;
}
.bottomCards,
.lead {
  margin: 10px auto;
}
.bottomCards span,
.spread > * {
  background: var(--paper);
  color: var(--ink);
  font-weight: bold;
  border-radius: 5px;
  padding: 5px;
  box-shadow: 0 2px 4px #07112262;
}
.bottomCards .back {
  color: var(--gold);
  background: #253963;
  border: 1px solid #ffffff80;
}
.spread {
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
  max-width: min(100%, calc(var(--n) * 32px + 16px));
  margin: 6px auto;
  padding-right: 12px;
}
.spread > * {
  border: 1px solid #ccc3b4;
  display: block;
  text-align: left;
  line-height: 1.12;
  position: relative;
  width: calc(100% + 12px);
  height: 50px;
  padding: 3px;
  font-size: clamp(10px, 3.2cqw, 16px);
  box-sizing: border-box;
  overflow: hidden;
}
.hand {
  margin: 19px auto 12px;
}
.hand button {
  height: 75px;
  opacity: 1;
  padding-bottom: 22px;
}
.hand .chosen {
  transform: translateY(-12px);
  background: var(--gold);
}
.spread > .red,
.bottomCards .red {
  color: var(--red);
}
.mine {
  text-align: left;
}
.mine small {
  display: inline;
  margin-left: 1em;
}
.primary {
  color: var(--rail);
  background: var(--gold);
  font-weight: bold;
}
@container (max-width:440px) {
  .hand,
  .lead .spread {
    grid-template-columns: repeat(auto-fit, minmax(24px, 1fr));
    row-gap: 13px;
  }
  .hand button {
    height: 56px;
    padding-bottom: 9px;
  }
  .felt {
    padding: 8px;
  }
  .buttons button {
    padding: 7px 9px;
  }
}
</style>
