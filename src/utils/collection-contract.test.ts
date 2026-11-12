import type { CollectionConfig, Field } from 'payload'
import { expect, it } from 'vitest'
import { assertCanvasCollection } from './collection-contract.js'

const layout: Field = { name: 'layout', type: 'blocks', blocks: [] }
const collection = (fields: Field[]): CollectionConfig => ({
  slug: 'products',
  versions: { drafts: true },
  fields,
})
it('accepts a root layout inside presentation-only tabs and groups', () => {
  expect(() =>
    assertCanvasCollection(
      collection([
        {
          type: 'tabs',
          tabs: [{ label: 'Layout', fields: [{ type: 'group', fields: [layout] }] }],
        },
      ]),
    ),
  ).not.toThrow()
})
it('rejects nested layouts and incorrectly typed root fields with actionable errors', () => {
  for (const fields of [
    [{ name: 'page', type: 'group', fields: [layout] }],
    [{ type: 'tabs', tabs: [{ name: 'page', label: 'Page', fields: [layout] }] }],
    [{ name: 'layout', type: 'json' }],
  ] as Field[][])
    expect(() => assertCanvasCollection(collection(fields))).toThrow('root layout blocks field')
})
it('requires native drafts', () => {
  for (const versions of [undefined, true, { drafts: false }] as CollectionConfig['versions'][])
    expect(() => assertCanvasCollection({ ...collection([layout]), versions })).toThrow(
      'versions.drafts',
    )
})
