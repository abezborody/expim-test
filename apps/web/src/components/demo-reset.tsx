import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { RotateCcw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { resetDemo } from '@/lib/api'

export function DemoReset({ onReset }: { onReset: () => void }) {
  const [confirmOpen, setConfirmOpen] = useState(false)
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
    <Dialog open={confirmOpen} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label="Сбросить демо"
          title="Сбросить демо"
        >
          <RotateCcw aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <DialogContent>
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
  )
}
