import { mountDesk } from '../../packages/sdk/desk'
import { newProject } from './project'
import Screen from './Screen.vue'

mountDesk(Screen, 'projects', () => {
  const first = newProject('我的项目', 'PRO', '通用看板')
  return { projects: [first], current: first.id, view: '看板' }
})
