<script setup lang="ts">
import { ref, onUnmounted } from 'vue'
const duration = ref(25),
  left = ref(1500),
  target = ref(0)
function reset(n = duration.value) {
  target.value = 0
  duration.value = n
  left.value = n * 60
}
function toggle() {
  if (!left.value) reset()
  target.value = target.value ? 0 : Date.now() + left.value * 1000
}
const tick = setInterval(() => {
  if (target.value) {
    left.value = Math.max(0, Math.ceil((target.value - Date.now()) / 1000))
    if (!left.value) target.value = 0
  }
}, 250)
onUnmounted(() => clearInterval(tick))
</script>
<template>
  <div class="standalone">
    <h1>专注时钟</h1>
    <section class="timer">
      <div class="r">
        <button
          v-for="n in [5, 15, 25, 45]"
          :key="n"
          class="btn"
          :class="{ primary: n === duration }"
          @click="reset(n)"
        >
          {{ n }} 分钟
        </button>
      </div>
      <h1>
        {{ String(Math.floor(left / 60)).padStart(2, '0') }}:{{ String(left % 60).padStart(2, '0') }}
      </h1>
      <div class="r">
        <button class="btn" @click="reset()">重置</button
        ><button class="btn primary" @click="toggle">
          {{ target ? '暂停' : !left ? '再来一次' : '开始专注' }}
        </button>
      </div>
    </section>
  </div>
</template>
