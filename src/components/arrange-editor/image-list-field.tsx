import type { MediaChoice } from '../../types.js'
import type { ArrangeField } from '../../utils/arrange.js'
import { EditorIcon } from '../workspace/icons.js'
import styles from './styles.module.scss'

export function ImageListField({
  field,
  ids,
  pendingImages,
  disabled,
  onAdd,
  onChange,
}: {
  field: Extract<ArrangeField, { type: 'upload-list' }>
  ids: MediaChoice['id'][]
  pendingImages: MediaChoice[]
  disabled: boolean
  onAdd: () => void
  onChange: (ids: MediaChoice['id'][]) => void
}) {
  const images = new Map([...field.images, ...pendingImages].map((image) => [image.id, image]))
  const move = (index: number, destination: number) => {
    const next = [...ids]
    const [image] = next.splice(index, 1)
    next.splice(destination, 0, image)
    onChange(next)
  }

  return (
    <>
      {ids.length > 0 && (
        <ol aria-label="Selected images" className={styles.productRows}>
          {ids.map((id, index) => {
            const image = images.get(id)
            const title = image?.filename || image?.alt || 'Unavailable image'
            const thumbnail = image?.thumbnailURL || image?.url
            return (
              <li key={id}>
                <span className={styles.imageListLabel}>
                  {thumbnail && <img src={thumbnail} alt="" />}
                  <span className={styles.referenceTitle} title={title}>
                    {title}
                  </span>
                </span>
                <button
                  aria-label={`Move ${title} up`}
                  disabled={disabled || index === 0}
                  onClick={() => move(index, index - 1)}
                  type="button"
                >
                  <EditorIcon name="up" />
                </button>
                <button
                  aria-label={`Move ${title} down`}
                  disabled={disabled || index === ids.length - 1}
                  onClick={() => move(index, index + 1)}
                  type="button"
                >
                  <EditorIcon name="down" />
                </button>
                <button
                  aria-label={`Remove ${title}`}
                  disabled={disabled || ids.length <= field.minRows}
                  onClick={() => onChange(ids.filter((_, position) => index !== position))}
                  type="button"
                >
                  <EditorIcon name="minus" />
                </button>
              </li>
            )
          })}
        </ol>
      )}
      <div className={styles.fieldActions}>
        <button
          disabled={disabled || (field.maxRows !== undefined && ids.length >= field.maxRows)}
          onClick={onAdd}
          type="button"
        >
          Add image
        </button>
      </div>
    </>
  )
}
