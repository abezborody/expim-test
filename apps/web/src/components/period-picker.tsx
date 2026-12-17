import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Period } from '@/lib/period'

export function PeriodPicker({
  period,
  onChange,
}: {
  period: Period
  onChange: (period: Period) => void
}) {
  return (
    <div role="group" aria-label="Период" className="flex flex-wrap items-end gap-2">
      <div className="grid gap-1">
        <Label htmlFor="period-from" className="text-xs text-muted-foreground">
          Начало периода
        </Label>
        <Input
          id="period-from"
          type="date"
          value={period.from}
          onChange={(event) => onChange({ ...period, from: event.target.value })}
          className="h-8 w-[9.5rem]"
        />
      </div>
      <div className="grid gap-1">
        <Label htmlFor="period-to" className="text-xs text-muted-foreground">
          Конец периода
        </Label>
        <Input
          id="period-to"
          type="date"
          value={period.to}
          onChange={(event) => onChange({ ...period, to: event.target.value })}
          className="h-8 w-[9.5rem]"
        />
      </div>
    </div>
  )
}
