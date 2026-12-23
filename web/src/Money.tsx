import Papa from 'papaparse'
import { useState, useEffect } from 'react'
import { api, notify, task } from './api'
import { type Asset, type Space, type Draft, uid } from './model'
import { Modal, Field, Toggle, currencies } from './ui'
export function exportRows(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return notify('No rows to export.')
  const csv = Papa.unparse(rows, { escapeFormulae: true })
  const a = document.createElement('a')
  a.download = name + '.csv'
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 500)
}
type Plan = {
  id: string
  name: string
  currency: string
  price: number
  months: number
  max_events: number
  max_guests: number
  active: boolean
}
type Rate = { channel: string; price: number; currency: string; enabled: boolean }
type Order = { id: string; status: string; amount: number; currency: string; created: string }
type Wallet = {
  balance: number
  reserved: number
  enabled: boolean
  orders: Order[]
  transactions: { amount: number; created: string; reason: string }[]
  subscription: { name: string; expires: string }[]
}
export function Money({ space, close }: { space: Space; close: () => void }) {
  const [data, set] = useState<Wallet>(),
    [plans, list] = useState<Plan[]>([]),
    [amount, pay] = useState(''),
    [busy, wait] = useState(false)
  const base = '/workspaces/' + space.id
  const load = () =>
    task(async () => {
      set(await api(base + '/wallet'))
      list(await api('/public/plans'))
    })
  useEffect(() => {
    load()
  }, [])
  function checkout(plan?: string) {
    if (busy || !confirm('Continue to the payment provider?')) return
    task(async () => {
      wait(true)
      try {
        const r = await api<{ checkout: string }>(base + '/orders', 'POST', {
          plan,
          amount: +amount,
          request: uid(),
        })
        if (!r.checkout.startsWith('https://')) throw Error('Invalid checkout address.')
        location.assign(r.checkout)
      } finally {
        wait(false)
      }
    })
  }
  return (
    <Modal title="Workspace wallet" close={close}>
      {data && (
        <>
          <div className="panel banner">
            <small>Wallet balance</small>
            <h1>
              {space.currency} {data.balance.toLocaleString()}
            </h1>
            <small>Reserved · {data.reserved}</small>
          </div>
          {data.subscription.map((s) => (
            <p key={s.name}>
              {s.name} until {new Date(s.expires).toLocaleDateString()}
            </p>
          ))}
          {data.enabled ? (
            <>
              <Field label="Credit amount" type="number" value={amount} change={pay} />
              <button className="primary" disabled={busy || +amount <= 0} onClick={() => checkout()}>
                Buy credits
              </button>
              {plans
                .filter((p) => p.currency === space.currency && p.price > 0)
                .map((p) => (
                  <button key={p.id} onClick={() => checkout(p.id)}>
                    {p.name} · {p.price} / {p.months} months
                  </button>
                ))}
            </>
          ) : (
            <p>Purchases are unavailable until a payment provider is connected.</p>
          )}
          <div className="row between">
            <h3>Transactions</h3>
            <button onClick={load}>Refresh</button>
          </div>
          {data.transactions.map((v, i) => (
            <div key={i} className="row between">
              <span>
                {v.reason} · {new Date(v.created).toLocaleDateString()}
              </span>
              <b>{v.amount}</b>
            </div>
          ))}
          {!data.transactions.length && <small>No transactions yet.</small>}
          {data.orders.map((o) => (
            <details key={o.id}>
              <summary>
                {o.currency} {o.amount} · {o.status}
              </summary>
              <div className="stack">
                <b>Order {o.id}</b>
                {new Date(o.created).toLocaleString()}
                {['Paid', 'Refunded'].includes(o.status) && (
                  <button
                    onClick={() =>
                      task(async () => {
                        const invoice = await api<Record<string, unknown>>(
                          base + '/orders/' + o.id + '/invoice',
                        )
                        exportRows('invoice-' + o.id, [invoice])
                      })
                    }
                  >
                    Download invoice
                  </button>
                )}
                <button onClick={() => window.print()}>Print order</button>
              </div>
            </details>
          ))}
        </>
      )}
    </Modal>
  )
}
type Messages = {
  templates: { name: string; body: string }[]
  enabled: boolean
  rates: Rate[]
  history: { status: string; cost: number; channel: string; due: string }[]
}
export function Campaigns({ draft, space }: { draft: Draft; space: Space }) {
  const [messages, set] = useState<Messages>(),
    [channel, select] = useState('SMS'),
    [body, edit] = useState('Karibu {{guest_name}}! {{event_name}} · {{event_link}}'),
    [due, schedule] = useState(''),
    [ids, choose] = useState<string[]>([]),
    [request, key] = useState<string>(uid()),
    [busy, wait] = useState(false)
  const path = '/events/' + draft.id + '/campaigns'
  const load = () => task(async () => set(await api(path)))
  useEffect(() => {
    load()
  }, [])
  const guests = draft.data.guests.filter((g) => g.optIn && (channel === 'Email' ? g.email : g.phone))
  const sample = guests.find((g) => ids.includes(g.id)) || guests[0]
  const preview =
    sample &&
    (channel === 'WhatsApp' ? '{{guest_name}} · {{event_name}} · {{event_link}}' : body)
      .replaceAll('{{guest_name}}', sample.name)
      .replaceAll('{{event_name}}', draft.data.name)
      .replaceAll('{{event_date}}', draft.data.date)
      .replaceAll('{{event_link}}', location.origin + '/e/' + draft.data.slug + '#invite=…')
      .replaceAll(
        '{{table_number}}',
        draft.data.scene.objects.find((t) => t.id === sample.table)?.label || '',
      )
      .replaceAll('{{seat_number}}', String(sample.seat || ''))
  const rate = messages?.rates.find((r) => r.channel === channel)
  return (
    <>
      <div className="row between">
        <h2>Messages</h2>
        <button onClick={load}>Refresh</button>
      </div>
      {!messages?.enabled ? (
        <p>
          Sending is off. Configure the messaging relay, callback token, public URL and channel rates before
          sending.
        </p>
      ) : draft.published !== draft.revision ? (
        <p>Publish the latest event before scheduling a message.</p>
      ) : (
        <>
          <Field
            label="Channel"
            value={channel}
            options={['SMS', 'WhatsApp', 'Email']}
            change={(c) => {
              select(c)
              choose([])
            }}
          />
          {channel === 'WhatsApp' ? (
            <small>
              Your approved template receives the guest name, event name and private link in that order.
            </small>
          ) : (
            <>
              {!!messages.templates.length && (
                <select aria-label="Saved templates" value="" onChange={(e) => edit(e.target.value)}>
                  <option value="">Use saved template</option>
                  {messages.templates.map((t) => (
                    <option key={t.name} value={t.body}>
                      {t.name}
                    </option>
                  ))}
                </select>
              )}
              <Field label="Message template" type="textarea" value={body} change={edit} />
              <button
                disabled={!body.trim()}
                onClick={() =>
                  task(async () => {
                    const name = prompt('Template name · matching names will be updated')
                    if (name?.trim()) {
                      await api('/events/' + draft.id + '/templates', 'PUT', { name, body })
                      await load()
                    }
                  })
                }
              >
                Save template
              </button>
              <small>
                {
                  'Use {{guest_name}}, {{event_name}}, {{event_date}}, {{event_link}}, {{table_number}} or {{seat_number}}.'
                }
              </small>
            </>
          )}
          {preview && (
            <div className="panel">
              <b>Preview</b>
              <p>{preview}</p>
            </div>
          )}
          <Field
            type="datetime-local"
            label="Send time (local) · leave blank for now"
            value={due}
            change={schedule}
          />
          <h3>Consenting recipients</h3>
          {guests.map((g) => (
            <Toggle
              key={g.id}
              checked={ids.includes(g.id)}
              label={g.name}
              change={(val) => choose(val ? [...ids, g.id] : ids.filter((i) => i !== g.id))}
            />
          ))}
          {rate ? (
            <button
              className="primary"
              disabled={!ids.length || (channel !== 'WhatsApp' && !body.trim()) || busy}
              onClick={() => {
                if (confirm('Queue ' + ids.length + ' messages for delivery?'))
                  task(async () => {
                    wait(true)
                    try {
                      await api(path, 'POST', {
                        guests: ids,
                        channel,
                        request,
                        template: channel === 'WhatsApp' ? 'Approved invitation' : body,
                        due: due ? new Date(due).toISOString() : null,
                      })
                      key(uid())
                      choose([])
                      notify('Messages queued')
                      await load()
                    } finally {
                      wait(false)
                    }
                  })
              }}
            >
              Schedule · {space.currency} {(ids.length * rate.price).toFixed(2)}
            </button>
          ) : (
            <p>This channel is unavailable for {space.currency}.</p>
          )}
        </>
      )}
      {messages?.history.map((m, i) => (
        <div className="row between" key={i}>
          {m.channel} · {m.cost}
          <small>{new Date(m.due).toLocaleString()}</small>
          {m.status}
        </div>
      ))}
    </>
  )
}
type Account = { id: string; name: string; suspended: boolean }
type Stats = {
  settings: { max_team: number; allow_campaigns: boolean; allow_purchases: boolean }
  finance: Record<string, unknown>[]
  channels: Record<string, unknown>[]
  activity: { action: string; at: string }[]
  counts: Record<string, number>
  profiles: Account[]
  workspaces: Account[]
  plans: Plan[]
  rates: Rate[]
  revenue: { currency: string; total: number }[]
}
export function Admin({ close }: { close: () => void }) {
  const [data, set] = useState<Stats>(),
    [channel, c] = useState('SMS'),
    [currency, m] = useState('TZS'),
    [price, p] = useState(''),
    [active, a] = useState(false),
    [name, n] = useState(''),
    [months, d] = useState('1'),
    [events, e] = useState(''),
    [guests, g] = useState('')
  const [enquiries, inbox] = useState<{ id: string; email: string; message: string }[]>([])
  const [search, query] = useState('')
  const load = () =>
    task(async () => {
      set(await api('/admin?search=' + encodeURIComponent(search)))
      inbox(await api('/admin/contact'))
    })
  useEffect(() => {
    load()
  }, [])
  return (
    <Modal title="Platform administration" close={close}>
      {data && (
        <>
          <div className="fields">
            {Object.entries(data.counts).map(([k, v]) => (
              <div className="panel" key={k}>
                {k} · {v}
              </div>
            ))}
          </div>
          {data.revenue.map((r) => (
            <p key={r.currency}>
              Paid orders · {r.currency} {r.total}
            </p>
          ))}
          <details>
            <summary>Operations</summary>
            <div className="stack">
              <Toggle
                label="Allow purchases"
                checked={data.settings.allow_purchases}
                change={(allow_purchases) =>
                  set({ ...data, settings: { ...data.settings, allow_purchases } })
                }
              />
              <Toggle
                label="Allow message delivery"
                checked={data.settings.allow_campaigns}
                change={(allow_campaigns) =>
                  set({ ...data, settings: { ...data.settings, allow_campaigns } })
                }
              />
              <Field
                type="number"
                label="Maximum team size"
                value={data.settings.max_team}
                change={(s) => set({ ...data, settings: { ...data.settings, max_team: Number(s) } })}
              />
              <button
                onClick={() =>
                  task(async () => {
                    await api('/admin/settings', 'PUT', data.settings)
                    await load()
                    notify('Saved platform controls')
                  })
                }
              >
                Save controls
              </button>
              {data.activity.map((item, i) => (
                <small key={i}>
                  {new Date(item.at).toLocaleString()} · {item.action}
                </small>
              ))}
            </div>
          </details>
          <div className="row wrap">
            <button onClick={() => exportRows('orders', data.finance)}>Export latest 1,000 orders</button>
            <button onClick={() => exportRows('channels', data.channels)}>Export delivery counts</button>
          </div>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              load()
            }}
          >
            <input
              type="search"
              aria-label="Account search"
              placeholder="User email or workspace"
              value={search}
              onChange={(e) => query(e.target.value)}
            />
            <button>Search</button>
          </form>
          {(['profiles', 'workspaces'] as const).map((k) => (
            <details key={k}>
              <summary>{k}</summary>
              {data[k].map((r) => (
                <div className="row between" key={r.id}>
                  <span style={{ overflowWrap: 'anywhere' }}>{r.name}</span>
                  <button
                    onClick={() => {
                      if (confirm('Change access for ' + r.name + '?'))
                        task(async () => {
                          await api('/admin/' + k + '/' + r.id, 'POST', { suspended: !r.suspended })
                          await load()
                        })
                    }}
                  >
                    {r.suspended ? 'Restore' : 'Suspend'}
                  </button>
                </div>
              ))}
            </details>
          ))}
          <details>
            <summary>Support inbox · {enquiries.length}</summary>
            {enquiries.map((item) => (
              <section key={item.id} className="panel stack">
                <b>{item.email}</b>
                <p>{item.message}</p>
                <button
                  onClick={() =>
                    task(async () => {
                      if (confirm('Resolve and delete this enquiry?')) {
                        await api('/admin/contact/' + item.id, 'DELETE')
                        await load()
                      }
                    })
                  }
                >
                  Resolve
                </button>
              </section>
            ))}
          </details>
          <AssetAdmin />
          <h3>Configure a rate or plan</h3>
          <Field label="Currency" value={currency} change={m} options={currencies} />
          <Field label="Price" type="number" value={price} change={p} />
          <Toggle label="Enabled" checked={active} change={a} />
          <details>
            <summary>Messaging</summary>
            <div className="stack">
              {data.rates.map((r) => (
                <small key={r.channel + r.currency}>
                  {r.channel} · {r.currency} {r.price} · {r.enabled ? 'on' : 'off'}
                </small>
              ))}
              <Field label="Channel" value={channel} change={c} options={['SMS', 'WhatsApp', 'Email']} />
              <button
                disabled={!price}
                onClick={() =>
                  task(async () => {
                    await api('/admin/rates', 'PUT', { channel, currency, price: +price, enabled: active })
                    await load()
                    notify('Rate updated')
                  })
                }
              >
                Set rate
              </button>
            </div>
          </details>
          <details>
            <summary>Plans</summary>
            <div className="stack">
              {data.plans.map((r) => (
                <small key={r.id}>
                  {r.name} · {r.currency} {r.price} · {r.active ? 'on' : 'off'}
                </small>
              ))}
              <Field label="Plan name" value={name} change={n} />
              <Field label="Months" value={months} change={d} options={['1', '12']} />
              <Field label="Events" type="number" value={events} change={e} />
              <Field label="Guests" type="number" value={guests} change={g} />
              <button
                disabled={!name || !price || !events || !guests}
                onClick={() =>
                  task(async () => {
                    await api('/admin/plans', 'PUT', {
                      name,
                      price: +price,
                      currency,
                      months: +months,
                      events: +events,
                      guests: +guests,
                      active,
                    })
                    await load()
                    notify('Plan updated')
                  })
                }
              >
                Save plan
              </button>
            </div>
          </details>
        </>
      )}
    </Modal>
  )
}

function AssetAdmin() {
  const [items, list] = useState<Asset[]>([])
  const load = () => task(async () => list(await api('/admin/assets')))
  useEffect(() => {
    load()
  }, [])
  return (
    <details>
      <summary>3D model library</summary>
      <div className="stack">
        <small>
          One static triangle mesh in GLB or embedded glTF, up to 4 MB and 20,000 triangles. Apply transforms
          before export. Published models are public. Archiving removes a model from the picker and preserves
          past events.
        </small>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.currentTarget
            task(async () => {
              await api('/admin/assets', 'POST', new FormData(form))
              form.reset()
              await load()
              notify('Model saved as a draft')
            })
          }}
        >
          <label>
            Model name
            <input required name="name" />
          </label>
          <label>
            Category
            <input required name="category" />
          </label>
          <label>
            File
            <input type="file" name="model" accept=".glb,.gltf" required />
          </label>
          <button>Upload model</button>
        </form>
        {items.map((a) => (
          <div key={a.id} className="row between">
            <span>
              {a.name} · v{a.version}
              <br />
              <small>
                {a.state} · {a.triangles} triangles
              </small>
            </span>
            <button
              onClick={() =>
                task(async () => {
                  await api(
                    '/admin/assets/' + a.id + '/' + (a.state === 'Published' ? 'Archived' : 'Published'),
                    'POST',
                  )
                  await load()
                })
              }
            >
              {a.state === 'Published' ? 'Archive' : 'Publish'}
            </button>
          </div>
        ))}
      </div>
    </details>
  )
}
