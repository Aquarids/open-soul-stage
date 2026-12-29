<script setup lang="ts">
import { defineAsyncComponent, ref } from "vue";
import { X } from "lucide-vue-next";
import type { Kind } from "./marketTypes";

const Workshop = defineAsyncComponent(() => import("./Workshop.vue"));
defineProps<{ owner?: string }>();
const emit = defineEmits<{ changed: [id: string, type: Kind] }>();
const dialog = ref<HTMLDialogElement>();
const kinds = ref<Kind[]>([]);
function open(list: Kind[]) {
  kinds.value = list;
  dialog.value?.showModal();
}
defineExpose({ open });
</script>
<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      aria-label="从市场导入"
      @close="kinds = []"
      @keydown.esc.stop.prevent="dialog?.close()"
    >
      <div class="row">
        <h2>从市场导入</h2>
        <button type="button" aria-label="关闭市场" @click="dialog?.close()">
          <X :size="18" />
        </button>
      </div>
      <Workshop
        v-if="kinds.length"
        :picker-kinds="kinds"
        :for-owner="owner"
        @changed="(id, type) => emit('changed', id, type)"
      />
    </dialog>
  </Teleport>
</template>
<style scoped>
dialog {
  width: min(740px, calc(100vw - 28px));
  max-height: 85dvh;
  padding: 0 clamp(16px, 3vw, 26px) 20px;
  border: 1px solid var(--line);
  border-radius: 20px;
  color: inherit;
  background: #1a1b31;
  box-shadow: 0 24px 80px #0006;
  overscroll-behavior: contain;
}
dialog::backdrop {
  background: #08091b99;
}
.row {
  position: sticky;
  top: 0;
  z-index: 1;
  background: #1a1b31;
  padding: 18px 0 12px;
}
h2 {
  margin: 0;
  font-size: 20px;
}
.row button {
  padding: 8px;
}
</style>
