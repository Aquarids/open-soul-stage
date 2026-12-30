<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { Clock3, Download, PenLine, X } from "lucide-vue-next";
import { savePhoto, type Photo } from "./photo";

const props = defineProps<{ photo: Photo }>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
const preview = ref<HTMLCanvasElement>();
const note = ref(props.photo.title);
const stamp = ref(props.photo.stamp);
const saving = ref(false);
const failed = ref(false);
const image = props.photo.image;
const portrait = image.width < image.height;
const [width, height] = portrait ? [1080, 1920] : [1920, 1080];
const border = 30,
  foot = 122,
  margin = 24;
const scale = Math.min(
  (width - 2 * (margin + border)) / image.width,
  (height - 2 * margin - border - foot) / image.height,
);
const w = Math.round(image.width * scale),
  h = Math.round(image.height * scale);
const x = Math.round((width - w) / 2),
  y = Math.round((height - h - foot + border) / 2);
const base = document.createElement("canvas");
base.width = width;
base.height = height;

function print() {
  const ctx = base.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  const zoom = 1.3 * Math.max(width / image.width, height / image.height);
  const bw = image.width * zoom,
    bh = image.height * zoom;
  ctx.fillStyle = "#302a31";
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.filter = "blur(48px) brightness(0.65) saturate(0.72)";
  ctx.drawImage(image, (width - bw) / 2, (height - bh) / 2, bw, bh);
  ctx.restore();

  ctx.save();
  ctx.translate(x - border, y - border);
  const paperWidth = w + 2 * border,
    paperHeight = h + border + foot;
  const tint = ctx.createLinearGradient(0, 0, paperWidth, paperHeight);
  tint.addColorStop(0, "#fffef9");
  tint.addColorStop(0.56, "#fcfaf4");
  tint.addColorStop(1, "#f5f0e7");
  ctx.fillStyle = tint;
  ctx.shadowColor = "#100b1890";
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;
  ctx.fillRect(0, 0, paperWidth, paperHeight);
  ctx.shadowColor = "transparent";
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const paper = tile.getContext("2d")!;
  const grain = paper.createImageData(128, 128);
  for (let i = 3; i < grain.data.length; i += 4)
    grain.data[i] = Math.random() * 7;
  paper.putImageData(grain, 0, 0);
  ctx.fillStyle = ctx.createPattern(tile, "repeat")!;
  ctx.fillRect(0, 0, paperWidth, paperHeight);
  ctx.restore();
  ctx.drawImage(image, x, y, w, h);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#301e1229";
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
}

function write() {
  const ctx = preview.value!.getContext("2d")!;
  ctx.drawImage(base, 0, 0);
  ctx.textBaseline = "middle";
  const label = note.value.trim(),
    date = stamp.value.trim();
  const line = y + h + foot / 2 + 2;
  const stack = w < 800 && label && date;
  function ink(
    text: string,
    font: string,
    size: number,
    max: number,
    left: number,
    top: number,
  ) {
    ctx.font = size + "px " + font;
    const length = ctx.measureText(text).width;
    if (length > max)
      ctx.font = Math.max(1, Math.floor((size * max) / length)) + "px " + font;
    ctx.fillText(text, left, top, max);
  }
  ctx.textAlign = "right";
  ctx.fillStyle = "#a25b3f";
  ink(
    date,
    '"SFMono-Regular", Menlo, Consolas, monospace',
    29,
    label && !stack ? Math.min(w * 0.45, 460) : w - 20,
    x + w - 8,
    stack ? line + 26 : line,
  );
  const free = date && !stack ? w - ctx.measureText(date).width - 55 : w - 20;
  ctx.textAlign = "left";
  ctx.fillStyle = "#303243";
  ink(
    label,
    '"Kaiti SC", STKaiti, KaiTi, "Songti SC", serif',
    stack ? 38 : 46,
    free,
    x + 8,
    stack ? line - 22 : line,
  );
}
onMounted(() => {
  print();
  write();
  dialog.value!.showModal();
});
watch([note, stamp], write);

async function download() {
  if (saving.value) return;
  saving.value = true;
  failed.value = false;
  try {
    await savePhoto(preview.value!, props.photo.filename);
    dialog.value?.close();
  } catch {
    failed.value = true;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      aria-label="拍立得"
      @close="emit('close')"
      @keydown.stop
    >
      <div class="heading">
        <h2>拍立得</h2>
        <small>{{ width }} × {{ height }} · PNG</small>
        <button aria-label="关闭照片" @click="dialog?.close()"><X /></button>
      </div>
      <canvas
        ref="preview"
        :width="width"
        :height="height"
        aria-label="照片预览"
      />
      <form @submit.prevent="download">
        <label>
          <PenLine />
          <input
            v-model="note"
            aria-label="照片题字"
            maxlength="36"
            placeholder="写一句话…"
          />
        </label>
        <label>
          <Clock3 />
          <input
            v-model="stamp"
            aria-label="照片时间"
            maxlength="24"
            placeholder="拍摄时间"
          />
        </label>
        <button class="primary" :disabled="saving"><Download />保存照片</button>
      </form>
      <p v-if="failed" role="alert">保存失败，请重试。</p>
    </dialog>
  </Teleport>
</template>

<style scoped>
dialog {
  width: min(94vw, 960px);
  max-width: none;
  max-height: 95dvh;
  padding: 16px 20px 20px;
  border: 1px solid var(--line);
  border-radius: 22px;
  background: #191b31;
  color: inherit;
  box-shadow: 0 24px 80px #07081680;
}
dialog::backdrop {
  background: #080a1bc9;
  backdrop-filter: blur(8px);
}
.heading,
form,
label {
  display: flex;
  align-items: center;
  gap: 12px;
}
.heading {
  margin-bottom: 12px;
}
.heading h2 {
  font: 22px var(--serif);
}
.heading button {
  margin-left: auto;
  border: 0;
  padding: 8px;
  background: transparent;
}
.heading button:hover {
  background: var(--light);
}
canvas {
  display: block;
  margin: auto;
  width: auto;
  max-width: 100%;
  max-height: calc(90dvh - 140px);
  aspect-ratio: auto;
  object-fit: contain;
}
form {
  margin-top: 16px;
}
label {
  min-width: 0;
  flex: 1;
  gap: 9px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #111329;
  color: var(--muted);
}
label:focus-within {
  border-color: #ffd3a76e;
  color: var(--accent);
}
label + label {
  flex: 0 1 235px;
}
input {
  border: none;
  min-width: 0;
  width: 100%;
  padding: 10px 0;
  background: transparent;
}
input::placeholder {
  color: var(--muted);
}
.primary {
  white-space: nowrap;
}
p {
  margin-top: 8px;
}
@media (max-width: 680px) {
  dialog {
    padding: 12px;
  }
  form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
  }
  label:first-child {
    grid-column: 1/-1;
  }
  canvas {
    max-height: max(120px, calc(90dvh - 196px));
  }
  .primary {
    padding-inline: 10px;
  }
}
</style>
