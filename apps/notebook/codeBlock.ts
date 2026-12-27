import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { TextSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import dart from 'highlight.js/lib/languages/dart'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import powershell from 'highlight.js/lib/languages/powershell'
import { common, createLowlight } from 'lowlight'
import { h, render } from 'vue'
import { writeClipboard } from '../../packages/sdk/clipboard'
import Icon from '../../packages/ui/Icon.vue'
import { markdownTable } from './markdownTable'

const lowlight = createLowlight({ ...common, dart, dockerfile, powershell })
const languages = {
  plaintext: '纯文本', arduino: 'Arduino', bash: 'Bash', c: 'C', cpp: 'C++', csharp: 'C#',
  css: 'CSS', dart: 'Dart', diff: 'Diff', dockerfile: 'Dockerfile', go: 'Go', graphql: 'GraphQL',
  html: 'HTML', ini: 'INI', java: 'Java', javascript: 'JavaScript', json: 'JSON', kotlin: 'Kotlin',
  less: 'Less', lua: 'Lua', makefile: 'Makefile', markdown: 'Markdown', objectivec: 'Objective-C',
  perl: 'Perl', php: 'PHP', 'php-template': 'PHP 模板', powershell: 'PowerShell', python: 'Python',
  'python-repl': 'Python REPL', r: 'R', ruby: 'Ruby', rust: 'Rust', scss: 'SCSS', shell: 'Shell',
  sql: 'SQL', swift: 'Swift', typescript: 'TypeScript', vbnet: 'VB.NET', wasm: 'WebAssembly',
  xml: 'XML', yaml: 'YAML',
}

export const CodeBlock = CodeBlockLowlight.extend({
  marks: 'annotation',
  addNodeView: () => ({ node, view, getPos }) => {
    const dom = document.createElement('div')
    dom.className = 'code-block'
    const tools = document.createElement('div')
    tools.className = 'code-tools'
    tools.contentEditable = 'false'
    const select = document.createElement('select')
    select.setAttribute('aria-label', '代码语言')
    for (const [value, label] of Object.entries(languages)) select.add(new Option(label, value))
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.onmousedown = event => event.preventDefault()
    tools.append(select, copy)
    const pre = document.createElement('pre')
    const code = document.createElement('code')
    pre.append(code)
    dom.append(tools, pre)

    let timer = 0
    function showCopy(ok?: boolean) {
      copy.title = ok === undefined ? '复制代码' : ok ? '已复制' : '复制失败'
      render(ok === false ? h('span', '复制失败') : h(Icon, { name: ok ? 'check' : 'copy', size: 16 }), copy)
    }
    showCopy()
    copy.onclick = async () => {
      const ok = await writeClipboard(code.textContent)
      if (!copy.isConnected) return
      showCopy(ok)
      clearTimeout(timer)
      timer = window.setTimeout(showCopy, 1600)
    }

    const convert = document.createElement('button')
    convert.type = 'button'
    convert.textContent = '转为表格'
    convert.onmousedown = event => event.preventDefault()
    function showTools(block: typeof node) {
      const language = block.attrs.language
      select.value = language || 'plaintext'
      // Fenced code and pasted snippets can use aliases such as js or py.
      if (!select.value && language) select.add(new Option(language, language, false, true))
      const table = (language === 'markdown' || language === 'md') && markdownTable(block.type.schema, block.textContent)
      if (!table) return convert.remove()
      tools.prepend(convert)
      convert.onclick = () => {
        const pos = getPos()
        if (pos === undefined) return
        const tr = closeHistory(view.state.tr).replaceWith(pos, pos + block.nodeSize, table)
        view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1))).scrollIntoView())
        view.focus()
      }
    }
    showTools(node)
    select.onchange = () => {
      const pos = getPos()
      if (pos === undefined) return
      const { tr } = view.state
      tr.setNodeAttribute(pos, 'language', select.value)
      if (tr.selection.$head.parent !== tr.doc.nodeAt(pos)) {
        tr.setSelection(TextSelection.create(tr.doc, pos + 1))
      }
      view.dispatch(tr)
      // Chromium restores focus to the select as the picker closes.
      requestAnimationFrame(() => {
        if (document.activeElement === select) view.focus()
      })
    }
    return {
      dom, contentDOM: code,
      stopEvent: event => tools.contains(event.target as Node),
      ignoreMutation: mutation => tools.contains(mutation.target),
      destroy() { clearTimeout(timer); render(null, copy) },
      update(next) {
        if (next.type !== node.type) return false
        showTools(next)
        return true
      },
    }
  },
}).configure({ lowlight, defaultLanguage: 'plaintext' })
