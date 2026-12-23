import { useState } from 'react'
import { Copy, Plus, Armchair, Download, Upload, Check, LockKeyhole } from 'lucide-react'
import Papa from 'papaparse'
import { newGuest, suggest, chairs, type Guest, type EventData } from './model'
import { Field, Toggle, Modal } from './ui'
import { copy, invite, notify, task, api } from './api'
type Props = {
  data: EventData
  change: (patch: Partial<EventData>) => void
  id: string
  live: string | null
  editable: boolean
  checked: string[]
  refresh: () => Promise<void>
}
export function GuestList({ data, change, id, live, editable, checked, refresh }: Props) {
  const [guest, set] = useState<Guest>(),
    [filter, search] = useState(''),
    [show, limit] = useState('All'),
    [proposal, propose] = useState<Guest[]>()
  const [history, log] =
    useState<{ revision: number; label: string; seat: string; display_name: string; saved_at: string }[]>()
  const [bulk, selectBulk] = useState('')
  const { guests, scene } = data,
    tables = scene.objects.filter((t) => t.capacity)
  const available = (g: Guest, t: string) => {
    const table = tables.find((o) => o.id === t)
    return !table || g.avoid?.includes(t)
      ? []
      : chairs(table).filter((c) => !guests.some((x) => x.id !== g.id && x.table === t && x.seat === c.seat))
  }
  const patch = (p: Partial<Guest>) => set((g) => (g ? { ...g, ...p } : g))
  const table = (g: Guest) => tables.find((t) => t.id === g.table)
  const save = (g: Guest) => {
    change({
      guests: guests.some((x) => x.id === g.id) ? guests.map((x) => (g.id === x.id ? g : x)) : [...guests, g],
    })
    set(undefined)
  }
  const matches = guests.filter(
    (g) =>
      (g.name + ' ' + g.group + ' ' + g.phone + ' ' + g.category)
        .toLowerCase()
        .includes(filter.toLowerCase()) &&
      (show === 'All' ||
        (show === 'Unseated' && !g.seat) ||
        (show === 'Arrived' && checked.includes(g.id)) ||
        g.rsvp === show),
  )
  async function importGuests(file: File) {
    const result = Papa.parse<Record<string, string>>(await file.text(), {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (k) => k.trim().toLowerCase().replaceAll(' ', '_'),
    })
    if (
      result.errors.length ||
      !result.data.length ||
      result.data.some((g) => !(g.name || g.full_name)?.trim())
    )
      throw Error('Use a CSV with a name column and one name per row.')
    const rows = result.data.map((g) => ({
      ...newGuest((g.name || g.full_name).trim()),
      email: g.email || '',
      phone: g.phone || '',
      category: g.category || 'Friends',
      group: g.group || '',
      rsvp: g.rsvp || 'Pending',
      accessibility: g.accessibility || '',
      notes: g.notes || '',
    }))
    if (rows.length + guests.length > data.capacity)
      throw Error('Increase guest capacity in event settings first.')
    if (confirm('Import ' + rows.length + ' guests?')) change({ guests: guests.concat(rows) })
  }
  function exportCsv() {
    const csv = Papa.unparse(
      guests.map((g) => ({
        name: g.name,
        phone: g.phone,
        email: g.email,
        category: g.category,
        group: g.group,
        notes: g.notes,
        accessibility: g.accessibility,
        rsvp: g.rsvp,
        table: table(g)?.label,
        seat: g.seat,
        arrived: checked.includes(g.id),
      })),
      { escapeFormulae: true },
    )
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = data.slug + '-guests.csv'
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <>
      <div className="row between">
        <h2>Guests · {guests.length}</h2>
        {editable && (
          <button className="primary" onClick={() => set(newGuest())}>
            <Plus />
            Add guest
          </button>
        )}
      </div>
      <div className="row wrap">
        {editable && (
          <>
            <label className="button">
              <Upload />
              Import CSV
              <input
                style={{ display: 'none' }}
                type="file"
                accept=".csv"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) task(() => importGuests(f))
                  e.target.value = ''
                }}
              />
            </label>
            <button onClick={() => propose(suggest(guests, scene))} disabled={!guests.length}>
              <Armchair />
              Auto-seat
            </button>
          </>
        )}
        <button onClick={exportCsv} disabled={!guests.length}>
          <Download />
          CSV
        </button>
      </div>
      {!guests.length ? (
        <div className="empty">
          Start with a guest or import a CSV with a name column. You can include phone, email, group,
          category, notes, accessibility and RSVP.
        </div>
      ) : (
        <>
          <div className="row">
            <input placeholder="Search guests" value={filter} onChange={(e) => search(e.target.value)} />
            <select
              style={{ width: '43%' }}
              aria-label="Filter list"
              value={show}
              onChange={(e) => limit(e.target.value)}
            >
              {['All', 'Unseated', 'Arrived', 'Pending', 'Confirmed', 'Declined'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </div>
          <small>
            {matches.length} results · {guests.filter((g) => g.seat).length} seated · {checked.length} checked
            in
          </small>
          {editable && matches.length > 0 && (
            <details>
              <summary>Update filtered guests</summary>
              <div className="row">
                <select aria-label="Bulk action" value={bulk} onChange={(e) => selectBulk(e.target.value)}>
                  <option value="">Choose action</option>
                  {[
                    'Confirmed',
                    'Pending',
                    'Declined',
                    'Unseat unlocked',
                    'Lock assigned',
                    'Unlock',
                    'Opt out',
                  ].map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
                <button
                  disabled={!bulk}
                  onClick={() => {
                    if (!confirm(bulk + ' · apply to ' + matches.length + ' matching records?')) return
                    const ids = new Set(matches.map((g) => g.id))
                    change({
                      guests: guests.map((g) => {
                        if (!ids.has(g.id)) return g
                        switch (bulk) {
                          case 'Unseat unlocked':
                            return g.locked ? g : { ...g, table: null, seat: null }
                          case 'Lock assigned':
                            return g.seat ? { ...g, locked: true } : g
                          case 'Unlock':
                            return { ...g, locked: false }
                          case 'Opt out':
                            return { ...g, optIn: false }
                          default:
                            return { ...g, rsvp: bulk }
                        }
                      }),
                    })
                    selectBulk('')
                  }}
                >
                  Apply to {matches.length}
                </button>
              </div>
            </details>
          )}
          {matches.map((g) => (
            <button
              className="listrow"
              key={g.id}
              onClick={() => {
                log(undefined)
                set(g)
              }}
              draggable={editable && !g.locked}
              onDragStart={(e) => e.dataTransfer.setData('text/plain', g.id)}
            >
              <span className="avatar" style={{ display: 'grid' }}>
                {g.name[0]}
              </span>
              <span className="grow">
                <b>{g.name}</b>
                <small>
                  {g.group || g.category} · {g.rsvp}
                </small>
              </span>
              {g.locked && <LockKeyhole />}
              {checked.includes(g.id) && <Check />}
              <span>{g.seat ? table(g)?.label + ' / ' + g.seat : 'Unseated'}</span>
            </button>
          ))}
          {editable && (
            <details>
              <summary>Drag guests to tables</summary>
              <div className="fields">
                {tables.map((t) => (
                  <div
                    key={t.id}
                    className="panel"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault()
                      const g = guests.find((x) => x.id === e.dataTransfer.getData('text/plain'))
                      if (g && !g.locked) {
                        const seat = available(g, t.id)[0]?.seat
                        if (seat) save({ ...g, table: t.id, seat })
                        else notify('Table full')
                      }
                    }}
                  >
                    {t.label} · {guests.filter((g) => g.table === t.id).length}/{t.capacity}
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}
      {proposal && (
        <Modal title="Review seats" close={() => propose(undefined)}>
          <p>Existing seats and locks stay in place. Check groups and access needs before confirming.</p>
          {proposal.map(
            (g, i) =>
              g.seat !== guests[i].seat && (
                <div key={g.id} className="row between">
                  <b>{g.name}</b>
                  {table(g)?.label} · {g.seat}
                </div>
              ),
          )}
          <small>{proposal.filter((g) => !g.seat).length} unseated after these changes.</small>
          <button
            className="primary"
            onClick={() => {
              change({ guests: proposal })
              propose(undefined)
            }}
          >
            Confirm seats
          </button>
        </Modal>
      )}
      {guest && (
        <Modal title={guest.name || 'New guest'} close={() => set(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              save(guest)
            }}
          >
            <fieldset disabled={!editable} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
              <Field label="Full name" required value={guest.name} change={(name) => patch({ name })} />
              <div className="fields">
                <label>
                  Table
                  <select
                    disabled={guest.locked}
                    value={guest.table || ''}
                    onChange={(e) => {
                      const t = e.target.value
                      patch({ table: t || null, seat: available(guest, t)[0]?.seat || null })
                    }}
                  >
                    <option value="">Unseated</option>
                    {tables.map((t) => (
                      <option key={t.id} value={t.id} disabled={!available(guest, t.id).length}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Seat
                  <select
                    disabled={!guest.table || guest.locked}
                    value={guest.seat || ''}
                    onChange={(e) => patch({ seat: +e.target.value })}
                  >
                    {!guest.table && <option value="">—</option>}
                    {available(guest, guest.table || '').map((c) => (
                      <option key={c.seat}>{c.seat}</option>
                    ))}
                  </select>
                </label>
              </div>
              <Toggle label="Lock seat" checked={guest.locked} change={(locked) => patch({ locked })} />
              <div className="fields">
                <Field label="Phone" type="tel" value={guest.phone} change={(phone) => patch({ phone })} />
                <Field label="Email" type="email" value={guest.email} change={(email) => patch({ email })} />
                <Field label="Group" value={guest.group} change={(group) => patch({ group })} />
                <Field
                  label="Category"
                  value={guest.category}
                  change={(category) => patch({ category })}
                  options={['Family', 'Friends', 'VIP', 'Corporate', 'Staff', 'Other']}
                />
                <Field
                  label="RSVP"
                  value={guest.rsvp}
                  change={(rsvp) => patch({ rsvp })}
                  options={['Pending', 'Confirmed', 'Declined']}
                />
                <Field
                  label="Access needs"
                  value={guest.accessibility}
                  change={(accessibility) => patch({ accessibility })}
                />
              </div>
              <details>
                <summary>Tables to avoid</summary>
                {tables.map((t) => (
                  <label key={t.id} className="check">
                    <input
                      type="checkbox"
                      disabled={guest.table === t.id}
                      checked={!!guest.avoid?.includes(t.id)}
                      onChange={(e) =>
                        patch({
                          avoid: e.target.checked
                            ? [...(guest.avoid || []), t.id]
                            : guest.avoid?.filter((id) => id !== t.id),
                        })
                      }
                    />
                    {t.label}
                  </label>
                ))}
              </details>
              <Field label="Private notes" value={guest.notes} change={(notes) => patch({ notes })} />
              <Toggle
                label="Guest consented to event messages"
                checked={guest.optIn}
                change={(optIn) => patch({ optIn })}
              />
              {data.introductions && (
                <>
                  <Toggle
                    label="Guest agreed to share their name and intro at this table"
                    checked={guest.consent}
                    change={(consent) => patch({ consent })}
                  />
                  <Field
                    label="Table introduction"
                    value={guest.intro}
                    change={(intro) => patch({ intro })}
                  />
                </>
              )}
              {editable && <button className="primary">Save guest</button>}
            </fieldset>
          </form>
          {guests.some((g) => g.id === guest.id) && (
            <>
              {editable && (
                <button
                  onClick={() =>
                    task(async () => log(await api('/events/' + id + '/guests/' + guest.id + '/seating')))
                  }
                >
                  Seat history
                </button>
              )}
              {history &&
                (history.length ? (
                  history.map((h) => (
                    <small key={h.revision}>
                      v{h.revision} · {h.seat ? h.label + ' / ' + h.seat : 'Unseated'} · {h.display_name} ·{' '}
                      {new Date(h.saved_at).toLocaleString()}
                    </small>
                  ))
                ) : (
                  <small>No saved seat changes yet.</small>
                ))}
              {live && editable && (
                <button onClick={() => copy(invite(live, guest.code))}>
                  <Copy />
                  Copy private invite
                </button>
              )}
              {editable && (
                <div className="row between">
                  <button
                    disabled={checked.includes(guest.id)}
                    onClick={() =>
                      task(async () => {
                        await api('/events/' + id + '/attendance/' + guest.id, 'POST')
                        await refresh()
                        set(undefined)
                      })
                    }
                  >
                    Check in
                  </button>
                  <button
                    className="danger"
                    onClick={() => {
                      if (confirm('Remove this guest?')) {
                        change({ guests: guests.filter((g) => g.id !== guest.id) })
                        set(undefined)
                      }
                    }}
                  >
                    Remove guest
                  </button>
                </div>
              )}
            </>
          )}
        </Modal>
      )}
    </>
  )
}
