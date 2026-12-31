<script setup lang="ts">
import {
  initialPackageVersion,
  compareVersions,
} from "../../../src/version.mjs";
import { nextTick, computed, onMounted, ref } from "vue";
import {
  Upload,
  Shirt,
  Download,
  Trash2,
  Plus,
  Film,
  Music2,
  Mic,
  Boxes,
  Tablet,
  UserRound,
  MapPin,
  Globe2,
  BookOpen,
  RefreshCw,
  Cpu,
  SlidersHorizontal,
} from "lucide-vue-next";
import { paths } from "./settingsRoutes";
import OfficialPackages from "./OfficialPackages.vue";
import { types, type Kind } from "./marketTypes";
const scopes = { character: "角色", world: "天理", shared: "双方共用" };
const rights: Record<string, string> = {
  objects: "物件",
  environment: "环境",
  storage: "独立状态",
  render: "画面特效",
  senses: "感知",
  social: "社交事件",
  life: "生活状态与活动",
};
const menuGroups = {
  character: "角色",
  interaction: "互动",
  world: "世界",
  scene: "场景",
  audio: "声音",
};
type Metadata = {
  worldId?: string;
  world?: {
    setting: string;
    rules: string[];
    entry: string;
    home: string;
    town: string;
  };
  requires?: Record<string, string>;
  worlds?: string[];
  characterId?: string;
  menu?: {
    category: keyof typeof menuGroups;
    label: string;
    request: string;
  }[];
  packageName?: string;
  author?: string;
  tags?: string[];
  size?: number;
  kind?: string;
  scope?: keyof typeof scopes;
};
type ModuleSpec = Metadata & {
  rules?: string;
  analyze?: string;
  events?: string[];
  permissions?: string[];
  usage?: string;
  body?: string;
  id: string;
  name: string;
  entry: string;
  description: string;
  version: string;
  steps?: { op: string; model?: string }[];
  requires?: Record<string, string>;
};
type Item = ModuleSpec & {
  enabled: boolean;
  active: boolean;
  reason: string;
  need?: "video" | "music" | "management" | "soul";
  builtin: boolean;
  source?: number;
};
type Learned = { id: number; title: string; kind: string };
type SceneInfo = {
  kind?: "town";
  indoor: boolean;
  weather: string[];
  seasons: string[];
  objects: number;
};
const weatherLabels: Record<string, string> = {
  clear: "晴",
  cloudy: "多云",
  rain: "雨",
  snow: "雪",
};
const seasonLabels: Record<string, string> = {
  spring: "春",
  summer: "夏",
  autumn: "秋",
  winter: "冬",
};
function sceneSummary(scene: SceneInfo) {
  if (scene.kind === "town") return "小镇布局";
  return [
    scene.indoor ? "室内" : "室外",
    scene.weather.map((k) => weatherLabels[k]).join(" / "),
    scene.objects + " 件互动摆设",
    scene.seasons.length
      ? scene.seasons.map((k) => seasonLabels[k]).join("") + "季图"
      : "无季节图",
  ]
    .filter(Boolean)
    .join(" · ");
}
type Listing = Metadata &
  Pick<ModuleSpec, "id" | "version" | "name" | "description"> & {
    type: Kind;
    scene?: SceneInfo;
  };
type Profile = { id: string; name: string; characterId?: string };
const wardrobeType = (k: Kind) =>
  ["outfit", "accessory", "collection"].includes(k);
const selection = ref<Record<string, string>>({});
function matchesOwner(row: Listing) {
  return state.value.profiles.filter((p) => p.characterId === row.characterId);
}
function targetOwner(row: Listing) {
  return selection.value[row.id] ?? matchesOwner(row)[0]?.id ?? "";
}
function applyPack(row: Listing) {
  const target = targetOwner(row);
  if (!target && row.type !== "collection") return;
  return run(async () => {
    note.value = "正在整理穿搭…";
    try {
      const result = await api(
        { id: row.id, owner: target || undefined },
        "/assets",
      );
      await load();
      note.value = result.message;
    } catch (e) {
      note.value = "";
      throw e;
    }
  });
}
const props = defineProps<{
  characterPicker?: boolean;
  pickerKinds?: Kind[];
  forOwner?: string;
}>();
const emit = defineEmits<{ imported: []; changed: [id: string, type: Kind] }>();
const categories = props.pickerKinds ?? (Object.keys(types) as Kind[]);
const category = ref<Kind>(props.characterPicker ? "character" : categories[0]),
  owner = ref(""),
  location = ref(""),
  assetId = ref(""),
  assetVersion = ref(initialPackageVersion);
const assetIcons = {
  skill: Boxes,
  asset: Boxes,
  capability: SlidersHorizontal,
  runtime: Cpu,
  character: UserRound,
  skin: Shirt,
  outfit: Shirt,
  accessory: Boxes,
  collection: Download,
  world: Globe2,
  story: BookOpen,
  scene: MapPin,
};
const outfitSource = ref("");
const outfitUrl = computed(
  () =>
    "/api/workshop/share?" +
    new URLSearchParams({
      type: "outfit",
      owner: owner.value,
      source: outfitSource.value,
      id: assetId.value,
      version: assetVersion.value,
    }),
);
const query = ref("");
const search = ref<HTMLInputElement>();
const importing = ref("");
function matches(
  item: {
    name?: string;
    id: string;
    title?: string;
    description?: string;
    version?: string;
  } & Metadata,
) {
  const haystack = [
    item.name,
    item.worldId,
    ...(item.worlds ?? ["2d"]),
    item.packageName,
    item.title,
    item.id,
    item.author,
    item.description,
    item.kind,
    item.scope && scopes[item.scope],
    item.version && "v" + item.version,
    ...(item.tags ?? []),
    ...(item.menu ?? []).map((b) => b.label),
  ]
    .join(" ")
    .toLowerCase();
  return query.value
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}
function grouped<T extends Metadata>(rows: T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key =
      category.value === "skill"
        ? row.scope
          ? scopes[row.scope]
          : "角色"
        : types[category.value];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return Array.from(groups, ([name, entries]) => ({ name, entries }));
}
const installed = computed(() =>
  state.value.installed.filter(
    (m) => (m.entry === "asset") === (category.value === "asset") && matches(m),
  ),
);
const platform = computed(() => state.value.platform.filter(matches));
const patches = computed(() => state.value.patches.filter(matches));
const family = computed(
  () => state.value.profiles.find((p) => p.id === props.forOwner)?.characterId,
);
const listings = computed(() =>
  state.value.catalog.items.filter(
    (row) =>
      (row.type ?? "skill") === category.value &&
      matches(row) &&
      (!props.forOwner || !row.characterId || row.characterId === family.value),
  ),
);
const assets = computed(() =>
  state.value.assets.filter(
    (a) =>
      a.type === category.value &&
      matches(a) &&
      (category.value !== "scene" ||
        !filterWorld.value ||
        a.worldId === filterWorld.value),
  ),
);
const exportPanel = ref<HTMLDetailsElement>();
const filterWorld = ref("");
const scenes = computed(() => state.value.scenes);
function worldName(id: string) {
  return (
    state.value.universe?.packs.find((p) => p.id === id)?.name ??
    state.value.catalog.items.find((p) => p.id === id)?.name ??
    id
  );
}
const existingScenes = computed(() => scenes.value.filter(matches));
function chooseScene(id: string) {
  location.value = id;
  if (exportPanel.value) {
    exportPanel.value.open = true;
    exportPanel.value.scrollIntoView({ block: "nearest" });
  }
}
const selectedScene = computed(() =>
  scenes.value.find((s) => s.id === location.value),
);
type Catalog = {
  repo: string;
  branch: string;
  updated?: number;
  items: Listing[];
};
const online = ref(!!props.pickerKinds),
  repo = ref(""),
  branch = ref("main");
const editor = ref<{
  id: string;
  text: string;
  general: object;
  models: object;
}>();
const draft = ref({
  id: "",
  goal: "",
  scope: "character",
  mode: "extension",
  assetId: "",
});
function develop() {
  return run(async () => {
    note.value = "天理正在编写并回放扩展…";
    try {
      const result = await api(draft.value, "/develop");
      note.value = result.message + "，第 " + result.attempt + " 次通过。";
      draft.value = {
        id: "",
        goal: "",
        scope: "character",
        mode: "extension",
        assetId: "",
      };
    } catch (e) {
      note.value = "";
      throw e;
    } finally {
      await load();
    }
  });
}
type Runtime = {
  id: string;
  name: string;
  description: string;
  version: string;
  available: boolean;
  loading: boolean;
  error?: string;
  system: boolean;
  bytes: number;
  requires: Record<string, string>;
};
const state = ref<{
  runtimes: Runtime[];
  universe?: {
    current: { name: string; id: string; saveName: string };
    packs: { id: string; name: string }[];
    saves: { id: number; worldId: string; name: string }[];
  };
  canDevelop: boolean;
  trials: {
    seq: number;
    id: string;
    attempt: number;
    status: string;
    reason: string;
  }[];
  platform: { id: string; title: string; tags?: string[] }[];

  outfits: { id: string; name: string; owner: string }[];
  profiles: Profile[];
  scenes: (Profile & {
    owner: string;
    description: string;
    scene: SceneInfo;
  })[];
  assets: Listing[];
  catalog: Catalog;
  installed: Item[];
  patches: Listing[];
  learned: Learned[];
}>({
  runtimes: [],
  canDevelop: false,
  trials: [],
  platform: [],
  outfits: [],
  profiles: [],
  scenes: [],
  assets: [],
  catalog: { repo: "", branch: "main", items: [] },
  installed: [],
  patches: [],
  learned: [],
});
const previewPanel = ref<HTMLElement>();
const manifest = ref<Listing>(),
  localAssets = ref<ModuleSpec[]>([]);
const pending = ref<ModuleSpec>(),
  picker = ref<HTMLInputElement>(),
  busy = ref(false),
  error = ref(""),
  note = ref("");
const source = ref(0),
  moduleId = ref(""),
  version = ref(initialPackageVersion);
const known = computed(() =>
  state.value.installed.find((m) => m.id === pending.value?.id),
);
const icons: Record<string, typeof Boxes> = {
  watch_video: Film,
  camera: Film,
  display: Tablet,
  sing: Mic,
  compose: Music2,
};
async function api(action?: unknown, endpoint = "") {
  const r = await fetch(
    "/api/workshop" + endpoint,
    action
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(action),
        }
      : { cache: "no-store" },
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "无法更新功能。");
  return data;
}
async function run(job: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  note.value = "";
  try {
    await job();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function load(preserveSource = false) {
  state.value = await api();
  if (!state.value.profiles.some((p) => p.id === owner.value))
    owner.value = state.value.profiles[0]?.id ?? "";
  if (preserveSource) return;
  repo.value = state.value.catalog.repo;
  branch.value = state.value.catalog.branch;
}
function switchView(next: boolean) {
  manifest.value = undefined;
  localAssets.value = [];
  if (next === online.value) query.value = "";
  online.value = next;
  pending.value = undefined;
  note.value = error.value = "";
  if (next) {
    void nextTick(() => search.value?.focus());
    if (!state.value.catalog.updated) void refresh();
  }
}
async function readCatalog(clear = false) {
  pending.value = undefined;
  note.value = clear ? "" : "正在读取市场目录…";
  try {
    state.value.catalog = await api(
      clear ? { clear } : { repo: repo.value, branch: branch.value },
      "/catalog",
    );
  } finally {
    note.value = "";
  }
  repo.value = state.value.catalog.repo;
  branch.value = state.value.catalog.branch;
  if (clear) note.value = "已断开目录，已安装的功能仍可使用。";
}
function refresh(clear = false) {
  return run(() => readCatalog(clear));
}
function actionFor(item: Listing) {
  const current = [
    ...state.value.installed,
    ...state.value.assets,
    ...state.value.patches,
  ].find((x) => x.id === item.id);
  if (!current) return "安装";
  const diff = compareVersions(item.version, current.version);
  return !diff ? "已安装" : diff > 0 ? "更新" : "本地版本较新";
}
const runtimeRows = computed(() =>
  state.value.runtimes.filter(
    (row) =>
      matches(row) &&
      (!online.value ||
        listings.value.some(
          (item) => item.id === row.id && item.version === row.version,
        )),
  ),
);
function prepareRuntime(row: Runtime) {
  return run(async () => {
    note.value = "正在准备" + row.name + "及其依赖…";
    try {
      const result = await api(
        { id: row.id, version: row.version },
        "/runtime",
      );
      state.value.runtimes = result.runtimes;
      note.value = row.name + " 已就绪。";
    } catch (e) {
      note.value = "";
      await load(true);
      throw e;
    }
  });
}
function packageSize(item: Listing) {
  const seen = new Set<string>();
  const byId = new Map(state.value.catalog.items.map((row) => [row.id, row]));
  function size(row: Listing): number {
    if (seen.has(row.id)) return 0;
    seen.add(row.id);
    let bytes = row.size ?? 0;
    for (const id of Object.keys(row.requires ?? {})) {
      const dependency = byId.get(id);
      if (dependency) bytes += size(dependency);
    }
    return bytes;
  }
  const bytes = size(item);
  const text =
    bytes >= 1048576
      ? (bytes / 1048576).toFixed(1) + " MB"
      : Math.ceil(bytes / 1024) + " KB";
  return seen.size > 1 ? "含依赖 " + text : text;
}
function assetAction(id: string, mode: "use" | "remove") {
  return run(async () => {
    note.value = "正在处理资源包…";
    try {
      const result = await api(
        {
          id,
          owner: ["scene", "world", "story"].includes(category.value)
            ? undefined
            : owner.value,
          remove: mode === "remove",
        },
        "/assets",
      );
      if (mode === "use" && category.value === "character")
        owner.value = result.id;
      await load();
      note.value = result.message;
    } catch (e) {
      note.value = "";
      throw e;
    }
  });
}
function share() {
  const params = new URLSearchParams({
    owner:
      category.value === "scene"
        ? (state.value.universe?.current.id ?? "")
        : owner.value,
    location: location.value,
    type: category.value,
    id: assetId.value,
    version: assetVersion.value,
  });
  const link = document.createElement("a");
  link.href = "/api/workshop/share?" + params;
  link.download = assetId.value + "." + category.value + ".soulstage";
  link.click();
}
function patch(input: { id?: string; [key: string]: unknown }) {
  return run(async () => {
    const result = await api(input, "/capability");
    await load();
    category.value = "capability";
    note.value = result.message;
    if (input.id) emit("changed", input.id, "capability");
  });
}
function configure(id: string, mode = "read") {
  return run(async () => {
    let value;
    if (mode === "reset") value = null;
    if (mode === "save") {
      try {
        value = JSON.parse(editor.value!.text);
      } catch {
        throw Error("请检查 JSON 的引号、逗号和括号。");
      }
      if (!value || typeof value !== "object" || Array.isArray(value))
        throw Error("请输入 JSON 对象。");
    }
    const { config, general, models } = await api({ id, value }, "/config");
    editor.value = {
      id,
      text: JSON.stringify(config, null, 2),
      general,
      models,
    };
    if (mode !== "read")
      note.value =
        mode === "save" ? "配置已保存，下次调用生效。" : "已恢复默认配置。";
  });
}
function change(action: unknown) {
  return run(async () => {
    note.value = (await api(action)).message;
    if (
      editor.value?.id === known.value?.id ||
      editor.value?.id === (action as { id?: string }).id
    )
      editor.value = undefined;
    const added = pending.value?.id;
    pending.value = undefined;
    await load();
    if (added) emit("changed", added, category.value);
  });
}
async function pick() {
  const files = Array.from(picker.value?.files ?? []);
  if (!files.length) return;
  manifest.value = undefined;
  picker.value!.value = "";
  pending.value = undefined;
  error.value = "";
  note.value = "";
  try {
    const config = files.find((file) => file.name === "manifest.json");
    localAssets.value = [];
    let f = files[0];
    if (config) {
      if (config.size > 65536) throw Error();
      const meta = JSON.parse(await config.text());
      const paths = [meta.path].flat();
      if (
        !paths.length ||
        paths.length > 64 ||
        new Set(paths).size !== paths.length
      )
        throw Error();
      const parts = paths.map((name) =>
        files.find((part) => part.name === name),
      );
      if (parts.some((part) => !part)) {
        error.value = "请同时选择 manifest.json 和它列出的所有包文件。";
        return;
      }
      const asset = [
        "world",
        "story",
        "scene",
        "character",
        "skin",
        "outfit",
        "accessory",
        "collection",
      ].includes(meta.type);
      if (!asset && parts.length !== 1) throw Error();
      f = asset ? new File(parts as File[], meta.id + ".soulstage") : parts[0]!;
      manifest.value = meta;
    } else if (
      files.length > 1 &&
      files.every((f) => f.name.endsWith(".addon.json") && f.size < 65536)
    ) {
      const items = await Promise.all(
        files.map(async (file) => JSON.parse(await file.text())),
      );
      localAssets.value = items.filter((item) => item.entry === "asset");
      const index = items.findIndex((item) =>
        ["activity", "display"].includes(item.entry),
      );
      if (index < 0 || localAssets.value.length !== items.length - 1)
        throw Error();
      f = files[index];
    } else if (
      files.length > 1 &&
      files.every((x) => x.name.endsWith(".soulstage"))
    ) {
      return run(async () => {
        let last;
        const order = (file: File) =>
          file.name.endsWith(".story.soulstage")
            ? 2
            : file.name.endsWith(".world.soulstage")
              ? 1
              : 0;
        for (const part of files.sort((a, b) => order(a) - order(b))) {
          note.value = "正在安装 " + part.name;
          const response = await fetch("/api/workshop/upload", {
            method: "POST",
            body: part,
          });
          last = await response.json();
          if (!response.ok) {
            await load();
            throw Error(last.error);
          }
        }
        await load();
        category.value = last?.type ?? "scene";
        note.value = "已检查并安装所选资源包。";
      });
    } else if (files.length > 1) {
      error.value = "多个文件请一并选择所属包的 manifest.json。";
      return;
    }
    if (f.name.endsWith(".soulstage"))
      return run(async () => {
        note.value = "正在检查资源包…";
        try {
          const response = await fetch("/api/workshop/upload", {
            method: "POST",
            headers: manifest.value
              ? {
                  "x-soulstage-package": encodeURIComponent(
                    JSON.stringify(manifest.value),
                  ),
                }
              : {},
            body: f,
          });
          const data = await response.json();
          if (!response.ok) throw Error(data.error);
          await load();
          category.value = data.type ?? category.value;
          note.value = data.message;
        } catch (e) {
          note.value = "";
          throw e;
        }
      });
    if (f.size > 2097152) throw Error();
    const data = JSON.parse(await f.text());
    if (data?.format === "SoulStage/checkpoint/1" && data.id)
      return patch({ module: data, manifest: manifest.value });
    if (f.size > 65536) throw Error();
    if (
      data?.format !== "SoulStage/addon/1" ||
      typeof data.id !== "string" ||
      typeof data.version !== "string" ||
      typeof data.name !== "string"
    )
      throw Error();
    category.value = data.entry === "asset" ? "asset" : "skill";
    pending.value = data;
  } catch {
    error.value = "请选择有效的技能、基础补丁或资源包。";
  }
}
function download(input: unknown) {
  return run(async () => {
    const data = await api(input, "/export");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const installed = state.value.installed.find((item) => item.id === data.id);
    const label =
      installed?.packageName ??
      (data.id.startsWith("learned.") ? "learned-skill" : data.id);
    link.download = installed?.packageName
      ? label + ".addon.json"
      : label + "-" + data.version + ".addon.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    note.value = "已导出「" + data.name + "」";
  });
}
async function importListing(item: Listing) {
  if (item.type === "capability")
    return patch({
      id: item.id,
      version: item.version,
      updated: state.value.catalog.updated,
    });
  await run(async () => {
    const toCloset = props.forOwner && wardrobeType(item.type);
    const toContacts = props.characterPicker;
    importing.value = item.id;
    pending.value = undefined;
    note.value = "正在导入「" + item.name + "」…";
    try {
      const request = {
        id: item.id,
        version: item.version,
        updated: state.value.catalog.updated,
      };
      if (item.type === "asset" || item.type === "skill") {
        const module = await api(request, "/download");
        if (item.type === "skill") {
          manifest.value = item;
          pending.value = module;
          note.value = "";
          await nextTick();
          previewPanel.value?.scrollIntoView({ block: "nearest" });
          return;
        }
        await api({ module, origin: request.updated });
      } else if (
        online.value &&
        (["安装", "更新"].includes(actionFor(item)) ||
          ["world", "story", "collection"].includes(item.type))
      ) {
        await api({ ...request, install: true }, "/assets");
      }
      if (toContacts) {
        await api({ id: item.id }, "/assets");
        emit("imported");
        return;
      }
      if (toCloset)
        await api({ id: item.id, owner: props.forOwner }, "/assets");
      await load();
      note.value =
        "已导入「" +
        item.name +
        "」" +
        (toCloset
          ? "到衣橱。"
          : item.type === "story"
            ? "及所需世界和场景。在世界设置中选择故事。"
            : item.type === "world"
              ? "及配套场景，当前存档已保留。"
              : "。");
      emit("changed", item.id, item.type);
    } catch (e) {
      note.value = "";
      throw e;
    } finally {
      importing.value = "";
    }
  });
}
const localCharacters = computed(
  () => state.value.assets.filter((a) => a.type === "character").length,
);
const onlineCharacters = computed(
  () => state.value.catalog.items.filter((a) => a.type === "character").length,
);
onMounted(() =>
  run(async () => {
    await load();
    if (props.characterPicker) online.value = !localCharacters.value;
    if (online.value && !state.value.catalog.updated) await readCatalog();
    if (online.value) search.value?.focus();
  }),
);
</script>
<template>
  <section
    class="panel workshop"
    :class="{ compact: pickerKinds }"
    :aria-busy="busy"
  >
    <div class="bar" v-if="!pickerKinds">
      <h2>{{ characterPicker ? "从市场导入" : "创意工坊" }}</h2>
      <button
        v-if="!online && !characterPicker && category !== 'runtime'"
        class="btn primary"
        :disabled="busy"
        @click="picker?.click()"
      >
        <Upload />本地安装
      </button>
      <input hidden type="file" ref="picker" multiple @change="pick" />
    </div>
    <p v-if="characterPicker">
      导入后会在通讯录中创建独立的伙伴。即使同名，也会各自保留对话和记忆。
    </p>
    <p v-else-if="!pickerKinds">
      在线目录默认使用官方市场，也可切换到其他公开 GitHub
      仓库。本地安装分片包请同时选中 manifest.json 和全部分片。
    </p>
    <div v-if="!pickerKinds" class="actions tabs">
      <button
        class="btn"
        :class="{ primary: !online }"
        :aria-pressed="!online"
        :disabled="busy"
        @click="switchView(false)"
      >
        本地已安装 ·
        {{
          characterPicker
            ? localCharacters
            : state.installed.length +
              state.assets.length +
              state.patches.length
        }}
      </button>
      <button
        class="btn"
        :class="{ primary: online }"
        :aria-pressed="online"
        :disabled="busy"
        @click="switchView(true)"
      >
        在线目录 ·
        {{ characterPicker ? onlineCharacters : state.catalog.items.length }}
      </button>
    </div>
    <div v-if="!characterPicker" class="actions kinds">
      <button
        v-for="k in categories"
        :key="k"
        class="btn"
        :aria-pressed="category === k"
        :disabled="busy"
        @click="
          category = k;
          switchView(online);
          assetId = '';
        "
      >
        <component :is="assetIcons[k]" />{{ types[k] }}
      </button>
    </div>
    <OfficialPackages
      v-if="!characterPicker && !online && category !== 'runtime'"
      :key="category"
      v-model:busy="busy"
      :type="category"
      :browse="() => switchView(true)"
      :reload="() => load(true)"
    />
    <div v-if="pickerKinds" class="bar source">
      <small
        >{{ state.catalog.repo.replace("https://github.com/", "") }} ·
        {{ branch }}</small
      >
      <button class="btn" type="button" :disabled="busy" @click="refresh()">
        <RefreshCw />刷新列表
      </button>
    </div>
    <template v-else-if="online">
      <form @submit.prevent="refresh()">
        <label
          >公开 GitHub 仓库<input
            required
            v-model.trim="repo"
            placeholder="owner/repo 或 GitHub 仓库地址"
        /></label>
        <label class="branch"
          >分支<input required v-model.trim="branch" placeholder="main"
        /></label>
        <button class="btn" :disabled="busy"><RefreshCw />刷新列表</button>
        <button
          type="button"
          class="btn"
          v-if="state.catalog.updated"
          :disabled="busy"
          @click="refresh(true)"
        >
          断开
        </button>
      </form>
      <p v-if="state.catalog.updated">
        当前目录来自 {{ state.catalog.repo }} ·
        {{ state.catalog.branch }}，更新于
        {{ new Date(state.catalog.updated).toLocaleString() }}
      </p>
      <p v-else-if="!busy">点击「刷新列表」读取目录，再选择要安装的包。</p>
    </template>
    <input
      ref="search"
      v-model="query"
      class="search"
      type="search"
      aria-label="检索工坊"
      :placeholder="'搜索' + types[category] + '名称、作者、标签或 ID'"
    />
    <details
      v-if="
        category === 'skill' && platform.length && (!online || query.trim())
      "
      :key="'platform-' + query"
      :open="!!query.trim()"
      class="fold"
    >
      <summary>平台技能 · {{ platform.length }} · 已内置</summary>
      <p v-if="platform.some((s) => s.id === 'search_web')">
        联网检索由角色按需调用。请在
        <RouterLink to="/settings/llm/management/general"
          >天理 → 管理模型</RouterLink
        >
        配置支持联网搜索的服务。可以说「帮我上网查一下今天的科技新闻」。
      </p>
      <div class="platform">
        <span v-for="s in platform" :key="s.id"
          >{{ s.title }} <small>{{ s.id }}</small></span
        >
      </div>
    </details>
    <div ref="previewPanel" class="preview" v-if="pending">
      <strong>{{ pending.name }} · v{{ pending.version }}</strong>
      <small
        >{{ pending.id }}
        {{ known ? " · 已安装 v" + known.version : "" }}</small
      >
      <p>{{ pending.description || manifest?.description }}</p>
      <small
        v-for="b in manifest?.menu ?? pending.menu"
        :key="b.category + b.label"
        >对话页 · {{ menuGroups[b.category] }} → {{ b.label }}</small
      >
      <small v-if="manifest?.author">作者 · {{ manifest.author }}</small>
      <p v-if="pending.scope">
        {{ scopes[pending.scope] }} ·
        {{ pending.permissions?.map((k) => rights[k] ?? k).join("、") }}
      </p>
      <details v-if="pending.body">
        <summary>查看扩展代码</summary>
        <pre>{{ pending.body }}</pre>
      </details>
      <p
        v-if="
          Array.isArray(pending.steps) &&
          pending.steps.some((s) => s?.op === 'llm')
        "
      >
        使用{{
          pending.steps.find((s) => s?.op === "llm")?.model === "soul"
            ? "灵魂"
            : "天理"
        }}模型，调用时可能产生费用。
      </p>
      <p v-if="pending.entry === 'activity'">
        安装时会自动补齐目录中的素材依赖。本地可同时选择技能和素材文件。
      </p>
      <details v-if="pending.entry === 'activity'">
        <summary>查看规则与分析程序</summary>
        <pre>{{ pending.rules }}</pre>
        <pre>{{ pending.analyze }}</pre>
      </details>
      <small v-for="(ver, key) in pending.requires" :key="key"
        >依赖 {{ key }} ≥ {{ ver }}</small
      >
      <small
        >请只安装可信来源的功能。组合技能可按声明调用联网搜索、天气或视频服务。</small
      >
      <div class="actions">
        <button
          class="btn primary"
          :disabled="busy"
          @click="
            change({
              module: pending,
              assets: localAssets,
              manifest: online ? undefined : manifest,
              origin: online ? state.catalog.updated : undefined,
            })
          "
        >
          {{ known ? "检查并升级" : "安装并启用" }}</button><button
          class="btn"
          @click="pending = undefined"
        >
          取消
        </button>
      </div>
    </div>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <p v-if="note" role="status" class="good">{{ note }}</p>
    <template v-if="category === 'runtime'">
      <div class="bar">
        <p>
          功能首次使用时自动准备，同一版本只下载一次。只使用工作台认可的官方发行文件。
        </p>
        <button class="btn" :disabled="busy" @click="load(true)">
          <RefreshCw />刷新状态
        </button>
      </div>
      <p v-if="!runtimeRows.length">
        {{
          query
            ? "没有匹配的运行环境。"
            : "当前目录没有匹配的官方运行环境。可在本地查看随工作台提供的版本。"
        }}
      </p>
      <article class="runtime-row" v-for="row in runtimeRows" :key="row.id">
        <Cpu class="symbol" />
        <div class="detail">
          <strong>{{ row.name }}</strong><small>v{{ row.version }}</small>
          <small class="id">{{ row.id }}</small>
          <p>{{ row.description }}</p>
          <small v-for="(ver, id) in row.requires" :key="id"
            >依赖 {{ id }} ≥ {{ ver }}</small
          >
          <small v-if="row.error" class="error">{{ row.error }}</small>
          <small v-else-if="row.bytes"
            >还需下载 {{ (row.bytes / 1048576).toFixed(1) }} MB</small
          >
        </div>
        <span v-if="row.available" class="good">{{
          row.system ? "系统预装" : "已就绪"
        }}</span>
        <button
          v-else
          class="btn"
          :disabled="busy || row.loading"
          @click="prepareRuntime(row)"
        >
          {{ row.loading ? "准备中" : row.error ? "重试" : "提前安装" }}
        </button>
      </article>
    </template>
    <template v-else-if="online">
      <p
        v-if="
          state.catalog.updated &&
          !listings.length &&
          !(category === 'skill' && query.trim() && platform.length)
        "
      >
        {{
          query || forOwner
            ? "没有匹配的项目。"
            : "这个仓库还没有发布" + types[category] + "。"
        }}
      </p>
      <details
        v-for="group in grouped(listings)"
        :key="group.name + query"
        open
        class="fold"
      >
        <summary>{{ group.name }} · {{ group.entries.length }}</summary>
        <article v-for="row in group.entries" :key="row.id">
          <component :is="assetIcons[category]" class="symbol" />
          <div class="detail">
            <strong>{{ row.name }}</strong>
            <small>{{
              (row.worlds ?? ["2d"]).join(" / ").toUpperCase()
            }}</small>
            <small>v{{ row.version }}</small
            ><small class="id" v-if="!row.id.startsWith('learned.')">{{
              row.id
            }}</small
            ><small v-else :title="row.id">已学技能</small>
            <small v-if="row.author">{{ row.author }}</small>
            <small v-if="row.size">{{ packageSize(row) }}</small>
            <p>{{ row.description }}</p>
            <small v-if="row.type === 'story'"
              >安装时补齐世界和场景，进度按存档保存。</small
            >
            <small v-if="row.type === 'collection'"
              >一键安装整合包所需的角色、皮肤、服装和配饰。</small
            >
            <small v-if="row.tags?.length" class="tags">{{
              row.tags.join(" · ")
            }}</small>
            <small v-if="row.type === 'world'"
              >{{ Object.keys(row.requires ?? {}).length }} 个配套场景 ·
              安装时自动补齐</small
            >
            <small v-if="row.worldId"
              >所属世界 · {{ worldName(row.worldId) }}</small
            >
            <small v-if="row.scene">{{ sceneSummary(row.scene) }}</small>
          </div>
          <button
            v-if="importing === row.id"
            type="button"
            class="btn"
            disabled
          >
            正在导入…
          </button>
          <button
            v-else-if="characterPicker"
            class="btn primary"
            :disabled="busy"
            @click="importListing(row)"
          >
            <Plus />导入到通讯录
          </button>
          <button
            v-else-if="forOwner && wardrobeType(row.type)"
            class="btn"
            :disabled="busy"
            @click="importListing(row)"
          >
            导入到衣橱
          </button>
          <button
            v-else
            class="btn"
            :disabled="
              busy ||
              actionFor(row) === '本地版本较新' ||
              (!['collection', 'world', 'story'].includes(row.type) &&
                actionFor(row) === '已安装')
            "
            @click="importListing(row)"
          >
            {{
              ["collection", "world", "story"].includes(row.type) &&
              actionFor(row) !== "本地版本较新"
                ? actionFor(row) === "已安装"
                  ? "同步依赖"
                  : actionFor(row) === "更新"
                    ? "更新"
                    : "一键安装"
                : actionFor(row)
            }}
          </button>
        </article>
      </details>
    </template>
    <template v-else-if="category === 'capability'">
      <p>
        这里列出从市场安装的基础补丁。可在<RouterLink to="/settings/checkpoints"
          >基础能力</RouterLink
        >查看内置流程和版本记录。
      </p>
      <details v-if="patches.length" class="fold" :key="query" open>
        <summary>已启用 · {{ patches.length }}</summary>
        <article v-for="row in patches" :key="row.id">
          <SlidersHorizontal class="symbol" />
          <div class="detail">
            <strong>{{ row.name }}</strong>
            <small>{{
              (row.worlds ?? ["2d"]).join(" / ").toUpperCase()
            }}</small><small
              >v{{ row.version }} · {{ row.author || "本地导入" }}</small
            ><small class="id">{{ row.id }}</small>
            <p>{{ row.description }}</p>
            <small v-for="(v, id) in row.requires" :key="id"
              >依赖 {{ id }} ≥ {{ v }}</small
            >
          </div>
          <button
            class="btn"
            :disabled="busy"
            @click="patch({ id: row.id, remove: true })"
          >
            卸载
          </button>
        </article>
      </details>
      <p v-else>{{ query ? "没有匹配的补丁。" : "尚未安装市场补丁。" }}</p>
    </template>
    <template
      v-else-if="
        category === 'character' ||
        category === 'skin' ||
        category === 'world' ||
        category === 'story' ||
        category === 'scene' ||
        wardrobeType(category)
      "
    >
      <p v-if="category === 'story'">
        在对应世界的「世界设置 →
        故事演绎」中开始。安装或更新不会改动正在进行的故事。
      </p>
      <template v-if="category === 'world'">
        <p>
          世界包定义世界观、规则和地图。在线安装自动补齐配套场景，本地可同时选择世界包和场景文件。存档保存在本机。
        </p>
      </template>
      <template v-if="category === 'scene'">
        <div class="bar scene-bar">
          <h3>世界场景 · {{ assets.length }}</h3>
          <label class="scene-filter"
            >所属世界<select v-model="filterWorld">
              <option value="">全部世界</option>
              <option
                v-for="p in state.universe?.packs"
                :key="p.id"
                :value="p.id"
              >
                {{ p.name }}
              </option>
            </select></label
          >
        </div>
        <p>场景按世界加载，同一世界的角色共享场景。住宅按住户保留布局。</p>
        <template
          v-if="
            (!filterWorld || filterWorld === state.universe?.current.id) &&
            existingScenes.length
          "
        >
          <h3>{{ state.universe?.current.name }} · 自建场景</h3>
          <article v-for="s in existingScenes" :key="s.id">
            <img
              class="scene-thumb"
              alt=""
              loading="lazy"
              :src="
                '/api/workshop/preview?location=' + encodeURIComponent(s.id)
              "
            />
            <div class="detail">
              <strong>{{ s.name }}</strong>
              <p>{{ s.description }}</p>
              <small>{{ sceneSummary(s.scene) }}</small>
            </div>
            <button class="btn" :disabled="busy" @click="chooseScene(s.id)">
              <Download />打包导出
            </button>
          </article>
        </template>
      </template>
      <p v-if="!assets.length">
        还没有安装{{
          types[category]
        }}包。可从在线目录获取，也可以导入本地工坊包。
      </p>
      <p v-if="wardrobeType(category)">
        选择已有角色加入衣橱，保留当前穿搭。卸载下载包不会移除已收藏的衣物。
      </p>
      <details v-if="category === 'outfit' && state.outfits.length">
        <summary>从个人衣橱导出服装包</summary>
        <form @submit.prevent>
          <label
            >角色<select v-model="owner" @change="outfitSource = ''">
              <option v-for="p in state.profiles" :key="p.id" :value="p.id">
                {{ p.name }}
              </option>
            </select></label
          >
          <label
            >服装<select v-model="outfitSource">
              <option disabled value="">选择穿搭</option>
              <option
                v-for="o in state.outfits.filter((o) => o.owner === owner)"
                :key="o.id"
                :value="o.id"
              >
                {{ o.id.startsWith("3d:") ? "3D" : "2D" }} · {{ o.name }}
              </option>
            </select></label
          >
          <label
            >包 ID<input
              v-model.trim="assetId"
              placeholder="author.outfit" /></label
          ><label>版本<input v-model.trim="assetVersion" /></label>
          <a
            class="btn"
            v-if="outfitSource && assetId && assetVersion"
            :href="outfitUrl"
            download
            ><Download />导出服装</a
          >
        </form>
        <p>
          仅导出所选形象的穿搭和配套素材，分享前请核对参考图。接收方需要对应的角色和皮肤。
        </p>
      </details>
      <p v-if="category === 'skin'">
        进入对应角色的对话页，在「角色 → 切换皮肤」中使用。不会新建联系人。
      </p>
      <article v-for="a in assets" :key="a.id">
        <component :is="assetIcons[a.type]" class="symbol" />
        <div class="detail">
          <strong>{{ a.name }}</strong>
          <small>{{ (a.worlds ?? ["2d"]).join(" / ").toUpperCase() }}</small>
          <small>v{{ a.version }}</small
          ><small class="id">{{ a.id }}</small>
          <small v-if="a.author">{{ a.author }}</small>
          <p>{{ a.description }}</p>
          <small v-if="a.worldId">所属世界 · {{ worldName(a.worldId) }}</small>
          <template v-if="a.type === 'world'">
            <small
              >{{ Object.keys(a.requires ?? {}).length }} 个配套场景 ·
              {{
                state.universe?.saves.filter((s) => s.worldId === a.id)
                  .length ?? 0
              }}
              个存档</small
            >
            <small v-if="state.universe?.current.id === a.id"
              >当前存档 · {{ state.universe.current.saveName }}</small
            >
            <details>
              <summary>世界设定与场景</summary>
              <p>{{ a.world?.setting }}</p>
              <p v-for="rule in a.world?.rules" :key="rule">{{ rule }}</p>
              <div
                v-for="scene in state.assets.filter(
                  (p) => p.type === 'scene' && p.worldId === a.id,
                )"
                :key="scene.id"
              >
                {{ scene.name }} · {{ scene.worlds?.[0]?.toUpperCase() }}
              </div>
            </details>
          </template>
          <small v-if="a.scene">{{ sceneSummary(a.scene) }}</small>
        </div>
        <button
          v-if="characterPicker"
          class="btn primary"
          :disabled="busy"
          @click="importListing(a)"
        >
          <Plus />导入到通讯录
        </button>
        <div v-else class="actions">
          <RouterLink
            v-if="a.type === 'world' || a.type === 'story'"
            class="btn"
            to="/world?panel=settings"
            >{{ a.type === "story" ? "故事演绎" : "管理存档" }}</RouterLink
          >
          <template v-if="wardrobeType(category)">
            <select
              v-if="category === 'collection' || matchesOwner(a).length"
              :value="targetOwner(a)"
              :aria-label="'接收' + a.name + '的角色'"
              @change="
                selection[a.id] = ($event.target as HTMLSelectElement).value
              "
            >
              <option
                v-for="target in matchesOwner(a)"
                :key="target.id"
                :value="target.id"
              >
                {{ target.name
                }}{{
                  matchesOwner(a).length > 1
                    ? " · " + target.id.slice(0, 6)
                    : ""
                }}
              </option>
              <option v-if="category === 'collection'" value="">
                新建角色
              </option>
            </select>
            <button
              v-if="targetOwner(a) || category === 'collection'"
              class="btn"
              :disabled="busy"
              @click="applyPack(a)"
            >
              <Plus />{{ targetOwner(a) ? "加入衣橱" : "新建并装齐" }}
            </button>
            <small v-else>请先导入对应角色</small>
          </template>
          <button
            v-if="category === 'character'"
            class="btn"
            :disabled="busy"
            @click="assetAction(a.id, 'use')"
          >
            <Plus />加入通讯录
          </button>
          <a
            class="btn"
            :href="'/api/workshop/share?installed=' + encodeURIComponent(a.id)"
            download
            ><Download />导出</a
          >
          <button
            class="btn"
            :disabled="busy"
            :aria-label="'卸载' + a.name"
            title="卸载"
            @click="assetAction(a.id, 'remove')"
          >
            <Trash2 />
          </button>
        </div>
      </article>
      <details
        v-if="
          !characterPicker && (category === 'scene' || category === 'character')
        "
        ref="exportPanel"
      >
        <summary>将已有{{ types[category] }}导出为工坊包</summary>
        <p v-if="category === 'character'">
          包含角色设定、形象、衣橱和音色。聊天、记忆和场景不随包分享。发布前请核对设定和音色授权。
        </p>
        <p v-else>导出当前世界的自建场景，场景包保留所属世界标识。</p>
        <form @submit.prevent="share">
          <label v-if="category === 'character'"
            >角色<select v-model="owner" required>
              <option v-for="p in state.profiles" :key="p.id" :value="p.id">
                {{ p.name }}
              </option>
            </select></label
          >
          <template v-else>
            <label
              >场景<select v-model="location" required>
                <option disabled value="">
                  {{ scenes.length ? "选择场景" : "尚无可导出场景" }}
                </option>
                <option v-for="s in scenes" :key="s.id" :value="s.id">
                  {{ s.name }}
                </option>
              </select></label
            >
          </template>
          <label
            >唯一 ID<input
              v-model.trim="assetId"
              required
              pattern="[a-z][a-z0-9\-]*(\.[a-z][a-z0-9\-]*)+"
              placeholder="alice.scene.garden"
          /></label>
          <label
            >版本号<input
              v-model.trim="assetVersion"
              required
              pattern="[0-9]+\.[0-9]+\.[0-9]+"
          /></label>
          <button
            class="btn"
            :disabled="
              busy ||
              (category === 'character' && !owner) ||
              (category === 'scene' && !scenes.some((s) => s.id === location))
            "
          >
            <Download />导出{{ types[category] }}包
          </button>
        </form>
        <div v-if="category === 'scene' && selectedScene" class="preview">
          <strong>{{ selectedScene.name }}</strong>
          <p>{{ selectedScene.description }}</p>
          <small>{{ sceneSummary(selectedScene.scene) }}</small>
        </div>
      </details>
    </template>
    <template v-else>
      <details v-if="category === 'skill'">
        <summary>让天理开发扩展</summary>
        <form v-if="state.canDevelop" @submit.prevent="develop" class="author">
          <label
            >功能 ID<input
              v-model.trim="draft.id"
              required
              placeholder="作者.功能"
          /></label>
          <label
            >可用范围<select v-model="draft.scope">
              <option v-for="(label, k) in scopes" :value="k" :key="k">
                {{ label }}
              </option>
            </select></label
          >
          <label
            >开发类型<select v-model="draft.mode">
              <option value="extension">通用扩展</option>
              <option value="activity">双人棋盘互动与素材</option>
            </select></label
          >
          <label v-if="draft.mode === 'activity'"
            >素材 ID<input
              required
              v-model.trim="draft.assetId"
              placeholder="alice.board-theme"
          /></label>
          <label class="goal"
            >用途和行为<textarea
              v-model.trim="draft.goal"
              required
              maxlength="2000"
              rows="3"
              placeholder="描述触发时机、需要记录的状态、角色能感受到的变化。"
            />
          </label>
          <small
            >会发送需求和同 ID
            的现有扩展源码，最多请求三次自进化模型。通过检查后自动安装。</small
          >
          <button :disabled="busy" class="btn primary">生成并检验</button>
        </form>
        <RouterLink v-else to="/settings/llm/management/evolution"
          >请先启用自进化模型</RouterLink
        >
        <p v-for="trial in state.trials.slice(0, 8)" :key="trial.seq">
          {{ trial.id }} · 第 {{ trial.attempt }} 次 ·
          {{ trial.status === "passed" ? "已通过" : trial.reason }}
        </p>
      </details>
      <p v-if="!query && !installed.length">
        还没有安装{{ types[category] }}，可以导入本地包或浏览在线目录。
      </p>
      <p v-if="query && !installed.length && !platform.length">
        没有匹配的技能。
      </p>
      <details
        class="fold"
        v-for="group in grouped(installed)"
        :key="group.name + query"
        open
      >
        <summary>{{ group.name }} · {{ group.entries.length }}</summary>
        <article class="skill-row" v-for="item in group.entries" :key="item.id">
          <div class="skill-icon">
            <component :is="icons[item.entry] || Boxes" />
          </div>
          <div class="detail">
            <strong class="skill-name">{{ item.name }}</strong><small>{{
              (item.worlds ?? ["2d"]).join(" / ").toUpperCase()
            }}</small>
            <div class="skill-meta">
              <span v-if="item.active" class="ready">可用</span>
              <span v-else-if="!item.enabled">已停用</span>
              <span class="origin">{{
                item.scope
                  ? scopes[item.scope]
                  : item.source
                    ? "已学技能"
                    : item.builtin
                      ? "内置技能"
                      : "导入技能"
              }}</span>
              <span>v{{ item.version }}</span
              ><span v-if="item.author">{{ item.author }}</span>
              <span v-if="item.events">{{
                [
                  item.events.includes("invoke") ? "工具" : "",
                  item.events.includes("onTick") ? "定时系统" : "",
                  item.permissions?.includes("senses") ? "感知" : "",
                  item.permissions?.includes("render") ? "特效" : "",
                  item.events.some((k) => !["invoke", "onTick"].includes(k))
                    ? "事件响应"
                    : "",
                ]
                  .filter(Boolean)
                  .join(" · ")
              }}</span>
            </div>
            <p v-if="item.description">{{ item.description }}</p>
            <small v-for="b in item.menu" :key="b.category + b.label"
              >对话页 · {{ menuGroups[b.category] }} → {{ b.label }}</small
            >
            <small v-for="(ver, id) in item.requires" :key="id"
              >依赖 {{ id }} ≥ {{ ver }}</small
            >
            <RouterLink
              v-if="
                item.enabled &&
                item.need &&
                !item.active &&
                !item.reason.startsWith('依赖')
              "
              :to="item.need === 'video' ? paths.watch : paths[item.need]"
              >{{ item.reason }} →</RouterLink
            >
            <small v-else-if="item.enabled && item.reason">{{
              item.reason
            }}</small>
          </div>
          <div class="actions">
            <RouterLink
              v-if="item.active && item.entry === 'live_adapter'"
              to="/live"
              >进入直播间</RouterLink
            >
            <RouterLink
              v-if="item.active && item.need"
              :to="item.need === 'video' ? paths.watch : paths[item.need]"
              >模型设置</RouterLink
            >
            <button
              class="btn"
              :disabled="busy"
              @click="change({ id: item.id, enabled: !item.enabled })"
            >
              {{ item.enabled ? "停用" : "启用" }}
            </button>
            <button
              v-if="
                ![
                  'activity',
                  'asset',
                  'display',
                  'publication',
                  'live_adapter',
                  'camera',
                ].includes(item.entry)
              "
              class="btn"
              :disabled="busy"
              @click="configure(item.id)"
            >
              <SlidersHorizontal />配置
            </button>
            <button
              class="btn"
              :disabled="busy"
              @click="download({ id: item.id })"
            >
              <Download />导出
            </button>
            <button
              class="btn"
              :disabled="busy"
              :aria-label="'卸载' + item.name"
              title="卸载"
              @click="change({ id: item.id, remove: true })"
            >
              <Trash2 />
            </button>
          </div>
          <div class="editor preview" v-if="editor && editor.id === item.id">
            <small class="id">{{ item.id }}</small>
            <p v-if="item.usage">{{ item.usage }}</p>
            <details v-if="item.body">
              <summary>权限、事件与程序</summary>
              <p>
                {{ item.permissions?.map((k) => rights[k]).join("、") }} ·
                {{ item.events?.join("、") }}
              </p>
              <pre>{{ item.body }}</pre>
            </details>
            <label
              >{{ item.name }} · 独立配置
              <textarea v-model="editor.text" rows="6" spellcheck="false" />
            </label>
            <p v-if="item.entry === 'sing'">
              style 可选 auto、gentle、bright 或 soft。
            </p>
            <p v-if="item.entry === 'compose'">prefix 会加在配乐描述前。</p>
            <p v-if="item.entry === 'watch_video'">
              未指定观看重点时使用 question。
            </p>
            <p>
              仅供该功能使用，升级和重新安装后保留。内容可能发送给模型或工具，请勿填写密钥。
            </p>
            <details>
              <summary>查看通用设置（只读）</summary>
              <pre>{{ JSON.stringify(editor.general, null, 2) }}</pre>
            </details>
            <details>
              <summary>查看模型状态（只读）</summary>
              <pre>{{ JSON.stringify(editor.models, null, 2) }}</pre>
            </details>
            <div class="actions">
              <button
                class="btn primary"
                :disabled="busy"
                @click="configure(item.id, 'save')"
              >
                保存配置
              </button>
              <button
                class="btn"
                :disabled="busy"
                @click="configure(item.id, 'reset')"
              >
                恢复默认
              </button>
              <button class="btn" :disabled="busy" @click="editor = undefined">
                关闭
              </button>
            </div>
          </div>
        </article>
      </details>
      <details v-if="category === 'skill' && state.learned.length">
        <summary>将已学技能导出为功能包</summary>
        <form @submit.prevent="download({ source, id: moduleId, version })">
          <label
            >技能<select v-model="source">
              <option :value="0" disabled>选择技能</option>
              <option v-for="v in state.learned" :key="v.id" :value="v.id">
                {{ v.title }}
              </option>
            </select></label
          >
          <label
            >功能 ID<input
              v-model.trim="moduleId"
              required
              placeholder="作者.功能，例如 alice.weather"
          /></label>
          <label>版本号<input v-model.trim="version" required /></label>
          <button class="btn" :disabled="busy || !source">
            <Download />导出功能包
          </button>
        </form>
      </details>
      <details>
        <summary>基础能力与版本规则</summary>
        <p>
          对话循环、记忆、角色渲染、权限和数据存储始终由工作台提供。没有基础补丁时使用内置流程。
        </p>
        <p>
          同一 ID
          只有一个安装位置。高版本升级并保留启停状态，相同版本跳过，内容冲突或低版本会被拒绝。工坊功能独立管理，切换基础能力版本不会改变已安装的功能。
        </p>
      </details>
    </template>
  </section>
</template>
<style scoped>
.workshop.compact {
  padding: 0;
  margin: 0;
  background: transparent;
  border: none;
}
.compact .source {
  margin-top: 12px;
  overflow-wrap: anywhere;
}
.search {
  width: 100%;
  margin: 16px 0;
  box-sizing: border-box;
}
.fold > summary {
  color: var(--accent);
  font-weight: 600;
}
.fold[open] > summary {
  margin-bottom: 14px;
}
.fold article:last-child {
  padding-bottom: 0;
}

.workshop {
  padding: clamp(18px, 3vw, 32px);
}
.bar,
article,
.actions,
form {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.bar,
article {
  justify-content: space-between;
}
h2 {
  margin: 0;
}
h3 {
  margin: 28px 0 8px;
}
article,
details {
  padding: 18px 0;
  border-top: 1px solid var(--line);
}
.detail {
  flex: 1 1 220px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.runtime-row .detail > strong {
  margin-right: 10px;
}
.runtime-row .detail > small:not(:first-of-type) {
  display: block;
}
.symbol {
  color: var(--accent);
  width: 26px;
  align-self: flex-start;
}
small,
p {
  color: var(--muted);
  line-height: 1.6;
}
small {
  display: inline-block;
  margin: 0 6px 0 0;
}
p {
  margin: 6px 0;
  font-size: 14px;
}
.tags {
  display: block;
}
.id {
  display: block;
  font-family: monospace;
}
a,
.good {
  color: var(--accent);
  font-size: 14px;
}
.error {
  color: #ffab9a;
}
.actions {
  gap: 8px;
}
.btn {
  font-size: 14px;
  padding: 9px 13px;
}
.btn svg {
  width: 16px;
  height: 16px;
}
.preview {
  background: #ffffff09;
  border: 1px solid var(--line);
  padding: 16px;
  border-radius: 15px;
  margin-top: 16px;
}
.preview .actions,
form {
  margin-top: 14px;
}
input[hidden] {
  display: none;
}
summary {
  cursor: pointer;
}
form {
  align-items: flex-end;
}
label {
  flex: 1 1 160px;
  display: grid;
  gap: 6px;
}
.tabs {
  margin: 20px 0;
}
.branch {
  flex: 0 1 125px;
}
.editor {
  flex: 1 1 100%;
  min-width: 0;
}
textarea,
pre {
  font: 14px/1.6 monospace;
  overflow: auto;
}
textarea {
  background: #111225;
  color: inherit;
  padding: 12px;
  border-radius: 12px;
  border: 1px solid var(--line);
  resize: vertical;
  width: 100%;
  box-sizing: border-box;
}
label,
input {
  min-width: 0;
}
.kinds {
  border-bottom: 1px solid var(--line);
  gap: 16px;
  margin: 0 0 18px;
}
.kinds .btn {
  background: none;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  color: var(--muted);
  padding: 10px 4px;
}
.kinds .btn[aria-pressed="true"] {
  color: var(--accent);
  border-color: var(--accent);
}
.owner {
  max-width: 280px;
  margin: 16px 0;
}
.scene-bar {
  margin: 22px 0 14px;
}
.scene-bar h3 {
  margin: 0;
}
.scene-filter {
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  gap: 12px;
  color: var(--muted);
  font-size: 14px;
}
.scene-filter select {
  width: auto;
  min-width: 120px;
  max-width: 200px;
}
.scene-thumb {
  width: clamp(96px, 12vw, 152px);
  aspect-ratio: 3/2;
  object-fit: cover;
  border-radius: 12px;
}
.workshop {
  container-type: inline-size;
}
.skill-row {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) auto;
  column-gap: 16px;
  align-items: center;
  padding: 21px 0;
}
.skill-icon {
  align-self: start;
  display: grid;
  place-items: center;
  height: 38px;
  border-radius: 12px;
  background: #ffd6ab10;
  color: var(--accent);
}
.skill-icon svg {
  width: 20px;
  height: 20px;
}
.skill-name {
  display: block;
  font-size: 16px;
  line-height: 1.5;
  text-wrap: pretty;
}
.skill-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-top: 6px;
  font-size: 12px;
  line-height: 20px;
  color: var(--muted);
}
.skill-meta .ready {
  color: #a6ddc1;
  display: inline-flex;
  gap: 6px;
  align-items: center;
}
.ready::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.origin {
  padding: 0 7px;
  border-radius: 6px;
  background: #ffffff0c;
}
.skill-row p {
  margin: 7px 0 0;
  font-size: 13px;
}
.skill-row .editor {
  grid-column: 2/-1;
  margin: 0;
}
.skill-row .actions {
  justify-content: flex-end;
}
.skill-row .btn {
  padding: 8px 10px;
  font-size: 13px;
  gap: 6px;
}
.skill-row .id {
  margin-bottom: 10px;
}
@container (max-width:780px) {
  .skill-row {
    grid-template-columns: 38px minmax(0, 1fr);
  }
  .skill-row > .actions {
    grid-column: 2/-1;
    justify-content: flex-start;
  }
}
@container (max-width:440px) {
  .skill-row {
    column-gap: 10px;
    grid-template-columns: 32px minmax(0, 1fr);
  }
  .skill-icon {
    height: 32px;
  }
  .skill-row > .actions,
  .skill-row .editor {
    grid-column: 1/-1;
  }
  .skill-row > .actions {
    gap: 6px;
  }
  .skill-row .btn {
    padding: 7px 9px;
  }
}
.skill-row > .actions {
  align-self: center;
  gap: 8px;
}
.skill-row > .actions .btn {
  height: 38px;
  min-width: 62px;
}
.skill-row > .actions .btn[title] {
  min-width: 38px;
  padding: 8px;
}
.skill-row > .actions a {
  align-self: center;
}
.skill-row .detail p {
  margin: 6px 0 0;
}
.skill-row .skill-icon {
  margin-top: 2px;
}
.workshop .detail strong + small {
  margin-left: 8px;
}
@container (max-width:440px) {
  .workshop .skill-row > .actions {
    gap: 6px;
  }
  .workshop .skill-row > .actions .btn {
    min-width: 0;
  }
}
.author .goal {
  flex-basis: 100%;
}
.author small {
  flex: 1 1 280px;
}
.platform {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
  gap: 9px 20px;
  font-size: 14px;
}
.platform small {
  font-size: 11px;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
