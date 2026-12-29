<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, watch } from "vue";
import * as T from "three";
const props = defineProps<{
  cells: number[];
  size: number;
  rows: number;
  river: boolean;
  black: string;
  white: string;
  last?: number;
  accent: string;
  line: number[];
}>();
const host = ref<HTMLCanvasElement>();
let stop = () => {};
onMounted(() => {
  const size = props.size;
  const canvas = host.value!;
  const context = canvas.getContext("webgl2", { antialias: true, alpha: true });
  if (!context) return;
  const gl = new T.WebGLRenderer({
    context,
    canvas,
    antialias: true,
    alpha: true,
  });
  gl.setSize(1024, Math.round((1024 * props.rows) / size), false);
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(0, size, 0, -props.rows, 0.01, 10);
  cam.position.z = 4;
  const sun = new T.DirectionalLight(0xffeed8, 2.3);
  sun.position.set(-4, 7, 6);
  scene.add(sun, new T.AmbientLight(0xe2eaff, 1.5));
  const geometry = props.river
    ? new T.CylinderGeometry(0.451, 0.46, 0.14, 48).rotateX(Math.PI / 2)
    : new T.SphereGeometry(0.45, 32, 18);
  const mats = (props.river ? ["#bd8555"] : [props.black, props.white]).map(
    (color) => new T.MeshStandardMaterial({ color, roughness: 0.33 }),
  );
  const ring = new T.TorusGeometry(0.465, 0.036, 10, 36),
    gold = new T.MeshBasicMaterial({ color: props.accent });
  const pieces = new T.Group();
  scene.add(pieces);
  const repaint = () => gl.render(scene, cam);
  canvas.addEventListener("webglcontextrestored", repaint);
  const unwatch = watch(
    () => [props.cells, props.last, props.line],
    () => {
      pieces.clear();
      props.cells.forEach((s, i) => {
        if (!s) return;
        const o = new T.Mesh(geometry, mats[props.river ? 0 : s - 1]);
        o.position.set(0.5 + (i % size), -0.5 - Math.floor(i / size), 0);
        o.scale.z = 0.62;
        if (props.river) o.position.y -= 0.032;
        pieces.add(o);
        if (!props.river && (props.last === i || props.line.includes(i))) {
          const r = new T.Mesh(ring, gold);
          r.position.copy(o.position);
          pieces.add(r);
        }
      });
      repaint();
    },
    { deep: true, immediate: true },
  );
  stop = () => {
    canvas.removeEventListener("webglcontextrestored", repaint);
    unwatch();
    geometry.dispose();
    ring.dispose();
    gold.dispose();
    mats.forEach((m) => m.dispose());
    gl.dispose();
  };
});
onBeforeUnmount(() => stop());
</script>
<template>
  <canvas
    ref="host"
    style="
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    "
  />
</template>
