import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { resetDemo } from '@/lib/api'

export function DemoMenu({ onReset }: { onReset: () => void }) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const submittingRef = useRef(false)
  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: resetDemo,
    onSuccess: () => {
      submittingRef.current = false
      onReset()
      setConfirmOpen(false)
    },
    onError: () => {
      submittingRef.current = false
    },
  })

  const handleOpenChange = (open: boolean) => {
    if (!open && mutation.isPending) return
    if (open) {
      submittingRef.current = false
      mutation.reset()
    }
    setConfirmOpen(open)
  }

  const submitReset = () => {
    if (submittingRef.current) return
    submittingRef.current = true
    mutation.mutate()
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={triggerRef} variant="outline" size="sm">
            Демо
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setConfirmOpen(true)}>
            Сбросить демоданные
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={confirmOpen} onOpenChange={handleOpenChange}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            triggerRef.current?.focus()
          }}
        >
          <DialogHeader>
            <DialogTitle>Сбросить демоданные?</DialogTitle>
            <DialogDescription>
              Все добавленные операции будут удалены. Исходные
              демонстрационные данные и период 01.12–07.12.2026 будут
              восстановлены.
            </DialogDescription>
          </DialogHeader>
          {mutation.isError && (
            <p role="alert" className="text-sm text-destructive">
              Не удалось сбросить демоданные. Проверьте подключение к API и
              попробуйте ещё раз.
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => handleOpenChange(false)}
            >
              Отмена
            </Button>
            <Button
              type="button"
              disabled={mutation.isPending}
              onClick={submitReset}
            >
              Сбросить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
