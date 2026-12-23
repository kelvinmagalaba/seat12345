import { useState, useEffect, useCallback, useRef } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import {
  ArrowLeft,
  Calendar,
  Users,
  Box,
  Settings2,
  Share2,
  ArrowUp,
  ArrowDown,
  Copy,
  Plus,
  History,
  Camera,
  Check,
  Trash2,
} from 'lucide-react'
import { type EventData, type Draft, type Item, type Space, uid } from './model'
import { api, task, notify, copy, dateText } from './api'
import { Modal, Field, Toggle, currencies } from './ui'
import Studio from './Studio'
import { GuestList } from './GuestList'
import { Campaigns } from './Money'

function Content({ items, set, menu }: { items: Item[]; set: (items: Item[]) => void; menu: boolean }) {
  const [index, edit] = useState(-1),
    [draft, update] = useState<Item>()
  function move(i: number, j: number) {
    const next = [...items]
    next.splice(j, 0, ...next.splice(i, 1))
    set(next)
  }
  return (
    <>
      <div className="row between">
        <h2>{menu ? 'Menu' : 'Program'}</h2>
        <button
          onClick={() => {
            edit(items.length)
            update({ title: '', detail: '', category: '', start: '', end: '', image: '', hidden: false })
          }}
        >
          <Plus />
          Add {menu ? 'dish' : 'activity'}
        </button>
      </div>
      {items.map((m, i) => (
        <div className="row" key={i}>
          <button
            className="listrow grow"
            onClick={() => {
              edit(i)
              update(m)
            }}
          >
            <span>
              {m.title}
              <small>
                {menu ? m.category : m.start} {m.hidden ? ' · Hidden' : ''}
              </small>
            </span>
          </button>
          <button aria-label="Move up" className="icon" disabled={!i} onClick={() => move(i, i - 1)}>
            <ArrowUp />
          </button>
          <button
            aria-label="Move down"
            className="icon"
            disabled={i === items.length - 1}
            onClick={() => move(i, i + 1)}
          >
            <ArrowDown />
          </button>
        </div>
      ))}
      {draft && (
        <Modal title={menu ? 'Menu item' : 'Activity'} close={() => update(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const next = [...items]
              next[index] = draft
              set(next)
              update(undefined)
            }}
          >
            <Field
              label="Title"
              required
              value={draft.title}
              change={(title) => update({ ...draft, title })}
            />
            <Field
              label={menu ? 'Category' : 'Location'}
              value={draft.category}
              change={(category) => update({ ...draft, category })}
            />
            <Field
              label="Description"
              type="textarea"
              value={draft.detail}
              change={(detail) => update({ ...draft, detail })}
            />
            {menu ? (
              <Field
                label="Image URL (HTTPS)"
                value={draft.image}
                type="url"
                change={(image) => update({ ...draft, image })}
              />
            ) : (
              <div className="fields">
                <Field
                  type="time"
                  required
                  label="Start"
                  value={draft.start}
                  change={(start) => update({ ...draft, start })}
                />
                <Field
                  type="time"
                  label="End"
                  value={draft.end}
                  change={(end) => update({ ...draft, end })}
                />
              </div>
            )}
            <Toggle
              label="Hide from guests"
              checked={draft.hidden}
              change={(hidden) => update({ ...draft, hidden })}
            />
            <button className="primary">Save item</button>
          </form>
          {index < items.length && (
            <button
              className="danger"
              onClick={() => {
                set(items.filter((_, i) => i !== index))
                update(undefined)
              }}
            >
              Remove
            </button>
          )}
        </Modal>
      )}
    </>
  )
}
function Photo({ base, id }: { base: string; id: string }) {
  const [src, set] = useState('')
  useEffect(() => {
    let closed = false,
      url = ''
    task(async () => {
      url = await api<string>(base + '/' + id)
      if (closed) URL.revokeObjectURL(url)
      else set(url)
    })
    return () => {
      closed = true
      URL.revokeObjectURL(url)
    }
  }, [base, id])
  return src ? <img src={src} alt="Submitted photo" /> : <small>Loading photo…</small>
}
function Moderation({ base }: { base: string }) {
  const [photos, set] = useState<{ id: string; state: string }[]>([])
  const reload = () => task(async () => set(await api(base)))
  useEffect(() => {
    reload()
    const timer = setInterval(reload, 18000)
    return () => clearInterval(timer)
  }, [base])
  return (
    <>
      <div className="row between">
        <h2>Photo review</h2>
        <button onClick={reload}>
          <Camera />
          Refresh
        </button>
      </div>
      {!photos.length && <div className="empty">Guest uploads will appear here for review.</div>}
      {photos.map((p) => (
        <div className="panel stack" key={p.id}>
          <Photo base={base} id={p.id} />
          <b>{p.state}</b>
          <div className="row wrap">
            {['Approved', 'Rejected', 'Delete']
              .filter((v) => p.state !== v)
              .map((v) => (
                <button
                  key={v}
                  className={v === 'Delete' ? 'danger' : ''}
                  onClick={() =>
                    task(async () => {
                      if (v === 'Delete' && !confirm('Permanently delete photo?')) return
                      await api(base + '/' + p.id + '/' + v, 'POST')
                      await reload()
                    })
                  }
                >
                  {v === 'Approved' ? 'Approve' : v === 'Rejected' ? 'Reject' : 'Delete'}
                </button>
              ))}
          </div>
        </div>
      ))}
    </>
  )
}
const tabs = [
  ['Overview', Calendar],
  ['Studio', Box],
  ['Guests', Users],
  ['Details', Settings2],
  ['Publish', Share2],
] as const
export function EventEditor({
  initial,
  space,
  back,
  open,
}: {
  initial: Draft
  space: Space
  back: () => void
  open: (d: Draft) => void
}) {
  const [draft, set] = useState(initial),
    [tab, setTab] = useState(0),
    [dirty, mark] = useState(false),
    [saving, busy] = useState(false)
  const [issue, problem] = useState(''),
    [history, versions] = useState<{ revision: number; saved_at: string; display_name: string }[]>(),
    [origin, from] = useState('')
  const [content, setContent] = useState('Event')
  const { data: d, id, revision, published, liveSlug, archived } = draft,
    base = '/events/' + id
  const manager = ['Owner', 'Admin', 'Manager'].includes(space.role),
    designer = manager || space.role === 'Designer',
    guestManager = manager || space.role === 'Guest'
  const editNumber = useRef(0),
    pending = useRef(false)
  const patch = (p: Partial<EventData>) => {
    editNumber.current++
    set((v) => ({ ...v, data: { ...v.data, ...p } }))
    mark(true)
    problem('')
  }
  const save = useCallback(async () => {
    if (pending.current || !dirty) return
    pending.current = true
    busy(true)
    const n = editNumber.current
    try {
      const next = await api<Draft>(base, 'PUT', { revision, data: d })
      set((prev) => ({ ...next, data: prev.data }))
      mark(n !== editNumber.current)
      problem('')
    } catch (e) {
      problem((e as Error).message)
    } finally {
      busy(false)
      pending.current = false
    }
  }, [dirty, revision, d, base])
  useEffect(() => {
    if (!dirty) return
    const timer = !saving && !issue ? setTimeout(save, 900) : undefined
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('beforeunload', warn)
    }
  }, [save, saving, dirty, issue])
  async function refresh() {
    const n = editNumber.current,
      next = await api<Draft>(base + '/status')
    if (n !== editNumber.current || pending.current) return
    set((prev) => ({
      ...prev,
      checked: next.checked,
      ...(next.revision === prev.revision
        ? {
            published: next.published,
            archived: next.archived,
            liveSlug:
              next.published === prev.revision ? prev.data.slug : next.published ? prev.liveSlug : null,
          }
        : {}),
    }))
    if (next.revision !== revision && !dirty) problem('A teammate changed this event. Reload to review.')
  }
  useEffect(() => {
    const timer = setInterval(() => task(refresh), 7000)
    return () => clearInterval(timer)
  }, [revision, dirty])
  function action(verb: string) {
    task(async () => {
      if (saving || dirty || pending.current) return
      busy(true)
      try {
        const n = editNumber.current
        const updated = await api<Draft>(base + '/' + verb, 'POST', { revision })
        set((prev) => (n === editNumber.current ? updated : { ...updated, data: prev.data }))
        versions(undefined)
        notify(verb === 'publish' ? 'Guest website published.' : 'Event updated.')
      } finally {
        busy(false)
      }
    })
  }
  function show(v: number) {
    setTab(v)
    scrollTo(0, 0)
  }
  const link = location.origin + '/e/' + liveSlug
  const tables = d.scene.objects.filter((o) => o.capacity),
    seated = d.guests.filter((g) => g.seat).length
  const disabled = dirty || saving || !!issue
  return (
    <div className="shell">
      <header>
        <button
          className="icon"
          aria-label="Back to events"
          onClick={() => {
            if (!saving && (!dirty || confirm('Leave without saving?'))) back()
          }}
        >
          <ArrowLeft />
        </button>
        <b className="grow" style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
          {d.name}
        </b>
        <button className="link" onClick={save} disabled={!dirty || saving}>
          {saving ? (
            'Saving…'
          ) : dirty ? (
            'Save draft'
          ) : (
            <>
              <Check />
              Saved
            </>
          )}
        </button>
      </header>
      <main className="stack withNav">
        {issue && (
          <div className="panel stack danger">
            {issue}
            <button
              onClick={() => {
                if (confirm('Discard local edits and load the latest saved version?'))
                  task(async () => {
                    const latest = await api<Draft>(base)
                    set(latest)
                    mark(false)
                    problem('')
                  })
              }}
            >
              Reload saved event
            </button>
          </div>
        )}
        {tab === 0 && (
          <>
            <div className="banner panel stack">
              <div>
                <div className="eyebrow">
                  {archived ? 'Archived' : published ? 'Published · v' + published : 'Draft'} ·{' '}
                  {dateText(d.date)}
                </div>
                <h1>{d.name}</h1>
              </div>
              <p>
                {d.venue || d.scene.theme} · {d.start}
              </p>
              <div className="counter">
                {[
                  [d.guests.length, 'Guests'],
                  [seated, 'Seated'],
                  [draft.checked.length, 'Arrived'],
                ].map(([n, t]) => (
                  <div key={t}>
                    <div className="big">{n}</div>
                    <small>{t}</small>
                  </div>
                ))}
              </div>
            </div>
            <Studio room={d.scene} hero />
            <div className="row between">
              <b>
                {tables.length} tables · {tables.reduce((n, t) => n + t.capacity, 0)} seats
              </b>
              <button className="primary" onClick={() => show(1)}>
                <Box />
                Open studio
              </button>
            </div>
            <button className="listrow" onClick={() => show(2)}>
              <Users />
              <span>
                Guest list<small>{d.guests.length - seated} waiting for a seat</small>
              </span>
            </button>
            {manager && (
              <button
                className="listrow"
                disabled={disabled}
                onClick={() =>
                  task(async () => {
                    const data = {
                      ...d,
                      name: d.name + ' copy',
                      slug: d.slug.slice(0, 70) + '-' + uid().slice(0, 5),
                      guests: [],
                    }
                    open(await api('/workspaces/' + space.id + '/events', 'POST', data))
                  })
                }
              >
                <Copy />
                <span>
                  Reuse venue & event details<small>Create a new draft with an empty guest list</small>
                </span>
              </button>
            )}
            <button
              className="listrow"
              onClick={() => task(async () => versions(await api(base + '/history')))}
            >
              <History />
              Revision history
            </button>
            {manager && (
              <button
                disabled={disabled}
                onClick={() => {
                  if (archived || confirm('Archive and unpublish this event?'))
                    action(archived ? 'activate' : 'archive')
                }}
              >
                {archived ? 'Reactivate' : 'Archive event'}
              </button>
            )}
            {archived && ['Owner', 'Admin'].includes(space.role) && (
              <button
                className="danger"
                disabled={disabled}
                onClick={() => {
                  if (confirm('Permanently delete this event and its photos?'))
                    task(async () => {
                      await api(base + '?revision=' + revision, 'DELETE')
                      back()
                    })
                }}
              >
                <Trash2 />
                Delete event
              </button>
            )}
          </>
        )}
        {tab === 1 && (
          <>
            <div className="row wrap between">
              <h2>Venue studio</h2>
              {designer && !space.restricted && (
                <button
                  disabled={disabled}
                  onClick={() =>
                    task(async () => {
                      const name = prompt(
                        'Name this layout. Reusing a name saves a new version.',
                        d.venue || d.scene.theme,
                      )
                      if (name?.trim()) {
                        const res = await api<{ version: number }>(base + '/venues', 'POST', {
                          name,
                          revision,
                        })
                        notify('Layout saved · version ' + res.version)
                      }
                    })
                  }
                >
                  Save to library
                </button>
              )}
            </div>
            <Studio
              room={d.scene}
              onChange={designer ? (s) => patch({ scene: s }) : undefined}
              guests={d.guests}
              initial="2D"
            />
          </>
        )}
        {tab === 2 && (
          <GuestList
            data={d}
            change={patch}
            id={id}
            editable={guestManager}
            live={published === revision && !dirty ? liveSlug : null}
            checked={draft.checked}
            refresh={refresh}
          />
        )}
        {tab === 3 &&
          (manager ? (
            <>
              <div className="tabs">
                {['Event', 'Menu', 'Program', 'Photos', 'Messages'].map((v) => (
                  <button key={v} className={content === v ? 'chosen' : ''} onClick={() => setContent(v)}>
                    {v}
                  </button>
                ))}
              </div>
              {content === 'Event' && (
                <>
                  <Field label="Event name" value={d.name} change={(name) => patch({ name })} />
                  <Field label="Guest URL · /e/" value={d.slug} change={(slug) => patch({ slug })} />
                  <div className="fields">
                    {(
                      [
                        'category',
                        'date',
                        'start',
                        'end',
                        'capacity',
                        'host',
                        'venue',
                        'location',
                        'country',
                        'zone',
                        'currency',
                      ] as const
                    ).map((k) => (
                      <Field
                        key={k}
                        label={k === 'zone' ? 'Time zone' : k[0].toUpperCase() + k.slice(1)}
                        type={
                          k === 'capacity'
                            ? 'number'
                            : k === 'date'
                              ? 'date'
                              : ['start', 'end'].includes(k)
                                ? 'time'
                                : 'text'
                        }
                        value={d[k]}
                        change={(value) => patch({ [k]: k === 'capacity' ? +value : value })}
                        options={k === 'currency' ? currencies : undefined}
                      />
                    ))}
                  </div>
                  <Field
                    label="Cover image URL (HTTPS)"
                    type="url"
                    value={d.cover}
                    change={(cover) => patch({ cover })}
                  />
                  <Field
                    label="Welcome message"
                    type="textarea"
                    value={d.description}
                    change={(description) => patch({ description })}
                  />
                  <Field
                    label="Announcement"
                    value={d.announcement}
                    change={(announcement) => patch({ announcement })}
                  />
                  <Toggle
                    label="Require a private invite to find a seat"
                    checked={!!d.privateSearch}
                    change={(privateSearch) => patch({ privateSearch })}
                  />
                  <Toggle
                    label="Allow moderated photo sharing"
                    checked={d.gallery}
                    change={(gallery) => patch({ gallery })}
                  />
                  <Toggle
                    label="Enable consent-based table introductions"
                    checked={d.introductions}
                    change={(introductions) => patch({ introductions })}
                  />
                </>
              )}
              {content === 'Menu' && <Content menu items={d.menu} set={(menu) => patch({ menu })} />}
              {content === 'Program' && (
                <Content menu={false} items={d.program} set={(program) => patch({ program })} />
              )}
              {content === 'Photos' && <Moderation base={base + '/photos'} />}
              {content === 'Messages' && <Campaigns draft={draft} space={space} />}
            </>
          ) : (
            <p>Your role does not allow editing event details.</p>
          ))}
        {tab === 4 && (
          <>
            <h2>Guest website</h2>
            <p>
              Publishing shares the saved venue, menu, program and guest seat lookup. Use private guest links
              for check-in and photo uploads.
            </p>
            {manager && (
              <button
                className="primary"
                disabled={disabled || archived || revision === published}
                onClick={() => action('publish')}
              >
                <Share2 />
                {published === revision ? 'Published' : published ? 'Publish updates' : 'Publish event'}
              </button>
            )}
            {published && (
              <>
                <a className="button" href={'/e/' + liveSlug} target="_blank" rel="noreferrer">
                  Open guest website
                </a>
                <button onClick={() => copy(link)}>
                  <Copy />
                  Copy public link
                </button>
                <div className="panel stack center">
                  <h3>Arrival QR code</h3>
                  <select aria-label="Starting point" value={origin} onChange={(e) => from(e.target.value)}>
                    <option value="">Main entrance</option>
                    {d.scene.objects
                      .filter((o) => ['entrance', 'checkpoint'].includes(o.kind))
                      .map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                  </select>
                  <QRCodeSVG
                    value={link + (origin ? '?from=' + encodeURIComponent(origin) : '')}
                    size={192}
                    marginSize={3}
                  />
                  <button onClick={() => window.print()}>Print QR code</button>
                </div>
                {manager && (
                  <button onClick={() => action('unpublish')} disabled={disabled}>
                    Unpublish
                  </button>
                )}
              </>
            )}
          </>
        )}
      </main>
      {history && (
        <Modal title="Version history" close={() => versions(undefined)}>
          {history.map((v) => (
            <div className="row between" key={v.revision}>
              <div>
                v{v.revision} · {v.display_name}
                <br />
                <small>{new Date(v.saved_at).toLocaleString()}</small>
              </div>
              {manager && v.revision !== revision && (
                <button
                  disabled={disabled}
                  onClick={() => {
                    if (confirm('Restore this full event version, including its guest list?'))
                      action('restore/' + v.revision)
                  }}
                >
                  Restore
                </button>
              )}
            </div>
          ))}
        </Modal>
      )}
      <nav className="nav">
        {tabs.map(([title, I], i) => (
          <button key={title} onClick={() => show(i)} className={tab === i ? 'active' : ''}>
            <I />
            {title}
          </button>
        ))}
      </nav>
    </div>
  )
}
