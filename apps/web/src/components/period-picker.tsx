import { useState } from 'react'
import { format, parseISO, subDays } from 'date-fns'
import { CalendarDays } from 'lucide-react'
import { ru } from 'react-day-picker/locale'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Period } from '@/lib/period'

const presets = [
  { days: 1, label: 'Сегодня' },
  { days: 3, label: '3 дня' },
  { days: 7, label: '7 дней' },
  { days: 30, label: '30 дней' },
]

function recentPeriod(days: number, today: Date): Period {
  return {
    from: format(subDays(today, days - 1), 'yyyy-MM-dd'),
    to: format(today, 'yyyy-MM-dd'),
  }
}

function PeriodDateField({
  id,
  label,
  value,
  fallbackDate,
  onChange,
}: {
  id: string
  label: string
  value: string
  fallbackDate: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const selected = value ? parseISO(value) : undefined

  const selectDate = (date: Date | undefined) => {
    onChange(date ? format(date, 'yyyy-MM-dd') : '')
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative min-w-0">
        <PopoverTrigger asChild>
          <Input
            id={id}
            aria-label={label}
            type="date"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onClick={(event) => {
              event.preventDefault()
              setOpen(!open)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || (event.altKey && event.key === 'ArrowDown')) {
                event.preventDefault()
                setOpen(true)
              }
            }}
            aria-keyshortcuts="Enter Alt+ArrowDown"
            className="h-8 w-full px-2 pr-7 [&::-webkit-calendar-picker-indicator]:hidden"
          />
        </PopoverTrigger>
        <CalendarDays aria-hidden="true" className="pointer-events-none absolute top-2 right-2 size-4 text-muted-foreground" />
      </div>
      <PopoverContent aria-label={`Календарь · ${label}`} align="start">
        <Calendar
          mode="single"
          required
          locale={ru}
          selected={selected}
          onSelect={selectDate}
          defaultMonth={selected ?? (fallbackDate ? parseISO(fallbackDate) : undefined)}
          showOutsideDays={false}
          autoFocus
          labels={{
            labelNav: () => 'Навигация по месяцам',
            labelPrevious: () => 'Предыдущий месяц',
            labelNext: () => 'Следующий месяц',
            labelDayButton: (date, { today, selected }) => {
              const label = format(date, 'PPPP', { locale: ru })
              return `${today ? 'Сегодня, ' : ''}${label}${selected ? ', выбрано' : ''}`
            },
          }}
        />
        {value && (
          <div className="flex justify-end border-t px-3 py-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => selectDate(undefined)}>
              Очистить дату
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

export function PeriodPicker({
  period,
  onChange,
}: {
  period: Period
  onChange: (period: Period) => void
}) {
  const today = new Date()

  return (
    <div
      role="group"
      aria-label="Период"
      className="order-last flex w-full flex-wrap gap-2 xl:order-none xl:w-[35rem]"
    >
      <div
        role="group"
        aria-label="Последние дни, включая сегодня"
        className="flex grow basis-[16.5rem] rounded-lg bg-muted p-0.5"
      >
        {presets.map(({ days, label }) => {
          const range = recentPeriod(days, today)
          const active = period.from === range.from && period.to === range.to
          return (
            <Button
              key={days}
              type="button"
              variant="ghost"
              size="sm"
              aria-pressed={active}
              className="flex-1 px-2 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm md:h-7"
              onClick={() => onChange(recentPeriod(days, new Date()))}
            >
              {label}
            </Button>
          )
        })}
      </div>
      <div className="grid grow basis-72 grid-cols-2 gap-2">
        <PeriodDateField
          id="period-from"
          label="Начало периода"
          value={period.from}
          fallbackDate={period.to}
          onChange={(from) => onChange({ ...period, from })}
        />
        <PeriodDateField
          id="period-to"
          label="Конец периода"
          value={period.to}
          fallbackDate={period.from}
          onChange={(to) => onChange({ ...period, to })}
        />
      </div>
    </div>
  )
}
