<script setup lang="ts">
const stars = Array.from({ length: 112 }, () => ({
  left: Math.random() * 100 + '%', top: Math.random() * 100 + '%',
  animationDuration: 3 + Math.random() * 5 + 's', animationDelay: -Math.random() * 8 + 's',
}))
</script>

<template>
  <i v-for="(style, i) in stars" :key="i" :style="style"></i>
</template>
