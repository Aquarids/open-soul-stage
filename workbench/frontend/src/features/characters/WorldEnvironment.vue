<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { city, zones } from "./timeZones";
import { deviceZone, type Environment } from "./environment";
import { weatherLabels } from "./weatherLabels";
const props = defineProps<{ world: Environment }>();
const emit = defineEmits<{ changed: [] }>();
const seasonNames: Record<string, string> = {
  spring: "春天",
  summer: "夏天",
  autumn: "秋天",
  winter: "冬天",
};
type CityChoice = { id: number; name: string; region: string; zone: string };
const cityOptions = ref<CityChoice[]>([]),
  selectedCityId = ref<number>(),
  cityHint = ref("");
function clearChoice() {
  selectedCityId.value = undefined;
  cityOptions.value = [];
  cityHint.value = "";
}
function pickCity(option: CityChoice) {
  selectedCityId.value = option.id;
  weatherInput.value = option.name;
  cityOptions.value = [];
  cityHint.value = option.region;
}
const followUser = ref(true),
  weatherInput = ref(""),
  syncingWeather = ref(false);
function changeLocationMode(e: Event) {
  followUser.value = (e.target as HTMLSelectElement).value === "user";
  clearChoice();
  selectedCityId.value = followUser.value
    ? props.world.userCityId
    : props.world.followsUser
      ? undefined
      : props.world.currentCityId;
  weatherInput.value =
    (followUser.value
      ? props.world.userCity
      : props.world.followsUser
        ? ""
        : props.world.currentCity) ?? "";
}

const cityOpen = ref(false),
  error = ref("");
const mode = computed(() =>
  props.world.local
    ? "local"
    : props.world.auto
      ? "auto"
      : (props.world.nature?.sky ?? props.world.weather),
);
watch(
  () =>
    [
      props.world.currentCityId,
      props.world.followsUser,
      props.world.saveId,
    ].join(":"),
  () => {
    clearChoice();
    followUser.value = props.world.followsUser;
    selectedCityId.value = props.world.currentCityId;
    weatherInput.value = props.world.currentCity ?? "";
    cityOpen.value = !!props.world.local;
  },
  { immediate: true },
);
async function commit(command: Record<string, unknown>) {
  if (syncingWeather.value) return;
  syncingWeather.value = true;
  error.value = "";
  try {
    const response = await fetch("/api/community", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-User-Time-Zone": deviceZone(),
      },
      body: JSON.stringify({ ...command, save: props.world.saveId }),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "环境更新失败。");
    emit("changed");
  } catch (e) {
    error.value = e instanceof Error ? e.message : "环境更新失败。";
  } finally {
    syncingWeather.value = false;
  }
}
async function followCity() {
  const name = weatherInput.value.trim();
  if (!name || syncingWeather.value) return;
  if (selectedCityId.value) {
    await commit({
      op: "localWeather",
      cityId: selectedCityId.value,
      mode: followUser.value ? "user" : "independent",
    });
    cityHint.value = "";
    return;
  }
  syncingWeather.value = true;
  error.value = "";
  try {
    const r = await fetch("/api/community?cities=" + encodeURIComponent(name));
    if (!r.ok) throw Error();
    const options: CityChoice[] = await r.json();
    if (weatherInput.value.trim() !== name) return;
    cityOptions.value = options;
    cityHint.value = options.length
      ? "请选择地区，再保存位置。"
      : "没有匹配的城市，可试试英文名。";
  } catch {
    cityHint.value = "城市查询失败，请稍后再试。";
  } finally {
    syncingWeather.value = false;
  }
}
function switchWeather(e: Event) {
  const select = e.target as HTMLSelectElement,
    value = select.value;
  select.value = mode.value;
  if (value === "local") {
    cityOpen.value = true;
    if (selectedCityId.value) return followCity();
    cityHint.value = "请先搜索并选择城市。";
    return;
  }
  return commit({ op: "weather", value });
}
</script>
<template>
  <section class="world-environment">
    <div class="summary">
      <strong>世界环境</strong
      ><small
        >{{ world.nature && seasonNames[world.nature.season] }} ·
        {{ weatherLabels[world.nature?.sky ?? world.weather] }}</small
      >
    </div>
    <small>{{ world.clock.local }} · {{ world.clock.period }}</small>
    <label
      >世界时区<select
        aria-label="世界时区"
        :disabled="syncingWeather"
        :value="world.clock.override ?? ''"
        @change="
          commit({
            op: 'timezone',
            zone: ($event.target as HTMLSelectElement).value || null,
          })
        "
      >
        <option value="">
          跟随我的时区 ·
          {{ city[world.clock.userZone] ?? world.clock.userZone }}
        </option>
        <option v-for="z in zones" :key="z" :value="z">
          {{ city[z] ?? z }}
        </option>
      </select></label
    >
    <label
      >世界天气<select
        aria-label="世界天气"
        :value="mode"
        :disabled="syncingWeather"
        @change="switchWeather"
      >
        <option value="local">跟随当地天气</option>
        <option value="auto">随机变化</option>
        <option v-for="(label, id) in weatherLabels" :key="id" :value="id">
          {{ label }}
        </option>
      </select></label
    >
    <details
      :open="cityOpen"
      @toggle="cityOpen = ($event.target as HTMLDetailsElement).open"
    >
      <summary>
        天气城市 · {{ world.currentCity || "未设置"
        }}{{ world.followsUser && world.currentCity ? "（跟随我）" : "" }}
      </summary>
      <div class="city-controls">
        <select
          aria-label="世界位置模式"
          :value="followUser ? 'user' : 'independent'"
          @change="changeLocationMode"
          :disabled="syncingWeather"
        >
          <option value="user">跟随我的位置</option>
          <option value="independent">单独设置世界位置</option>
        </select>
        <small>{{
          followUser
            ? "所有跟随我的世界共用这个城市。"
            : "仅修改当前世界的天气城市。"
        }}</small>
        <form @submit.prevent="followCity" class="weather-city">
          <input
            :aria-label="followUser ? '我的城市' : '世界所在城市'"
            placeholder="输入城市名"
            maxlength="48"
            v-model="weatherInput"
            @input="clearChoice"
            :disabled="syncingWeather"
          />
          <button :disabled="syncingWeather || !weatherInput.trim()">
            {{
              syncingWeather
                ? "查询中…"
                : !selectedCityId
                  ? "搜索城市"
                  : world.local
                    ? "保存位置"
                    : "跟随当地天气"
            }}
          </button>
        </form>
        <small v-if="cityHint">{{ cityHint }}</small>
        <div v-if="cityOptions.length" class="city-results">
          <button v-for="o in cityOptions" :key="o.id" @click="pickCity(o)">
            {{ o.region }} · {{ o.zone }} · #{{ o.id }}
          </button>
        </div>
      </div>
    </details>
    <small v-if="error" role="alert">{{ error }}</small>
    <section class="local-weather" v-if="world.local">
      <template v-if="world.weatherData">
        <div>
          <strong
            >{{ world.weatherData.city }} ·
            {{ world.weatherData.label }}</strong
          ><b>{{ world.weatherData.temp }}°C</b>
        </div>
        <small
          >{{ world.weatherData.region }} · {{ world.weatherData.localTime
          }}{{ world.weatherData.stale ? " · 暂用上次数据" : "" }}</small
        >
        <small>
          <span v-if="world.weatherData.feels != null"
            >体感 {{ world.weatherData.feels }}°C　</span
          >
          <span v-if="world.weatherData.change != null">{{
            world.weatherData.change === 0
              ? "与一小时前持平"
              : "较一小时前" +
                (world.weatherData.change > 0 ? "升温" : "降温") +
                Math.abs(world.weatherData.change) +
                "°C"
          }}</span>
        </small>
        <small
          v-if="world.weatherData.low != null && world.weatherData.high != null"
          >今天 {{ world.weatherData.low }} ～
          {{ world.weatherData.high }}°C<span
            v-if="world.weatherData.windMs != null"
            >　{{ world.weatherData.direction }}风
            {{ world.weatherData.windMs }} m/s</span
          ></small
        >
        <small v-if="world.weatherData.gustMs != null"
          >阵风 {{ world.weatherData.gustMs }} m/s　湿度
          {{ world.weatherData.humidity ?? "—" }}%　云量
          {{ world.weatherData.cloud ?? "—" }}%</small
        >
        <small v-if="world.weatherData.pressureHpa != null"
          >气压 {{ world.weatherData.pressureHpa }} hPa　能见度
          {{ world.weatherData.visibilityKm ?? "—" }} km</small
        >
        <small
          v-if="
            world.weatherData.precipitationMm != null &&
            world.weatherData.intervalMinutes
          "
          >近 {{ world.weatherData.intervalMinutes }} 分钟降水
          {{ world.weatherData.precipitationMm }} mm</small
        >
        <div
          class="temps"
          v-if="world.weatherData.hours?.length"
          aria-label="未来六小时气温"
        >
          <span v-for="h in world.weatherData.hours" :key="h.time"
            >{{ h.time.slice(-5) }}<em>{{ Math.round(h.temp) }}°</em>{{ h.label
            }}<em v-if="h.rainChance != null" title="降水概率"
              >{{ h.rainChance }}%</em
            ></span
          >
        </div>
      </template>
      <small v-else>{{ world.currentCity }} · 暂时没有可用的天气数据</small>
      <small
        >气象数据来自
        <a
          href="https://open-meteo.com/"
          target="_blank"
          rel="noopener noreferrer"
          >Open-Meteo</a
        ></small
      >
    </section>

    <small>更改会同步到当前存档的所有角色和场景。</small>
  </section>
</template>
<style scoped>
.world-environment,
.city-controls {
  display: grid;
  gap: 9px;
  font-size: 13px;
  min-width: 0;
}
.world-environment {
  padding: 12px 0;
  border-block: 1px solid var(--line);
}
.city-controls {
  margin-top: 8px;
}
.world-environment label,
.summary,
.local-weather > div:not(.temps) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.world-environment label select {
  width: 72%;
  min-width: 0;
  padding-block: 7px;
  line-height: 1.5;
}
.world-environment small {
  line-height: 1.55;
  overflow-wrap: anywhere;
}
summary {
  cursor: pointer;
  color: var(--accent);
}
.weather-city input {
  margin: 0;
}
.world-environment .city-controls select {
  padding-right: 35px;
  background-color: #101226;
}
.world-environment [role="alert"] {
  color: #ffab9a;
}
.local-weather {
  display: grid;
  gap: 7px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
  min-width: 0;
}
.local-weather b {
  color: var(--accent);
  font-size: 21px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.city-results {
  max-height: 160px;
  overflow: auto;
  display: grid;
  gap: 4px;
}
.city-results button {
  text-align: left;
  white-space: normal;
  padding: 6px;
  font-size: 12px;
}
.weather-city {
  display: flex;
  gap: 8px;
}
.local-weather select,
.weather-city input {
  min-width: 0;
  width: 100%;
  padding: 8px 10px;
  border-radius: 10px;
  background-color: #101226;
  color: #fff1df;
  border: 1px solid var(--line);
}
.weather-city button {
  flex-shrink: 0;
  white-space: nowrap;
}
.local-weather .temps {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 3px;
  font-size: 11px;
  text-align: center;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.temps em {
  display: block;
  color: #ffdfbd;
  font-style: normal;
  font-size: 14px;
  padding: 4px 0;
}
</style>
