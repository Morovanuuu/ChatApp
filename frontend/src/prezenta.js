import { useEffect, useState } from 'react'

/**
 * Emailurile utilizatorilor online, din fluxul SSE /api/prezenta.
 * EventSource e inclus in browser: se reconecteaza singur si trimite Last-Event-ID,
 * deci serverul retrimite doar ce s-a pierdut.
 */
export function usePrezenta(token) {
  const [online, setOnline] = useState(() => new Set())

  useEffect(() => {
    // EventSource nu poate trimite header-e: tokenul merge in URL (serverul il accepta doar pe aceasta cale)
    const sursa = new EventSource(`/api/prezenta?access_token=${encodeURIComponent(token)}`)
    // serverul trimite "event: LISTA" etc., deci ascultam fiecare nume (onmessage le primeste doar pe cele fara nume)
    sursa.addEventListener('LISTA', (e) => setOnline(new Set(JSON.parse(e.data))))
    sursa.addEventListener('CONECTAT', (e) => {
      const { email } = JSON.parse(e.data)
      setOnline((s) => new Set(s).add(email))
    })
    sursa.addEventListener('DECONECTAT', (e) => {
      const { email } = JSON.parse(e.data)
      setOnline((s) => {
        const n = new Set(s)
        n.delete(email)
        return n
      })
    })
    return () => sursa.close() // la iesire inchidem conexiunea
  }, [token])

  return online
}
