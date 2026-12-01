import {
  type CollisionDetection,
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { type ReactNode, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import styles from './styles.module.scss'

type Block = { id: string; name: string; title: string; label: ReactNode }

function BlockCard({
  block,
  index,
  lastIndex,
  disabled,
  onMove,
}: {
  block: Block
  index: number
  lastIndex: number
  disabled: boolean
  onMove: (id: string, index: number) => void
}) {
  const { isDragging, listeners, setNodeRef, transform, transition } = useSortable({
    id: block.id,
    disabled: disabled || lastIndex === 0,
  })

  return (
    <li
      className={styles.sortableBlock}
      data-dragging={isDragging || undefined}
      data-sortable={!disabled && lastIndex > 0}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest('button'))
          return
        if (!listeners) return
        event.currentTarget.setPointerCapture?.(event.pointerId)
        listeners.onPointerDown?.(event)
      }}
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      tabIndex={-1}
    >
      <span className={styles.blockLabel} title={block.title}>
        {block.label}
      </span>
      <button
        aria-label={`Move ${block.name} up`}
        disabled={disabled || index === 0}
        onClick={() => onMove(block.id, index - 1)}
        type="button"
      >
        ↑
      </button>
      <button
        aria-label={`Move ${block.name} down`}
        disabled={disabled || index === lastIndex}
        onClick={() => onMove(block.id, index + 1)}
        type="button"
      >
        ↓
      </button>
    </li>
  )
}

export function SortableBlocks({
  blocks,
  disabled,
  label,
  onMove,
}: {
  blocks: Block[]
  disabled: boolean
  label: string
  onMove: (id: string, index: number) => void
}) {
  const [list, setList] = useState<HTMLOListElement | null>(null)
  const [draggedId, setDraggedId] = useState<string>()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const active = blocks.find((block) => block.id === draggedId)
  const reducedMotion =
    Boolean(list?.closest('[data-reduce-motion="true"]')) ||
    list?.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches
  useEffect(() => {
    if (!list || !draggedId) return
    const ownerDocument = list.ownerDocument
    const keepEscapeInDrag = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault()
    }
    // Let dnd-kit cancel the drag and tell the workspace shortcut to leave the drawer open.
    ownerDocument.addEventListener('keydown', keepEscapeInDrag, true)
    return () => ownerDocument.removeEventListener('keydown', keepEscapeInDrag, true)
  }, [draggedId, list])

  const blockName = (id: string | number) =>
    blocks.find((block) => block.id === id)?.name ?? 'Block'
  const collisionDetection: CollisionDetection = (args) => {
    if (!list || !args.pointerCoordinates) return []
    const { x, y } = args.pointerCoordinates
    // Hit-test the visible list so dropping on a neighboring list or the canvas cancels.
    return list.contains(list.ownerDocument.elementFromPoint(x, y)) ? closestCenter(args) : []
  }

  return (
    <DndContext
      accessibility={{
        container: list?.ownerDocument.body,
        announcements: {
          onDragStart: ({ active }) => `Picked up ${blockName(active.id)}.`,
          onDragOver: () => undefined,
          onDragEnd: ({ active, over }) =>
            over && active.id !== over.id
              ? `Moved ${blockName(active.id)} to position ${blocks.findIndex((block) => block.id === over.id) + 1}.`
              : `Returned ${blockName(active.id)} to its starting position.`,
          onDragCancel: ({ active }) => `Cancelled moving ${blockName(active.id)}.`,
        },
      }}
      collisionDetection={collisionDetection}
      sensors={sensors}
      onDragStart={({ active }) => setDraggedId(String(active.id))}
      onDragCancel={() => setDraggedId(undefined)}
      onDragEnd={({ active, over }) => {
        setDraggedId(undefined)
        if (disabled || !over || active.id === over.id) return
        const destination = blocks.findIndex((block) => block.id === over.id)
        if (destination >= 0) onMove(String(active.id), destination)
      }}
    >
      <SortableContext items={blocks.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
        <ol aria-label={label} className={styles.blocks} ref={setList}>
          {blocks.map((block, index) => (
            <BlockCard
              block={block}
              disabled={disabled}
              index={index}
              key={block.id}
              lastIndex={blocks.length - 1}
              onMove={onMove}
            />
          ))}
        </ol>
      </SortableContext>
      {list &&
        createPortal(
          <DragOverlay
            className={styles.blockDragOverlay}
            dropAnimation={reducedMotion ? null : undefined}
            style={{ pointerEvents: 'none' }}
            zIndex={2147483001}
          >
            {active && (
              <div
                aria-hidden="true"
                className={styles.liftedBlock}
                data-reduce-motion={reducedMotion || undefined}
              >
                <span className={styles.blockLabel}>{active.label}</span>
                <span className={styles.dragPreviewArrow}>↑</span>
                <span className={styles.dragPreviewArrow}>↓</span>
              </div>
            )}
          </DragOverlay>,
          list.ownerDocument.body,
        )}
    </DndContext>
  )
}
