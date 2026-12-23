import { chairs, turn, type Scene, type Point, type Seat } from './model'

// A fixed metric grid. Inflate each obstacle by half of the walking clearance.
export function obstacles(s: Scene, accessible = false) {
  const shapes = s.objects
    .filter(
      (o) =>
        !['dance', 'entrance', 'exit', 'checkpoint'].includes(o.kind) &&
        !(o.kind === 'stairs' && !accessible),
    )
    .map((o) => ({
      x: o.x,
      z: o.z,
      hw: o.w / 2,
      hd: o.d / 2,
      c: Math.cos(turn(o.angle)),
      sin: Math.sin(turn(o.angle)),
      ellipse: ['round', 'vip', 'column', 'tree', 'plant'].includes(o.kind),
    }))
  for (const t of s.objects)
    for (const q of chairs(t)) shapes.push({ ...q, c: 1, sin: 0, hw: 0.28, hd: 0.28, ellipse: true })
  const r = accessible ? 0.48 : 0.23
  // Index inflated bounds in 2 m cells. A step only needs obstacles in its own cell.
  const cells = new Map<number, typeof shapes>()
  const cell = (v: number) => Math.floor(v / 2)
  for (const o of shapes) {
    const dx = Math.abs(o.c) * (o.hw + r) + Math.abs(o.sin) * (o.hd + r)
    const dz = Math.abs(o.sin) * (o.hw + r) + Math.abs(o.c) * (o.hd + r)
    for (let x = cell(o.x - dx); x <= cell(o.x + dx); x++)
      for (let z = cell(o.z - dz); z <= cell(o.z + dz); z++) {
        const k = x * 256 + z
        if (!cells.has(k)) cells.set(k, [])
        cells.get(k)!.push(o)
      }
  }
  return ({ x, z }: Point) =>
    x < r ||
    z < r ||
    x > s.width - r ||
    z > s.depth - r ||
    !!cells.get(cell(x) * 256 + cell(z))?.some((o) => {
      const dx = x - o.x,
        dz = z - o.z
      const a = Math.abs(dx * o.c + dz * o.sin) / (o.hw + r),
        b = Math.abs(dz * o.c - dx * o.sin) / (o.hd + r)
      return o.ellipse ? a * a + b * b < 1 : a < 1 && b < 1
    })
}
export function route(s: Scene, seat: Seat, origin?: string, accessible = false) {
  const start =
    s.objects.find((o) => o.id === origin && ['entrance', 'checkpoint'].includes(o.kind)) ||
    s.objects.find((o) => o.kind === 'entrance')
  const table = s.objects.find((o) => o.id === seat.table_id)
  if (!start || !table) return []
  const target = chairs(table).find((q) => q.seat === seat.seat)
  if (!target) return []
  const blocked = obstacles(s, accessible),
    step = 0.25,
    cols = Math.floor(s.width / step) + 1,
    rows = Math.floor(s.depth / step) + 1
  const index = (p: Point) => Math.round(p.x / step) + Math.round(p.z / step) * cols
  const point = (i: number) => ({ x: (i % cols) * step, z: Math.floor(i / cols) * step })
  const prev = new Int32Array(cols * rows).fill(-1),
    first = index(start)
  if (blocked(point(first))) return []
  const q = [first]
  prev[first] = first
  for (let head = 0; head < q.length; head++) {
    const i = q[head],
      p = point(i)
    const distance = Math.hypot(p.x - target.x, p.z - target.z)
    if (
      distance < (accessible ? 1.16 : 0.92) &&
      !blocked({
        x: target.x + ((p.x - target.x) * (accessible ? 0.78 : 0.53)) / distance,
        z: target.z + ((p.z - target.z) * (accessible ? 0.78 : 0.53)) / distance,
      })
    ) {
      const path: Point[] = []
      for (let n = i; ; n = prev[n]) {
        path.push(point(n))
        if (n === first) break
      }
      return path.reverse()
    }
    for (const v of [i + 1, i - 1, i + cols, i - cols]) {
      if (v < 0 || v >= prev.length || prev[v] !== -1 || Math.abs((v % cols) - (i % cols)) > 1) continue
      prev[v] = i
      if (!blocked(point(v))) q.push(v)
    }
  }
  return []
}
