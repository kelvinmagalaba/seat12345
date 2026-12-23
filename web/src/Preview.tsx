import { useState } from 'react'
import { Brand } from './ui'
import { template, themes, type Scene } from './model'
import { Armchair, MapPin, RefreshCcw, Download } from 'lucide-react'
import Studio from './Studio'
export function Preview({ back }: { back?: () => void }) {
  const [room, setRoom] = useState<Scene>(() => template())
  const [mode, setMode] = useState('Explore')
  const tables = room.objects.filter((o) => o.capacity)
  const [id, setId] = useState(''),
    [seat, setSeat] = useState(1)
  const table = tables.find((t) => t.id === id) || tables[0]
  function save() {
    const a = document.createElement('a')
    a.download = 'venueflow-layout.json'
    a.href = URL.createObjectURL(new Blob([JSON.stringify(room, null, 2)], { type: 'application/json' }))
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <div className="shell preview">
      <header>
        <Brand />
        {back ? <button onClick={back}>Back</button> : <span className="pill">Interactive preview</span>}
      </header>
      <main className="stack">
        <div className="row between">
          <div>
            <div className="eyebrow">VENUE STUDIO</div>
            <h1>Explore the room</h1>
          </div>
          <button className="icon" aria-label="Reset layout" onClick={() => setRoom(template(room.theme))}>
            <RefreshCcw />
          </button>
        </div>
        <div className="row">
          <select
            aria-label="Venue template"
            value={room.theme}
            onChange={(e) => {
              setRoom(template(e.target.value))
              setId('')
              setSeat(1)
            }}
          >
            {themes.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <span className="stat">
            <Armchair />
            {tables.reduce((a, b) => a + b.capacity, 0)} seats
          </span>
        </div>
        <div className="tabs">
          {['Explore', 'Edit layout', 'Find a seat'].map((m) => (
            <button key={m} className={mode === m ? 'chosen' : ''} onClick={() => setMode(m)}>
              {m}
            </button>
          ))}
        </div>
        {mode === 'Find a seat' &&
          (table ? (
            <div className="row">
              <MapPin />
              <select
                value={table.id}
                aria-label="Table"
                onChange={(e) => {
                  setId(e.target.value)
                  setSeat(1)
                }}
              >
                {tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select value={seat} aria-label="Chair" onChange={(e) => setSeat(+e.target.value)}>
                {Array.from({ length: table.capacity }, (_, i) => (
                  <option key={i} value={i + 1}>
                    Seat {i + 1}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p>Add a table to see a route.</p>
          ))}
        <Studio
          room={room}
          onChange={mode === 'Edit layout' ? setRoom : undefined}
          seat={
            mode === 'Find a seat' && table
              ? { table_id: table.id, seat: Math.min(table.capacity, seat), name: '' }
              : undefined
          }
        />
        <div className="row between">
          <small>
            {room.width} × {room.depth} m · {tables.length} tables
          </small>
          <button onClick={save}>
            <Download /> Export layout
          </button>
        </div>
        <small>Preview edits stay in this tab. Export your layout to keep a copy.</small>
      </main>
    </div>
  )
}
