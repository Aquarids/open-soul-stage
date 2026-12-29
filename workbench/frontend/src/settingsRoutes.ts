export const paths = {
  evolution: "/settings/llm/management/evolution",
  management: "/settings/llm/management/general",
  image: "/settings/llm/management/image",
  vision: "/settings/llm/management/vision",
  audio: "/settings/llm/management/audio",
  video: "/settings/llm/management/video",
  soul: "/settings/llm/soul/chat",
  sight: "/settings/llm/soul/vision",
  hearing: "/settings/llm/soul/audio",
  watch: "/settings/llm/soul/video",
  reflex: "/settings/llm/soul/reflex",
  speech: "/settings/llm/soul/speech",
  music: "/settings/llm/soul/music",
} as const;
export type ModelSlot = keyof typeof paths;
export const modelRoutes = (Object.keys(paths) as ModelSlot[]).map((slot) => ({
  path: paths[slot],
  component: () => import("./Settings.vue"),
  props: { slot },
}));
