<script setup lang="ts">
import { ArrowLeft } from "lucide-vue-next";
import Workshop from "../../Workshop.vue";
</script>
<template>
  <main class="wrap page">
    <RouterLink class="back" to="/characters"><ArrowLeft />通讯录</RouterLink>
    <Workshop character-picker @imported="$router.replace('/characters')" />
  </main>
</template>
