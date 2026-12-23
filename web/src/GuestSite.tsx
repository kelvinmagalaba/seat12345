import { useEffect, useState, useRef } from 'react'
import {
  Armchair,
  Map,
  Utensils,
  CalendarDays,
  Images,
  MapPin,
  Search,
  ArrowUpRight,
  Camera,
  Check,
  Clock3,
} from 'lucide-react'
import Studio from './Studio'
import { type EventData, type Seat } from './model'
import { api, dateText, notify, task } from './api'
import { Brand } from './ui'
type PublicData = Omit<EventData, 'guests'> & { version: number }
type Result = {
  results: Seat[]
  checked?: boolean
  tablemates?: { name: string; intro: string }[]
  version: number
}
const guestTabs = [
  ['My seat', Armchair],
  ['Floor plan', Map],
  ['Menu', Utensils],
  ['Program', CalendarDays],
  ['Photos', Images],
] as const
export function GuestSite({ slug }: { slug: string }) {
  const [event, setEvent] = useState<PublicData>(),
    [tab, setTab] = useState(new URLSearchParams(location.search).has('memories') ? 4 : 0),
    [error, showError] = useState('')
  const [name, setName] = useState(''),
    [result, show] = useState<Result>(),
    [list, setList] = useState<{ id: string }[]>([])
  const [wall, display] = useState(false)
  const [photoIndex, slide] = useState(0)
  useEffect(() => {
    if (!wall || !list.length || tab !== 4) return
    const timer = setInterval(() => slide((i) => (i + 1) % list.length), 5000)
    return () => clearInterval(timer)
  }, [wall, list.length, tab])
  const [code, setCode] = useState(
    () =>
      new URLSearchParams(location.hash.slice(1)).get('invite') || sessionStorage.getItem('vf-' + slug) || '',
  )
  const [chosen, choose] = useState<Seat>(),
    [busy, setBusy] = useState(false)
  const base = '/public/events/' + encodeURIComponent(slug),
    latest = useRef<number>(0)
  const start = new URLSearchParams(location.search).get('from') || undefined
  async function find(query: string, invite?: string) {
    setBusy(true)
    try {
      const r = await api<Result>(base + '/find-seat', 'POST', invite ? { code: invite } : { name: query })
      if (r.version !== latest.current) return
      show(r)
      choose(r.results.length === 1 && !r.results[0].partial ? r.results[0] : undefined)
      if (invite && r.results.length) {
        sessionStorage.setItem('vf-' + slug, invite)
        setCode(invite)
      }
      if (!invite || !r.results.length) {
        setCode('')
        sessionStorage.removeItem('vf-' + slug)
      }
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (location.hash.includes('invite=')) history.replaceState(null, '', location.pathname + location.search)
    let live = true,
      sequence = 0
    async function update() {
      const attempt = ++sequence
      try {
        const data = await api<PublicData>(base)
        if (!live || attempt !== sequence) return
        showError('')
        if (latest.current !== data.version) {
          if (latest.current) {
            show(undefined)
            choose(undefined)
            notify('Your host published an update.')
          }
          latest.current = data.version
          setEvent(data)
          const saved = sessionStorage.getItem('vf-' + slug)
          if (saved || code) await task(() => find('', saved || code))
        }
        if (data.gallery && tab === 4) {
          const photos = await api<typeof list>(base + '/gallery')
          if (live && sequence === attempt) setList(photos)
        } else setList([])
      } catch (e) {
        if (live && attempt === sequence) {
          showError((e as Error).message)
          setEvent(undefined)
          latest.current = 0
        }
      }
    }
    update()
    const stream = typeof EventSource === 'function' ? new EventSource('/api/v1' + base + '/stream') : null
    if (stream) {
      stream.onmessage = () => update()
      stream.onopen = () => {
        if (latest.current) update()
      }
    }
    const poll = setInterval(update, 30000)
    return () => {
      live = false
      stream?.close()
      clearInterval(poll)
    }
  }, [slug, tab])
  const [now, tick] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => tick(new Date()), 30000)
    return () => clearInterval(timer)
  }, [])
  if (!event)
    return (
      <main className="stack center">
        <Brand />
        <p>{error || 'Opening your invitation…'}</p>
        {error && <button onClick={() => location.reload()}>Try again</button>}
      </main>
    )
  const table = event.scene.objects.find((o) => o.id === chosen?.table_id)
  const current = new Intl.DateTimeFormat('sv-SE', {
    timeZone: event.zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(now)
  const today = current.startsWith(event.date)
  return (
    <div className="shell guest">
      <div
        className="banner guestHead"
        style={
          event.cover
            ? {
                backgroundImage:
                  'linear-gradient(#123c34a8,#0d302bf2),url(' + JSON.stringify(event.cover) + ')',
              }
            : {}
        }
      >
        <Brand />
        <h1>{event.name}</h1>
        <div className="row wrap">
          <CalendarDays />
          {dateText(event.date)} · {event.start}
          {event.venue && (
            <>
              <MapPin />
              {event.venue}
            </>
          )}
        </div>
      </div>
      <main className="stack withNav">
        {event.announcement && <div className="panel">{event.announcement}</div>}
        {tab === 0 && (
          <>
            {event.description && <p>{event.description}</p>}
            {!chosen ? (
              <>
                <div>
                  <div className="eyebrow">Karibu · Welcome</div>
                  <h2>Please Find Your Seat</h2>
                </div>
                {event.privateSearch ? (
                  <p>Open the private link sent by your host to find your seat.</p>
                ) : (
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault()
                      task(() => find(name))
                    }}
                  >
                    <input
                      aria-label="Guest name"
                      placeholder="Search by your name"
                      value={name}
                      required
                      minLength={3}
                      onChange={(e) => setName(e.target.value)}
                    />
                    <button className="primary" disabled={busy}>
                      <Search />
                      Find my seat
                    </button>
                  </form>
                )}
                {result?.results.length === 0 && (
                  <p>We couldn’t find a match. Use your full name or open your private invitation.</p>
                )}
                {result?.results.map((s, i) => (
                  <button
                    className="listrow"
                    key={i}
                    onClick={() => (s.partial ? notify('Enter your full name to see your seat.') : choose(s))}
                  >
                    {s.name} ·{' '}
                    {s.partial
                      ? 'Enter full name'
                      : event.scene.objects.find((t) => t.id === s.table_id)?.label || 'Awaiting assignment'}
                  </button>
                ))}
              </>
            ) : (
              <>
                <section className="panel ticket stack">
                  <div>
                    <div className="eyebrow">Your invitation</div>
                    <h2>{chosen.name}</h2>
                  </div>
                  {table ? (
                    <>
                      <div className="pair">
                        <div>
                          <small>Table</small>
                          <strong>{table.label}</strong>
                        </div>
                        <div>
                          <small>Seat</small>
                          <strong>{String(chosen.seat).padStart(2, '0')}</strong>
                        </div>
                      </div>
                      <button className="primary" onClick={() => setTab(1)}>
                        <MapPin />
                        Locate my seat <ArrowUpRight />
                      </button>
                    </>
                  ) : (
                    <p>Your host hasn’t assigned a seat yet.</p>
                  )}
                  {code && (
                    <button
                      disabled={result?.checked}
                      onClick={() =>
                        task(async () => {
                          await api(base + '/check-in', 'POST', { code })
                          await find('', code)
                        })
                      }
                    >
                      <Check />
                      {result?.checked ? 'Checked in' : 'Check in'}
                    </button>
                  )}
                </section>
                {!!result?.tablemates?.length && (
                  <div className="panel stack">
                    <h3>Meet your table</h3>
                    {result.tablemates.map((g, i) => (
                      <div key={i}>
                        <b>{g.name}</b>
                        <p>{g.intro}</p>
                      </div>
                    ))}
                  </div>
                )}
                <button
                  className="link"
                  onClick={() => {
                    choose(undefined)
                    show(undefined)
                    setCode('')
                    sessionStorage.removeItem('vf-' + slug)
                  }}
                >
                  Find another guest
                </button>
              </>
            )}
            {event.location && (
              <div className="row">
                <MapPin />
                <p>{event.location}</p>
              </div>
            )}
            {event.host && <small>Hosted by {event.host}</small>}
          </>
        )}
        {tab === 1 && (
          <>
            <div>
              <div className="eyebrow">
                {start ? event.scene.objects.find((o) => o.id === start)?.label || 'Entrance' : 'Entrance'} ·{' '}
                {event.venue || event.scene.theme}
              </div>
              <h2>{table ? table.label + ' · Seat ' + chosen?.seat : 'Floor plan'}</h2>
            </div>
            <Studio room={event.scene} seat={chosen} origin={start} />
            {!chosen && <button onClick={() => setTab(0)}>Find my seat</button>}
          </>
        )}
        {tab === 2 && (
          <>
            <h2>On the menu</h2>
            {!event.menu.length && <div className="empty">The menu hasn’t been announced yet.</div>}
            {[...new Set(event.menu.map((item) => item.category))].map((category) => (
              <section key={category} className="stack">
                {category && <div className="eyebrow">{category}</div>}
                {event.menu
                  .filter((m) => m.category === category)
                  .map((m, i) => (
                    <div className="panel stack" key={i}>
                      {m.image && (
                        <img loading="lazy" referrerPolicy="no-referrer" src={m.image} alt={m.title} />
                      )}
                      <div>
                        <h3>{m.title}</h3>
                        <p>{m.detail}</p>
                      </div>
                    </div>
                  ))}
              </section>
            ))}
          </>
        )}
        {tab === 3 && (
          <>
            <h2>Event program</h2>
            <div className="row">
              <Clock3 />
              {dateText(event.date)} · {event.zone}
            </div>
            {!event.program.length && <p>Your host will share the schedule here.</p>}
            {event.program.map((m, i) => (
              <div key={i} className="timeline">
                <span className="eyebrow">
                  {m.start} {m.end && '– ' + m.end}{' '}
                  {today &&
                  m.start &&
                  m.start <= current.slice(-5) &&
                  (m.end || event.program[i + 1]?.start || event.end) > current.slice(-5)
                    ? ' · Now'
                    : today && event.program.findIndex((p) => p.start > current.slice(-5)) === i
                      ? ' · Up next'
                      : ''}
                </span>
                <h3>{m.title}</h3>
                <p>{m.detail}</p>
                <small>{m.category}</small>
              </div>
            ))}
          </>
        )}
        {tab === 4 && (
          <>
            <h2>{current.slice(0, 10) > event.date ? 'Event memories' : 'Photo wall'}</h2>
            {event.gallery ? (
              <>
                {code ? (
                  <form
                    className="stack panel"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const form = e.currentTarget
                      task(async () => {
                        setBusy(true)
                        try {
                          await api(base + '/photos', 'POST', new FormData(form), { 'X-Invite-Code': code })
                          notify('Uploaded for host approval.')
                          form.reset()
                        } finally {
                          setBusy(false)
                        }
                      })
                    }}
                  >
                    <label>
                      Share a moment · JPEG or PNG up to 5 MB
                      <input name="photo" type="file" accept="image/jpeg,image/png" required />
                    </label>
                    <button className="primary" disabled={busy}>
                      <Camera />
                      Submit photo
                    </button>
                  </form>
                ) : (
                  <p>Open your private invitation link to share a photo.</p>
                )}
                {!list.length && <div className="empty">Approved photos will appear here.</div>}
                {!!list.length && (
                  <div className="row wrap">
                    <button onClick={() => display(!wall)}>
                      {wall ? 'Close slideshow' : 'Play slideshow'}
                    </button>
                    <button
                      onClick={() =>
                        task(async () => {
                          const url = location.origin + location.pathname + '?memories=1'
                          if (navigator.share) await navigator.share({ title: event.name, url })
                          else {
                            await navigator.clipboard.writeText(url)
                            notify('Gallery link copied')
                          }
                        })
                      }
                    >
                      Share gallery
                    </button>
                  </div>
                )}
                {wall && !!list.length && (
                  <img
                    className="slideshow"
                    alt="Event slideshow"
                    src={'/api/v1' + base + '/gallery/' + list[photoIndex % list.length].id}
                  />
                )}
                <div className="mosaic">
                  {list.map((p) => (
                    <a
                      key={p.id}
                      href={'/api/v1' + base + '/gallery/' + p.id}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <img
                        loading="lazy"
                        src={'/api/v1' + base + '/gallery/' + p.id + '?thumbnail=true'}
                        alt="Event memory"
                      />
                    </a>
                  ))}
                </div>
              </>
            ) : (
              <p>Photo sharing is off for this event.</p>
            )}
          </>
        )}
      </main>
      <nav className="nav">
        {guestTabs.map(([title, Icon], i) => (
          <button
            key={title}
            className={i === tab ? 'active' : ''}
            onClick={() => {
              setTab(i)
              scrollTo(0, 0)
            }}
          >
            <Icon />
            {title}
          </button>
        ))}
      </nav>
    </div>
  )
}
