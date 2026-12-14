# 在 AWH 中添加本地应用

打开“应用市场 → 打开应用目录”，在其中创建 `hello-local/`。目录名和清单 ID 必须相同。首版支持 `manifest.json`、`main.js` 和可选的 `styles.css`，脚本依赖须打包到单个 ES 模块中。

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

市场会自动发现应用。核对来源和权限后点击“加载”，再从“我的应用”打开。扫描不执行脚本。重复 ID、缺失文件或不支持的清单会显示在市场错误列表中。

## 权限和数据

- `storage.read` 允许读取本应用的数据，首次读取时返回 `null`。旧数据可能来自该 ID 的先前版本，授权前请核实来源。
- `storage.write` 以单个 JSON 值替换本应用当前的数据。序列化后最多 200 万个 UTF-16 代码单元。只传普通可序列化数据。
- 应用按工作空间隔离。官方应用数据在 `.awh/data/<id>/data.db`，本地应用在 `.awh/data/local-<id>/data.db`。卸载不会删除数据。备份前退出 AWH 并复制整个工作空间。
- 当前版本仅加载本地前端脚本。宿主禁用应用的 Node.js 集成，限制网络和导航。只加载可信应用。更换脚本、样式或清单后需要重新授权。
