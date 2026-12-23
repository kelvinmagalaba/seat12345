export type Point = { x: number; z: number }
export type Fixture = Point & {
  id: string
  kind: string
  label: string
  w: number
  d: number
  capacity: number
  angle: number
  color: string
  assetId?: string
  offsets?: Record<string, number[]>
}
export type Scene = { theme: string; width: number; depth: number; floor: string; objects: Fixture[] }
export type Guest = {
  id: string
  name: string
  email: string
  phone: string
  category: string
  group: string
  rsvp: string
  notes: string
  accessibility: string
  table: string | null
  seat: number | null
  locked: boolean
  consent: boolean
  intro: string
  avoid?: string[]
  optIn: boolean
  code: string
}
export type Item = {
  title: string
  detail: string
  category: string
  start: string
  end: string
  image: string
  hidden: boolean
}
export type EventData = {
  name: string
  slug: string
  category: string
  date: string
  start: string
  end: string
  venue: string
  location: string
  country: string
  zone: string
  currency: string
  host: string
  description: string
  cover: string
  capacity: number
  scene: Scene
  guests: Guest[]
  menu: Item[]
  program: Item[]
  privateSearch?: boolean
  gallery: boolean
  introductions: boolean
  announcement: string
}
export type Draft = {
  id: string
  data: EventData
  revision: number
  published: number | null
  liveSlug: string | null
  archived: boolean
  checked: string[]
}
export type Space = {
  id: string
  name: string
  kind: string
  country: string
  currency: string
  zone: string
  role: string
  restricted?: boolean
}
export type Me = {
  id: string
  email: string
  name: string
  admin: boolean
  workspaces: Space[]
  invites: { id: string; name: string; role: string }[]
}
export type Summary = {
  id: string
  name: string
  date: string
  venue: string
  published: number | null
  revision: number
  archived: boolean
  guests: number
  seated: number
  theme: string
  slug: string
}
export type Seat = { table_id: string | null; seat: number | null; name: string; partial?: boolean }
export const uid = () => crypto.randomUUID()
export const themes = ['Elegant Ballroom', 'Outdoor Garden', 'Modern Conference', 'Blank venue']
export const names: Record<string, string> = {
  round: 'Round table',
  rectangle: 'Long table',
  square: 'Square table',
  vip: 'VIP table',
  head: 'Head table',
  chair: 'Chair',
  stage: 'Stage',
  dance: 'Dance floor',
  entrance: 'Entrance',
  exit: 'Exit',
  wall: 'Wall',
  column: 'Column',
  desk: 'Registration',
  tree: 'Tree',
  plant: 'Plant',
  lamp: 'Light',
  screen: 'Screen',
  checkpoint: 'Checkpoint',
  stairs: 'Stairs',
  window: 'Window',
}
const sizes: Record<string, number[]> = {
  round: [2.35, 2.35, 8],
  vip: [2.5, 2.5, 8],
  rectangle: [3, 1.35, 8],
  head: [4, 1.1, 6],
  square: [1.9, 1.9, 8],
  chair: [0.55, 0.55],
  stage: [8, 2.4],
  dance: [5.5, 5.5],
  entrance: [3.2, 0.55],
  exit: [0.55, 2],
  wall: [4, 0.24],
  column: [0.7, 0.7],
  desk: [2, 0.7],
  tree: [1.65, 1.65],
  plant: [0.75, 0.75],
  lamp: [0.35, 0.35],
  screen: [4, 0.22],
  checkpoint: [1, 0.65],
  stairs: [2.8, 1.5],
  window: [2.8, 0.25],
}
export function fixture(
  kind: string,
  x: number,
  z: number,
  label = names[kind],
  id: string = uid(),
): Fixture {
  const [w, d, capacity = 0] = sizes[kind]
  const color = capacity
    ? '#fff8e8'
    : (
        {
          stage: '#b0875b',
          dance: '#e6c999',
          tree: '#35755a',
          plant: '#47805b',
          entrance: '#126858',
          exit: '#a35e46',
          screen: '#27494a',
          wall: '#dfd8c8',
          checkpoint: '#317767',
        } as Record<string, string>
      )[kind] || '#bd9966'
  return { id, kind, x, z, label, w, d, capacity, angle: 0, color, offsets: {} }
}
export function template(theme = themes[0]): Scene {
  const room: Scene = {
    width: 24,
    depth: 22,
    theme,
    floor: theme === themes[1] ? '#a3be8b' : theme === themes[2] ? '#d9dfe1' : '#ead9bb',
    objects: [],
  }
  function add(k: string, x: number, z: number, label?: string) {
    const o = fixture(k, x, z, label, k + '-' + room.objects.length)
    room.objects.push(o)
    return o
  }
  add('entrance', 12, 21.4)
  if (theme === themes[3]) return room
  add('exit', 23.55, 4)
  add('stage', 12, 1.8, theme === themes[2] ? 'Keynote' : 'Main stage')
  if (theme === themes[2]) {
    add('screen', 12, 0.4)
    add('desk', 4, 20.6)
  } else add('dance', 12, 9.5)
  let i = 0
  for (const z of [6, 11.35, 16.7])
    for (const x of theme === themes[2]
      ? [4.2, 11.8, 19.5]
      : z > 15
        ? [4.25, 9.3, 14.7, 19.75]
        : [4.25, 19.75]) {
      const kind = theme === themes[2] && z < 15 ? 'rectangle' : i === 0 ? 'vip' : 'round'
      add(kind, x, z, 'Table ' + String(++i).padStart(2, '0'))
    }
  for (const x of [1.25, 22.75])
    for (const z of [1.45, 8.55, 14.35, 20.6])
      add(theme === themes[1] ? 'tree' : z === 1.45 || z > 19 ? 'plant' : 'column', x, z)
  return room
}
export const slugify = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72)
export function newEvent(space: Space, name: string, date: string, theme: string): EventData {
  return {
    name,
    slug: (slugify(name) || 'event') + '-' + uid().slice(0, 5),
    date,
    category: 'Wedding',
    start: '17:00',
    end: '22:00',
    venue: '',
    location: '',
    country: space.country,
    currency: space.currency,
    zone: space.zone,
    host: '',
    description: '',
    cover: '',
    capacity: 250,
    scene: template(theme),
    guests: [],
    menu: [],
    program: [],
    gallery: true,
    introductions: false,
    announcement: '',
  }
}
export const newGuest = (name = ''): Guest => ({
  id: uid(),
  name,
  email: '',
  phone: '',
  category: 'Friends',
  group: '',
  rsvp: 'Pending',
  notes: '',
  accessibility: '',
  table: null,
  seat: null,
  locked: false,
  consent: false,
  intro: '',
  optIn: false,
  code: uid(),
})
export const turn = (a: number) => (a * Math.PI) / 180
export function world(f: Fixture, x: number, z: number): Point {
  const c = Math.cos(turn(f.angle)),
    s = Math.sin(turn(f.angle))
  return { x: f.x + c * x - s * z, z: f.z + s * x + c * z }
}
export function chairs(f: Fixture) {
  return Array.from({ length: f.capacity }, (_, i) => {
    const a = (i * 2 * Math.PI) / f.capacity
    const round = ['round', 'vip'].includes(f.kind)
    let x = Math.sin(a) * (f.w / 2 + 0.5),
      z = Math.cos(a) * (f.d / 2 + 0.5)
    if (!round) {
      const side = Math.ceil(f.capacity / 2)
      x = (((i % side) + 0.5) / (i < side ? side : f.capacity - side) - 0.5) * f.w
      z = (i < side ? 1 : -1) * (f.d / 2 + 0.45)
    }
    const offset = f.offsets?.[i + 1]
    return {
      ...world(f, x + (offset?.[0] || 0), z + (offset?.[1] || 0)),
      angle: turn(f.angle) - (round ? a : i < Math.ceil(f.capacity / 2) ? 0 : Math.PI),
      seat: i + 1,
    }
  })
}
export function keepInside(room: Scene, o: Fixture) {
  const c = Math.abs(Math.cos(turn(o.angle))),
    s = Math.abs(Math.sin(turn(o.angle)))
  const dx = (c * o.w + s * o.d) / 2,
    dz = (c * o.d + s * o.w) / 2
  return {
    ...o,
    x: Math.max(dx, Math.min(room.width - dx, o.x)),
    z: Math.max(dz, Math.min(room.depth - dz, o.z)),
  }
}
export function suggest(guests: Guest[], s: Scene) {
  const result = guests.map((g) => ({ ...g }))
  const entrance = s.objects.find((o) => o.kind === 'entrance') || { x: 0, z: 0 }
  const tables = s.objects.filter((o) => o.capacity)
  const used = new Map(
    tables.map((t) => [t.id, new Set(result.filter((g) => g.table === t.id).map((g) => g.seat))]),
  )
  const waiting = result
    .filter((g) => !g.locked && !g.table && g.rsvp !== 'Declined')
    .sort(
      (a, b) =>
        Number(!!b.accessibility) - Number(!!a.accessibility) ||
        Number(b.category === 'VIP') - Number(a.category === 'VIP') ||
        a.group.localeCompare(b.group),
    )
  const groups = new Map<string, Set<string>>()
  const group = (g: Guest) => {
    if (g.group && g.table) {
      if (!groups.has(g.group)) groups.set(g.group, new Set())
      groups.get(g.group)!.add(g.table)
    }
  }
  result.forEach(group)
  for (const g of waiting) {
    const score = (t: Fixture) =>
      (groups.get(g.group)?.has(t.id) ? 80 : 0) +
      (g.category === 'VIP' && t.kind === 'vip' ? 100 : 0) -
      (g.accessibility ? Math.hypot(t.x - entrance.x, t.z - entrance.z) : 0)
    const t = tables
      .filter((t) => !g.avoid?.includes(t.id) && used.get(t.id)!.size < t.capacity)
      .sort((a, b) => score(b) - score(a))[0]
    if (!t) continue
    const slots = used.get(t.id)!
    let i = 1
    while (slots.has(i)) i++
    g.table = t.id
    g.seat = i
    slots.add(i)
    group(g)
  }
  return result
}

export type Asset = {
  id: string
  name: string
  category: string
  version: number
  state: string
  triangles: number
}
