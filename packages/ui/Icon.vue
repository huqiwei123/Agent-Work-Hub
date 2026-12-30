<script setup lang="ts">
defineProps<{ name: string; size?: number }>()
const icons: Record<string, string> = {
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z M14 2v6h6M8 12h8M8 16h6"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5q0-2-2-2H5q-2 0-2 2v8q0 2 2 2"/>',
  pin: '<path d="m14 3 7 7-3 .5-4 4-.5 4-8-8 4-.5 4-4zM9.5 14.5 3 21"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  mail: '<path d="m3 9 9-6 9 6v10q0 2-2 2H5q-2 0-2-2zM3 9l9 6 9-6"/>',
  bookmark: '<path d="M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-4z"/>',
  star: '<path d="m12 2 3 6.4 7 .9-5 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5-5 7-.9z"/>',
  heart: '<path d="M12 21 4 13C-2 6 7 0 12 6 17 0 26 6 20 13Z"/>',
  chat: '<path d="M4 16a9 9 0 1 1 4 4l-5 1z"/>',
  repost: '<path d="m2 8 4-4 4 4M6 4v12q0 3 3 3h3m10-3-4 4-4-4m4 4V8q0-3-3-3h-3"/>',
  translate: '<path d="M2 5h12M8 2v3m3 0C10 10 7 14 3 16m2-8 5 6m2 7 5-12 5 12m-8-4h6"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9.2 9a2.8 2.8 0 1 1 4.4 2.3c-1.1.7-1.6 1.1-1.6 2.3M12 17v.1"/>',
  code: '<path d="M8 6 2 12l6 6M16 6l6 6-6 6m-2-15-4 18"/>',
  camera:'<path d="M4 7h3l2-3h6l2 3h3q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0"/>',
  stats:'<path d="M3 20V9m6 11V4m6 16v-7m6 7V6"/>',
  usage: '<path d="M3 3v18h18M7 16l4-6 4 3 6-8"/>',
  shield:'<path d="M12 2q4 3 8 3v7q-1 6-8 10-7-4-8-10V5q4 0 8-3ZM9 12l2 2 4-4"/>',
  device:'<path d="M3 5h18v13H3zM8 21h8m-4 0v-3"/>',
  home: '<path d="m3 10 9-7.6 9 7.6v9a2 2 0 0 1-2 2h-4v-7H9v7H5a2 2 0 0 1-2-2Z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  market:
    '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><path d="M17.5 3v7M14 6.5h7"/>',
  store:
    '<path d="M4 10v9q0 2 2 2h12q2 0 2-2v-9M3 10q0 5 6 1 3 3 6 0 6 4 6-1L19 4q-.2-1-2-1H7q-1.8 0-2 1zM9 11l1-8m5 8-1-8M9 21v-5h6v5"/>',
  search: '<circle cx="10.5" cy="10.5" r="7.4"/><path d="m16 16 5 5"/>',
  panel: '<rect x="2.7" y="4" width="18.6" height="16" rx="2.5"/><path d="M9 4v16"/>',
  calendar:
    '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M7.5 3v3.5m9-3.5V3M8 14h.1M12 14h.1M16 14h.1M8 17.5h.1M12 17.5h.1"/>',
  agents: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/><path d="M7 11v4q0 2 2 2h4"/>',
  bot: '<rect x="3" y="6.8" width="18" height="13.5" rx="4.5"/><path d="M12 6.5V3M10 3h2m-4 9v2m8-2v2M1 12v3m22-3v3"/>',
  folder:
    '<path d="M2.3 6a2 2 0 0 1 2-2h5l2.3 2.7h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4.3a2 2 0 0 1-2-2Z"/><path d="M2.4 10h19.1"/>',
  profile: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="9.5" r="3"/><path d="M5.5 19a7 7 0 0 1 13 0"/>',
  logout: '<path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m-1-8h12m-5-5 5 5-5 5"/>',
  settings:
    '<path d="m9.2 4 .7-1.8h4.2l.7 1.8 2.1 1.3 2.1-.2 2 3.5-1.4 1.7v3.4l1.4 1.7-2 3.5-2.1-.2-2.1 1.3-.7 1.8H9.9L9.2 20l-2.1-1.3-2.1.2-2-3.5 1.4-1.7v-3.4L3 8.6l2-3.5 2.1.2z"/><circle cx="12" cy="12" r="3.5"/>',
  bell: '<path d="M5.5 9a6.5 6.5 0 0 1 13 0c0 6 2 6.5 2 8H3.5c0-1.5 2-2 2-8M10 20q2 2.5 4 0"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  close: '<path d="M5 5l14 14M5 19 19 5"/>',
  min: '<path d="M4 12h16"/>',
  max: '<rect x="4" y="4" width="16" height="16" rx="1.5"/>',
  left: '<path d="m14 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  swap: '<path d="M7 9l5-5 5 5M7 15l5 5 5-5"/>',
  more: '<g stroke="none" fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></g>',
  spark:
    '<g fill="currentColor" stroke="none"><path d="M10 4.3q1.3 7.2 8.5 8.6.9.2 0 .7Q11.3 15 10 22.3q-.3.8-.8 0Q8 15.1.9 13.6q-.8-.4 0-.7 7.2-1.5 8.3-8.6.4-.9.8 0Z"/><path d="M18.6 1q.6 3.9 4.6 4.8.6.3 0 .6-4 .7-4.6 4.7-.4.5-.7 0-.7-3.9-4.5-4.7-.5-.3 0-.6 3.8-.8 4.5-4.8.3-.4.7 0Z"/></g>',
  arrow: '<path d="M12 20V4M5 11l7-7 7 7"/>',
  arrowright: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  paper:
    '<path d="m8 13 7-7a3 3 0 0 1 4.2 4.2l-9 9a5 5 0 1 1-7-7L13 2.5M8 13a1.5 1.5 0 0 0 2.1 2.1l7-7"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.6v5.5l3.8 2.3"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  tasks: '<rect x="3.2" y="3.2" width="17.6" height="17.6" rx="4"/><path d="m8 12 3 3 5-6"/>',
  flag: '<path d="M5 22V3c5-3 9 3 15 0v10c-6 3-10-3-15 0"/>',
  refresh:
    '<path d="M20.5 10A8.7 8.7 0 0 0 5 6.5L3 9m0-6v6h6m-5.5 5A8.7 8.7 0 0 0 19 17.5l2-2.5m0 6v-6h-6"/>',
  folderplus:
    '<path d="M2.3 6a2 2 0 0 1 2-2h5l2.3 2.7h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4.3a2 2 0 0 1-2-2Z"/><path d="M12 10.5v6m-3-3h6"/>',
  filter: '<path d="M3 5h18M6 12h12m-9 7h6"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16m6-16v16"/>',
  sun: '<circle cx="12" cy="12" r="5"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5M18.5 18.5 20 20M20 4l-1.5 1.5M4 20l1.5-1.5"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>',
  edit: '<path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M10 15l.8-4 8-8a1.7 1.7 0 0 1 2.2 2.4l-8 8z"/>',
  history: '<path d="M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v5l4 2"/>',
  back: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  quote: '<path d="M10 7H7a5 5 0 0 0 0 10h3m4 0h3a5 5 0 0 0 0-10h-3M8 12h8"/>',
}
</script>
<template>
  <svg
    class="i"
    :width="size || 18"
    :height="size || 18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.75"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    v-html="icons[name]"
  />
</template>
