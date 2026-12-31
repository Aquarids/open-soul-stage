import { trackPresence } from "./presence";
import { installRecovery } from "./navigation";
import { modelRoutes, paths } from "./settingsRoutes";
import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import Home from "./features/home/Home.vue";
import "./style.css";

const interview = () => import("./features/characters/Interview.vue");
const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    { path: "/", component: Home },
    {
      path: "/world",
      component: () => import("./features/characters/Community.vue"),
    },
    {
      path: "/live",
      component: () => import("./features/characters/Live.vue"),
    },
    {
      path: "/music",
      component: () => import("./features/characters/MusicLibrary.vue"),
    },
    {
      path: "/characters",
      component: () => import("./features/characters/List.vue"),
    },
    { path: "/characters/new", component: interview },
    {
      path: "/characters/market",
      component: () => import("./features/characters/Market.vue"),
    },
    {
      path: "/characters/:id/chat",
      component: () => import("./features/characters/Chat.vue"),
    },
    {
      path: "/characters/:id/generation",
      component: () => import("./features/avatar/Generation.vue"),
    },
    {
      path: "/characters/:id/voice",
      component: () => import("./features/characters/VoiceSetup.vue"),
    },
    { path: "/characters/:id", component: interview },
    {
      path: "/settings",
      redirect: "/settings/general",
    },
    {
      path: "/settings/general",
      component: () => import("./Settings.vue"),
      props: { slot: "general" },
    },
    {
      path: "/settings/workshop",
      component: () => import("./Settings.vue"),
      props: { slot: "workshop" },
    },
    {
      path: "/settings/checkpoints",
      component: () => import("./Settings.vue"),
      props: { slot: "checkpoints" },
    },
    { path: "/settings/llm", redirect: paths.management },
    { path: "/settings/llm/management", redirect: paths.management },
    { path: "/settings/llm/soul", redirect: paths.soul },

    ...modelRoutes,
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
});
installRecovery(router);
trackPresence();
let configured = false;
router.beforeEach(async (to) => {
  if (configured) return;
  if (to.path.startsWith("/settings")) return;
  const setup = await fetch("/api/setup", {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  configured = setup?.ready === true;
  if (setup && !configured)
    return {
      path: setup.management ? paths.soul : paths.management,
      query: { setup: "1" },
      replace: true,
    };
});
let guard: AbortController | undefined;
router.beforeEach(async (to) => {
  guard?.abort();
  const id = to.params.id || (to.path === "/characters/new" && to.query.draft);
  if (!id || !to.path.startsWith("/characters/")) return;
  const base = "/characters/" + id;
  const current = (guard = new AbortController());
  const timeout = AbortSignal.timeout(9000);
  const signal = AbortSignal.any([timeout, current.signal]);
  try {
    let res: Response | undefined;
    for (const wait of [0, 350, 1000, 1800]) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      signal.throwIfAborted();
      res = await fetch(
        "/api/avatars/" + encodeURIComponent(String(id)) + "/voice",
        { signal, cache: "no-store" },
      ).catch(() => undefined);
      if (res && res.status < 500) break;
    }
    if (!res || res.status >= 500) throw Error("route temporarily unavailable");
    if (res.status === 404 && to.path === "/characters/new") return;
    if (!res.ok) return "/characters";
    const status = await res.json();
    if (status.confirmed)
      return to.path === base + "/chat" ? true : base + "/chat";
    if (to.path === base + "/chat" || to.path === base + "/voice") {
      if (!status.done) return base;
      if (!status.model) return base + "/generation";
      if (to.path !== base + "/voice") return base + "/voice";
    }
  } catch (err) {
    if (current.signal.aborted) return false;
    throw err;
  }
});
createApp(App).use(router).mount("#app");
