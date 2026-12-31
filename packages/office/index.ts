import { defineComponent, h, type Component } from 'vue'
import { mountDesk } from '../sdk/desk'
import type { OfficeApp } from '../shared/office'
import Shell from './Shell.vue'
import './office.css'

export type Office = {
  id: OfficeApp
  editor: Component
  blank: () => object
  openFile: (name: string, bytes: Uint8Array) => Promise<object>
}

export type Draft = { id: string; title: string; modified: number; source?: string; pinned?: boolean; model: object }
export type EditorApi = {
  commit: () => boolean | void
  output: (plain: boolean) => Promise<Uint8Array | string>
  prepare: (printing: boolean) => void
}

export function launch(office: Office) {
  const App = defineComponent({
    setup(_, { attrs }) {
      return () => h(Shell, { office, data: attrs.data as { drafts: Draft[] } })
    },
    inheritAttrs: false,
  })
  mountDesk(App, office.id, () => ({ drafts: [] }))
}
