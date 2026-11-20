import type { PayloadRequest, RelationshipField } from 'payload'
import type { resolveField } from './rich-text.js'

export async function relationshipFilter(
  resolved: NonNullable<ReturnType<typeof resolveField>>,
  relationTo: string,
  data: Record<string, any>,
  req: PayloadRequest,
) {
  const field = resolved.field
  if (field.type !== 'relationship') throw new Error('Invalid relationship')
  const filter =
    typeof field.filterOptions === 'function'
      ? await field.filterOptions({
          req,
          id: data.id,
          data,
          siblingData: resolved.ancestors.at(-1)?.siblingData,
          blockData: resolved.ancestors.find((a) => a.siblingData?.blockType)?.siblingData,
          relationTo,
          user: req.user,
        })
      : field.filterOptions
  if (filter === false) throw new Error('No content is permitted by this field')
  return filter && typeof filter === 'object' ? filter : {}
}

export async function checkRelationship(
  resolved: NonNullable<ReturnType<typeof resolveField>>,
  value: any,
  req: PayloadRequest,
  data: Record<string, any>,
) {
  const field = resolved.field
  if (field.type !== 'relationship') return
  if (field.hasMany) {
    const minRows = field.minRows ?? (field.required ? 1 : 0)
    if (
      !Array.isArray(value) ||
      value.length < minRows ||
      (field.maxRows !== undefined && value.length > field.maxRows)
    ) {
      throw new Error('Invalid number of related documents')
    }

    const targets = new Map<string, Set<string | number>>()
    for (const item of value) {
      const { relationTo, id } = relationshipTarget(field, item)
      const ids = targets.get(relationTo) ?? new Set<string | number>()
      if (ids.has(id)) throw new Error('Select each related document only once')
      ids.add(id)
      targets.set(relationTo, ids)
    }
    for (const [relationTo, ids] of targets) {
      const filter = await relationshipFilter(resolved, relationTo, data, req)
      const found = await req.payload.find({
        collection: relationTo,
        where: { and: [filter, { id: { in: [...ids] } }] },
        limit: ids.size,
        depth: 0,
        overrideAccess: false,
        req,
      })
      const available = new Set(found.docs.map((doc) => doc.id))
      if ([...ids].some((id) => !available.has(id)))
        throw new Error('Select accessible related documents')
    }
    return
  }

  if (value === null) return
  const { relationTo, id } = relationshipTarget(field, value)
  const filter = await relationshipFilter(resolved, relationTo, data, req)
  const found = await req.payload.find({
    collection: relationTo,
    where: { and: [filter, { id: { equals: id } }] },
    limit: 1,
    depth: 0,
    overrideAccess: false,
    req,
  })
  if (!found.docs.length) throw new Error('Select an accessible related document')
}

function relationshipTarget(field: RelationshipField, value: any) {
  const polymorphic = Array.isArray(field.relationTo)
  const relationTo = polymorphic ? value?.relationTo : field.relationTo
  const id = polymorphic ? value?.value : value
  if (
    !(typeof id === 'string' || typeof id === 'number') ||
    !(polymorphic ? field.relationTo.includes(relationTo) : relationTo === field.relationTo)
  )
    throw new Error('Invalid relationship')
  return { relationTo, id }
}
