<script setup lang="ts">
import { computed, ref, watchPostEffect } from 'vue'
import { Bot, Wrench } from 'lucide-vue-next'
import { useHub } from './store'
import { commandParts, type toolOptions } from './toolCommands'
import type { NoteReference } from '../../packages/shared/agent'

const props = defineProps<{
  text: string
  source?: string
  options?: ReturnType<typeof toolOptions>
  skill?: string
  references?: NoteReference[]
  draft?: boolean
  singleLine?: boolean
}>()
const hub = useHub()
const composition = ref<string>()
const parts = computed(() => commandParts(composition.value ?? props.text, props.options ?? [], props.skill, hub.loaded, props.source, props.references))
const mirror = ref<HTMLElement>()
const hasTools = computed(() => parts.value.some(p => p.tool || p.skill))
const visible = computed(() => !props.draft || hasTools.value || parts.value.some(p => p.assistant || p.note))
const leadingTool = computed(() => {
  const [first, ...rest] = parts.value
  return props.draft && (first?.tool || first?.skill) && !rest.some(p => p.tool || p.skill)
})
const mixed = computed(() => props.draft && hasTools.value && !leadingTool.value &&
  parts.value.some(p => !p.tool && !p.skill && p.text.includes('/')))
function composing(event: Event) {
  if ((event as InputEvent).isComposing) composition.value = (event.target as HTMLInputElement).value
}

function syncMirror() {
  const layer = mirror.value
  const field = layer?.nextElementSibling
  if (layer && field) {
    layer.scrollTop = field.scrollTop
    layer.scrollLeft = field.scrollLeft
  }
}
watchPostEffect(() => {
  if (props.draft && props.text) syncMirror()
})
</script>

<template>
  <span :class="{ draft, 'single-line': singleLine, 'with-tools': hasTools && !leadingTool,
    'leading-tool': leadingTool, mixed }"
    @input="composing" @compositionend="composition = undefined" @scroll.capture="syncMirror">
    <span v-if="visible" ref="mirror" :aria-hidden="draft || undefined" :class="{ 'command-mirror': draft }">
      <template v-for="(part, i) in parts" :key="i">
        <span v-if="part.note" class="reference note-mention">{{ part.text }}</span>
        <span v-else-if="part.assistant || part.tool || part.skill" class="reference" :class="part.assistant ? 'assistant-mention' : 'tool-command'">
          <span class="marker">{{ part.text[0] }}<component :is="part.assistant ? Bot : Wrench" aria-hidden="true" /></span>{{ part.text.slice(1) }}</span>
        <template v-else>{{ part.text }}</template>
      </template>
    </span>
    <slot />
  </span>
</template>

<style scoped>
.reference {
  color: light-dark(#2056a6, #afcaf4);
  -webkit-text-stroke: .02em;
}
.note-mention {
  border-radius: 4px;
  background: color-mix(in srgb, var(--blue) 10%, transparent);
}
.marker {
  position: relative;
  -webkit-text-fill-color: transparent;
  -webkit-text-stroke-width: 0;
}
.marker svg {
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 1em;
  height: 1em;
}
.draft {
  display: block;
  position: relative;
  min-width: 0;
}
/* Reserve the same advance for each prefix in the native field and its
   mirror, keeping the original text and selection offsets intact. */
@font-face {
  font-family: AwhToolSlot;
  src: local('Courier New'), local('Liberation Mono'), local('DejaVu Sans Mono');
  unicode-range: U+002F;
  size-adjust: 220%;
  ascent-override: 0%;
  descent-override: 0%;
}
@font-face {
  font-family: AwhCompactSlot;
  src: local('Courier New'), local('Liberation Mono'), local('DejaVu Sans Mono');
  unicode-range: U+002F;
  size-adjust: 140%;
  ascent-override: 0%;
  descent-override: 0%;
}
.assistant-mention svg {
  width: .9em;
}
.with-tools { --tool-slot: AwhToolSlot; }
.mixed { --tool-slot: AwhCompactSlot; }
.mixed .tool-command svg { width: .76em; }
.with-tools .tool-command .marker,
.with-tools .command-mirror,
.with-tools .command-mirror + :slotted(textarea) {
  font-family: var(--tool-slot), 'Segoe UI', 'Noto Sans SC', sans-serif;
}
/* A leading command can use the first-line indent, leaving all URL and
   path separators in the rest of the draft at their normal width. */
.leading-tool .command-mirror,
.leading-tool .command-mirror + :slotted(textarea) {
  text-indent: .95em;
}
.leading-tool .tool-command svg { left: -.95em; }
.command-mirror {
  position: absolute;
  inset: 0;
  overflow: auto;
  pointer-events: none;
  user-select: none;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
.single-line .command-mirror {
  white-space: pre;
  overflow: hidden;
}
.command-mirror::-webkit-scrollbar-thumb {
  background: transparent;
}
.command-mirror::after {
  content: '\200b';
}
@media (forced-colors: none) {
  .command-mirror + :slotted(textarea),
  .command-mirror + :slotted(input) {
    position: relative;
    -webkit-text-fill-color: transparent;
    caret-color: currentColor;
  }
  .marker::selection,
  .command-mirror + :slotted(textarea)::selection,
  .command-mirror + :slotted(input)::selection {
    background: rgb(90 144 239 / 35%);
    color: transparent;
    -webkit-text-fill-color: transparent;
  }
}
@media (forced-colors: active) {
  .marker {
    -webkit-text-fill-color: currentColor;
  }
  .command-mirror, .marker svg {
    display: none;
  }
}
</style>
