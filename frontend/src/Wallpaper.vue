<script setup lang="ts">
import type { backgrounds } from './backgrounds'

defineProps<{ item: (typeof backgrounds)[number] }>()
</script>

<template>
  <img
    class="wallpaper"
    :class="{ animated: item.sky }"
    :style="{ backgroundColor: item.sky }"
    :src="item.src"
    alt=""
    draggable="false"
  />
  <span v-if="item.sky" :key="item.id" class="wallpaper-motion" aria-hidden="true">
    <svg viewBox="0 0 1536 1024" fill="#fffdf4">
      <g v-if="item.id === 'agent-air'">
        <g class="blink">
          <path fill="#8b96a5" d="M1176 586h12v20h-12zM1202 586h12v20h-12z" />
          <path d="M1178 598h8v3h-8zM1204 598h8v3h-8z" />
        </g>
        <path class="trail" d="M1312 645h44v3h-44zM1348 661h26v3h-26zM1290 679h31v3h-31z" />
      </g>
      <g v-else-if="item.id === 'agent-task'">
        <g class="blink">
          <path fill="#9a9d9b" d="M1175 586h12v20h-12zM1201 586h12v20h-12z" />
          <path d="M1177 598h8v3h-8zM1203 598h8v3h-8z" />
        </g>
        <path class="check" fill="none" stroke="#628875" stroke-width="5" d="M1163 654l10 9 18-19" />
      </g>
      <g v-else-if="item.id === 'agent-idea'">
        <g class="blink" transform="rotate(7 1192 607)">
          <path fill="#c19f8b" d="M1173 597h12v21h-12zM1199 597h12v21h-12z" />
          <path d="M1175 609h8v3h-8zM1201 609h8v3h-8z" />
        </g>
        <circle class="glow" cx="1100" cy="550" r="43" fill="#fff5bb" />
        <path class="spark" d="M1044 540h5v5h-5zM1119 502h7v7h-7zM1138 559h5v5h-5z" />
      </g>
      <g v-else-if="item.id === 'agent-orbit'">
        <g class="blink">
          <path fill="#77748f" d="M1123 548h9v17h-9zM1142 548h9v17h-9z" />
          <path d="M1124 558h7v2h-7zM1143 558h7v2h-7z" />
        </g>
        <g class="blink" style="animation-delay: -2.7s">
          <path fill="#77748f" d="M1226 548h10v17h-10zM1245 548h10v17h-10z" />
          <path d="M1227 558h7v2h-7zM1247 558h7v2h-7z" />
        </g>
        <circle class="glow" cx="1189" cy="578" r="23" fill="#c3eaff" />
        <path class="spark" d="M978 141h6v6h-6zM904 375h6v6h-6zM1333 235h6v6h-6zM1442 471h6v6h-6z" />
      </g>
    </svg>
  </span>
</template>

<style scoped>
/* Align the pixel details to the same cover crop in the window and in the picker. */
.wallpaper.animated {
  object-position: 78% var(--agent-horizon, 60%);
}
.wallpaper-motion {
  position: absolute;
  inset: 0;
  container-type: size;
  overflow: hidden;
  pointer-events: none;
}
.wallpaper-motion svg {
  position: absolute;
  left: 78%;
  top: var(--agent-horizon, 60%);
  translate: -78% -60%;
  width: max(100cqw, 150cqh);
}
.blink {
  animation: blink 6.4s infinite;
}
.trail {
  animation: trail 4.8s ease-out infinite;
}
.check {
  stroke-dasharray: 42;
  animation: check 6.4s infinite;
}
.glow {
  filter: blur(14px);
  animation: pulse 5s ease-in-out infinite alternate;
}
.spark {
  animation: pulse 3.2s ease-in-out -1.8s infinite alternate;
}
@keyframes blink {
  0%, 45%, 49%, 100% { opacity: 0; }
  46.5%, 47.5% { opacity: 1; }
}
@keyframes trail {
  0% { opacity: 0; transform: translateX(-12px); }
  24% { opacity: 0.7; }
  75%, 100% { opacity: 0; transform: translateX(52px); }
}
@keyframes check {
  0%, 10% { stroke-dashoffset: 42; opacity: 0; }
  30%, 56% { stroke-dashoffset: 0; opacity: 0.85; }
  80%, 100% { stroke-dashoffset: 0; opacity: 0; }
}
@keyframes pulse {
  from { opacity: 0.04; }
  to { opacity: 0.8; }
}
.still .wallpaper-motion {
  display: none;
}
@media (prefers-reduced-motion: reduce) {
  .wallpaper-motion {
    display: none;
  }
}
</style>
