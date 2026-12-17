import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'

async function checkApiHealth({ signal }: { signal: AbortSignal }) {
  const response = await fetch('/api/health', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)

  const data: unknown = await response.json()
  if (typeof data !== 'object' || data === null || !('status' in data) || data.status !== 'ok') {
    throw new Error('Некорректный ответ API')
  }

  return data
}

export function App() {
  const health = useQuery({
    queryKey: ['/api/health'],
    queryFn: checkApiHealth,
    networkMode: 'always',
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const status = health.isFetching || health.isPending ? 'pending' : health.isError ? 'error' : 'ok'

  return (
    <main className="mx-auto max-w-2xl px-6 pt-[20vh]">
      <strong className="tracking-[0.18em] text-primary">EXPIM</strong>
      <h1 className="my-6 text-4xl font-bold tracking-tight sm:text-6xl">Аналитика продаж</h1>
      <p
        role="status"
        data-status={status}
        className="mb-5 text-muted-foreground data-[status=ok]:text-success data-[status=error]:text-destructive"
      >
        {status === 'pending' && 'Проверяем подключение к API…'}
        {status === 'ok' && 'API подключён'}
        {status === 'error' && 'Не удалось подключиться к API'}
      </p>
      <Button size="lg" disabled={status === 'pending'} onClick={() => void health.refetch()}>
        Проверить снова
      </Button>
    </main>
  )
}
