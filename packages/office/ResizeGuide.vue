<script setup lang="ts">
defineProps<{ guide?: { axis:'x'|'y'; line:number; left:number; top:number; text:string } }>()
</script>

<template>
  <div v-if="guide" class="resize-guide" :class="guide.axis">
    <i :style="guide.axis === 'y' ? {top:guide.line+'px'} : {left:guide.line+'px'}"></i>
    <output :style="{left:guide.left+'px',top:guide.top+'px'}">{{ guide.text }}</output>
  </div>
</template>

<style scoped>
.resize-guide { position:fixed; inset:0; z-index:30; pointer-events:none; color:var(--blue) }
i { position:absolute }
.y i { width:100%; border-top:1px dashed }
.x i { height:100%; border-left:1px dashed }
output { position:absolute; font-size:12px; font-variant-numeric:tabular-nums; padding:6px 10px; color:var(--ink); white-space:nowrap; border:1px solid var(--border); background:var(--paper); border-radius:7px; box-shadow:0 3px 12px #10233b22 }
</style>
