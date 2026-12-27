<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { appSource, call, icon, useHub } from './store'

const s = useHub()
const busy = defineModel<boolean>('busy', { required: true })
const dialog = ref<HTMLDialogElement>()
const preview = ref<{ ids: string[]; existing: string[]; skipped: string[]; empty: string[] }>()
const selected = ref<string[]>([])
const error = ref('')
const reading = ref(false)
const apps = computed(() => s.loaded.filter(app => !preview.value || preview.value.ids.includes(app.id)))
const chosen = computed(() => apps.value.filter(app => selected.value.includes(app.id)).map(app => app.id))
const all = computed(() => apps.value.length > 0 && chosen.value.length === apps.value.length)
const replacing = computed(() => chosen.value.filter(id => preview.value?.existing.includes(id)).length)

async function open(importing: boolean) {
  busy.value = true
  reading.value = importing
  error.value = ''
  try {
    preview.value = importing ? await call('previewAppData') : undefined
    if (importing && !preview.value) return
    selected.value = preview.value ? [...preview.value.ids] : []
    await nextTick()
    dialog.value?.showModal()
  } catch (e) {
    s.fail(e)
  } finally {
    reading.value = false
    busy.value = false
  }
}

async function transfer() {
  const ids = chosen.value
  if (busy.value || !ids.length) return
  busy.value = true
  error.value = ''
  try {
    if (preview.value) {
      await s.importAppData(ids)
      const skipped = preview.value.skipped.length + preview.value.empty.length
      s.toast('已导入 ' + ids.length + ' 个应用的数据和配置' + (skipped ? '，跳过 ' + skipped + ' 个应用' : ''))
    } else {
      const result = await call('exportAppData', ids)
      if (!result) return
      const empty: string[] = result.empty
      s.toast('已导出 ' + (ids.length - empty.length) + ' 个应用的数据和配置' +
        (empty.length ? '。以下应用暂无数据，已跳过「' + empty.join('、') + '」' : ''))
    }
    dialog.value?.close()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <h2>应用数据和配置</h2>
  <div class="setting">
    <span class="sp">当前工作空间<small>支持官方应用和已安装的本地应用</small></span>
    <button type="button" class="btn" :disabled="busy || !s.loaded.length" @click="open(false)">导出数据</button>
    <button type="button" class="btn" :disabled="busy" @click="open(true)">{{ reading ? '正在读取备份…' : '导入数据' }}</button>
  </div>
  <dialog ref="dialog" class="transfer" aria-labelledby="transfer-title" @keydown.stop
    @cancel="busy && $event.preventDefault()">
    <div class="between">
      <h2 id="transfer-title">{{ preview ? '导入' : '导出' }}应用数据和配置</h2>
      <small v-if="apps.length">已选 {{ chosen.length }} / {{ apps.length }}</small>
    </div>
    <p v-if="!preview">备份文件未加密，请妥善保管。密码箱仍需原主密码。备份不含应用程序、授权、浏览器登录状态和设备密钥。</p>
    <p v-else-if="replacing">将覆盖 {{ replacing }} 个应用的现有数据和配置。取消勾选可保留原数据，请确认备份来源可信。</p>
    <p v-else-if="apps.length">仅导入勾选的应用，请确认备份来源可信。</p>
    <p v-else>备份中没有可导入的应用。</p>
    <label v-if="apps.length" class="flex">
      <input type="checkbox" :checked="all" :indeterminate="chosen.length > 0 && !all" :disabled="busy"
        @change="selected = all ? [] : apps.map(app => app.id)" />
      全选
    </label>
    <div class="entries scroll">
      <p v-if="preview?.skipped.length">当前版本未提供、未安装或来源不符，已跳过 {{ preview.skipped.length }} 个应用「{{ preview.skipped.join('、') }}」</p>
      <p v-if="preview?.empty.length">暂无已保存的数据，已跳过 {{ preview.empty.length }} 个应用「{{ preview.empty.join('、') }}」</p>
      <label v-for="app in apps" :key="app.id" class="flex" :title="app.name + ' · ' + app.id">
        <input v-model="selected" type="checkbox" :value="app.id" :aria-label="app.name" :disabled="busy" />
        <img :src="icon(app.id)" width="25" height="25" alt="" />
        <span class="sp cut">{{ app.name }}</span>
        <small v-if="preview?.existing.includes(app.id)" class="existing">已有数据</small>
        <small>{{ appSource(app) }}</small>
      </label>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="flex actions">
      <button type="button" class="btn right" :disabled="busy" @click="dialog?.close()">{{ apps.length ? '取消' : '关闭' }}</button>
      <button v-if="apps.length" type="button" class="btn" :class="replacing ? 'danger' : 'primary'"
        :disabled="busy || !chosen.length" @click="transfer">
        {{ busy ? '正在处理…' : replacing ? '确认覆盖并导入' : preview ? '确认导入' : '导出所选应用' }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.transfer[open] {
  display: flex;
  flex-direction: column;
  width: min(510px, 90vw);
  gap: 14px;
  overflow-wrap: anywhere;
}
.transfer p {
  margin: 0;
  color: var(--secondary);
  line-height: 1.6;
}
.transfer input {
  accent-color: var(--blue);
  width: 16px;
  height: 16px;
}
.transfer label {
  cursor: pointer;
  padding: 5px 8px;
}
.entries {
  min-height: 0;
}
.entries p {
  padding: 0 8px 10px;
}
.existing {
  color: var(--blue);
}
.entries label {
  min-height: 45px;
  border-radius: 9px;
}
.entries label:has(:checked) {
  background: var(--tint);
}
.entries label:hover {
  background: color-mix(in srgb, var(--blue) 13%, transparent);
}
.actions {
  border-top: 1px solid var(--border);
  padding-top: 16px;
}
</style>
