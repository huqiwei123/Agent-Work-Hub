<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next'
const zoom = defineModel<number>({ required:true })
defineProps<{ min:number; max:number }>()
</script>
<template>
  <div class="office-zoom">
    <button title="缩小" :disabled="zoom<=min" @click="zoom=Math.max(min,zoom-10)"><Minus /></button>
    <input v-model.number="zoom" aria-label="缩放" type="range" :min="min" :max="max" step="5" />
    <button title="放大" :disabled="zoom>=max" @click="zoom=Math.min(max,zoom+10)"><Plus /></button>
    <button title="还原至 100%" class="ratio" @click="zoom=100">{{ zoom }}%</button>
  </div>
</template>
<style scoped>
.office-zoom { display:flex; align-items:center; gap:4px; font-variant-numeric:tabular-nums }
.office-zoom button { display:grid; place-items:center; width:26px; height:26px; border-radius:6px }
.office-zoom button:hover:enabled { color:var(--blue); background:var(--tint) }
.office-zoom input { accent-color:var(--blue); cursor:pointer }
.office-zoom svg { width:14px; height:14px }
.office-zoom .ratio { width:44px }
@media(max-width:480px) { .office-zoom input { display:none } }
</style>
