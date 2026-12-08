// Date si fetch fals comune testelor; backend-ul nu ruleaza in teste.
import { render, screen, waitFor } from '@testing-library/react'
import { expect, vi } from 'vitest'
import Chat from '../Chat'
import { clientActiv } from './stompFals'

export const ADMIN = { id: 1, nume: 'Admin ChatApp', email: 'admin@chatapp.ro' }
export const ANA = { id: 2, nume: 'Ana Popescu', email: 'ana@chatapp.ro' }
export const MIHAI = { id: 3, nume: 'Mihai Ionescu', email: 'mihai@chatapp.ro' }
export const PRIVATA = { id: 1, nume: null, membri: [ANA, MIHAI], creatLa: '2026-12-08T10:00:00' }
export const GRUP = { id: 2, nume: 'Proiect', membri: [ADMIN, ANA, MIHAI], creatLa: '2026-12-08T09:00:00' }

export const mesaj = (id, conversatieId, autor, continut) =>
  ({ id, conversatieId, autor, continut, trimisLa: '2026-12-08T10:05:00' })

export const RUTE = {
  '/api/conversatii': [PRIVATA, GRUP],
  '/api/conversatii/1/mesaje': [mesaj(10, 1, MIHAI, 'Salut, Ana!')],
}

/**
 * fetch fals: raspunde din tabela de rute. Cheia e URL-ul pentru GET si "POST <url>" pentru POST;
 * valoarea e corpul raspunsului (200/201) sau o functie (corpCerere) => { status, date }.
 */
export function mockFetch(rute = RUTE) {
  const fetch = vi.fn(async (url, optiuni = {}) => {
    const post = optiuni.method === 'POST'
    const ruta = rute[post ? `POST ${url}` : url]
    const r = typeof ruta === 'function' ? ruta(JSON.parse(optiuni.body))
      : ruta !== undefined ? { status: post ? 201 : 200, date: ruta }
        : { status: 404, date: { detail: 'Conversatia nu exista' } }
    return { ok: r.status < 400, status: r.status, json: async () => r.date }
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** Ana logata, conversatia privata deschisa, STOMP conectat si abonat. */
export async function deschideChat(ruteInPlus = {}) {
  const fetch = mockFetch({ ...RUTE, ...ruteInPlus })
  const onIesire = vi.fn()
  const pagina = render(<Chat token="tok" eu={ANA} onIesire={onIesire} />)
  await screen.findByText('Salut, Ana!')
  await waitFor(() => expect(clientActiv().abonari.has('/user/queue/erori')).toBe(true))
  return { ...pagina, fetch, onIesire, client: clientActiv() }
}
