<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { localAppFileMiB } from '../../packages/shared/workshop'
import GlassTrack from '../../packages/ui/GlassTrack.vue'
import I from '../../packages/ui/Icon.vue'
import sample from '../../docs/examples/我的便签.js?raw'
import { useHub } from './store'

const s = useHub()
const chapters = ['上传与安装', '编写脚本', '应用包结构', '权限与数据', '更新与排错']
const chapter = ref(-1)
const topic = ref<HTMLButtonElement>()
const content = ref<HTMLElement>()
const feedback = ref('')
const manifest = JSON.stringify({
  id: 'my-notes',
  name: '我的便签',
  description: '记录并保存一条本地便签',
  version: '1.0.0',
  apiVersion: 1,
  entry: 'main.js',
  permissions: ['storage.read', 'storage.write'],
}, null, 2)

async function select(index: number, focusContent = false) {
  chapter.value = index
  feedback.value = ''
  await nextTick()
  if (index < 0) topic.value?.focus()
  else if (focusContent) content.value?.focus()
}
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    feedback.value = '已复制'
  } catch {
    feedback.value = '复制失败，请手动选择代码复制'
  }
}
</script>

<template>
  <div class="help" :class="{ 'upload-guide': chapter >= 0 }">
    <div class="r help-heading">
      <button v-if="chapter >= 0" class="back" aria-label="返回帮助" @click="select(-1)">
        <I name="back" />
      </button>
      <h2 id="help-title" class="sp">{{ chapter < 0 ? '帮助' : '上传应用指南' }}</h2>
      <button class="close" aria-label="关闭帮助" @click="s.modal = ''"><I name="close" /></button>
    </div>
    <button v-if="chapter < 0" ref="topic" class="r topic" autofocus @click="select(0, true)">
      <span class="topic-icon"><I name="code" :size="22" /></span>
      <span class="sp">
        <strong>上传应用指南</strong>
        <span>编写脚本、组织应用文件并安装到工作空间</span>
      </span>
      <I name="right" :size="16" />
    </button>
    <template v-else>
      <GlassTrack class="chapters" aria-label="指南章节">
        <button v-for="(label, i) in chapters" :key="label" :aria-pressed="chapter === i"
          @click="select(i)">{{ label }}</button>
      </GlassTrack>
      <article :key="chapter" ref="content" tabindex="0" :aria-label="chapters[chapter]">
        <template v-if="chapter === 0">
          <h3>从一份脚本开始</h3>
          <p>上传会把应用复制到当前工作空间的本地市场。文件不会发到服务器，上传时也不会运行脚本。</p>
          <ol>
            <li>
              <strong>准备应用文件</strong>
              <p>第一次尝试？打开「编写脚本」，复制便签示例，用文本编辑器另存为 <code>我的便签.js</code>。选择 UTF-8 编码，确保文件名末尾没有 <code>.txt</code>。</p>
            </li>
            <li>
              <strong>在应用市场点击「上传应用」</strong>
              <p>独立脚本直接选 <code>.js</code> 文件。已有应用包时，选解压后目录里的 <code>manifest.json</code>，这样才能同时导入样式、卡片背景和权限设置。</p>
            </li>
            <li>
              <strong>核对权限并安装</strong>
              <p>上传成功后会自动切到「本地应用」。在新卡片上点击「安装」，核对应用 ID、版本和申请的权限。只为信任的应用点击「确认安装」。</p>
            </li>
            <li>
              <strong>从侧栏「我的应用」打开</strong>
              <p>试用便签时，写一行文字并点击「保存」。关闭便签标签页再打开，检查文字是否还在。</p>
            </li>
          </ol>
        </template>

        <template v-else-if="chapter === 1">
          <h3>写一个能保存内容的便签</h3>
          <p>新建 <code>我的便签.js</code>，把下方完整代码粘贴进去并保存。单文件应用以文件名命名，安装时申请读写自身数据的权限。</p>
          <div class="r file">
            <strong class="sp">我的便签.js</strong>
            <span role="status">{{ feedback }}</span>
            <button @click="copy(sample)">复制示例脚本</button>
          </div>
          <pre><code>{{ sample }}</code></pre>
          <h4>如何改成自己的应用</h4>
          <p>AWH 提供一个空的 <code>#app</code> 容器。示例先用 <code>root.innerHTML</code> 放入标题、输入框和按钮，再用 <code>querySelector</code> 找到它们。可先改标题、占位文字和颜色。</p>
          <p>打开时，<code>await window.awh.read()</code> 读取上次保存的对象。首次读取返回 <code>null</code>，所以示例用空字符串填充输入框。点击保存时，<code>window.awh.save({ text: input.value })</code> 写入新内容。</p>
          <p>想增加标题字段，可以再放一个输入框，保存时同时写入 <code>title</code> 和 <code>text</code>，读取时分别填回两个输入框。最后调用 <code>window.awh.ready()</code> 通知工作台页面已就绪。</p>
          <p>入口按浏览器 ES 模块运行，可直接使用顶层 <code>await</code>。请把依赖打包进同一个脚本，使用 UTF-8 编码，大小不超过 {{ localAppFileMiB }} MiB。</p>
        </template>

        <template v-else-if="chapter === 2">
          <h3>把脚本整理成应用包</h3>
          <p>需要固定应用 ID、自定义名称或单独维护样式时，创建一个文件夹。把便签脚本改名为 <code>main.js</code>，再新建 <code>manifest.json</code>。这两个文件就能组成应用包。脚本和样式文件各不超过 {{ localAppFileMiB }} MiB。</p>
          <pre class="tree">my-notes/
├─ manifest.json    应用清单 · 必需
├─ main.js          入口脚本 · 必需
├─ styles.css       页面样式 · 可选
├─ icon.png         应用图标 · 可选
├─ card.webp        浅色卡片背景 · 可选
└─ night.webp       深色卡片背景 · 可选</pre>
          <div class="r file">
            <strong class="sp">manifest.json</strong>
            <span role="status">{{ feedback }}</span>
            <button @click="copy(manifest)">复制清单</button>
          </div>
          <pre><code>{{ manifest }}</code></pre>
          <h4>填写清单</h4>
          <p><code>id</code> 是应用和数据的固定标识。用 2 至 64 个小写英文字母、数字、点或短横线，以字母开头，以字母或数字结尾。不要与已有应用重名。</p>
          <p><code>name</code> 是显示名称，最多 40 个字符。<code>description</code> 是可选简介，最多 180 个字符。<code>version</code> 用三段数字表示。保留示例中的 <code>apiVersion</code> 和 <code>entry</code>，按需填写 <code>permissions</code>。</p>
          <h4>添加图标、样式与背景</h4>
          <p>把不超过 512 KiB 的正方形 PNG 命名为 <code>icon.png</code>，放在清单旁。上传后，市场、侧栏和组件台会自动使用该图标。</p>
          <p>页面会自动加载同目录的 <code>styles.css</code>。可用 <code>html[data-awh-theme="dark"]</code> 设置深色样式。市场卡片背景需要在清单最后一个字段后加逗号，再加入下方字段。</p>
          <pre class="tree">"cardBackground": { "light": "card.webp", "dark": "night.webp" }</pre>
          <p>只有一张图时省略 <code>dark</code>。图片放在清单旁，只填文件名。支持 WebP、PNG 和 JPEG，每张最多 512 KiB。上传时选择清单，只会复制上面列出的应用文件和清单引用的有效图片。</p>
        </template>

        <template v-else-if="chapter === 3">
          <h3>按需申请权限</h3>
          <p>应用运行在独立页面中。使用浏览器接口绘制页面，通过 <code>window.awh</code> 读写本应用的数据。不能直接使用 Node.js、访问工作空间文件或连接外部网站。</p>
          <h4>只显示内容</h4>
          <p>例如本地时钟，把清单中的 <code>permissions</code> 设为 <code>[]</code>，移除脚本中的读写调用。</p>
          <h4>读取与保存</h4>
          <p><code>storage.read</code> 允许调用 <code>read()</code>。<code>storage.write</code> 允许调用 <code>save()</code>。两项权限独立，便签需要同时申请。</p>
          <p>每次保存都会替换整个 JSON 值。修改一个字段时，请一并保存要保留的其他字段。序列化后最多 200 万个 UTF-16 代码单元，保存失败时应保留输入内容并提示重试。</p>
          <h4>文件与数据放在哪里</h4>
          <p>以 <code>my-notes</code> 为例，以下路径相对于当前工作空间。应用目录中只放程序，数据库由 AWH 管理。</p>
          <pre class="tree">.awh/apps/my-notes/                 应用文件
.awh/data/local-my-notes/data.db    应用数据</pre>
          <p>不同工作空间的数据互相独立。到「设置 → 通用 → 应用数据和配置」选择应用，导出 <code>.awhbackup</code> 备份。迁移便签时，先在新工作空间安装相同 ID 的本地应用，再导入备份。确认后会覆盖勾选应用的数据和配置，未安装的应用会跳过。</p>
        </template>

        <template v-else>
          <h3>更新应用并保留数据</h3>
          <p>上传的是一份副本。单个脚本的 ID 由文件内容生成，修改后重新上传会创建另一个应用。要沿用原数据，请在市场点击「打开应用目录」，找到原应用文件夹，更新里面的 <code>main.js</code>，保持清单 ID 和目录名不变。</p>
          <p>修改脚本、样式或清单后，回到市场重新确认安装。也可以在本地应用卡片上点击「移除」，勾选「保留应用数据」，再上传同 ID 的新版应用包。新版本可以读取先前保留的数据，请核实来源。</p>
          <h4>提示应用已存在</h4>
          <p>市场不会覆盖同 ID 的应用。先在「本地应用」搜索名称或 ID。要创建独立副本，给新应用包设置不同的 ID。</p>
          <h4>找不到应用或无法登记</h4>
          <p>确认当前工作空间正确，清空搜索后刷新市场。检查清单是否为合法 JSON，使用双引号，不含注释或末尾逗号。确保同目录有非空的 <code>main.js</code>。手动放入应用目录时，文件夹名必须与 ID 一致。</p>
          <h4>打开后空白或无法保存</h4>
          <p>确认脚本把内容放进了 <code>#app</code>，所有依赖已打包，读写权限与调用匹配。可先用未修改的便签示例验证安装流程，再逐步加入自己的改动。</p>
          <h4>卸载与移除有什么区别</h4>
          <p>「卸载」默认保留市场卡片、应用文件和数据。取消「保留应用文件」也会从市场移除该应用。</p>
          <p>所有本地应用都能直接「移除」。确认后，工作空间内的整个应用文件夹和市场卡片都会被删除，已安装的应用会同时卸载。其他目录的原稿不受影响。两种操作都默认保留数据，取消「保留应用数据」会删除该应用的数据库，重新安装也不会恢复。</p>
        </template>
      </article>
      <div class="r guide-actions">
        <button class="btn" @click="s.navigate('market')"><I name="store" :size="16" />前往应用市场</button>
        <div class="sp"></div>
        <button v-if="chapter < chapters.length - 1" class="next" :aria-label="'下一节，' + chapters[chapter + 1]"
          @click="select(chapter + 1, true)">
          {{ chapters[chapter + 1] }} <I name="arrowright" :size="16" />
        </button>
        <button v-else class="next" @click="select(-1)">完成阅读</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
:global(dialog:has(.upload-guide)) {
  width: min(768px, 94vw);
  overflow: hidden;
}
.help {
  padding: 20px 24px 24px;
  --accent: color-mix(in srgb, var(--blue) 72%, currentColor);
}
.help-heading {
  gap: 12px;
  margin-bottom: 16px;
}
h2 {
  font-size: 19px;
}
.help-heading button,
.topic-icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 9px;
}
.help-heading button:hover,
.topic:hover {
  background: var(--menu-hover);
}
.topic {
  padding: 16px;
  gap: 14px;
  border: 1px solid var(--border);
  border-radius: 14px;
  width: 100%;
}
.topic-icon {
  width: 42px;
  height: 42px;
  background: var(--tint);
  color: var(--accent);
}
.topic strong {
  display: block;
  font-size: 16px;
  margin-bottom: 4px;
}
.topic .sp span,
.file span {
  font-size: 13px;
  color: var(--secondary);
}
.upload-guide {
  height: min(680px, 86vh);
  display: flex;
  flex-direction: column;
  padding-bottom: 0;
}
.chapters {
  gap: 4px;
  padding-bottom: 14px;
}
.chapters button {
  flex: 1;
  padding: 9px 2px;
  border-radius: 12px;
  text-align: center;
  color: var(--secondary);
}
.chapters button:is(:hover, [aria-pressed=true]),
.file button,
.next {
  font-weight: 600;
  color: var(--accent);
}
article {
  flex: 1;
  overflow: auto;
  padding: 22px 30px;
  margin: 0 -24px;
  border-block: 1px solid var(--border);
  line-height: 1.75;
  overflow-wrap: anywhere;
  outline-offset: -3px;
}
article:focus-visible {
  outline: 2px solid var(--blue);
}
h3 {
  font-size: 18px;
}
h4, li strong {
  font-size: 15px;
}
h4, li {
  margin: 18px 0 0;
}
ol {
  padding-left: 23px;
  margin-bottom: 0;
}
li {
  padding-left: 5px;
}
li::marker {
  color: var(--accent);
  font-weight: 650;
}
p {
  margin-top: 5px;
  color: var(--secondary);
}
pre, code {
  font: 13px/1.65 Consolas, monospace;
  user-select: text;
}
pre, .file {
  border: 1px solid var(--border);
  background: var(--bar);
  padding: 14px 16px;
}
pre {
  margin: 0;
  white-space: pre-wrap;
  border-radius: 0 0 12px 12px;
}
.tree, .file {
  margin-top: 14px;
  border-radius: 12px;
}
.file {
  gap: 12px;
  border-bottom: none;
  border-radius: 12px 12px 0 0;
  padding-block: 10px;
}
.guide-actions {
  padding: 14px 0;
}
.next {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
}
.next:hover, .file button:hover {
  text-decoration: underline;
}
</style>
