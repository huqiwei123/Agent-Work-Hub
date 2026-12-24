<script setup lang="ts">
import WindowControls from './WindowControls.vue'
import { call, setSignedOut } from './store'
import { devicePreferences } from './preferences'

devicePreferences()
</script>
<template>
  <main class="welcome">
    <header @dblclick.self="call('max')">
      <WindowControls />
    </header>
    <section>
      <img class="app-icon" src="/icon.png" width="64" alt="" />
      <h1>欢迎使用 AWH</h1>
      <p class="muted">使用当前系统用户打开本地工作空间</p>
      <button class="btn primary" @click="setSignedOut(false)">使用本机账号登录</button>
    </section>
  </main>
</template>
<style scoped>
.welcome {
  min-height: 100vh;
  background: var(--bar);
}
header {
  justify-content: flex-end;
  border: none;
}
section {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 12px;
  height: calc(100vh - 116px);
}
h1, p {
  margin: 0;
}
button {
  margin-top: 12px;
  width: 240px;
  height: 40px;
}
</style>
