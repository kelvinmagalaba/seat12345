import { useEffect, useRef } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { chairs, turn, world, themes, type Fixture, type Point, type Scene, type Seat } from './model'
import { obstacles } from './route'
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown } from 'lucide-react'

type Props = {
  room: Scene
  selected: string[]
  seat?: Seat
  path: Point[]
  view: string
  onPick: (id: string) => void
  onMove?: (id: string, p: Point) => void
  onFail: () => void
  hero?: boolean
}
type Batch = { geometry: T.BufferGeometry; color: string; transforms: T.Matrix4[]; ids: string[] }
const gold = '#ba8948',
  linen = '#fff5df',
  green = '#196952',
  ink = '#124b42',
  pink = '#ce654e'
type Geometry = { positions: number[]; indices: number[] }
const cache = new Map<string, Geometry>()
function build(room: Scene, props: Props) {
  const models = new Map<string, T.BufferGeometry>()
  const scene = new T.Scene(),
    batches = new Map<string, Batch>()
  const cube = new T.BoxGeometry(),
    cylinder = new T.CylinderGeometry(0.5, 0.5, 1, 32),
    sphere = new T.SphereGeometry(0.5, 12, 8)
  const tmp = new T.Object3D()
  const put = (
    geo: T.BufferGeometry,
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    a = 0,
    id = '',
  ) => {
    const key = geo.uuid + c
    if (!batches.has(key)) batches.set(key, { geometry: geo, color: c, transforms: [], ids: [] })
    const b = batches.get(key)!
    tmp.position.set(x, y, z)
    tmp.rotation.set(0, -a, 0)
    tmp.scale.set(w, h, d)
    tmp.updateMatrix()
    b.transforms.push(tmp.matrix.clone())
    b.ids.push(id)
  }
  const { width: W, depth: D, theme } = room,
    garden = theme === themes[1],
    conference = theme === themes[2]
  const box = (...p: Parameters<typeof put> extends [any, ...infer Rest] ? Rest : never) => put(cube, ...p)
  const ball = (...p: Parameters<typeof box>) => put(sphere, ...p)
  const tube = (...p: Parameters<typeof box>) => put(cylinder, ...p)
  box('#bda787', W / 2, -0.23, D / 2, W + 0.2, 0.42, D + 0.2)
  box(room.floor, W / 2, -0.015, D / 2, W, 0.04, D)
  if (!garden && theme !== themes[3]) {
    for (let i = 1; i < W; i += 2) box('#cfbea5', i, 0.009, D / 2, 0.014, 0.009, D)
    for (let i = 1; i < D; i += 2) box('#cfbea5', W / 2, 0.009, i, W, 0.009, 0.014)
    box('#e9ddc5', W / 2, 2.34, -0.1, W, 4.7, 0.22)
    box('#ecdfc9', -0.1, 1.9, D / 2, 0.22, 3.8, D)
    for (let i = 1.65; i < W - 1; i += 3.5) {
      box('#b79460', i, 2.42, 0.025, 2.74, 3.96, 0.12)
      box(conference ? '#68888a' : '#98afa6', i, 2.42, 0.11, 2.55, 3.78, 0.12)
      box(linen, i, 2.42, 0.21, 0.09, 3.78, 0.1)
      box(linen, i, 2.64, 0.21, 2.58, 0.09, 0.1)
    }
    for (let i = 1.5; i < D - 1; i += 3.5) {
      box('#a8bcb6', 0.025, 2, i, 0.09, 3.18, 2.42)
      box(linen, 0.11, 2, i, 0.12, 3.18, 0.1)
      box(linen, 0.11, 2.36, i, 0.12, 0.1, 2.5)
    }
    box(gold, W / 2, 4.69, 0, W, 0.15, 0.42)
    box(gold, 0, 3.8, D / 2, 0.42, 0.12, D)
    if (!conference)
      for (let i = 1.65; i < W - 1; i += 3.5) {
        for (const side of [-1, 1]) {
          box('#e1bc89', i + side * 1.23, 2.32, 0.32, 0.26, 4.42, 0.19)
          box(linen, i + side * 1.1, 2.32, 0.32, 0.08, 4.42, 0.16)
        }
        box(linen, i, 4.46, 0.31, 2.92, 0.28, 0.2)
      }
    if (props.view === 'Walk') box('#fff7e9', W / 2, 5.2, D / 2, W, 0.18, D)
  } else if (garden) {
    for (let z = 3; z < D - 1; z += 6) {
      for (let x = 1; x < W; x += 0.6) {
        const y = 4.6 - 0.7 * Math.sin((Math.PI * x) / W)
        box('#72593c', x, y, z, 0.61, 0.026, 0.026)
        ball('#fff0b0', x, y - 0.09, z, 0.17, 0.19, 0.17)
      }
    }
    box('#d8cfaa', W / 2, 0.011, D / 2, 1.5, 0.01, D)
    for (let i = 1; i < D; i += 2) box('#d8cfaa', W / 2, 0.018, i, 1.6, 0.02, 0.8)
  }
  function chair(x: number, z: number, a: number, id: string, highlight: boolean) {
    const color = highlight ? pink : conference ? ink : gold
    if (room.objects.length > 130) box(color, x, 0.29, z, 0.46, 0.54, 0.48, a, id)
    else
      for (const side of [-1, 1])
        for (const front of [-1, 1]) {
          const dx = side * 0.215,
            dz = front * 0.212
          tube(
            color,
            x + dx * Math.cos(a) - dz * Math.sin(a),
            0.29,
            z + dz * Math.cos(a) + dx * Math.sin(a),
            0.055,
            0.58,
            0.055,
            a,
            id,
          )
        }
    box(highlight ? pink : linen, x, 0.6, z, 0.56, 0.12, 0.54, a, id)
    box(color, x - Math.sin(a) * 0.24, 0.83, z + Math.cos(a) * 0.24, 0.52, 0.65, 0.09, a, id)
    if (highlight) {
      tube(pink, x, 1.65, z, 0.11, 1, 0.11, 0, id)
      ball(pink, x, 2.32, z, 0.65, 0.65, 0.65, 0, id)
      ball(linen, x, 2.32, z, 0.35, 0.35, 0.7, 0, id)
    }
  }
  function plant(x: number, y: number, z: number, r: number, id: string) {
    tube('#8c6744', x, y + r * 0.4, z, 0.34 * r, 0.86 * r, 0.34 * r, 0, id)
    for (let i = 0; i < 5; i++)
      ball(
        i % 2 ? '#4f855c' : green,
        x + Math.cos(i * 2) * r * 0.32,
        y + r * (0.94 + i * 0.105),
        z + Math.sin(i * 2) * r * 0.32,
        0.92 * r,
        1.25 * r,
        0.83 * r,
        0,
        id,
      )
  }
  function object(f: Fixture) {
    const { x, z, w, d, id, kind: k } = f,
      a = turn(f.angle),
      color = f.color || linen,
      selected = props.selected.includes(id) || props.seat?.table_id === id
    function local(
      geo: T.BufferGeometry,
      c: string,
      lx: number,
      y: number,
      lz: number,
      width: number,
      height: number,
      depth: number,
    ) {
      const p = world(f, lx, lz)
      put(geo, c, p.x, y, p.z, width, height, depth, a, id)
    }
    if (f.capacity) {
      const geo = ['round', 'vip'].includes(k) ? cylinder : cube
      local(geo, selected ? green : color, 0, 0.48, 0, w, 0.9, d)
      local(geo, k === 'vip' ? gold : color, 0, 0.955, 0, w + 0.045, 0.06, d + 0.045)
      local(geo, selected ? green : color, 0, 1, 0, w, 0.045, d)
      for (const c of chairs(f)) {
        chair(c.x, c.z, c.angle, id, props.seat?.table_id === id && props.seat?.seat === c.seat)
        const px = x + (c.x - x) * 0.52,
          pz = z + (c.z - z) * 0.52
        tube(gold, px, 1.05, pz, 0.37, 0.03, 0.37, 0, id)
        tube('#fffdf3', px, 1.08, pz, 0.32, 0.035, 0.32, 0, id)
      }
      tube(gold, x, 1.22, z, 0.25, 0.39, 0.25, 0, id)
      if (!conference)
        for (let i = 0; i < 8; i++)
          ball(
            [linen, '#ce8d78', '#397052', '#ffe5c1'][i % 4],
            x + 0.18 * Math.cos(i),
            1.49 + (i % 3) * 0.09,
            z + 0.18 * Math.sin(i),
            0.33,
            0.35,
            0.33,
            0,
            id,
          )
    } else if (k === 'asset' && f.assetId && cache.has(f.assetId)) {
      const id = f.assetId
      if (!models.has(id)) {
        const raw = cache.get(id)!,
          mesh = new T.BufferGeometry()
        mesh.setAttribute('position', new T.Float32BufferAttribute(raw.positions, 3))
        mesh.setIndex(raw.indices)
        mesh.computeVertexNormals()
        mesh.center()
        mesh.computeBoundingBox()
        const size = mesh.boundingBox!.getSize(new T.Vector3())
        mesh.scale(1 / Math.max(0.001, size.x), 1 / Math.max(0.001, size.y), 1 / Math.max(0.001, size.z))
        models.set(id, mesh)
      }
      const h = (w + d) / 2
      local(models.get(id)!, color, 0, h / 2, 0, w, h, d)
    } else if (k === 'chair') chair(x, z, a, id, false)
    else if (k === 'tree' || k === 'plant') plant(x, 0, z, w, id)
    else if (k === 'stage') {
      local(cube, color, 0, 0.28, 0, w, 0.55, d)
      local(cube, linen, 0, 0.59, 0, w, 0.07, d)
      local(cube, ink, 0, 2.15, -d * 0.42, w * 0.75, 3.1, 0.16)
      for (const side of [-1, 1]) {
        local(cylinder, gold, w * 0.39 * side, 2.2, -d * 0.42, 0.15, 3.25, 0.15)
        const p = world(f, w * 0.43 * side, 0.12)
        plant(p.x, 0.6, p.z, 0.78, id)
      }
      local(cube, gold, 0, 3.8, -d * 0.42, w * 0.8, 0.16, 0.21)
      if (!conference)
        for (let i = 0; i < 18; i++)
          local(
            sphere,
            [green, linen, '#dfb188'][i % 3],
            w * (i / 18 - 0.45) * 0.83,
            3.76,
            -d * 0.33,
            0.48,
            0.44,
            0.49,
          )
      local(cube, conference ? '#c3dfe2' : '#fff3dc', 0, 2.26, -d * 0.35, w * 0.49, 1.99, 0.18)
      local(cube, gold, 0, 0.24, d * 0.57, w * 0.51, 0.3, 0.42)
    } else if (k === 'dance') {
      for (let i = 0; i < 6; i++)
        for (let j = 0; j < 6; j++)
          local(
            cube,
            (i + j) % 2 ? color : linen,
            w * ((i + 0.5) / 6 - 0.5),
            0.038,
            d * ((j + 0.5) / 6 - 0.5),
            w / 6,
            0.06,
            d / 6,
          )
    } else if (k === 'column' || k === 'lamp') {
      tube(color, x, 1.6, z, w * 0.68, 3.2, d * 0.68, 0, id)
      for (const y of [0.18, 3.2]) tube(linen, x, y, z, w, 0.32, d, 0, id)
      ball('#fff3b5', x, 3.58, z, 0.57, 0.55, 0.57, 0, id)
    } else if (k === 'stairs') {
      for (let i = 0; i < 4; i++)
        local(cube, color, 0, 0.08 * (i + 1), d * (0.375 - i / 4), w, 0.16 * (i + 1), d / 4)
    } else if (['exit', 'entrance', 'checkpoint'].includes(k)) {
      local(cube, color, 0, 0.06, 0, w, 0.09, d)
      for (const side of [-1, 1]) local(cylinder, gold, w * 0.45 * side, 1, 0, 0.11, 2, 0.11)
      local(cube, color, 0, 2.08, 0, w, 0.28, 0.14)
    } else
      local(
        cube,
        k === 'window' ? '#84babe' : color,
        0,
        k === 'desk' ? 0.55 : 1.55,
        0,
        w,
        k === 'desk' ? 1.1 : 3.1,
        d,
      )
    if (selected && !f.capacity) local(cube, green, 0, 0.045, 0, w + 0.3, 0.06, d + 0.3)
  }
  room.objects.forEach(object)
  props.path.forEach((p, i) => {
    if (i % 6 === 0 && i < props.path.length - 1) {
      const next = props.path[i + 1],
        angle = Math.atan2(next.z - p.z, next.x - p.x)
      for (const sign of [-1, 1]) {
        const a = angle + sign * 0.65
        box(pink, p.x - 0.14 * Math.cos(a), 0.17, p.z - 0.14 * Math.sin(a), 0.38, 0.08, 0.105, a)
      }
    } else if (i % 2 === 0) tube(pink, p.x, 0.16, p.z, 0.18, 0.1, 0.18)
  })
  for (const b of batches.values()) {
    const mesh = new T.InstancedMesh(
      b.geometry,
      new T.MeshStandardMaterial({ color: b.color, roughness: 0.82 }),
      b.ids.length,
    )
    b.transforms.forEach((m, i) => mesh.setMatrixAt(i, m))
    mesh.userData.ids = b.ids
    mesh.castShadow = true
    mesh.receiveShadow = true
    scene.add(mesh)
  }
  scene.add(new T.HemisphereLight('#fff9ee', '#c3c1ae', 1.72))
  const sun = new T.DirectionalLight('#ffefcc', 2.32)
  sun.position.set(W * 0.85, 24, D * 0.9)
  sun.target.position.set(W / 2, 0, D / 2)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  const half = Math.max(W, D) * 0.75
  Object.assign(sun.shadow.camera, { left: -half, right: half, bottom: -half, top: half, far: 250 })
  sun.shadow.normalBias = 0.025
  scene.add(sun, sun.target)
  return scene
}
export default function ThreeView(props: Props) {
  const mount = useRef<HTMLDivElement>(null),
    latest = useRef(props)
  latest.current = props
  const redraw = useRef(() => {}),
    nudge = useRef((key: string) => {})
  useEffect(() => {
    const el = mount.current!
    let renderer: T.WebGLRenderer
    try {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false })
    } catch {
      latest.current.onFail()
      return
    }
    const canvas = renderer.domElement
    el.append(canvas)
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.7))
    renderer.shadowMap.enabled = props.room.objects.length < 175
    renderer.shadowMap.type = T.PCFSoftShadowMap
    const { room, view, hero } = latest.current
    let scene = build(room, latest.current)
    const walk = view === 'Walk',
      ortho = view === 'Top',
      size = Math.max(room.width, room.depth)
    const camera = ortho ? new T.OrthographicCamera() : new T.PerspectiveCamera(walk ? 74 : 39, 1, 0.04, 550)
    const controls = new OrbitControls(camera, canvas)
    const center = new T.Vector3(room.width / 2, 0, room.depth / 2)
    controls.target.copy(center)
    controls.maxPolarAngle = Math.PI * 0.489
    controls.minDistance = 2
    controls.maxDistance = size * 6
    const start = props.path[0] ||
      room.objects.find((o) => o.kind === 'entrance') || { x: room.width / 2, z: room.depth - 1 }
    let yaw = 0,
      tilt = -0.15
    function orient() {
      camera.rotation.order = 'YXZ'
      camera.rotation.set(tilt, yaw, 0)
    }
    if (walk) {
      controls.enabled = false
      camera.position.set(start.x, 1.58, start.z)
      orient()
    }
    function render() {
      renderer.render(scene, camera)
    }
    let positioned = false
    function sizeView() {
      const w = el.clientWidth || 350,
        h = el.clientHeight || 340,
        r = w / h
      renderer.setSize(w, h)
      if (camera instanceof T.PerspectiveCamera) camera.aspect = r
      else {
        const half = Math.max(room.width / r, room.depth) * 0.56
        Object.assign(camera, {
          left: -half * r,
          right: half * r,
          top: half,
          bottom: -half,
          near: 0.01,
          far: 600,
        })
      }
      camera.updateProjectionMatrix()
      if (!walk && !positioned) {
        const vector =
          view === 'Front'
            ? [0, 0.4, 1]
            : view === 'Side'
              ? [1, 0.5, 0]
              : ortho
                ? [0, 1, 0.0001]
                : [0.54, 0.97, 1]
        const distance = (size * (hero ? 2.12 : 2.22)) / Math.min(1, r)
        camera.position.copy(center).add(new T.Vector3(...vector).normalize().multiplyScalar(distance))
        controls.update()
        positioned = true
      }
      render()
    }
    const observer = new ResizeObserver(sizeView)
    observer.observe(el)
    let disposed = false
    const requests = new Set<string>()
    function loadAssets() {
      const ids = latest.current.room.objects
        .map((o) => o.assetId)
        .filter((id): id is string => !!id && !cache.has(id) && !requests.has(id))
      for (const id of new Set(ids)) {
        requests.add(id)
        fetch('/api/v1/public/assets/' + encodeURIComponent(id))
          .then((r) => {
            if (!r.ok) throw Error()
            return r.json()
          })
          .then((data) => {
            if (disposed) return
            cache.set(id, data)
            release()
            scene = build(latest.current.room, latest.current)
            render()
          })
          .catch(() => {
            if (!disposed) latest.current.onFail()
          })
      }
    }
    loadAssets()
    controls.addEventListener('change', render)
    function release() {
      scene.traverse((o) => {
        if (o instanceof T.DirectionalLight) o.shadow.dispose()
        if (o instanceof T.InstancedMesh) {
          o.geometry.dispose()
          o.material.dispose()
          o.dispose()
        }
      })
    }
    let previous = latest.current
    redraw.current = () => {
      if (previous === latest.current) return
      renderer.shadowMap.enabled = latest.current.room.objects.length < 175
      previous = latest.current
      release()
      scene = build(previous.room, previous)
      loadAssets()
      render()
    }
    const ray = new T.Raycaster(),
      ground = new T.Plane(new T.Vector3(0, 1, 0), 0)
    function cast(e: PointerEvent) {
      const b = canvas.getBoundingClientRect()
      ray.setFromCamera(
        new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2),
        camera,
      )
    }
    let drag: { id: string; sx: number; sy: number; yaw: number; tilt: number; move: boolean } | null = null
    function down(e: PointerEvent) {
      if (!e.isPrimary) {
        drag = null
        return
      }
      cast(e)
      const hit = ray
        .intersectObjects(scene.children, false)
        .find((h) => h.instanceId != null && h.object.userData.ids[h.instanceId])
      const id = hit?.object.userData.ids[hit.instanceId!] || ''
      const move = !!id && !walk && !!latest.current.onMove && latest.current.selected.includes(id)
      drag = { id, sx: e.clientX, sy: e.clientY, yaw, tilt, move }
      if (move || walk) {
        controls.enabled = false
        canvas.setPointerCapture(e.pointerId)
      }
    }
    function motion(e: PointerEvent) {
      if (!drag) return
      if (walk) {
        yaw = drag.yaw - (e.clientX - drag.sx) * 0.008
        tilt = T.MathUtils.clamp(drag.tilt - (e.clientY - drag.sy) * 0.006, -1.2, 1)
        orient()
        render()
      }
    }
    function up(e: PointerEvent) {
      if (drag) {
        if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) latest.current.onPick(drag.id)
        else if (drag.move) {
          cast(e)
          const p = ray.ray.intersectPlane(ground, new T.Vector3())
          if (p) latest.current.onMove?.(drag.id, { x: p.x, z: p.z })
        }
      }
      drag = null
      controls.enabled = !walk
    }
    nudge.current = (key) => {
      if (!walk) return
      if (key === 'left' || key === 'right') yaw += key === 'left' ? 0.2 : -0.2
      else {
        const blocked = obstacles(latest.current.room)
        for (let i = 0; i < 5; i++) {
          const d = key === 'up' ? -0.115 : 0.115,
            x = camera.position.x + Math.sin(yaw) * d,
            z = camera.position.z + Math.cos(yaw) * d
          if (!blocked({ x, z })) camera.position.set(x, 1.58, z)
        }
      }
      orient()
      render()
    }
    const keyboard = (e: KeyboardEvent) => {
      if (walk && !(e.target as HTMLElement)?.closest('input,textarea,select') && e.key.startsWith('Arrow')) {
        e.preventDefault()
        nudge.current(e.key.slice(5).toLowerCase())
      }
    }
    const fail = () => {
      if (!disposed) latest.current.onFail()
    }
    window.addEventListener('keydown', keyboard)
    canvas.addEventListener('pointerdown', down, true)
    canvas.addEventListener('pointermove', motion)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('webglcontextlost', fail)
    sizeView()
    return () => {
      disposed = true
      observer.disconnect()
      window.removeEventListener('keydown', keyboard)
      controls.dispose()
      release()
      canvas.removeEventListener('webglcontextlost', fail)
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    }
  }, [props.view, props.room.width, props.room.depth, props.room.theme])
  useEffect(() => redraw.current(), [props.room, props.seat, props.path, props.selected])
  return (
    <>
      <div className="webgl" ref={mount} />
      {props.view === 'Walk' && (
        <div className="walk">
          {[ChevronLeft, ChevronUp, ChevronDown, ChevronRight].map((Icon, i) => {
            const k = ['left', 'up', 'down', 'right'][i]
            return (
              <button aria-label={k} key={k} onClick={() => nudge.current(k)}>
                <Icon />
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}
