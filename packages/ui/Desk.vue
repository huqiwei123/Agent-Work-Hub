<script setup lang="ts">
import { onUnmounted, ref, type Component } from 'vue'
import { PanelLeft, PanelLeftClose } from 'lucide-vue-next'

defineProps<{ name: string; icon: Component }>()
const compact = matchMedia('(max-width: 790px)')
const open = ref(!compact.matches)
function resize() { open.value = !compact.matches }
compact.addEventListener('change', resize)
onUnmounted(() => compact.removeEventListener('change', resize))
function collapse() {
  if (compact.matches) open.value = false
}
defineExpose({ collapse })
</script>

<template>
  <div class="desk-wrap" :class="{ expanded: open }" @keydown.esc="collapse">
    <button v-if="open" class="desk-veil" aria-label="收起导航" @click="open = false" />
    <aside v-show="open" class="desk-nav">
      <div class="desk-brand line">
        <span class="desk-badge"><component :is="icon" /></span>
        <b class="grow">{{ name }}</b>
        <button class="icon-btn quiet" title="收起导航" @click="open = false"><PanelLeftClose /></button>
      </div>
      <div class="desk-nav-body"><slot name="nav" :collapse="collapse" /></div>
      <div v-if="$slots.bottom" class="desk-nav-bottom"><slot name="bottom" /></div>
    </aside>
    <main class="desk-stage">
      <header class="desk-bar line">
        <button v-show="!open" class="icon-btn" title="展开导航" @click="open = true"><PanelLeft /></button>
        <slot name="header" />
      </header>
      <slot />
    </main>
  </div>
</template>
