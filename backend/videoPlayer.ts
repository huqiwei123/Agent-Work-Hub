import { videoResponse, type VideoChunk } from './appVideo.ts'
import type { VideoItem, VideoQueue, VideoSelection, VideoSource } from '../packages/shared/video.ts'

type RequestService = {
  (method: 'libraryVideo', id: string): Promise<Omit<VideoSource, 'url'>>
  (method: 'libraryVideoChunk', id: string, version: string, part: number): Promise<VideoChunk | undefined>
}

// Owned by a single built-in player view. Only the host knows the actual file IDs.
export class VideoPlayer {
  private ids: string[] = []
  private key = ''
  private stream?: { id: string; url: string; version: string }
  private generation = 0
  private request: RequestService
  private visible: () => boolean

  constructor(request: RequestService, visible: () => boolean) {
    this.request = request
    this.visible = visible
  }

  queue({ files, index }: { files: (VideoItem & { id: string })[]; index: number }): VideoQueue {
    this.suspend()
    this.key = crypto.randomUUID()
    this.ids = files.map(file => file.id)
    return { key: this.key, index, files: files.map(({ name, size }) => ({ name, size })) }
  }

  suspend() {
    this.generation++
    this.stream = undefined
  }

  release(key: string) {
    if (key !== this.key) return
    this.suspend()
    this.ids = []
    this.key = ''
  }

  async select(selection: VideoSelection): Promise<VideoSource> {
    if (!this.visible() || !selection || selection.key !== this.key || !Number.isInteger(selection.index) ||
        !this.ids[selection.index]) throw Error('请从文件中心重新选择视频')
    this.suspend()
    const generation = this.generation
    const id = this.ids[selection.index]
    const { name, version } = await this.request('libraryVideo', id)
    if (generation !== this.generation || !this.visible()) throw Error('播放请求已取消')
    const url = 'awh://app/playback/' + crypto.randomUUID()
    this.stream = { id, version, url }
    return { name, version, url }
  }

  response(req: Request) {
    const current = this.stream
    if (!current || req.method !== 'GET' || req.url !== current.url || !this.visible())
      return new Response(null, { status: 404 })
    const active = () => this.stream === current && this.visible() && !req.signal.aborted
    return videoResponse(req, async part => {
      if (!active()) return
      const chunk = await this.request('libraryVideoChunk', current.id, current.version, part)
      if (active()) return chunk
    })
  }
}
