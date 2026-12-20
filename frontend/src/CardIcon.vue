<script setup lang="ts">
import { computed } from 'vue'
import { icon } from './store'

const props = defineProps<{ app: string; size: number }>()
// The icon mask and image must resolve from the same base in packaged builds.
const src = computed(() => new URL(icon(props.app), document.baseURI).href)
const mask = computed(() => `url("${src.value}")`)
</script>

<template>
  <span class="app-icon card-icon" :style="{ '--icon-mask': mask }">
    <img :src="src" :width="size" alt="" draggable="false" />
  </span>
</template>
