// 在 AWH 的应用市场点击「上传应用」，直接选择此文件。
const root = document.querySelector('#app')
root.innerHTML = `
  <style>
    body { margin: 0; font: 15px system-ui; background: light-dark(#f5f7fc, #1b202b); }
    main { max-width: 720px; margin: 6vh auto; padding: 0 24px; }
    header { display: flex; align-items: center; gap: 16px; margin-bottom: 20px; }
    h1 { margin: 0 auto 0 0; font-size: 24px; }
    output { font-size: 13px; opacity: .8; }
    textarea { box-sizing: border-box; width: 100%; min-height: 60vh; resize: vertical;
      font: inherit; line-height: 1.9; padding: 24px; color: inherit; border: 1px solid #8299c344;
      background: light-dark(white, #252d3b); border-radius: 16px; outline-color: #608aff; }
    button { padding: 8px 20px; font: inherit; border: none; border-radius: 10px;
      background: #315cd9; color: white; cursor: pointer; }
    button:disabled { opacity: .55; cursor: default; }
  </style>
  <main>
    <header><h1>我的便签</h1><output></output><button disabled>保存</button></header>
    <textarea aria-label="便签内容" placeholder="写点什么…" disabled></textarea>
  </main>`

const input = root.querySelector('textarea')
const button = root.querySelector('button')
const status = root.querySelector('output')
try {
  input.value = (await window.awh.read())?.text ?? ''
  input.disabled = false
  input.oninput = () => {
    button.disabled = false
    status.textContent = '未保存'
  }
  button.onclick = async () => {
    button.disabled = true
    input.readOnly = true
    try {
      await window.awh.save({ text: input.value })
      status.textContent = '已保存'
    } catch {
      button.disabled = false
      status.textContent = '保存失败，请重试'
    } finally {
      input.readOnly = false
    }
  }
} catch {
  status.textContent = '读取失败，请检查应用权限'
}
window.awh.ready()
