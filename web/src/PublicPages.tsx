import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import { Brand, Field } from './ui'
import { api, task } from './api'
import Studio from './Studio'
import { template, themes } from './model'

const pages = {
  features: {
    title: 'From floor plan to check-in',
    sections: [
      [
        'Build the room',
        'Move tables on a floor plan, adjust each chair and inspect the same layout in 3D. Save versions to reuse at your next event.',
      ],
      [
        'Make a seating plan',
        'Bring in a CSV, group guests and review suggested seats. Lock a confirmed seat or exclude a table before making changes.',
      ],
      [
        'Welcome your guests',
        'Publish a mobile website with a seat finder, directions, menu and program. Review photos before they appear in the gallery.',
      ],
    ],
  },
  solutions: {
    title: 'Plan for your kind of gathering',
    sections: [
      [
        'Weddings and family celebrations',
        'Keep relatives together and give each guest a private link to their seat. Collect photographs after the celebration.',
      ],
      [
        'Event businesses',
        'Assign each client to their events, invite a designer to selected layouts and export attendance reports.',
      ],
      [
        'Hotels and venues',
        'Save room designs for repeat bookings. Adjust the stage, registration desk and table layout before sending the event link.',
      ],
    ],
  },
  about: {
    title: 'Every guest should know where to go',
    sections: [
      [
        'VenueFlow 3D',
        'We bring room design and guest arrival together for celebrations and conferences across Africa.',
      ],
      [
        'A shared view',
        'Organizers work in a private draft. Guests see the approved layout, with a route from a marked entrance or checkpoint.',
      ],
    ],
  },
  pricing: { title: 'Plans and message credits', sections: [] },
  contact: { title: 'Talk to the team', sections: [] },
}
export const links = [...Object.keys(pages), 'studio']
export function PublicNav() {
  return (
    <nav className="publicNav" aria-label="Explore VenueFlow">
      {links.map((k) => (
        <a key={k} href={'/' + k}>
          {k === 'studio' ? '3D studio' : k}
        </a>
      ))}
    </nav>
  )
}
type Plan = {
  id: string
  name: string
  price: number
  currency: string
  months: number
  max_events: number
  max_guests: number
}
function Pricing() {
  const [list, set] = useState<Plan[]>(),
    [error, fail] = useState(false)
  useEffect(() => {
    api<Plan[]>('/public/plans')
      .then(set)
      .catch(() => fail(true))
  }, [])
  return (
    <div className="stack">
      <p>
        Subscriptions set your event and guest limits. Communication credits are billed separately in your
        workspace currency.
      </p>
      {error ? (
        <a href="/pricing">Reload prices</a>
      ) : !list ? (
        <p>Loading plans…</p>
      ) : !list.length ? (
        <p>
          No paid plans are currently listed. <a href="/contact">Contact us about availability.</a>
        </p>
      ) : (
        list.map((p) => (
          <div className="panel stack" key={p.id}>
            <h2>{p.name}</h2>
            <b>
              {p.currency} {Number(p.price).toLocaleString()} / {p.months === 1 ? 'month' : 'year'}
            </b>
            <small>
              {p.max_events} active events · Up to {p.max_guests} guests per event
            </small>
          </div>
        ))
      )}
    </div>
  )
}
function Contact() {
  const [email, set] = useState(''),
    [message, write] = useState(''),
    [sent, done] = useState(false),
    [pending, wait] = useState(false)
  if (sent)
    return (
      <section className="panel" role="status">
        Your message has reached the VenueFlow team.
      </section>
    )
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        task(async () => {
          wait(true)
          try {
            await api('/public/contact', 'POST', { email, message })
            done(true)
          } finally {
            wait(false)
          }
        })
      }}
    >
      <Field label="Email" type="email" value={email} change={set} required />
      <Field label="How can we help?" type="textarea" value={message} change={write} required />
      <small>
        Include 5–1,500 characters. Leave out passwords and guest details. We keep enquiries for up to 90
        days.
      </small>
      <button className="primary" disabled={pending}>
        Send enquiry
      </button>
      {import.meta.env.VITE_SUPPORT_EMAIL && (
        <a href={'mailto:' + import.meta.env.VITE_SUPPORT_EMAIL}>Email support</a>
      )}
    </form>
  )
}
export function PublicPage({ page }: { page: string }) {
  const { title, sections } = pages[page as keyof typeof pages]
  const [room] = useState(() => template(page === 'solutions' ? themes[2] : themes[1]))
  return (
    <div className="shell">
      <header>
        <Brand />
        <a href="/" className="button">
          <ArrowLeft />
          Home
        </a>
      </header>
      <main className="stack narrow">
        <div className="eyebrow">VenueFlow · {page}</div>
        <h1>{title}</h1>
        {page === 'contact' ? (
          <Contact />
        ) : page === 'pricing' ? (
          <Pricing />
        ) : (
          <>
            <Studio hero room={room} />
            {sections.map(([heading, text]) => (
              <section className="stack" key={heading}>
                <h2>{heading}</h2>
                <p>{text}</p>
              </section>
            ))}
          </>
        )}
        {page !== 'contact' && (
          <a href="/register" className="primary button">
            Start planning <ArrowUpRight />
          </a>
        )}
        <PublicNav />
      </main>
    </div>
  )
}
