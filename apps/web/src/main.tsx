import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button } from '@/components/ui/button'
import './style.css'

function App() {
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'pending' | 'ok' | 'error'>('pending')

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])
    setStatus('pending')
    fetch('/api/health', { signal })
      .then(async response => {
        if (!response.ok || (await response.json()).status !== 'ok') throw Error()
        setStatus('ok')
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [attempt])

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
      <Button size="lg" disabled={status === 'pending'} onClick={() => setAttempt(n => n + 1)}>
        Проверить снова
      </Button>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
