<script setup lang="ts">
import { Settings2, Ghost, Music2, Globe2 } from "lucide-vue-next";
import { navigationFailure, retryNavigation } from "./navigation";
import { useRoute } from "vue-router";
const route = useRoute();
</script>
<template>
  <header>
    <RouterLink class="brand" to="/"
      ><img src="/soulstage-64.png" alt="" width="30" height="30" /><span
        >Soul Stage</span
      ></RouterLink
    >
    <nav>
      <RouterLink
        to="/characters"
        :class="{ active: route.path.startsWith('/characters') }"
        ><Ghost />通讯录</RouterLink
      >
      <RouterLink to="/world" :class="{ active: route.path === '/world' }"
        ><Globe2 />世界</RouterLink
      >
      <RouterLink to="/music" :class="{ active: route.path === '/music' }"
        ><Music2 />音乐库</RouterLink
      >
      <RouterLink
        to="/settings/general"
        :class="{ active: route.path.startsWith('/settings/') }"
        ><Settings2 />设置</RouterLink
      >
    </nav>
  </header>
  <div v-if="navigationFailure" role="alert" class="navigation-error">
    {{ navigationFailure }} <button @click="retryNavigation">重新打开</button>
  </div>
  <RouterView v-slot="{ Component }"
    ><Suspense
      :key="route.path.startsWith('/settings/') ? 'settings' : route.path"
      ><component :is="Component" :key="route.path" /><template #fallback
        ><main v-if="!route.path.startsWith('/settings/')" class="wrap page">
          正在读取…
        </main></template
      ></Suspense
    ></RouterView
  >
</template>

<style scoped>
.navigation-error {
  position: fixed;
  z-index: 100;
  top: 70px;
  left: 50%;
  transform: translateX(-50%);
  border-radius: 16px;
  padding: 10px 16px;
  background: #21213a;
  border: 1px solid var(--line);
}
.navigation-error button {
  background: none;
  color: var(--accent);
  border: none;
  cursor: pointer;
}
</style>
