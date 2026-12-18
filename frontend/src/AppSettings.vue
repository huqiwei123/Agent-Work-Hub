<script setup lang="ts">
import { computed, ref } from 'vue'
import { isFeed } from '../../packages/shared/feed'
import type { AppInfo } from '../../packages/shared/model'
import type { WidgetId } from '../../packages/shared/widgets'
import { appSource, icon, useHub } from './store'
import { catalog, sizes } from './widgetCatalog'
import { cardPhoto } from './cardEffects'
import PlanCategories from './PlanCategories.vue'

const s = useHub()
const props = defineProps<{ app?: AppInfo }>()
const backgrounds = computed(() => s.selectionImages)
const busy = defineModel<boolean>('busy', { required: true })
const error = ref('')
const cover = computed(() => cardPhoto(props.app, s.dark))
const widgets = computed(() => (props.app ? catalog([props.app]) : []))

function restore(id: WidgetId) {
  void s.setWidgetImage(id)
  error.value = ''
}

async function choose(event: Event, id: WidgetId) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  error.value = ''
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  ) {
    error.value = '请选择不超过 8 MB 的 PNG、JPEG 或 WebP 图片'
    return
  }
  busy.value = true
  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1080 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.85, 0.65, 0.45]) {
      const image = canvas.toDataURL('image/webp', quality)
      if (image.length <= 524288) {
        void s.setWidgetImage(id, image)
        return
      }
    }
    error.value = '图片过大，请换用较小的图片'
  } catch {
    error.value = '无法读取图片，请换一张试试'
  } finally {
    bitmap?.close()
    busy.value = false
  }
}
</script>

<template>
  <template v-if="app">
    <div class="setting">
      <img class="app-icon" width="44" :src="icon(app.id)" alt="" />
      <span class="sp">
        {{ appSource(app) }} · v{{ app.version }}
        <small>{{ app.id }}</small>
      </span>
      <small>已安装</small>
    </div>
    <div class="setting">
      <span>已授权</span>
      <small>{{
        app.permissions
          .map((p) => (p === 'feed.read' ? '联网读取推文和媒体' : p === 'storage.read' ? '读取应用数据' : '写入应用数据'))
          .join('、') || '无'
      }}</small>
    </div>
    <div v-if="isFeed(app)" class="setting">
      <span>同步与阅读</span><button class="btn" @click="s.openFeed('settings')">同步设置</button>
    </div>
    <PlanCategories v-if="app.builtin && app.id === 'plan'" v-model:busy="busy" />
    <p v-if="s.widgetError" role="alert">{{ s.widgetError }}</p>
    <template v-else>
      <h2 class="block">组件台</h2>
      <div v-for="widget in widgets" :key="widget.id" class="setting widget-setting">
        <div class="thumbnail" :class="widget.size">
          <img
            v-if="backgrounds[widget.id] || cover"
            :src="backgrounds[widget.id] || cover"
            alt=""
          />
        </div>
        <label class="sp" :for="'show-' + widget.id">
          {{ widget.countdown ? '倒计时' : widget.id.startsWith('app:') && app.id !== 'x-feed' ? '快捷入口' : widget.title }}
          <small>{{ sizes[widget.size] }}</small>
        </label>
        <button
          v-if="backgrounds[widget.id]"
          type="button"
          class="plain"
          :aria-label="'恢复' + sizes[widget.size] + '默认背景'"
          @click="restore(widget.id)"
        >
          恢复默认
        </button>
        <label class="btn choose-photo">
          {{ backgrounds[widget.id] || cover ? '更换背景' : '选择背景' }}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            :aria-label="sizes[widget.size] + '卡片背景图'"
            @change="choose($event, widget.id)"
          />
        </label>
        <input
          :id="'show-' + widget.id"
          type="checkbox"
          role="switch"
          :aria-label="widget.countdown ? '倒计时' : widget.id.startsWith('app:') && app.id !== 'x-feed' ? '快捷入口' : widget.title"
          :checked="s.selectionLayout.some((item) => item.id === widget.id)"
          @change="s.toggleWidget(widget.id)"
        />
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
    </template>
  </template>
  <p v-else>应用已不可用，请返回应用市场查看。</p>
</template>

<style scoped>
.widget-setting {
  flex-wrap: wrap;
}
.thumbnail {
  width: 100px;
  height: 50px;
  display: grid;
  justify-items: center;
}
.thumbnail.large {
  height: 100px;
}
.thumbnail img {
  width: 100%;
  height: 100%;
  min-height: 0;
  border-radius: 12px;
  object-fit: cover;
}
.thumbnail.small img {
  width: 50px;
}
.choose-photo {
  position: relative;
  overflow: hidden;
}
.choose-photo:focus-within {
  outline: 2px solid var(--blue);
}
.choose-photo input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
</style>
