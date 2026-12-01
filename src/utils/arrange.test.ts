import { expect, it } from 'vitest'

import { originalArrangePath } from './arrange.js'

it('resolves validation paths after their block and nested row both move', () => {
  const rows = (...ids: string[]) => ids.map((id) => ({ id, label: id }))
  const original = {
    layout: rows('intro', 'cta'),
    'layout.1.links': rows('shop', 'story', 'new'),
  }
  const pending = {
    layout: ['cta', 'intro'],
    'layout.1.links': ['story', 'new', 'shop'],
  }
  expect(originalArrangePath('layout.0.links.2.link.label', original, pending)).toBe(
    'layout.1.links.0.link.label',
  )
  expect(originalArrangePath('layout.0.links.1.link.label', original, pending)).toBe(
    'layout.1.links.2.link.label',
  )
  expect(originalArrangePath('layout.0.links.3.link.label', original, pending)).toBeUndefined()
})
