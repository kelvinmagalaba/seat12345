import { useEffect, useState } from 'react'
import { Field, Modal } from './ui'
import { api, task } from './api'
import { exportRows } from './Money'
import type { Space } from './model'
type Client = { id?: string; name: string; contact: string }
type Report = {
  name: string
  id: string
  client: string | null
  guests: number
  arrived: number
  seated: number
  confirmed: number
}
const empty = { name: '', contact: '' }
export function Clients({ space, close }: { space: Space; close: () => void }) {
  const [data, set] = useState<{ clients: Client[]; report: Report[] }>()
  const [current, edit] = useState<Client>(empty)
  const base = '/workspaces/' + space.id + '/clients'
  const load = async () => set(await api(base))
  useEffect(() => {
    task(load)
  }, [base])
  return (
    <Modal title="Clients & reports" close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          task(async () => {
            await api(base, 'POST', current)
            edit(empty)
            await load()
          })
        }}
      >
        <Field
          label="Client name"
          required
          value={current.name}
          change={(name) => edit({ ...current, name })}
        />
        <Field
          label="Private contact"
          value={current.contact}
          change={(contact) => edit({ ...current, contact })}
        />
        <div className="row">
          <button className="primary">{current.id ? 'Save changes' : 'Add client'}</button>
          {current.id && (
            <button type="button" onClick={() => edit(empty)}>
              Cancel
            </button>
          )}
        </div>
      </form>
      {data?.clients.map((c) => (
        <div className="row between" key={c.id}>
          <button className="link" onClick={() => edit(c)}>
            {c.name}
          </button>
          <button
            className="danger"
            onClick={() =>
              task(async () => {
                if (confirm('Remove client and unlink their events? Events will remain.')) {
                  await api(base + '/' + c.id, 'DELETE')
                  edit(empty)
                  await load()
                }
              })
            }
          >
            Remove
          </button>
        </div>
      ))}
      <h3>Active events</h3>
      {data?.report.map((r) => (
        <div key={r.id} className="panel stack">
          <b>{r.name}</b>
          <small>
            {r.guests} guests · {r.confirmed} confirmed · {r.seated} seated · {r.arrived} arrived
          </small>
          <select
            aria-label={'Client for ' + r.name}
            value={r.client || ''}
            onChange={(e) => {
              const client = e.target.value || null
              task(async () => {
                await api(base + '/events/' + r.id, 'PUT', { client })
                await load()
              })
            }}
          >
            <option value="">Unassigned</option>
            {data.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      ))}
      {data && (
        <button disabled={!data.report.length} onClick={() => exportRows('events', data.report)}>
          Export report
        </button>
      )}
    </Modal>
  )
}
