type Point = { x: number; y: number; z: number }

// Share the camera between the fine cortical mesh and the interactive note layer.
export function camera(width: number, height: number, zoom: number, yaw: number, pitch: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw), u = Math.cos(pitch), v = Math.sin(pitch)
  const radius = Math.max(30, Math.min((width - 56) / (2.06 + .28 * s * s),
    (height - 28) / (1.84 + .54 * v * v))) * zoom
  return ({ x, y, z }: Point) => {
    const side = x * c + z * s, front = z * c - x * s
    const depth = front * u + y * v
    const scale = 4 / (4 - depth)
    return {
      x: width / 2 + side * radius * scale,
      y: height / 2 + (y * u - front * v) * radius * scale,
      depth, scale,
    }
  }
}

function hashId(id: string) {
  let hash = 0
  for (const char of id) hash = Math.imul(31, hash) + char.charCodeAt(0) | 0
  return hash
}

export function spatialLayout(points: Map<string, { x: number; y: number }>) {
  let radius = 1
  for (const p of points.values()) radius = Math.max(radius, Math.hypot(p.x, p.y))
  const space = new Map<string, Point>()
  for (const [id, p] of points) {
    // Preserve the relaxed layout head-on. Distribute depth independently of note order.
    const x = p.x / radius, y = p.y / radius
    const z = Math.sin(hashId(id) * 2.4) * (.62 - .32 * (x * x + y * y))
    space.set(id, { x: x * .79, y: y * (y > 0 ? .51 + .15 * Math.abs(x) : .65), z })
  }
  return space
}

// Irregular paths live in model space, so rotating or zooming never rerolls a connection.
export function axon(a: Point, b: Point, id: string) {
  let seed = hashId(id)
  function jitter() {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0
    return seed / 2147483648 - 1
  }
  const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
  // Offset midpoints at multiple scales. Branches split and rejoin the trunk at
  // existing vertices, keeping every strand anchored through camera changes.
  function strand(start: Point, end: Point, steps: number, spread: number) {
    const points = [start]
    function divide(p: Point, q: Point, level: number, radius: number) {
      if (!level) {
        points.push(q)
        return
      }
      const mid = {
        x: (p.x + q.x) / 2 + radius * jitter(),
        y: (p.y + q.y) / 2 + radius * jitter(),
        z: (p.z + q.z) / 2 + radius * jitter(),
      }
      divide(p, mid, level - 1, radius * .48)
      divide(mid, q, level - 1, radius * .48)
    }
    divide(start, end, steps, spread)
    // Soften tight reversals before choosing attachment points for finer strands.
    return points.map((p, i) => {
      const prev = points[i - 1], next = points[i + 1]
      if (!prev || !next) return p
      return {
        x: (prev.x + 2 * p.x + next.x) / 4,
        y: (prev.y + 2 * p.y + next.y) / 4,
        z: (prev.z + 2 * p.z + next.z) / 4,
      }
    })
  }
  const steps = length < .35 ? 3 : length < .95 ? 4 : 5
  const spread = Math.min(.14, length * .19)
  const trunk = strand(a, b, steps, spread)
  const last = trunk.length - 1
  const branches: Point[][] = []
  for (let i = 0; i < steps + 1; i++) {
    const n = Math.max(2, Math.round(last * (.22 + .10 * jitter())))
    const from = Math.round((last - n) * i / steps)
    const to = from + n
    const branch = strand(trunk[from], trunk[to], steps - 2, spread * (.32 + .14 * jitter()))
    branches.push(branch)
    if (i % 2 === 0) {
      const fork = branch[branch.length >> 1]
      branches.push(strand(fork, trunk[from + (n >> 1)], 2, spread * .12))
    }
  }
  return { trunk, branches }
}

export function traceAxon(fibre: ReturnType<typeof axon>, project: ReturnType<typeof camera>) {
  const xy = (x: number, y: number) => x.toFixed(2) + ' ' + y.toFixed(2)
  function trace(points: Point[]) {
    // Interpolate every junction so the branches stay attached. SVG's S reflects
    // the incoming handle, giving both sides of each bend the same tangent.
    const chain = points.map(project)
    const [a, b] = chain
    let path = 'M' + xy(a.x, a.y) + ' C' + xy(a.x + (b.x - a.x) / 3, a.y + (b.y - a.y) / 3)
    let length = Math.hypot(b.x - a.x, b.y - a.y)
    for (let i = 1; i < chain.length; i++) {
      const prev = chain[i - 1], p = chain[i], next = chain[i + 1]
      const q = next ?? p
      const outgoing = Math.hypot(q.x - p.x, q.y - p.y)
      // Shorten both handles when rotation foreshortens one adjacent segment.
      const scale = next ? .4 * Math.min(length, outgoing) / (length + outgoing || 1) : 1 / 3
      const control = xy(p.x - (q.x - prev.x) * scale, p.y - (q.y - prev.y) * scale)
      path += (i === 1 ? ' ' : ' S') + control + ' ' + xy(p.x, p.y)
      length = outgoing
    }
    return path
  }
  return { path: trace(fibre.trunk), branches: fibre.branches.map(trace) }
}

// Decorative geometry only. No generated fibre is part of the note graph.
export function cortex(vertices: string) {
  const points: Point[] = []
  const fibres: [number, number][] = []
  const bins = new Map<number, number[]>()
  for (const line of vertices.split('\n')) {
    if (!line.startsWith('v ')) continue
    const [, lateral, vertical, sagittal] = line.split(' ').map(Number)
    const x = lateral / 76, y = -vertical / 76, z = (sagittal - 15) / 76
    const i = points.length
    const key = Math.floor(x * 14) + 64 * Math.floor(y * 14) + 4096 * Math.floor(z * 14)
    // Connect each sample to nearby predecessors, without crossing hemispheres.
    const nearest: { index: number; d: number }[] = []
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const cell = bins.get(key + dx + dy * 64 + dz * 4096)
      if (!cell) continue
      for (const index of cell) {
        const p = points[index]
        if (p.x * x < 0) continue
        const d = (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2
        if (d < 1 / 196) nearest.push({ index, d })
      }
    }
    nearest.sort((a, b) => a.d - b.d)
    for (const neighbor of nearest.slice(0, 2)) fibres.push([i, neighbor.index])
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key)!.push(i)
    points.push({ x, y, z })
  }
  return { points, fibres }
}

export function drawCortex(canvas: HTMLCanvasElement, mesh: ReturnType<typeof cortex>,
  project: ReturnType<typeof camera>, width: number, height: number, panX: number, panY: number) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const ratio = Math.min(devicePixelRatio, 2)
  const w = Math.round(width * ratio), h = Math.round(height * ratio)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.translate(panX, panY)
  const points = mesh.points.map(project)
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineWidth = .65
  for (const front of [false, true]) {
    ctx.beginPath()
    for (const [i, j] of mesh.fibres) {
      const a = points[i], b = points[j]
      if ((a.depth > 0) !== front) continue
      ctx.moveTo(a.x, a.y)
      const bend = ((i * 17 + j * 11) % 13 - 6) * .065
      ctx.quadraticCurveTo((a.x + b.x) / 2 + (b.y - a.y) * bend,
        (a.y + b.y) / 2 - (b.x - a.x) * bend, b.x, b.y)
    }
    ctx.strokeStyle = front ? '#368ed66c' : '#236da638'
    ctx.stroke()
  }
  for (let i = 0; i < points.length; i++) {
    const { x, y, depth, scale } = points[i]
    if (x + panX < 0 || x + panX > width || y + panY < 0 || y + panY > height) continue
    const size = scale * (i % 7 ? .85 : 1.5)
    ctx.fillStyle = depth > 0 ? '#79dcff96' : '#469ce355'
    ctx.fillRect(x - size / 2, y - size / 2, size, size)
    if (i % 7 === 0) {
      ctx.fillStyle = '#29b9ff17'
      ctx.fillRect(x - size * 1.5, y - size * 1.5, size * 3, size * 3)
    }
  }
}
