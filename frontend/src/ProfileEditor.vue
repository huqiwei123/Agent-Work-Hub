<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import I from '../../packages/ui/Icon.vue'
import UserAvatar from './UserAvatar.vue'
import { avatarGroups } from './avatars'
import { useHub } from './store'
import type { profileDefaults } from './preferences'
defineProps<{ editing: boolean }>()
const profile = defineModel<typeof profileDefaults>({ required: true })
const s = useHub()
const expanded = ref(false)
const displayName = computed(() => profile.value.name.trim() || s.user)
let upload = 0
onUnmounted(() => {
  upload++
  source.value?.close()
})
const file = ref<HTMLInputElement>(),
  source = ref<ImageBitmap>()
const scale = ref(1),
  x = ref(50),
  y = ref(50)
const image = computed(() => {
  const bitmap = source.value
  if (!bitmap) return ''
  const size = Math.min(bitmap.width, bitmap.height) / scale.value
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  canvas
    .getContext('2d')!
    .drawImage(
      bitmap,
      ((bitmap.width - size) * x.value) / 100,
      ((bitmap.height - size) * y.value) / 100,
      size,
      size,
      0,
      0,
      256,
      256
    )
  return canvas.toDataURL('image/png')
})
watch(image, (data) => {
  if (data) profile.value.avatar = data
})
async function choose() {
  const input = file.value!,
    f = input.files?.[0]
  if (!f) return
  input.value = ''
  const pending = ++upload
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 8 * 1024 * 1024)
      throw Error()
    const bitmap = await createImageBitmap(f)
    if (pending !== upload) {
      bitmap.close()
      return
    }
    source.value?.close()
    source.value = bitmap
    scale.value = 1
    x.value = y.value = 50
  } catch {
    s.toast('请选择 8 MB 以内、可读取的 PNG、JPG 或 WebP 图片')
  }
}
function selectAvatar(avatar: string) {
  upload++
  source.value?.close()
  source.value = undefined
  profile.value.avatar = avatar
}
</script>
<template>
  <div class="person">
    <button
      v-if="editing"
      type="button"
      class="portrait"
      aria-label="选择头像"
      :aria-expanded="expanded"
      aria-controls="avatars"
      @click="expanded = !expanded"
    >
      <UserAvatar :name="displayName" :avatar="profile.avatar" />
      <span class="camera"><I name="camera" :size="16" /></span>
    </button>
    <UserAvatar v-else :name="displayName" :avatar="profile.avatar" />
    <div class="cut">
      <strong>{{ displayName }}</strong>
      <p v-if="profile.occupation" class="cut">{{ profile.occupation }}</p>
    </div>
    <div v-if="editing" class="avatar-actions">
      <input
        hidden
        ref="file"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        @change="choose"
      />
      <button
        type="button"
        class="btn"
        :aria-expanded="expanded"
        aria-controls="avatars"
        @click="expanded = !expanded"
      >
        {{ expanded ? '收起头像库' : '更换头像' }}
      </button>
      <button type="button" class="plain" @click="file?.click()">上传图片</button>
    </div>
  </div>
  <div id="avatars" v-if="expanded" class="gallery">
    <button
      type="button"
      class="initial flex"
      :aria-pressed="!profile.avatar"
      @click="selectAvatar('')"
    >
      <UserAvatar :name="displayName" avatar="" />
      默认首字母
      <I v-if="!profile.avatar" name="check" :size="16" />
    </button>
    <div class="groups">
      <div v-for="group in avatarGroups" :key="group.name" role="group" :aria-label="group.name">
        <h3>{{ group.name }}</h3>
        <div class="choices">
          <button
            v-for="item in group.items"
            :key="item.id"
            type="button"
            :title="item.label"
            :aria-label="item.label"
            :aria-pressed="profile.avatar === item.id"
            @click="selectAvatar(item.id)"
          >
            <UserAvatar :avatar="item.id" :name="displayName" />
            <span v-if="profile.avatar === item.id" class="chosen-avatar"
              ><I name="check" :size="13"
            /></span>
          </button>
        </div>
      </div>
    </div>
  </div>
  <div class="crop flex" v-if="source">
    <img :src="image" alt="裁剪预览" width="108" style="border-radius: 50%" />
    <label>缩放<input type="range" v-model.number="scale" min="1" max="4" step=".05" /></label>
    <label>水平位置<input type="range" v-model.number="x" /></label>
    <label>垂直位置<input type="range" v-model.number="y" /></label>
  </div>
  <dl v-if="!editing" class="formgrid">
    <div>
      <dt>称呼</dt>
      <dd>{{ displayName }}</dd>
    </div>
    <div>
      <dt>职业</dt>
      <dd>{{ profile.occupation || '—' }}</dd>
    </div>
    <div class="wide">
      <dt>个人简介</dt>
      <dd>{{ profile.bio || '—' }}</dd>
    </div>
  </dl>
  <div v-else class="formgrid">
    <label>
      称呼
      <input
        v-model="profile.name"
        spellcheck="false"
        maxlength="16"
        required
        pattern=".*\S.*"
        title="请输入称呼"
        placeholder="怎么称呼你"
      />
    </label>
    <label>
      职业
      <input
        v-model="profile.occupation"
        spellcheck="false"
        maxlength="50"
        placeholder="填写职业或角色"
      />
    </label>
    <label class="wide">
      个人简介
      <textarea
        maxlength="200"
        v-model="profile.bio"
        spellcheck="false"
        rows="3"
        placeholder="介绍一下你的工作、兴趣和目标"
      ></textarea>
    </label>
  </div>
</template>
<style scoped>
.person {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  row-gap: 16px;
  text-align: center;
}
.person > .avatar,
.portrait {
  grid-area: 1 / 2;
}
.person > .cut {
  grid-column: 1 / -1;
  min-height: 54px;
}
.person p {
  margin-top: 1px;
}
.avatar-actions {
  grid-area: 1 / 3;
  justify-self: end;
  display: flex;
  align-items: center;
  gap: 12px;
}
@media (max-width: 740px) {
  .avatar-actions {
    flex-direction: column;
    gap: 0;
  }
}
.formgrid dt {
  font-weight: 500;
}
.formgrid :is(dd, input, textarea) {
  padding: 10px 13px;
}
.formgrid input,
.formgrid dd {
  min-height: calc(1lh + 22px);
}
.formgrid dd {
  margin: 8px 0 0;
  /* Reserve the same border width as the editor at every display scale. */
  border: 1px solid transparent;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  user-select: text;
}
.wide dd,
.wide textarea {
  line-height: 1.5;
  min-height: calc(3lh + 22px);
}
.person strong {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
}
.portrait {
  position: relative;
}
.camera {
  position: absolute;
  right: -3px;
  bottom: -2px;
  background: var(--paper);
  color: var(--blue);
  border: 1px solid var(--border);
  width: 27px;
  height: 27px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  box-shadow: 0 2px 6px #223a6620;
}
.crop {
  padding-top: 18px;
}
.crop label {
  flex: 1;
  min-width: 0;
}
.gallery {
  margin-top: 20px;
  padding: 14px 20px 22px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--bar);
}
.gallery .initial {
  gap: 9px;
  min-height: 36px;
  font-weight: 500;
}
.initial .avatar {
  width: 29px;
  height: 29px;
  font-size: 14px;
}
.initial[aria-pressed='true'] {
  color: var(--blue);
}
.groups {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 19px 42px;
  margin-top: 12px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
}
.groups h3 {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 500;
}
.choices {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.choices button {
  position: relative;
  width: min(66px, 21%);
  aspect-ratio: 1;
  border-radius: 50%;
}
.choices .avatar {
  width: 100%;
  height: 100%;
  box-shadow: inset 0 0 0 1px #151a2710;
}
.choices button:hover .avatar {
  outline: 2px solid var(--secondary);
  outline-offset: 2px;
}
.choices button[aria-pressed='true'] .avatar {
  outline: 2px solid var(--blue);
  outline-offset: 2px;
}
.choices button:focus-visible {
  outline-offset: 5px;
}
.chosen-avatar {
  display: grid;
  place-items: center;
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 21px;
  height: 21px;
  background: var(--blue);
  color: #fff;
  border-radius: 50%;
  border: 2px solid var(--bar);
}
@media (max-width: 920px) {
  .groups {
    grid-template-columns: 1fr;
  }
  .choices {
    justify-content: flex-start;
    gap: 20px;
  }
}
</style>
