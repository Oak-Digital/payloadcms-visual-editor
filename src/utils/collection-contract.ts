import type { CollectionConfig, Field } from 'payload'

function rootLayout(fields: Field[]): Field | undefined {
  for (const field of fields) {
    if ('name' in field && field.name) {
      if (field.name === 'layout') return field
      continue
    }
    if (field.type === 'tabs') {
      for (const tab of field.tabs) {
        if ('name' in tab && tab.name) continue
        const found = rootLayout(tab.fields)
        if (found) return found
      }
    } else if ('fields' in field) {
      const found = rootLayout(field.fields)
      if (found) return found
    }
  }
}

/** Canvas collections conform to one document shape; named groups are not layout aliases. */
export function assertCanvasCollection(collection: CollectionConfig) {
  if (rootLayout(collection.fields)?.type !== 'blocks')
    throw new Error(
      `Visual Editor: ${collection.slug} requires a root layout blocks field. Unnamed admin tabs and groups are supported.`,
    )
  if (!collection.versions || collection.versions === true || !collection.versions.drafts)
    throw new Error(`Visual Editor: ${collection.slug} requires versions.drafts.`)
}
