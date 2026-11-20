'use client'

import type { ArrangeField } from '../../utils/arrange.js'
import styles from './styles.module.scss'

export function ReferenceField({
  field,
  label,
  value,
  disabled,
  onChange,
}: {
  field: Extract<ArrangeField, { type: 'reference' }>
  label: string
  value: unknown
  disabled: boolean
  onChange: (value: unknown) => void
}) {
  const encode = (value: unknown) => JSON.stringify(value)
  const choices = field.choices.map((choice) => ({ ...choice, key: encode(choice.value) }))
  if (!field.hasMany) {
    return (
      <label>
        {label}
        <select
          value={value == null ? '' : encode(value)}
          disabled={disabled}
          onChange={(event) =>
            onChange(choices.find(({ key }) => key === event.target.value)?.value ?? null)
          }
        >
          <option value="">Select content</option>
          {choices.map((choice) => (
            <option key={choice.key} value={choice.key}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
    )
  }

  const selected = Array.isArray(value) ? value : []
  const labels = new Map(choices.map(({ key, label }) => [key, label]))
  const selectedKeys = new Set(selected.map(encode))
  const available = choices.filter(({ key }) => !selectedKeys.has(key))
  const move = (index: number, destination: number) => {
    const next = [...selected]
    const [item] = next.splice(index, 1)
    next.splice(destination, 0, item)
    onChange(next)
  }

  return (
    <section aria-label={label}>
      <ol className={styles.productRows}>
        {selected.map((item, index) => {
          const key = encode(item)
          const title = labels.get(key) ?? 'Unavailable content'
          return (
            <li key={key}>
              <span className={styles.referenceTitle} title={title}>
                {title}
              </span>
              <button
                type="button"
                aria-label={`Move ${title} up`}
                disabled={disabled || index === 0}
                onClick={() => move(index, index - 1)}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move ${title} down`}
                disabled={disabled || index === selected.length - 1}
                onClick={() => move(index, index + 1)}
              >
                ↓
              </button>
              <button
                type="button"
                aria-label={`Remove ${title}`}
                disabled={disabled || selected.length <= (field.minRows ?? 0)}
                onClick={() => onChange(selected.filter((_, position) => index !== position))}
              >
                ×
              </button>
            </li>
          )
        })}
      </ol>
      <label>
        {label}
        <select
          value=""
          disabled={
            disabled ||
            !available.length ||
            (field.maxRows !== undefined && selected.length >= field.maxRows)
          }
          onChange={(event) => {
            const choice = available.find(({ key }) => key === event.target.value)
            if (choice) onChange([...selected, choice.value])
          }}
        >
          <option value="">Add item</option>
          {available.map((choice) => (
            <option key={choice.key} value={choice.key}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
    </section>
  )
}
