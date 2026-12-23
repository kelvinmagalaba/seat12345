import { lazy, Suspense, useState, useRef, useEffect, useMemo, type PointerEvent } from 'react'
import {
  Undo2,
  Redo2,
  Plus,
  Minus,
  Copy,
  RotateCw,
  Trash2,
  Grid2x2,
  Box,
  Footprints,
  LocateFixed,
  Layers,
  Move,
  ChevronDown,
} from 'lucide-react'
import {
  type Asset,
  type Scene,
  type Point,
  type Fixture,
  type Guest,
  type Seat,
  fixture,
  keepInside,
  names,
  template,
  themes,
  chairs,
  uid,
} from './model'
import { route } from './route'
const ThreeView = lazy(() => import('./ThreeView'))
type Props = {
  room: Scene
  onChange?: (scene: Scene) => void
  seat?: Seat
  guests?: Guest[]
  origin?: string
  hero?: boolean
  initial?: string
}
export default function Studio({ room, guests, onChange, seat, origin, hero, initial = '3D' }: Props) {
  const [assets, library] = useState<Asset[]>([]),
    [filter, search] = useState('')
  const online =
    !document.getElementById('vf-offline') &&
    typeof fetch === 'function' &&
    ['http:', 'https:'].includes(location.protocol) &&
    location.pathname !== '/preview'
  useEffect(() => {
    if (online && onChange)
      fetch('/api/v1/public/assets')
        .then((r) => (r.ok ? r.json() : []))
        .then((items) => {
          if (Array.isArray(items)) library(items)
        })
        .catch(() => {})
  }, [online, !!onChange])
  const [view, setView] = useState(initial),
    [selected, select] = useState<string[]>([]),
    [multi, setMulti] = useState(false),
    [grid, setGrid] = useState(true),
    [preview, showModel] = useState<Asset>(),
    [snap, setSnap] = useState(true)
  const [failed, fail] = useState(false),
    [accessible, setAccessible] = useState(false),
    [reset, restart] = useState(0),
    [kind, choose] = useState('round')
  const [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, z: 0 }),
    [chair, pickChair] = useState(1)
  const past = useRef<Scene[]>([]),
    future = useRef<Scene[]>([])
  const ref = useRef<SVGSVGElement>(null),
    drag = useRef<{ id: string; p: Point; offset: Point } | null>(null)
  const [ghost, setGhost] = useState<Fixture | null>(null)
  const active = room.objects.find((o) => o.id === selected[0])
  const path = useMemo(
    () => (seat ? route(room, seat, origin, accessible) : []),
    [room, seat, origin, accessible],
  )
  const commit = (next: Scene) => {
    if (onChange) {
      past.current = [...past.current.slice(-39), room]
      future.current = []
      onChange(next)
    }
  }
  const undo = (reverse = false) => {
    const a = reverse ? future : past,
      b = reverse ? past : future
    if (a.current.length && onChange) {
      b.current.push(room)
      onChange(a.current.pop()!)
      select([])
    }
  }
  const edit = (patch: Partial<Fixture>) =>
    commit({
      ...room,
      objects: room.objects.map((o) => (selected.includes(o.id) ? keepInside(room, { ...o, ...patch }) : o)),
    })
  const remove = () => {
    commit({ ...room, objects: room.objects.filter((o) => !selected.includes(o.id)) })
    select([])
  }
  const add = (copy?: Fixture) => {
    const count = room.objects.filter((o) => o.capacity).length
    const item = copy
      ? { ...copy, x: copy.x + 1.25, z: copy.z + 1.25, id: uid(), label: copy.label + ' copy' }
      : fixture(kind, room.width / 2, room.depth * 0.55)
    if (!copy && item.capacity) item.label = 'Table ' + String(count + 1).padStart(2, '0')
    // Pick a free floor position instead of dropping new tables on one another.
    if (item.capacity) {
      const gap = (f: Fixture) => Math.max(f.w, f.d) / 2 + (f.capacity ? 0.85 : 0)
      const r = gap(item)
      const fixed = room.objects.map((f) => ({ ...f, r: gap(f) }))
      let best = Infinity,
        target = { x: item.x, z: item.z }
      for (let x = r; x < room.width - r; x += 0.5)
        for (let z = r; z < room.depth - r; z += 0.5) {
          const distance = Math.hypot(item.x - x, item.z - z)
          if (distance < best && fixed.every((f) => Math.hypot(f.x - x, f.z - z) > r + f.r)) {
            best = distance
            target = { x: round(x), z: round(z) }
          }
        }
      Object.assign(item, target)
    }
    commit({ ...room, objects: [...room.objects, keepInside(room, item)] })
    select([item.id])
    pickChair(1)
  }
  const pick = (id: string) => {
    pickChair(1)
    select((old) =>
      multi && id ? (old.includes(id) ? old.filter((s) => s !== id) : [...old, id]) : id ? [id] : [],
    )
  }
  const round = (n: number) => Math.round(n * (snap ? 4 : 100)) / (snap ? 4 : 100)
  const move = (id: string, p: Point) => {
    const f = room.objects.find((o) => o.id === id)
    if (!f || !onChange) return
    const ids = selected.includes(id) ? selected : [id]
    commit({
      ...room,
      objects: room.objects.map((o) =>
        ids.includes(o.id)
          ? keepInside(room, { ...o, x: round(o.x + p.x - f.x), z: round(o.z + p.z - f.z) })
          : o,
      ),
    })
    select(ids)
  }
  useEffect(() => {
    if (!onChange) return
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        undo(e.shiftKey)
      }
      if (e.key === 'Delete' && active) remove()
      if (e.key === 'Escape') select([])
      if (active && e.key.startsWith('Arrow') && view !== 'Walk') {
        e.preventDefault()
        move(active.id, {
          x: active.x + (e.key === 'ArrowRight' ? 0.25 : e.key === 'ArrowLeft' ? -0.25 : 0),
          z: active.z + (e.key === 'ArrowDown' ? 0.25 : e.key === 'ArrowUp' ? -0.25 : 0),
        })
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const xy = (e: PointerEvent) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ref.current!.getScreenCTM()!.inverse())
    return { x: p.x, z: p.y }
  }
  function start(e: PointerEvent<SVGSVGElement>) {
    const id = (e.target as SVGElement).closest('[data-fixture]')?.getAttribute('data-fixture') || ''
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id, p: xy(e), offset: { x: e.clientX, z: e.clientY } }
  }
  function motion(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d) return
    const p = xy(e),
      f = room.objects.find((o) => o.id === d.id)
    if (f && onChange)
      setGhost(keepInside(room, { ...f, x: round(f.x + p.x - d.p.x), z: round(f.z + p.z - d.p.z) }))
    else if (!f) setPan((old) => ({ x: old.x + d.p.x - p.x, z: old.z + d.p.z - p.z }))
  }
  function stop(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (d && Math.hypot(e.clientX - d.offset.x, e.clientY - d.offset.z) < 5) pick(d.id)
    else if (ghost) move(ghost.id, ghost)
    drag.current = null
    setGhost(null)
  }
  const W = room.width,
    D = room.depth
  function flat(o: Fixture) {
    const focus = selected.includes(o.id) || o.id === seat?.table_id
    const color = focus ? '#116354' : o.color
    const c = chairs(o)
    return (
      <g key={o.id} data-fixture={o.id} style={{ cursor: onChange ? 'grab' : 'pointer' }}>
        <g
          transform={`translate(${o.x} ${o.z}) rotate(${o.angle})`}
          fill={color}
          stroke={focus ? '#083e33' : '#957f5e'}
          strokeWidth=".055"
        >
          {['vip', 'round', 'tree', 'plant', 'column'].includes(o.kind) ? (
            <ellipse rx={o.w / 2} ry={o.d / 2} />
          ) : (
            <rect x={-o.w / 2} y={-o.d / 2} width={o.w} height={o.d} rx=".12" />
          )}
        </g>
        {c.map((q) => (
          <circle
            key={q.seat}
            cx={q.x}
            cy={q.z}
            r={o.id === seat?.table_id && seat.seat === q.seat ? 0.4 : 0.25}
            fill={o.id === seat?.table_id && seat.seat === q.seat ? '#e3563f' : focus ? '#d4b171' : '#fff'}
            stroke="#7c765f"
            strokeWidth=".05"
          />
        ))}
        {(o.capacity > 0 || o.w > 1.9) && (
          <text
            x={o.x}
            y={o.z + 0.125}
            fontSize=".42"
            textAnchor="middle"
            fill={focus || o.kind === 'entrance' || o.kind === 'screen' ? 'white' : '#173a32'}
            fontWeight="800"
          >
            {o.capacity ? o.label.replace('Table ', '') : o.label}
          </text>
        )}
      </g>
    )
  }
  function resetView() {
    setPan({ x: 0, z: 0 })
    setZoom(1)
    restart((v) => v + 1)
  }
  const code = active?.offsets?.[chair] || [0, 0]
  return (
    <div className={'studio ' + (hero ? 'heroStudio' : '')}>
      {!hero && (
        <div className="row between">
          <div className="seg">
            {[
              ['2D', Grid2x2],
              ['3D', Box],
              ['Walk', Footprints],
            ].map(([v, I]: any) => (
              <button
                key={v}
                disabled={failed && v !== '2D'}
                className={
                  v === view || (v === '3D' && ['Top', 'Side', 'Front'].includes(view)) ? 'active' : ''
                }
                onClick={() => setView(v)}
              >
                <I size={16} />
                {v}
              </button>
            ))}
          </div>
          <button className="icon" aria-label="Reset view" onClick={resetView}>
            <LocateFixed />
          </button>
        </div>
      )}
      <div className="canvas">
        {view === '2D' ? (
          <svg
            aria-label="Floor plan"
            className="plan"
            viewBox={`${pan.x + (W - W / zoom) / 2 - 1} ${pan.z + (D - D / zoom) / 2 - 1} ${W / zoom + 2} ${D / zoom + 2}`}
            ref={ref}
            onPointerDown={start}
            onPointerMove={motion}
            onPointerCancel={() => {
              drag.current = null
              setGhost(null)
            }}
            onPointerUp={stop}
          >
            <defs>
              <pattern id="grid" width="1" height="1" patternUnits="userSpaceOnUse">
                <path d="M 0 1 L0 0 1 0" stroke="#a28c6e" opacity=".37" strokeWidth=".034" fill="none" />
              </pattern>
            </defs>
            <rect width={W} height={D} fill={room.floor} stroke="#a58c65" strokeWidth=".1" />
            {grid && <rect width={W} height={D} fill="url(#grid)" />}
            {room.objects.map((o) => flat(ghost?.id === o.id ? ghost : o))}
            {path.map((q, i) =>
              i % 6 === 0 && i < path.length - 1 ? (
                <path
                  key={i}
                  fill="#b33122"
                  d="M-.38 -.28 .18 0 -.38 .28 Z"
                  transform={`translate(${q.x} ${q.z}) rotate(${(Math.atan2(path[i + 1].z - q.z, path[i + 1].x - q.x) * 180) / Math.PI})`}
                />
              ) : null,
            )}
            <polyline
              points={path.map((p) => p.x + ',' + p.z).join(' ')}
              fill="none"
              strokeWidth=".18"
              stroke="#d75037"
              strokeDasharray=".32 .15"
            />
          </svg>
        ) : (
          <Suspense fallback={<div className="loading">Preparing venue…</div>}>
            <ThreeView
              key={reset}
              room={room}
              selected={selected}
              view={view}
              hero={hero}
              onFail={() => {
                fail(true)
                setView('2D')
              }}
              seat={seat}
              path={path}
              onPick={pick}
              onMove={onChange ? move : undefined}
            />
          </Suspense>
        )}
        {view === '2D' && !hero && (
          <div className="zoom">
            <button aria-label="Zoom in" onClick={() => setZoom(Math.min(5, zoom * 1.25))}>
              <Plus />
            </button>
            <button aria-label="Zoom out" onClick={() => setZoom(Math.max(0.65, zoom / 1.25))}>
              <Minus />
            </button>
          </div>
        )}
        {!hero && view !== '2D' && view !== 'Walk' && (
          <label className="camera">
            <select aria-label="Camera" value={view} onChange={(e) => setView(e.target.value)}>
              {['3D', 'Top', 'Front', 'Side'].map((v) => (
                <option key={v} value={v}>
                  {v === '3D' ? 'Orbit' : v}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </label>
        )}
        {active && !hero && (
          <div className="selection">
            {active.label}
            {active.capacity ? ' · ' + active.capacity + ' seats' : ''}
          </div>
        )}
      </div>
      {failed && <small>3D is unavailable on this device. Use the interactive 2D plan.</small>}
      {!hero && (
        <small className="hint">
          {view === 'Walk'
            ? 'Swipe to look around. Use the arrows to walk.'
            : view === '2D'
              ? onChange
                ? 'Drag objects to move. Drag the floor to pan.'
                : 'Drag to pan and tap a table for details.'
              : 'Drag to orbit. Pinch to zoom.' +
                (onChange ? ' Select an object, then drag it to move.' : '')}
        </small>
      )}
      {seat?.table_id && (
        <div className="row between">
          <b>
            {path.length
              ? 'Approx. ' + ((path.length - 1) * 0.25).toFixed(1) + ' m to your seat'
              : 'No clear route. Ask your host.'}
          </b>
          <label className="check">
            <input type="checkbox" checked={accessible} onChange={(e) => setAccessible(e.target.checked)} />{' '}
            Wider path
          </label>
        </div>
      )}
      {onChange && (
        <>
          <div className="row tools">
            <select aria-label="Add object type" value={kind} onChange={(e) => choose(e.target.value)}>
              {Object.entries(names).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
            <button className="primary" onClick={() => add()}>
              <Plus /> Add
            </button>
            <button aria-label="Undo" className="icon" disabled={!past.current.length} onClick={() => undo()}>
              <Undo2 />
            </button>
            <button
              aria-label="Redo"
              className="icon"
              disabled={!future.current.length}
              onClick={() => undo(true)}
            >
              <Redo2 />
            </button>
          </div>
          <div className="row wrap">
            {view === '2D' && (
              <label className="check">
                <input type="checkbox" checked={grid} onChange={() => setGrid(!grid)} />
                Grid
              </label>
            )}
            <label className="check">
              <input type="checkbox" checked={snap} onChange={() => setSnap(!snap)} />
              Snap
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={multi}
                onChange={() => {
                  setMulti(!multi)
                  select([])
                }}
              />
              Select multiple
            </label>
            <select
              aria-label="Object layers"
              className="fit"
              value={active?.id || ''}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">Layers</option>
              {room.objects.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          {active && (
            <section className="panel stack">
              <div className="row between">
                <b>
                  {selected.length > 1 ? selected.length + ' selected' : names[active.kind] || 'Custom model'}
                </b>
                <div className="row">
                  <button
                    className="icon"
                    aria-label="Rotate"
                    onClick={() => edit({ angle: (active.angle + 45) % 360 })}
                  >
                    <RotateCw />
                  </button>
                  <button className="icon" aria-label="Duplicate" onClick={() => add(active)}>
                    <Copy />
                  </button>
                  <button className="icon danger" aria-label="Delete object" onClick={remove}>
                    <Trash2 />
                  </button>
                </div>
              </div>
              {selected.length > 1 ? (
                <div className="row">
                  <button onClick={() => edit({ x: active.x })}>Align X</button>
                  <button onClick={() => edit({ z: active.z })}>Align Z</button>
                </div>
              ) : (
                <label>
                  Label
                  <input value={active.label} onChange={(e) => edit({ label: e.target.value })} />
                </label>
              )}
              <div className="fields">
                {(
                  ['x', 'z', 'w', 'd', 'angle', ...(active.capacity ? ['capacity'] : [])] as (keyof Fixture)[]
                ).map((k) => (
                  <label key={k}>
                    {
                      {
                        x: 'X · m',
                        z: 'Z · m',
                        w: 'Width · m',
                        d: 'Depth · m',
                        angle: 'Rotation °',
                        capacity: 'Seats',
                      }[k as 'x']
                    }
                    <input
                      type="number"
                      step={k === 'capacity' || k === 'angle' ? 1 : 0.1}
                      value={Number(active[k])}
                      min={k === 'capacity' ? 1 : undefined}
                      onChange={(e) =>
                        edit({
                          [k]:
                            k === 'capacity'
                              ? Math.max(1, Math.min(30, Math.trunc(+e.target.value)))
                              : +e.target.value,
                        })
                      }
                    />
                  </label>
                ))}
                <label>
                  Material
                  <input
                    type="color"
                    value={active.color}
                    onChange={(e) => edit({ color: e.target.value })}
                  />
                </label>
              </div>
              {active.capacity > 0 && (
                <details>
                  <summary>Adjust a chair</summary>
                  {guests && (
                    <small>
                      {guests.find((g) => g.table === active.id && g.seat === chair)?.name || 'Available'} ·
                      Seat {chair}
                    </small>
                  )}
                  <div className="fields">
                    <label>
                      Seat
                      <select value={chair} onChange={(e) => pickChair(+e.target.value)}>
                        {chairs(active).map((q) => (
                          <option key={q.seat}>{q.seat}</option>
                        ))}
                      </select>
                    </label>
                    {[0, 1].map((i) => (
                      <label key={i}>
                        {i ? 'Z' : 'X'} offset
                        <input
                          type="number"
                          min="-2"
                          max="2"
                          step=".1"
                          value={code[i]}
                          onChange={(e) =>
                            edit({
                              offsets: {
                                ...active.offsets,
                                [chair]: code.map((v, j) => (i === j ? +e.target.value : v)),
                              },
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                </details>
              )}
              <div className="row">
                <button
                  onClick={() =>
                    commit({
                      ...room,
                      objects: room.objects.filter((o) => o.id !== active.id).concat(active),
                    })
                  }
                >
                  <Layers />
                  Bring forward
                </button>
                <button onClick={() => select([])}>Done</button>
              </div>
            </section>
          )}
          {!!assets.length && (
            <details className="panel">
              <summary>3D model library</summary>
              <div className="stack">
                <input placeholder="Search models" value={filter} onChange={(e) => search(e.target.value)} />
                {preview && (
                  <div className="stack">
                    <b>
                      {preview.name} · v{preview.version} · {preview.triangles.toLocaleString()} triangles
                    </b>
                    <Studio
                      hero
                      room={{
                        ...template(themes[3]),
                        width: 6,
                        depth: 6,
                        objects: [
                          {
                            ...fixture('plant', 3, 3),
                            kind: 'asset',
                            assetId: preview.id,
                            label: preview.name,
                            color: '#b99460',
                            d: 2.5,
                            w: 2.5,
                          },
                        ],
                      }}
                    />
                    <button onClick={() => showModel(undefined)}>Close preview</button>
                  </div>
                )}
                {assets
                  .filter((a) => (a.category + ' ' + a.name).toLowerCase().includes(filter.toLowerCase()))
                  .map((a) => (
                    <div className="row wrap" key={a.id}>
                      <button onClick={() => showModel(a)}>Preview</button>
                      <button
                        onClick={() => {
                          const f = {
                            ...fixture('plant', room.width / 2, room.depth / 2),
                            kind: 'asset',
                            label: a.name,
                            assetId: a.id,
                            color: '#b3946e',
                            w: 1.5,
                            d: 1.5,
                          }
                          commit({ ...room, objects: [...room.objects, f] })
                          select([f.id])
                          if (!failed) setView('3D')
                        }}
                      >
                        <Plus />
                        {a.name} · {a.category} · v{a.version}
                      </button>
                    </div>
                  ))}
              </div>
            </details>
          )}
          <details className="panel">
            <summary>Room & materials</summary>
            <div className="fields">
              {(['width', 'depth'] as const).map((k) => (
                <label key={k}>
                  {k} · m
                  <input
                    type="number"
                    min="6"
                    max="150"
                    value={room[k]}
                    onChange={(e) => commit({ ...room, [k]: Math.max(1, Math.min(150, +e.target.value)) })}
                  />
                </label>
              ))}
              <label>
                Floor
                <input
                  type="color"
                  value={room.floor}
                  onChange={(e) => commit({ ...room, floor: e.target.value })}
                />
              </label>
            </div>
            <label>
              Replace layout
              <select
                value={room.theme}
                onChange={(e) => {
                  if (confirm('Replace the current layout?')) {
                    select([])
                    commit(template(e.target.value))
                    resetView()
                  }
                }}
              >
                {themes.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </details>
        </>
      )}
    </div>
  )
}
