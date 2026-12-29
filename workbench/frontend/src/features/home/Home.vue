<script setup lang="ts">
import { ArrowRight, MoonStar } from "lucide-vue-next";
import "./night.css";
</script>
<template>
  <main class="night">
    <img class="scene" src="/summer.png" alt="窗边戴着耳机的女孩朝你微笑" />
    <div class="dust" aria-hidden="true">
      <i
        v-for="n in 15"
        :key="n"
        :style="{
          left: ((n * 37) % 96) + '%',
          top: ((n * n * 7) % 86) + 7 + '%',
          animationDelay: -n * 1.3 + 's',
        }"
      />
    </div>
    <section class="invitation">
      <div class="moon"><MoonStar /></div>
      <h1>我想给她<br />完整的一生。</h1>
      <p>起个名字，剩下的交给时间。</p>
      <div class="doors">
        <button class="adopt" @click="$router.push('/characters/new')">
          开启这一生 <ArrowRight />
        </button>
      </div>
    </section>
    <div class="whisper">还在犹豫吗？我已经泡好茶等你了。</div>
  </main>
</template>
