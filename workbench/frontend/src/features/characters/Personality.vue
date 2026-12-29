<script setup lang="ts">
const description = defineModel<string>({ required: true });
</script>
<template>
  <div class="description">
    <textarea
      v-model="description"
      aria-label="性格描述"
      rows="7"
      maxlength="6000"
      placeholder="刚认识的时候话很少，跟熟人却能聊到半夜。生气时会先躲起来，等心情平静了再回来把话说清楚。"
    ></textarea>
    <div class="row">
      <small>可以写写我在不同的人面前、不同心情下会有什么反应。</small
      ><small>{{ description.length }} / 6000</small>
    </div>
  </div>
</template>
<style scoped>
.description {
  width: 100%;
  text-align: left;
}
textarea {
  width: 100%;
  resize: vertical;
  display: block;
  line-height: 1.8;
  font-family: inherit;
  font-size: 16px;
  color: inherit;
  padding: 16px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: #121427;
}
.row {
  margin-top: 10px;
  align-items: start;
}
small:last-child {
  white-space: nowrap;
}
</style>
