import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, Cell, LabelList, XAxis, YAxis } from 'recharts'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchSummary, type Summary } from '@/lib/api'
import { formatDate, formatMoney, formatPercent, formatQuantity } from '@/lib/format'
import type { Period } from '@/lib/period'

const queryOptions = {
  networkMode: 'always' as const,
  retry: false,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
}

const expenseLabels = {
  commission: 'Комиссия',
  logistics: 'Логистика',
  advertising: 'Реклама',
} as const

const expenseChartConfig = {
  commission: { label: expenseLabels.commission, color: 'var(--primary)' },
  logistics: { label: expenseLabels.logistics, color: 'var(--primary)' },
  advertising: { label: expenseLabels.advertising, color: 'var(--primary)' },
} satisfies ChartConfig

function SummaryCard({
  title,
  value,
  details,
}: {
  title: string
  value: string
  details: string[]
}) {
  return (
    <Card className="gap-3 py-4 md:py-5">
      <CardHeader className="px-4 md:px-5">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 md:px-5">
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {details.map((detail) => (
            <span key={detail}>{detail}</span>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function ExpenseChart({ summary }: { summary: Summary }) {
  const data = (
    [
      ['commission', summary.expenses.commission],
      ['logistics', summary.expenses.logistics],
      ['advertising', summary.expenses.advertising],
    ] as const
  )
    .map(([key, value], index) => ({
      key,
      name: expenseLabels[key],
      value,
      order: index,
    }))
    .sort((left, right) => right.value - left.value || left.order - right.order)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Расходы по категориям</CardTitle>
        <CardDescription>За весь период</CardDescription>
      </CardHeader>
      <CardContent>
        <ChartContainer
          config={expenseChartConfig}
          className="aspect-auto h-[220px] w-full"
        >
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 88, bottom: 4, left: 0 }}
            accessibilityLayer
          >
            <XAxis
              type="number"
              hide
              domain={[0, (dataMax: number) => Math.max(dataMax, 1)]}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={92}
              tickLine={false}
              axisLine={false}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  formatter={(value) => formatMoney(Number(value))}
                />
              }
            />
            <Bar dataKey="value" radius={4} maxBarSize={28} isAnimationActive={false}>
              {data.map((item) => (
                <Cell
                  key={item.key}
                  fill={
                    expenseChartConfig[item.key as keyof typeof expenseChartConfig]
                      .color
                  }
                />
              ))}
              <LabelList
                dataKey="value"
                position="right"
                className="fill-foreground"
                formatter={(value) => formatMoney(Number(value))}
              />
            </Bar>
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  )
}

function LoadingOverview() {
  return (
    <div className="flex flex-col gap-4 md:gap-6" aria-busy="true">
      <p role="status" className="sr-only">
        Загрузка обзора…
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Card key={index} className="gap-3 py-4 md:py-5">
            <CardHeader className="px-4 md:px-5">
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent className="grid gap-2 px-4 md:px-5">
              <Skeleton className="h-8 w-28" />
              <Skeleton className="h-3 w-20" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-48" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-48 w-full" />
        </CardContent>
      </Card>
    </div>
  )
}

export function OverviewPage({ period }: { period: Period }) {
  const summary = useQuery({
    queryKey: ['summary', { date_from: period.from, date_to: period.to }],
    queryFn: ({ signal }) => fetchSummary(period, { signal }),
    ...queryOptions,
  })

  if (summary.isPending) {
    return <LoadingOverview />
  }

  if (summary.isError) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Финансовый обзор</CardTitle>
          <CardDescription>Не удалось загрузить обзор</CardDescription>
        </CardHeader>
        <CardContent>
          <p role="alert" className="mb-4 text-sm text-destructive">
            Проверьте период и подключение к API, затем попробуйте ещё раз.
          </p>
          <Button
            disabled={summary.isFetching}
            onClick={() => void summary.refetch()}
          >
            Повторить
          </Button>
        </CardContent>
      </Card>
    )
  }

  const data = summary.data
  const stockTitle = period.to
    ? `В товаре на ${formatDate(period.to)}`
    : 'В товаре'

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <section
        aria-label="Показатели за период"
        className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4"
      >
        <SummaryCard
          title="Прибыль"
          value={formatMoney(data.profit)}
          details={[
            `Маржа ${formatPercent(data.margin_percent)}`,
            `Себестоимость ${formatMoney(data.cost)}`,
          ]}
        />
        <SummaryCard
          title="Выручка"
          value={formatMoney(data.revenue)}
          details={[`Продано ${formatQuantity(data.sold_quantity)}`]}
        />
        <SummaryCard
          title="Расходы"
          value={formatMoney(data.expense_total)}
          details={[`${formatPercent(data.expense_percent)} выручки`]}
        />
        <SummaryCard
          title={stockTitle}
          value={formatMoney(data.stock_value)}
          details={[formatQuantity(data.stock_quantity)]}
        />
      </section>

      {data.sold_quantity === 0 && (
        <Card>
          <CardContent>
            <p role="status" className="text-sm text-muted-foreground">
              За этот период продаж нет
            </p>
          </CardContent>
        </Card>
      )}

      <ExpenseChart summary={data} />
    </div>
  )
}
