import { describe, it, expect } from 'vitest'
import { template, chairs, fixture, newGuest, suggest, themes } from './model'
import { route, obstacles } from './route'
describe('venue constraints', () => {
  for (const theme of themes.slice(0, 3))
    it(theme + ' has a walkable path to each chair', () => {
      const scene = template(theme),
        blocked = obstacles(scene)
      for (const t of scene.objects)
        for (const c of chairs(t)) {
          const path = route(scene, { table_id: t.id, name: '', seat: c.seat })
          expect(path.length, t.label + ' seat ' + c.seat).toBeGreaterThan(0)
          expect(path.some(blocked)).toBe(false)
        }
    })
  it('stops at walls and unassigned seats', () => {
    const s = template()
    s.objects.push({ ...fixture('wall', 12, 19.7), w: 24 })
    expect(route(s, { table_id: 'vip-4', seat: 1, name: '' })).toHaveLength(0)
    expect(route(s, { table_id: null, seat: null, name: '' })).toHaveLength(0)
  })
  it('leaves excluded guests waiting and continues seating others', () => {
    const s = template()
    const excluded = { ...newGuest('First'), avoid: s.objects.map((o) => o.id) }
    const seats = suggest([excluded, newGuest('Second')], s)
    expect(seats[0].seat).toBeNull()
    expect(seats[1].seat).toBe(1)
  })
  it('respects locks and avoids overbooking', () => {
    const s = template(),
      list = Array.from({ length: 70 }, (_, i) => newGuest(String(i)))
    list[0].locked = true
    list[1].category = 'VIP'
    const assigned = suggest(list, s)
    expect(assigned[0].seat).toBeNull()
    expect(assigned[1].table).toContain('vip')
    expect(new Set(assigned.filter((g) => g.table).map((g) => g.table + '-' + g.seat)).size).toBe(64)
    expect(assigned.filter((g) => g.seat).length).toBe(64)
  })
})
