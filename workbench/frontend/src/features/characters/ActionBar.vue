<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onBeforeUnmount,
  ref,
  useId,
  type Component,
} from "vue";
import {
  UserRound,
  Gamepad2,
  MapPin,
  AudioLines,
  ChevronDown,
  History,
  Grid3X3,
  Puzzle,
  ArrowUpRight,
  Send,
  Check,
} from "lucide-vue-next";
const groups = [
  { id: "character", label: "角色", icon: UserRound },
  { id: "interaction", label: "互动", icon: Gamepad2 },
  { id: "scene", label: "场景", icon: MapPin },
  { id: "audio", label: "声音", icon: AudioLines },
] as const;
type Category = (typeof groups)[number]["id"];
export type MenuButton = {
  category: Category;
  label: string;
  request: string;
  input?: string;
  key: string;
  name: string;
  id: string;
  activity: boolean;
};
export type BarAction = {
  supported?: boolean;
  category: Category;
  label: string;
  icon: Component;
  run?: () => void;
  href?: string;
  disabled?: boolean;
  active?: boolean;
  note?: string;
  badge?: string;
};
const props = defineProps<{
  items: BarAction[];
  addons: MenuButton[];
  busy: boolean;
  asleep: boolean;
  playingGame: boolean;
}>();
const emit = defineEmits<{
  open: [];
  history: [];
  invite: [item: MenuButton, value: string];
}>();
const category = ref<Category>(),
  root = ref<HTMLElement>(),
  menu = ref<HTMLElement>(),
  editing = ref(""),
  text = ref(""),
  uid = useId();
const visibleGroups = computed(() =>
  groups.filter(
    (group) =>
      props.items.some((a) => a.category === group.id) ||
      props.addons.some(
        (a) => a.category === group.id && !(a.activity && props.playingGame),
      ),
  ),
);
const commands = computed(() =>
  props.items.filter((a) => a.category === category.value),
);
const extra = computed(() =>
  props.addons.filter(
    (b) => b.category === category.value && !(b.activity && props.playingGame),
  ),
);
function close(focus = false) {
  const key = category.value;
  category.value = undefined;
  editing.value = text.value = "";
  if (focus && key)
    root.value
      ?.querySelector<HTMLButtonElement>('[data-group="' + key + '"]')
      ?.focus();
}
function toggle(key: Category) {
  if (category.value === key) return close();
  close();
  category.value = key;
  emit("open");
}
function choose(item: BarAction) {
  close();
  item.run?.();
}
async function select(item: MenuButton) {
  if (item.input && editing.value !== item.key) {
    editing.value = item.key;
    text.value = "";
    await nextTick();
    menu.value?.querySelector("input")?.focus();
    return;
  }
  if (item.input && !text.value.trim()) return;
  emit("invite", item, text.value.trim());
  close();
}
function outside(event: Event) {
  if (!root.value?.contains(event.target as Node)) close();
}
function keys(event: KeyboardEvent) {
  if (event.key === "Escape" && category.value) {
    event.preventDefault();
    close(true);
    return;
  }
  if (
    !["ArrowUp", "ArrowDown"].includes(event.key) ||
    event.target instanceof HTMLInputElement
  )
    return;
  const trigger = (event.target as HTMLElement).closest<HTMLButtonElement>(
    "[data-group]",
  );
  if (trigger && category.value !== trigger.dataset.group)
    toggle(trigger.dataset.group as Category);
  event.preventDefault();
  nextTick(() => {
    const buttons = Array.from(
      menu.value?.querySelectorAll<HTMLElement>("button:enabled,a") ?? [],
    );
    const index = buttons.findIndex((b) => b === document.activeElement);
    buttons[
      index < 0
        ? event.key === "ArrowDown"
          ? 0
          : buttons.length - 1
        : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) %
          buttons.length
    ]?.focus();
  });
}
onMounted(() => {
  document.addEventListener("pointerdown", outside);
  document.addEventListener("focusin", outside);
});
onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", outside);
  document.removeEventListener("focusin", outside);
});
</script>
<template>
  <div
    role="group"
    ref="root"
    aria-label="对话操作"
    class="actions-bar"
    @keydown="keys"
  >
    <button
      type="button"
      v-for="group in visibleGroups"
      :key="group.id"
      :data-group="group.id"
      :aria-label="group.label"
      :title="group.label"
      :aria-expanded="category === group.id"
      :aria-controls="category === group.id ? uid : undefined"
      @click="toggle(group.id)"
    >
      <component :is="group.icon" /><span>{{ group.label }}</span
      ><ChevronDown class="chevron" />
      <i
        v-if="items.some((a) => a.category === group.id && a.badge)"
        class="dot"
      />
    </button>
    <button
      class="history"
      aria-label="聊天记录"
      @click="
        close();
        emit('history');
      "
    >
      <History />
    </button>
    <section
      v-if="category"
      ref="menu"
      :id="uid"
      class="dropdown"
      :aria-label="groups.find((g) => g.id === category)?.label"
    >
      <div class="caption">
        {{ groups.find((g) => g.id === category)?.label }}
      </div>
      <template v-for="item in commands" :key="item.label">
        <a
          v-if="item.href"
          :href="item.href"
          target="_blank"
          rel="noopener"
          @click="close()"
          ><component :is="item.icon" />{{ item.label
          }}<ArrowUpRight class="end"
        /></a>
        <button
          v-else
          :disabled="item.disabled"
          :aria-pressed="item.active"
          @click="choose(item)"
        >
          <component :is="item.icon" /><span
            >{{ item.label
            }}<small v-if="item.note">{{ item.note }}</small></span
          >
          <b v-if="item.badge" class="end">{{ item.badge }}</b><Check
            v-else-if="item.active"
            class="end"
          />
        </button>
      </template>
      <div v-if="extra.length" class="caption plugins">创意工坊</div>
      <template v-for="item in extra" :key="item.key">
        <button
          :disabled="busy || asleep"
          :title="item.name"
          @click="select(item)"
        >
          <component :is="item.activity ? Grid3X3 : Puzzle" />
          <span
            >{{ item.label
            }}<small v-if="item.request !== item.label">{{
              item.request
            }}</small></span
          >
        </button>
        <form v-if="editing === item.key" @submit.prevent="select(item)">
          <input
            v-model="text"
            :placeholder="item.input"
            :aria-label="item.input"
            required
            maxlength="300"
          />
          <button
            :disabled="busy || asleep || !text.trim()"
            aria-label="发送邀请"
          >
            <Send />
          </button>
        </form>
      </template>
    </section>
  </div>
</template>
<style scoped>
.actions-bar {
  display: flex;
  position: relative;
  align-items: center;
  gap: 2px;
  border: 1px solid #ffffff26;
  background: #161529d9;
  box-shadow: 0 6px 24px #0002;
  backdrop-filter: blur(18px);
  border-radius: 24px;
  padding: 4px;
  font-size: 14px;
}
.actions-bar button,
.actions-bar a {
  display: flex;
  align-items: center;
  gap: 8px;
  background: none;
  color: inherit;
  padding: 9px 11px;
  border: 0;
  font: inherit;
  cursor: pointer;
  position: relative;
  border-radius: 19px;
  white-space: nowrap;
}
.actions-bar button:hover,
.actions-bar a:hover,
.actions-bar button[aria-expanded="true"] {
  background: #ffdaaf1c;
  color: var(--accent);
}
.actions-bar .chevron {
  width: 13px;
  height: 13px;
  opacity: 0.7;
}
button[aria-expanded="true"] .chevron {
  transform: rotate(180deg);
}
.actions-bar .history {
  display: none;
}
.dot {
  position: absolute;
  right: 5px;
  top: 5px;
  width: 5px;
  height: 5px;
  background: var(--accent);
  border-radius: 100%;
}
.dropdown {
  position: absolute;
  top: calc(100% + 10px);
  right: 0;
  width: min(294px, calc(100vw - 28px));
  max-height: calc(100dvh - 165px);
  overflow-y: auto;
  overscroll-behavior: contain;
  background: #191a30fa;
  border: 1px solid var(--line);
  border-radius: 18px;
  padding: 8px;
  box-shadow: 0 18px 48px #07071966;
}
.dropdown button,
.dropdown a {
  width: 100%;
  padding: 11px;
  gap: 12px;
  text-align: left;
  justify-content: flex-start;
  border-radius: 11px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.caption {
  font-size: 12px;
  letter-spacing: 0.08em;
  color: var(--accent);
  padding: 8px 11px 6px;
}
.plugins {
  border-top: 1px solid var(--line);
  padding-top: 13px;
  margin-top: 6px;
}
.dropdown small {
  display: block;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.5;
  margin-top: 3px;
}
.end {
  margin-left: auto;
  color: var(--accent);
  font-weight: 500;
}
.dropdown form {
  display: flex;
  gap: 5px;
  padding: 4px 8px 10px;
}
.dropdown input {
  width: 0;
  flex: 1;
  font-size: 13px;
  padding: 9px 10px;
}
.dropdown form button {
  width: auto;
  color: var(--accent);
}
@media (max-width: 1080px) {
  .actions-bar .chevron {
    display: none;
  }
  .actions-bar > button {
    padding: 9px 8px;
  }
}
@media (max-width: 820px) {
  .actions-bar .history {
    display: flex;
  }
}
@media (max-width: 660px) {
  .actions-bar > button > span {
    display: none;
  }
  .actions-bar > button {
    padding: 8px;
  }
  .dropdown {
    right: 0;
  }
}
@media (max-width: 380px) {
  .actions-bar > button {
    padding: 7px 5px;
  }
}
</style>
