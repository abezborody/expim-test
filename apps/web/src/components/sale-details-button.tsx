import type { ComponentProps } from 'react'
import { ChevronRight } from 'lucide-react'

import { Button } from '@/components/ui/button'
import type { Sale } from '@/lib/api'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

export function SaleDetailsButton({
  sale,
  subject,
  showOperationType = false,
  ref,
  onOpen,
}: {
  sale: Sale
  subject: string
  showOperationType?: boolean
  ref: ComponentProps<'button'>['ref']
  onOpen: () => void
}) {
  const label = showOperationType ? 'Продажа · детали' : 'Детали продажи'

  return (
    <Button
      ref={ref}
      type="button"
      variant={showOperationType ? 'ghost' : 'outline'}
      size="xs"
      className={cn(
        'cursor-pointer text-primary',
        showOperationType ? '-mx-1 px-1 font-normal' : 'border-primary/25',
      )}
      aria-label={`${label} ${subject} от ${formatDate(sale.date)}`}
      aria-haspopup="dialog"
      data-sale-trigger={sale.id}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
    >
      {showOperationType ? (
        <span>
          <span className="text-sm text-foreground">Продажа</span>
          {' · '}
          <span className="font-medium underline decoration-primary/40 underline-offset-2">
            детали
          </span>
        </span>
      ) : (
        <>
          Детали
          <ChevronRight aria-hidden="true" />
        </>
      )}
    </Button>
  )
}
