<script setup lang="ts">
import { computed } from "vue";
const props = defineProps<{ seconds: number; disabled: boolean }>();
const emit = defineEmits<{ change: [seconds: number] }>();
const options = computed(() =>
  [...new Set([1, 5, 10, 15, 30, 60, 120, 300, 600, props.seconds])].sort(
    (a, b) => a - b,
  ),
);
</script>
<template>
  <div class="interval">
    <label>
      空闲思考最短间隔
      <select
        :value="seconds"
        :disabled="disabled"
        @change="
          emit('change', Number(($event.target as HTMLSelectElement).value))
        "
      >
        <option v-for="n in options" :key="n" :value="n">
          {{ n % 60 ? n + " 秒" : n / 60 + " 分钟" }}
        </option>
      </select>
    </label>
    <small v-if="seconds < 15">间隔较短，可能频繁调用模型并增加费用。</small>
  </div>
</template>
<style scoped>
.interval label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.interval select {
  width: 7.4em;
  padding: 8px 30px 8px 11px;
}
.interval small {
  display: block;
  margin-top: 6px;
  color: var(--accent);
}
</style>
