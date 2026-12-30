# 在 AWH 中添加本地应用

## 应用工坊

在应用市场选择「创建应用」，选用已配置的 CLI 或 API 模型。只需描述需求，例如“创建一款饮水记录应用，支持每次记录 250 ml 和查看七天趋势”。也可引用文件中心中的需求文档，引用图片需选用支持图片的 API。审核方案后点击「开始创建」。未配置模型时仍可使用清单模板。

- **预览**。应用运行在没有宿主预加载脚本的临时分区内，使用模拟的读写接口和默认配置，不能访问正式数据库。重新加载会丢弃预览数据。视频导入、真实组件和助手工具需要安装授权后再验证。
- **应用信息**。可以改名称和描述、重绘或上传图标和背景。工坊在本机绘制方形 PNG 图标及深浅两张 WebP 卡片背景，不需要图片模型。
- **代码**。可核对应用清单、脚本和样式。继续对话可调整草稿。「导入应用」只添加市场卡片，「导入并安装」会再打开权限确认窗口。只安装自己信任的代码。
- **修改应用**。仅支持本地应用，内置应用不可修改。确认后会将选中应用的清单、脚本、样式发送给本轮模型。请先检查源码是否含密钥或个人内容。宿主不会附带运行数据库。过大、打包或混淆的源码可能超出模型处理能力。应用在工作空间中的副本和原始上传文件相互独立。
- **更新与恢复**。先对比代码、检查数据兼容性和权限，再确认更新。更新保留原 ID 和正式数据，重新安装授权后生效。应用版本变化会使旧草稿失效。再次从「修改应用」选择应用可恢复上一版程序。勾选「同时恢复备份数据和配置」将覆盖当前数据。删除应用文件或数据时一并清理工坊备份。
- **历史记录**。对话按工作空间保留在 `.awh/workshop/history/`，不会恢复可执行草稿。源码、预览数据和附件原件不作为独立文件保存到对话记录。服务商可能按其设置保留收到的内容。

### 本地应用配置项

在清单中声明可选的 `settings` 数组，宿主在「设置 → 应用配置 → 对应应用」统一渲染。应用内无需另设设置入口。

```json
{
  "settings": [
    { "key": "goal", "label": "每日目标", "type": "number", "default": 2000 },
    { "key": "unit", "label": "容量单位", "type": "select", "options": ["毫升", "升"], "default": "毫升" }
  ]
}
```

最多 32 项。每个 `key` 在应用内唯一，以英文字母开头，由英文字母、数字和下划线组成，最多 40 个字符。支持 `text`、`number`、`switch`、`select`、`color`、`date`、`time`。开关使用布尔值，数字使用数值，其他类型使用字符串。下拉选项须包含默认值。配置保存在本应用数据目录的 `options.json` 中，独立于 `awh.save()` 的业务数据。请勿在配置中存放密钥。

在调用 `ready()` 前注册监听。首次就绪和配置保存后，宿主都会发送当前设置。

```js
window.awh.listen(({ type, payload }) => {
  if (type === 'app-settings') render(payload.goal, payload.unit)
})
window.awh.ready()
```

## 直接上传脚本

1. 在“应用市场”点击“上传应用”，选择一个 UTF-8 编码的 `.js` 文件。可以先试用 [我的便签.js](examples/我的便签.js)。
2. 在“本地应用”找到新卡片，点击“安装”，核对来源和权限后确认。
3. 从侧栏“我的应用”打开。试用便签时，输入文字并保存，关闭标签再打开即可看到保存的内容。

上传只在当前工作空间内复制文件，不会发送到服务器。上传和市场扫描均不执行脚本。AWH 用文件名生成应用名称，按脚本内容生成 ID，初始版本为 `1.0.0`，安装时申请读写本应用数据的权限。脚本和依赖须打包成单个浏览器 ES 模块，文件最多 32 MiB。页面已提供 `#app` 容器和 `window.awh`，可参考下方的 [最小脚本](#mainjs)。

原文件和工作空间副本相互独立。相同内容再次上传不会覆盖现有应用。修改脚本内容后再上传会生成新 ID。如需保持同一份数据，可通过“打开应用目录”修改现有副本的 `main.js` 并重新确认安装，或使用固定 ID 的应用包。

## 上传应用包

在同一目录准备 `manifest.json` 和 `main.js`，按需附带 `styles.css`、`icon.png` 和清单引用的卡片背景图。在“上传应用”中选择 **manifest.json**。无需存储时将 `permissions` 设为 `[]`。

`main.js` 和 `styles.css` 各自最多 32 MiB，`manifest.json` 最多 4 MiB。按文件实际字节数计算，内嵌的图片和字体也计入大小。文件超限时，先压缩内嵌资源或移除内联源码映射，再重新打包上传。

应用图标使用包内的 `icon.png`，无需在清单中声明。建议使用正方形 PNG，最大 512 KiB。市场、侧栏和组件台共用这个图标。省略时显示默认图标。应用初始数据由入口脚本在首次读取为空时写入，上传不会覆盖工作空间的数据库。

也可以通过“打开应用目录”手动创建 `hello-local/`，将这些文件放入其中。工作空间里的应用目录名须与清单 ID 一致。

## 应用配置

新建应用或调整现有设置时，内置应用和第三方应用（含本地应用）统一在「AWH 设置 → 应用配置 → 对应应用」中展示和修改配置项。用户无需先打开应用。应用市场和组件台的「配置」入口直接打开对应的 AWH 配置页。

应用页面、工具栏和侧栏不单独提供设置按钮、配置面板或设置弹窗。迁移已有配置时保留用户原有的偏好和数据。

## manifest.json

```json
{
  "id": "hello-local",
  "name": "我的便签",
  "version": "1.0.0",
  "description": "保存一条本地便签",
  "apiVersion": 1,
  "entry": "main.js",
  "permissions": ["storage.read", "storage.write"]
}
```

## 中号倒计时组件

在清单中加入 `"widget": { "type": "countdown", "size": "medium", "previewSeconds": 1500 }`。组件会沿用原来快捷入口的位置和背景。组件库只用 `previewSeconds`（1 至 86400 秒）预览。

用户启用组件后，组件台和应用标签页共用同一个隔离视图。应用在 `window.awh.ready()` 前注册 `window.awh.listen`，接收 `type` 为 `countdown` 的消息。按 `payload` 处理 `sync`（同步）、`start`（开始或继续）、`pause` 和 `reset`（用户已确认）。响应同步请求和状态变化时发送以下格式的消息。

```js
window.awh.request('countdown', {
  label: '专注中', detail: '阅读', status: 'running',
  remaining: 1500000, end: Date.now() + 1500000
})
```

`status` 可为 `idle`、`running` 或 `paused`。运行时 `end` 为结束时间戳（毫秒），其他状态填 0 并用 `remaining` 表示剩余毫秒数。工作台按结束时间刷新显示。应用负责到点切换、保存进度并上报新状态，无需逐秒发送消息。关闭标签后，已启用的组件仍可计时。关闭组件且没有打开的标签时，工作台释放视图。

内置番茄时钟沿用旧版侧栏配置协议。新应用遵循上方的[应用配置](#应用配置)约定。番茄时钟在应用启动和状态变化时，随上述消息发送 `pomodoro: { cycles: 4, short: 5, long: 15 }`，右侧栏即显示「配置」。`cycles` 为每组专注轮数，取正整数。`short` 和 `long` 为短休息和长休息分钟数，取 1 至 1440 的整数。每组最后一轮结束后长休息，其余轮次结束后短休息。

用户点击「保存」时，应用通过 `window.awh.listen` 收到 `type` 为 `pomodoro` 的消息，`payload` 包含以上三个字段。应用负责保存配置并上报更新后的倒计时状态。已开始或暂停的阶段沿用原时长，下一次休息使用新设置。

## 接入 AWH 智能体

应用包在 `manifest.json` 声明 `"assistant": true` 才能接入。省略或设为 `false` 时，侧栏隐藏助手标签。只需对话可省略 `assistantTools`。单个脚本上传时没有接入声明。修改本地应用清单或脚本后需要重新确认安装。

本地应用的助手默认使用应用名称加「助手」，配合包内的 `icon.png` 显示。没有图标时，AWH 用应用名首字和根据应用 ID 生成的颜色作为标识。侧栏标签、分屏切换和回复署名共用同一标识。

用 `assistantPrompt` 描述本应用侧栏助手的职责、回答方式和能力边界。该字段可选，填写时须为非空字符串，最多 2000 个字符。省略时 AWH 根据应用名称提供基础提示词。提示词随清单分发并交给当前模型，请勿写入密钥或用户资料。它不能授予工具或存储权限。

从该应用右侧的 AI 助手提问时，宿主每轮自动向模型提供本应用可用的工具名称、说明和参数定义。默认由模型选择工具并填写参数。用户可在宿主输入框用 `/` 指定一个本轮工具。API 优先使用原生工具调用，受限 CLI 和仅支持文本的兼容 API 使用单键 JSON 提交草稿。应用无需提供工具开关或选择器。切换到「智能体」主页面继续同一对话时，模型不再收到应用工具。宿主按当前工作空间的[智能体管理设置](design/智能体管理设计方案.md)筛选工具。自定义工具默认需要用户审批。用户明确关闭审批后，允许范围内的新请求通过校验即可直接执行。接入不会增加应用权限。

例如，给下方的便签示例在清单中增加以下字段。

```json
{
  "assistant": true,
  "assistantPrompt": "你是便签助手，帮用户把想法整理成短句。用户明确要求记录时再拟一条便签，交由宿主处理。",
  "assistantTools": [{
    "name": "append_note",
    "description": "在便签末尾追加一行文字",
    "parameters": {
      "type": "object",
      "properties": { "text": { "type": "string", "description": "追加内容" } },
      "required": ["text"],
      "additionalProperties": false
    }
  }]
}
```

在 `main.js` 的 `window.awh.ready()` 之前注册监听器。每次只处理一项操作，使用原请求 ID 回复。工具结果显示在本机，不会自动发送给模型。

```js
window.awh.listen(async ({ type, payload }) => {
  if (type !== 'assistant-tool' || payload.tool !== 'append_note') return
  const { id, args } = payload
  const text = [input.value, args.text].filter(Boolean).join('\n')
  try {
    await window.awh.save({ text })
    input.value = text
    window.awh.request('assistant-result', { id, text: '便签已更新' })
  } catch {
    window.awh.request('assistant-result', { id, error: '便签保存失败' })
  }
})
```

每个应用最多声明 16 个工具，每个工具最多 16 个参数。工具名和参数名以英文字母开头，只含英文字母、数字和下划线，最多 64 字符。工具名在应用内唯一，不能占用工作规划的保留名称。参数支持 `string`、`number`、`integer` 和 `boolean`。宿主校验参数名、类型和必填项，应用负责校验业务规则。发起执行后 30 秒仍未收到结果时，宿主提示用户核对执行情况，不自动重试。

已接入助手的应用可在按钮点击时调用 `window.awh.request('assistant')` 打开侧栏。宿主只响应当前可见应用的请求，忽略附带内容，不自动发送消息。

### 思维导图预览

[内置应用 XMind](../apps/xmind/manifest.json) 的绘图工具在清单中声明 `"preview": "mindmap"`。这个字段只用于本机侧栏。工具参数必须恰好包含四个字符串，其中 `title` 和 `outline` 必填，`structure` 和 `theme` 可选。大纲每行一个分支，每级缩进两个空格或一个 Tab，最多 150 行、8 级，每个主题最多 80 字。用户可在确认前编辑大纲、结构和配色。确认后，应用通过 `assistant-tool` 收到最终参数并自行校验和保存。

## 工作规划的助手工具

内置工作规划通过 [应用清单](../apps/plan/manifest.json) 的 `assistantTools` 数组声明工具。宿主在 [工具注册表](../backend/assistant.ts) 中定义参数和用途，按来源、安装状态和存储权限筛选可用项。当前仅内置 `plan` 能提供这些工具，本地应用不能通过同名声明获得工作规划权限。

| 工具名 | 参数 | 本机行为 |
| --- | --- | --- |
| `plan_find_tasks` | 可选 `date`、`keyword` | 按日期或标题查询并直接展示 |
| `plan_create_task` | `title`、`date`，可选 `time`、`end` | 展示可编辑的新建草稿 |
| `plan_create_tasks` | `tasks` 数组，至少两项，每项与 `plan_create_task` 参数相同 | 按原顺序展示多个时段，确认后一次保存。任一项无效或与同一日期、开始时间的同名任务重复时整组不写入 |
| `plan_update_task` | `originalTitle`、可选 `originalDate` 和需要修改的字段 | 唯一匹配后展示原任务和修改草稿，单独更改开始时间会保留原时长 |
| `plan_schedule_today` | 空对象 | 按本地工作习惯，避开已有固定时段生成待办排程 |
| `plan_cancel_task` | `title`、`date`、`time`、`end`、`reference` 按下方规则组合 | 取消日程时读取本机状态，未完成则提议删除，已完成则提议撤销完成标记 |
| `plan_delete_task` | 同上 | 用户明确要求删除时，确认后删除一项日程或待办 |
| `plan_complete_task` | 同上 | 标记为已完成 |
| `plan_reopen_task` | 同上 | 取消完成标记，保留原日程 |

后四项操作需要完整标题、日期加开始时间或明确的 `reference`。若用户说出了起止时间，须同时传入 `time` 和 `end`。所有条件须同时满足，且只能匹配一项。`last` 对应本次会话上一次唯一查到或确认的任务，`current` 指本地时间正在进行的日程，`next` 指接下来最早的未完成日程。确认时重新读取工作空间数据，目标发生变化或不再唯一时停止操作。完成和取消完成只更新 `done` 和 `changed`。

`plan_cancel_task` 仅在删除和取消完成工具均可用时提供。明确要求删除或取消完成标记时分别使用 `plan_delete_task` 和 `plan_reopen_task`。当前时间用于定位，不能代替任务的完成状态。

日期格式为 `YYYY-MM-DD`，同日的起止时间使用 `HH:mm`。每条消息只接受一个工具调用。查询需要读取权限，其他操作需要读写权限。模型不能指定应用路径、任务 ID 或原始存储内容。工作台检查参数并根据工具审批设置执行，写入结果由宿主直接反馈。任务记录和本机查询结果不会回传给模型。

## 市场卡片背景

把图片与 `manifest.json` 放在同一目录，在清单中添加可选字段 `cardBackground`。

```json
{
  "cardBackground": {
    "light": "card.webp",
    "dark": "card-night.webp"
  }
}
```

只准备一张图时省略 `dark`。工作台按主题调整明暗，并在照片上叠加玻璃反光和文字。支持 WebP、PNG、JPEG，每张最多 512 KiB。只填文件名，不支持子目录、外部网址或符号链接。缺图时优先使用另一张图，两张都不可用时显示默认玻璃卡片。

建议使用 1000 × 400 的横图，把主体放在右下方，让左侧文字和左下方按钮保持清晰。工作规划和新建清单分别使用 [月历照片](../apps/plan/card.webp) 和 [便签照片](../packages/checklist/card.webp)。已有应用可自行添加图片和清单字段，修改清单后需要重新确认安装。

<details>
<summary>两张示例背景的生成提示词</summary>

两张图均由内置 imagegen 工具生成，转为 WebP 后随应用包分发。

**工作规划**

超宽幅 2.5:1 俯拍静物摄影。浅蓝桌面，晨光与淡淡的树影，左半留白。右下角斜放白色线圈月历、湖蓝色笔和薄荷绿便签，日历格中有浅蓝手绘勾。清晰细腻，柔和自然，无可读文字、标志、边框或界面。

**清单模板**

超宽幅 2.5:1 俯拍静物摄影。浅杏色书桌，左半留白。右下角斜放一叠淡黄色便签，纸上是三个小方框和手绘的绿色对勾，旁边有一支橘色铅笔和两枚薄荷绿回形针。午后阳光，柔和光影，清晰细腻，无文字、标志、边框或界面。

</details>

## main.js

```js
const container = document.querySelector('#app')
const input = document.createElement('textarea')
const button = document.createElement('button')
button.textContent = '保存'
container.append(input, button)
input.value = (await window.awh.read())?.text ?? ''
button.onclick = async () => {
  try {
    await window.awh.save({ text: input.value })
    button.textContent = '已保存'
  } catch {
    button.textContent = '保存失败，点击重试'
  }
}
input.oninput = () => { button.textContent = '保存' }
window.awh.ready()
```

市场会自动发现应用。点击“安装”并核对来源和权限，确认后从“我的应用”打开。点击“配置”可查看应用来源、版本和 ID。已授权的本地应用权限可在“设置 → 应用权限”中查看。可在“组件台 → 添加组件”中按应用筛选组件。扫描不执行脚本。重复 ID、缺失文件或不支持的清单会显示在市场错误列表中。

## 查看图片和视频

用 `dialog.showModal()` 打开只读媒体预览。把当前的 `<img>` 或 `<video>` 单独放在一个容器里，标题、关闭按钮和翻页按钮放在容器外。弹窗打开时只有一个主媒体且没有编辑字段时，AWH 自动支持点击外侧关闭。应用可以沿用原来的 `cancel` 和 `close` 事件。

图片支持滚轮缩放、双击放大或还原，放大后按住图片拖动。切换图片时更新同一个 `<img>` 的 `src` 即可复位。已自行管理预览交互的弹窗可显式设置 `closedby`，宿主会保留应用自己的处理方式。

## 在应用内前进和后退

应用自行提供页面导航控件并保管页面历史、筛选条件和滚动位置。使用 `history.pushState` 或 URL 哈希切换页面时，可以监听 `popstate` 或 `hashchange` 恢复页面。AWH 顶栏只切换和管理应用标签。

已有应用可继续使用 `navigation-state` 和 `navigate` 消息。宿主保留当前应用的导航接口，暂时不能离开编辑界面时可上报 `blocked: true`，结束后恢复为 `false`。

```js
// pages、cursor 和 render 由应用维护。后退后打开新页面时，应丢弃原先的前进记录。
function updateNavigation() {
  window.awh.request('navigation-state', {
    position: pages[cursor].position,
    back: cursor > 0,
    forward: cursor < pages.length - 1,
  })
}
window.awh.listen(({ type, payload }) => {
  if (type !== 'navigate' || (payload !== -1 && payload !== 1)) return
  const next = cursor + payload
  if (next < 0 || next >= pages.length) return
  cursor = next
  render(pages[cursor])
  updateNavigation()
})
updateNavigation()
window.awh.ready()
```

## 导出文件

在清单的 `permissions` 中声明 `file.export` 并经用户授权后，本地应用可在用户点击时调用 `await window.awh.exportFile('大纲.md', text)`。文件名不能包含路径，支持 `.md`、`.svg`、`.png`、`.xmind`。内容为字符串或 `Uint8Array`，其中 `.xmind` 必须是二进制数据。宿主在系统保存框中让用户选择位置并核对扩展名，成功返回 `true`，取消返回 `false`。应用无法获得目标路径。

## 导入并播放本地视频

[内置健身计划](../apps/fitness/) 使用相同的视频导入接口。打开应用后即可按天添加动作。点击「健身视频 → 上传视频」可单独收藏课程。编辑动作时也可以为它添加循环演示和详细讲解。动作库和拉伸库以卡片展示，按视区静音循环播放演示。

声明了 `video.import` 的应用在宿主显示或隐藏视图时，通过 `window.awh.listen` 收到 `type` 为 `app-visibility` 的消息。`payload` 为布尔值，隐藏时为 `false`。应用可以配合 `IntersectionObserver` 和页面可见性事件暂停屏幕外的预览。

使用视频的应用须在清单中同时声明 `storage.read`、`storage.write` 和 `video.import`。在当前可见应用的点击事件中调用 `window.awh.importVideo()`。系统选择器支持 MP4、M4V、MOV 和 WebM，实际可播放的编码取决于当前 Chromium。取消返回 `null`。下面的例子假设应用已经通过 `read()` 加载了包含 `videos` 数组的状态 `state`。

```js
choose.onclick = async () => {
  const file = await window.awh.importVideo()
  if (!file) return
  state.videos.push(file)
  await window.awh.save(state)
  player.src = file.url
}
```

返回值包含文件名 `name`、字节数 `size` 和仅限当前应用使用的 `url`。将原样保存的地址赋给 `<video>` 的 `src` 即可播放和跳转。应用无法指定或读取本机路径。宿主按工作空间和应用分库保存视频，视频字节不占用 JSON 容量。再次读取数据或保存时，宿主会清理没有被已保存数据引用的视频副本。移除视频时删除相应引用再保存，原文件会保留。

## 权限和数据

- `storage.read` 允许读取本应用的数据，首次读取时返回 `null`。旧数据可能来自该 ID 的先前版本，授权前请核实来源。
- `storage.write` 以单个 JSON 值替换本应用当前的数据。序列化后最多 200 万个 UTF-16 代码单元。只传普通可序列化数据。
- 应用按工作空间隔离。随软件分发的应用数据在 `.awh/data/<id>/data.db`，本地应用在 `.awh/data/local-<id>/data.db`。内置 X 订阅继续使用 `.awh/data/x-feed/data.db`，旧版本地 X 包不再加载。备份前退出 AWH 并复制整个工作空间。
- “卸载”默认保留程序和数据。本地应用无论是否已安装，都可以直接点击“移除”。确认移除或在卸载时取消“保留应用文件”，都会删除整个 `.awh/apps/<id>/` 目录及其市场条目，已安装的应用同时卸载。保存在其他目录的原稿不受影响。
- “移除”和“卸载”默认保留应用数据。放回同 ID 的应用并重新安装即可使用原数据。取消“保留应用数据”会删除该应用在当前工作空间的数据目录。
- `source.read` 是灵感收集和信息订阅的专用权限。宿主只接受指定内置应用的声明。本地应用也不能调用内置应用专用的 `awh.builtin` 操作。
- `feed.read` 仅供内置 X 订阅使用。本地应用不能申请该权限或使用保留的 `x-feed` 标识。数据源凭据由宿主管理。
- 用户点击应用中的 HTTP 或 HTTPS 链接时，AWH 会在内置浏览器的新标签页打开网页。请使用普通的 `<a href="https://example.org/">` 链接。脚本模拟点击、自动跳转和弹窗仍受限制。
- 当前版本仅加载本地前端脚本。宿主禁用应用的 Node.js 集成，限制网络和导航。只加载可信应用。更换脚本、样式或清单后需要重新授权。
