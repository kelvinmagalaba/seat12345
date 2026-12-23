import { useState, useEffect, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpRight,
  ArrowLeft,
  Calendar,
  ChevronRight,
  UserRound,
  Plus,
  Armchair,
  Box,
  MapPin,
  Users,
  Wallet,
  Settings,
  LogOut,
} from 'lucide-react'
import { Brand, Modal, Field, Toast, currencies, Toggle } from './ui'
import {
  type Space,
  type Me,
  type Summary,
  type Draft,
  type Scene,
  newEvent,
  template,
  themes,
} from './model'
import { api, hosted, local, token, task, notify, dateText } from './api'
import Studio from './Studio'
import { GuestSite } from './GuestSite'
import { EventEditor } from './EventEditor'
import { Preview } from './Preview'
import { PublicNav, PublicPage, links } from './PublicPages'
import { Clients } from './Clients'
import { Money, Admin } from './Money'
import './style.css'

function Login({ mode, done, close }: { mode: string; done: () => Promise<void>; close: () => void }) {
  const [form, switchTo] = useState(mode),
    [email, set] = useState(''),
    [password, change] = useState(''),
    [busy, wait] = useState(false)
  async function submit() {
    if (busy) return
    wait(true)
    try {
      if (hosted) {
        if (form === 'reset') {
          const r = await hosted.auth.resetPasswordForEmail(email, {
            redirectTo: location.origin + '/?reset=1',
          })
          if (r.error) throw r.error
          notify('Check your email for the reset link.')
          close()
          return
        }
        if (form === 'new') {
          const r = await hosted.auth.updateUser({ password })
          if (r.error) throw r.error
          history.replaceState(null, '', '/')
          await done()
          return
        }
        const r =
          form === 'register'
            ? await hosted.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } })
            : await hosted.auth.signInWithPassword({ email, password })
        if (r.error) throw r.error
        if (!r.data.session) {
          notify('Confirm your email, then sign in.')
          switchTo('login')
          return
        }
      } else if (local) {
        const r = await api<{ token: string }>('/local/' + form, 'POST', { email, password })
        sessionStorage.setItem('vf_session', r.token)
      } else throw new Error('Supabase sign-in is not configured on this deployment.')
      await done()
    } finally {
      wait(false)
    }
  }
  return (
    <Modal
      title={
        (
          {
            login: 'Welcome back',
            register: 'Create your account',
            reset: 'Reset password',
            new: 'Choose a password',
          } as Record<string, string>
        )[form]
      }
      close={close}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          task(submit)
        }}
      >
        {form !== 'new' && <Field label="Email" value={email} type="email" required change={set} />}
        {form !== 'reset' && (
          <label>
            Password
            <input
              required
              minLength={8}
              type="password"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => change(e.target.value)}
            />
          </label>
        )}
        <button className="primary" disabled={busy}>
          {busy
            ? 'Please wait…'
            : form === 'register'
              ? 'Create account'
              : form === 'reset'
                ? 'Email reset link'
                : form === 'new'
                  ? 'Update password'
                  : 'Sign in'}
        </button>
      </form>
      {hosted && form === 'login' && (
        <button className="link" onClick={() => switchTo('reset')}>
          Forgot password?
        </button>
      )}
      <button className="link" onClick={() => switchTo(form === 'login' ? 'register' : 'login')}>
        {form === 'login' ? 'Create an account' : 'Back to sign in'}
      </button>
      {local && <small>Local development account · use test data only</small>}
    </Modal>
  )
}
function Landing({ auth }: { auth: (v: string) => void }) {
  const [explore, set] = useState(false),
    room = useMemo(() => template(), [])
  if (explore) return <Preview back={() => set(false)} />
  return (
    <div className="landing">
      <div className="shell">
        <header>
          <Brand />
          <PublicNav />
          <button onClick={() => auth('login')}>Sign in</button>
        </header>
        <main className="stack">
          <div className="intro">
            <div className="stack">
              <div className="eyebrow">Event planning · in 3D</div>
              <h1>
                Every seat.
                <br />
                <em>Every moment.</em>
              </h1>
              <p>
                Design your venue, bring your guests together and guide each person from the entrance to their
                chair.
              </p>
              <div className="row">
                <button className="primary" onClick={() => auth('register')}>
                  Start planning <ArrowUpRight />
                </button>
                <button className="link" onClick={() => set(true)}>
                  Explore 3D <ChevronRight />
                </button>
              </div>
            </div>
            <Studio hero room={room} />
          </div>
          <div className="featureGrid">
            {[
              [
                Box,
                'Design the room',
                'Shape a ballroom, garden or conference hall. Switch between the plan and a walkthrough.',
              ],
              [
                Armchair,
                'Seat your guests',
                'Keep families together, lock special seats and check who’s arrived.',
              ],
              [
                MapPin,
                'Guide every arrival',
                'A single link opens a personal route, the menu, schedule and shared memories.',
              ],
            ].map(([Icon, title, copy]: any) => (
              <div className="feature" key={title}>
                <div className="row">
                  <Icon size={20} />
                  <h3>{title}</h3>
                </div>
                <p>{copy}</p>
              </div>
            ))}
          </div>
          <PublicNav />
        </main>
      </div>
    </div>
  )
}
function Setup({ me, done, cancel }: { me: Me; done: (id?: string) => Promise<void>; cancel: () => void }) {
  const [kind, select] = useState('Personal'),
    [name, set] = useState(me.name),
    [business, setBiz] = useState(''),
    [country, c] = useState('Tanzania'),
    [currency, m] = useState('TZS'),
    [zone, z] = useState('Africa/Dar_es_Salaam'),
    [email, e] = useState(me.email),
    [phone, t] = useState(''),
    [industry, i] = useState('Event planning'),
    [busy, wait] = useState(false)
  return (
    <main className="stack narrow">
      <div>
        <div className="eyebrow">Step 2 of 3 · Workspace</div>
        <h1>Who’s planning?</h1>
      </div>
      <div className="tabs">
        {['Personal', 'Business', 'Venue'].map((v) => (
          <button key={v} className={v === kind ? 'chosen' : ''} onClick={() => select(v)}>
            {v}
          </button>
        ))}
      </div>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          task(async () => {
            wait(true)
            try {
              await api('/me', 'PUT', { name })
              const r = await api<{ id: string }>('/workspaces', 'POST', {
                name: kind === 'Personal' ? name : business,
                kind,
                country,
                currency,
                zone,
                email,
                phone,
                industry,
              })
              await done(r.id)
            } finally {
              wait(false)
            }
          })
        }}
      >
        <Field label="Full name" required value={name} change={set} />
        {kind !== 'Personal' && (
          <>
            <Field label="Business name" required value={business} change={setBiz} />
            <Field label="Business email" required type="email" value={email} change={e} />
            <div className="fields">
              <Field label="Phone" value={phone} change={t} />
              <Field label="Industry" value={industry} change={i} />
            </div>
          </>
        )}
        <div className="fields">
          <Field required label="Country" value={country} change={c} />
          <Field label="Currency" value={currency} change={m} options={currencies} />
        </div>
        <Field required label="Time zone" value={zone} change={z} />
        <button className="primary" disabled={busy}>
          Create workspace
        </button>
      </form>
      {!!me.workspaces.length && <button onClick={cancel}>Cancel</button>}
    </main>
  )
}
const roles = ['Admin', 'Manager', 'Designer', 'Guest', 'Finance', 'Viewer']
function Team({
  space,
  close,
  events,
  self,
}: {
  space: Space
  close: () => void
  events: Summary[]
  self: string
}) {
  type Row = { id: string; email: string; role: string; restricted: boolean }
  const [restricted, restrict] = useState(false)
  const [scope, edit] = useState<{ actor: string; restricted: boolean; events: string[] }>()
  const [data, set] = useState<{
      grants: { actor: string; event: string }[]
      members: Row[]
      invites: Row[]
      activity: { action: string; email: string; at: string }[]
    }>(),
    [email, to] = useState(''),
    [role, assign] = useState('Viewer')
  const path = '/workspaces/' + space.id
  const load = () => task(async () => set(await api(path + '/team')))
  useEffect(() => {
    load()
  }, [])
  return (
    <Modal title="Your team" close={close}>
      <p>
        Invitations appear in the recipient’s account for seven days. Ask them to sign in with the invited
        email.
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          task(async () => {
            await api(path + '/team', 'POST', {
              email,
              role,
              restricted: restricted && !['Admin', 'Finance'].includes(role),
            })
            to('')
            await load()
          })
        }}
      >
        <Field required label="Team email" type="email" value={email} change={to} />
        <Field label="Role" options={roles} value={role} change={assign} />
        {!['Admin', 'Finance'].includes(role) && (
          <Toggle
            label="Only selected events · choose after acceptance"
            checked={restricted}
            change={restrict}
          />
        )}
        <button className="primary">Invite member</button>
      </form>
      {data?.invites.map((v) => (
        <small key={v.id}>
          {v.email} · {v.role} · Pending
          <button
            className="link"
            onClick={() =>
              task(async () => {
                await api(path + '/invitations/' + v.id, 'DELETE')
                await load()
              })
            }
          >
            Revoke
          </button>
        </small>
      ))}
      {data?.members.map((v) => (
        <div className="row between" key={v.id}>
          <span style={{ overflowWrap: 'anywhere' }}>{v.email}</span>
          {v.role === 'Owner' || v.id === self ? (
            <b>{v.role}</b>
          ) : (
            <select
              style={{ width: '40%' }}
              value={v.role}
              onChange={(e) => {
                const role = e.target.value
                task(async () => {
                  await api(path + '/members/' + v.id, 'PUT', { role })
                  await load()
                })
              }}
            >
              {[...roles, 'Remove'].map((r) => (
                <option key={r} disabled={v.restricted && ['Admin', 'Finance'].includes(r)}>
                  {r}
                </option>
              ))}
            </select>
          )}
        </div>
      ))}
      <h3>Event access</h3>
      {data?.members
        .filter((v) => !['Owner', 'Admin', 'Finance'].includes(v.role))
        .map((v) => (
          <button
            key={v.id}
            onClick={() =>
              edit({
                actor: v.id,
                restricted: v.restricted,
                events: data.grants.filter((g) => g.actor === v.id).map((g) => g.event),
              })
            }
          >
            {v.email} · {v.restricted ? 'Selected events' : 'All events'}
          </button>
        ))}
      {scope && (
        <div className="panel stack">
          <b>{data?.members.find((v) => v.id === scope.actor)?.email}</b>
          <Toggle
            label="Only selected events"
            checked={scope.restricted}
            change={(restricted) => edit({ ...scope, restricted })}
          />
          {scope.restricted &&
            events.map((e) => (
              <Toggle
                key={e.id}
                label={e.name}
                checked={scope.events.includes(e.id)}
                change={(on) =>
                  edit({
                    ...scope,
                    events: on ? [...scope.events, e.id] : scope.events.filter((id) => id !== e.id),
                  })
                }
              />
            ))}
          <button
            className="primary"
            onClick={() =>
              task(async () => {
                await api(path + '/members/' + scope.actor + '/access', 'PUT', scope)
                edit(undefined)
                await load()
              })
            }
          >
            Save access
          </button>
        </div>
      )}
      <h3>Recent activity</h3>
      {data?.activity.map((v, i) => (
        <small key={i}>
          {v.action} · {v.email} · {new Date(v.at).toLocaleString()}
        </small>
      ))}
    </Modal>
  )
}
function Dashboard({ me, reload, logout }: { me: Me; reload: () => Promise<void>; logout: () => void }) {
  const [wid, choose] = useState(sessionStorage.getItem('space') || ''),
    [dialog, modal] = useState(''),
    [draft, open] = useState<Draft>()
  const [list, setList] = useState<Summary[]>([]),
    [name, setName] = useState(''),
    [date, setDate] = useState(''),
    [venue, setVenue] = useState(''),
    [theme, select] = useState(themes[0]),
    [profile, rename] = useState(me.name),
    [busy, wait] = useState(false)
  const space = me.workspaces.find((w) => w.id === wid) || me.workspaces[0]
  const [venues, library] = useState<{ id: string; name: string; version: number }[]>([])
  const [savedVenue, useVenue] = useState('')
  const [custom, layout] = useState<Scene>()
  const room = useMemo(() => custom || template(theme), [theme, custom])
  const venuePath = '/workspaces/' + space?.id + '/venues'
  useEffect(() => {
    let valid = true
    useVenue('')
    layout(undefined)
    library([])
    if (dialog === 'event' && space && !space.restricted)
      task(async () => {
        const v = await api<typeof venues>(venuePath)
        if (valid) library(v)
      })
    return () => {
      valid = false
    }
  }, [dialog, venuePath])
  useEffect(() => {
    let valid = true
    layout(undefined)
    if (savedVenue)
      task(async () => {
        const s = await api<Scene>(venuePath + '/' + savedVenue)
        if (valid) layout(s)
      })
    return () => {
      valid = false
    }
  }, [savedVenue, venuePath])
  function switchSpace(id: string) {
    sessionStorage.setItem('space', id)
    choose(id)
    setList([])
    modal('')
  }
  useEffect(() => {
    let closed = false
    if (space && !draft)
      task(async () => {
        const data = await api<Summary[]>('/workspaces/' + space.id + '/events')
        if (!closed) setList(data)
      })
    return () => {
      closed = true
    }
  }, [space?.id, draft?.id])
  if (draft)
    return (
      <EventEditor key={draft.id} initial={draft} space={space} back={() => open(undefined)} open={open} />
    )
  const manager = space && ['Owner', 'Admin', 'Manager'].includes(space.role)
  return (
    <div className="shell">
      <header>
        <Brand />
        <button className="icon" aria-label="Account" onClick={() => modal('account')}>
          <UserRound />
        </button>
      </header>
      {me.invites.map((v) => (
        <section key={v.id} className="row wrap panel">
          <b>
            {v.name} · {v.role}
          </b>
          {['accept', 'reject'].map((k) => (
            <button
              key={k}
              onClick={() =>
                task(async () => {
                  await api('/invitations/' + v.id + '/' + k, 'POST')
                  await reload()
                })
              }
            >
              {k}
            </button>
          ))}
        </section>
      ))}
      {!space || dialog === 'setup' ? (
        <Setup
          me={me}
          cancel={() => modal('')}
          done={async (id) => {
            await reload()
            if (id) switchSpace(id)
          }}
        />
      ) : (
        <main className="stack">
          <div className="row">
            <select aria-label="Workspace" value={space.id} onChange={(e) => switchSpace(e.target.value)}>
              {me.workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} · {w.kind}
                </option>
              ))}
            </select>
            <button className="icon" aria-label="New workspace" onClick={() => modal('setup')}>
              <Plus />
            </button>
          </div>
          <div className="row between">
            <div>
              <div className="eyebrow">{list.length ? space.role : 'Step 3 of 3 · First event'}</div>
              <h1>Events</h1>
            </div>
            {manager && (
              <button className="primary" onClick={() => modal('event')}>
                <Plus />
                New event
              </button>
            )}
          </div>
          {!list.length && (
            <div className="panel stack center">
              <div>
                <h2>Your first event</h2>
                <p>Choose a venue, invite guests and publish their seat map.</p>
              </div>
              <div className="full">
                <Studio hero room={room} />
              </div>
            </div>
          )}
          {list.map((v) => (
            <button
              key={v.id}
              className="listrow"
              disabled={space.role === 'Finance'}
              onClick={() => task(async () => open(await api('/events/' + v.id)))}
            >
              <span className="avatar" style={{ display: 'grid' }}>
                <Calendar />
              </span>
              <span className="grow">
                <b>{v.name}</b>
                <small>
                  {dateText(v.date)} · {v.venue || v.theme}
                </small>
                <small>
                  {v.seated}/{v.guests} seated
                </small>
              </span>
              <span className="pill">{v.archived ? 'Archived' : v.published ? 'Live' : 'Draft'}</span>
            </button>
          ))}
          <div className="row wrap">
            {space.kind !== 'Personal' && ['Owner', 'Admin'].includes(space.role) && (
              <button onClick={() => modal('team')}>
                <Users /> Team
              </button>
            )}
            {space.kind !== 'Personal' && ['Owner', 'Admin'].includes(space.role) && (
              <button onClick={() => modal('clients')}>Clients & reports</button>
            )}
            {['Owner', 'Admin', 'Finance'].includes(space.role) && (
              <button onClick={() => modal('wallet')}>
                <Wallet />
                Wallet
              </button>
            )}
            {me.admin && (
              <button onClick={() => modal('admin')}>
                <Settings />
                Platform
              </button>
            )}
          </div>
        </main>
      )}
      {dialog === 'event' && (
        <Modal title="Create an event" close={() => modal('')}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              task(async () => {
                wait(true)
                try {
                  const data = { ...newEvent(space, name, date, theme), venue, scene: room }
                  open(await api('/workspaces/' + space.id + '/events', 'POST', data))
                  modal('')
                  setName('')
                  setVenue('')
                  setDate('')
                } finally {
                  wait(false)
                }
              })
            }}
          >
            <Field label="Event name" value={name} required change={setName} hint="Amina & Juma" />
            <Field label="Event date" type="date" value={date} required change={setDate} />
            <Field label="Venue name" value={venue} change={setVenue} />
            {venues.length > 0 && (
              <label>
                Saved venue
                <select value={savedVenue} onChange={(e) => useVenue(e.target.value)}>
                  <option value="">Use a starting layout</option>
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} · v{v.version}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {savedVenue && ['Owner', 'Admin'].includes(space.role) && (
              <button
                type="button"
                className="danger"
                onClick={() =>
                  task(async () => {
                    if (
                      !confirm('Remove this design version from the library? Existing events stay unchanged.')
                    )
                      return
                    await api(venuePath + '/' + savedVenue, 'DELETE')
                    library(venues.filter((v) => v.id !== savedVenue))
                    useVenue('')
                  })
                }
              >
                Remove version
              </button>
            )}
            {!savedVenue && <Field label="Venue layout" value={theme} change={select} options={themes} />}
            <Studio hero room={room} />
            <button className="primary" disabled={busy || (!!savedVenue && !custom)}>
              Create event
            </button>
          </form>
        </Modal>
      )}
      {dialog === 'account' && (
        <Modal title="Account" close={() => modal('')}>
          <p>{me.email}</p>
          {me.admin && <button onClick={() => modal('admin')}>Platform administration</button>}
          <Field label="Full name" value={profile} change={rename} />
          <button
            onClick={() =>
              task(async () => {
                await api('/me', 'PUT', { name: profile })
                await reload()
                modal('')
              })
            }
          >
            Update profile
          </button>
          <button onClick={logout}>
            <LogOut />
            Sign out
          </button>
        </Modal>
      )}
      {dialog === 'clients' && <Clients space={space} close={() => modal('')} />}
      {dialog === 'team' && <Team space={space} self={me.id} events={list} close={() => modal('')} />}
      {dialog === 'wallet' && <Money space={space} close={() => modal('')} />}
      {dialog === 'admin' && me.admin && <Admin close={() => modal('')} />}
    </div>
  )
}
function App() {
  const slug = location.pathname.match(/^\/e\/([^/]+)/)?.[1]
  const route = location.pathname.slice(1)
  const [dialog, auth] = useState(
      location.search.includes('reset=1') ? 'new' : ['register', 'login'].includes(route) ? route : '',
    ),
    [me, set] = useState<Me>(),
    [checking, wait] = useState(true)
  async function reload() {
    set(await api('/me'))
    if (['register', 'login'].includes(route)) history.replaceState(null, '', '/')
    auth('')
  }
  useEffect(() => {
    task(async () => {
      try {
        if (!slug && dialog !== 'new' && (await token())) await reload()
      } finally {
        wait(false)
      }
    })
  }, [])
  useEffect(() => {
    const expire = () => {
      set(undefined)
      auth('login')
    }
    window.addEventListener('sessionExpired', expire)
    return () => window.removeEventListener('sessionExpired', expire)
  }, [])
  useEffect(() => {
    if (!hosted || slug) return
    const { data } = hosted.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || (me && session && session.user.id !== me.id)) {
        set(undefined)
        sessionStorage.removeItem('space')
      }
      if (event === 'PASSWORD_RECOVERY') auth('new')
    })
    return () => data.subscription.unsubscribe()
  }, [me?.id, slug])
  async function logout() {
    if (local) {
      await api('/local/logout', 'POST')
      sessionStorage.removeItem('vf_session')
    } else if (hosted) {
      const { error } = await hosted.auth.signOut()
      if (error) throw error
    }
    set(undefined)
    sessionStorage.removeItem('space')
  }
  if (slug) return <GuestSite slug={slug} />
  if (route === 'studio') return <Preview back={() => location.assign('/')} />
  if (links.includes(route)) return <PublicPage page={route} />
  if (checking) return <div className="loading">Opening VenueFlow…</div>
  if (me) return <Dashboard me={me} reload={reload} logout={() => task(logout)} />
  return (
    <>
      <Landing auth={auth} />
      {dialog && (
        <Login
          mode={dialog}
          done={reload}
          close={() => {
            history.replaceState(null, '', '/')
            auth('')
          }}
        />
      )}
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <Toast />
  </>,
)
