import { type ReactNode, useEffect, useId, useRef } from 'react'

import styles from './styles.module.scss'

export function ValidationField({
  as: Container = 'div',
  children,
  className,
  issue,
  label,
  path,
  focusContainer = false,
}: {
  as?: 'div' | 'section'
  children: ReactNode
  className?: string
  issue?: { message: string }
  label?: string
  path?: string
  focusContainer?: boolean
}) {
  const field = useRef<HTMLElement>(null)
  const messageId = useId()
  useEffect(() => {
    const element = field.current
    const view = element?.ownerDocument.defaultView
    if (!issue || !element || !view) return
    let control: HTMLElement | null = null
    let previousDescription: string | null = null
    let previousInvalid: string | null = null
    const frame = view.requestAnimationFrame(() => {
      for (
        let parent = element.closest('details');
        parent;
        parent = parent.parentElement?.closest('details') ?? null
      )
        parent.open = true
      control = focusContainer
        ? element
        : (element.querySelector<HTMLElement>(
            'input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), [contenteditable="true"], [role="combobox"]:not(:disabled)',
          ) ??
          element.querySelector<HTMLElement>('button:not(:disabled), iframe:not([inert])') ??
          element)
      previousDescription = control.getAttribute('aria-describedby')
      previousInvalid = control.getAttribute('aria-invalid')
      control.setAttribute(
        'aria-describedby',
        [previousDescription, messageId].filter(Boolean).join(' '),
      )
      control.setAttribute('aria-invalid', 'true')
      element.scrollIntoView({ block: 'center', behavior: 'instant' })
      control.focus({ preventScroll: true })
    })
    return () => {
      view.cancelAnimationFrame(frame)
      if (!control) return
      if (previousDescription === null) control.removeAttribute('aria-describedby')
      else control.setAttribute('aria-describedby', previousDescription)
      if (previousInvalid === null) control.removeAttribute('aria-invalid')
      else control.setAttribute('aria-invalid', previousInvalid)
    }
  }, [focusContainer, issue, messageId])

  return (
    <Container
      aria-label={label}
      className={issue ? [className, styles.invalidField].filter(Boolean).join(' ') : className}
      data-layout-leaf={path}
      data-validation-field={issue ? '' : undefined}
      ref={(element) => {
        field.current = element
      }}
      tabIndex={issue ? -1 : undefined}
    >
      {children}
      {issue && (
        <small className={styles.validationMessage} id={messageId}>
          {issue.message}
        </small>
      )}
    </Container>
  )
}
