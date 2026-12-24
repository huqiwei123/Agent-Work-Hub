import { mountains } from './landscape'

export const backgrounds = [
  { id: 'mountains', name: '云山日出', src: 'data:image/svg+xml,' + encodeURIComponent(mountains()) },
  { id: 'lake', name: '湖畔风光', src: './backgrounds/lake.webp' },
  { id: 'cats', name: '卡通双猫', src: './backgrounds/cats.webp' },
  { id: 'train', name: '动漫列车', src: './backgrounds/train.webp' },
  { id: 'wave', name: '科技光波', src: './backgrounds/wave.webp' },
  { id: 'paper', name: '简约纸艺', src: './backgrounds/paper.webp' },
  { id: 'mosaic', name: '马赛克海浪', src: './backgrounds/mosaic.webp' },
  { id: 'tahoe-dark', name: 'Tahoe 深色', src: './backgrounds/tahoe-dark.webp' },
  { id: 'agent-air', name: '云端信使', src: './backgrounds/agent-air.webp', sky: '#97b3ce' },
  { id: 'agent-task', name: '清单时光', src: './backgrounds/agent-task.webp', sky: '#c0d3cf' },
  { id: 'agent-idea', name: '灵感微光', src: './backgrounds/agent-idea.webp', sky: '#e9cebc' },
  { id: 'agent-orbit', name: '星际协作', src: './backgrounds/agent-orbit.webp', sky: '#3c446a' },
  { id: 'none', name: '无背景', src: '' },
]
