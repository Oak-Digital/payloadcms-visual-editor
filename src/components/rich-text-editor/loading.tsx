import styles from './styles.module.scss'

export function RichTextLoading({ closing }: { closing?: boolean }) {
  return (
    <div className={styles.loading} role="status">
      <span aria-hidden="true" />
      {closing ? 'Updating preview…' : 'Opening editor…'}
    </div>
  )
}
