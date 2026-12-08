import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Chat from './Chat'
import { emiteSse, sursaActiva } from './test/eventSourceFals'
import { clientActiv, emite } from './test/stompFals'

const ADMIN = { id: 1, nume: 'Admin ChatApp', email: 'admin@chatapp.ro' }
const ANA = { id: 2, nume: 'Ana Popescu', email: 'ana@chatapp.ro' }
const MIHAI = { id: 3, nume: 'Mihai Ionescu', email: 'mihai@chatapp.ro' }
const PRIVATA = { id: 1, nume: null, membri: [ANA, MIHAI], creatLa: '2026-12-08T10:00:00' }
const GRUP = { id: 2, nume: 'Proiect', membri: [ADMIN, ANA, MIHAI], creatLa: '2026-12-08T09:00:00' }

const mesaj = (id, conversatieId, autor, continut) =>
  ({ id, conversatieId, autor, continut, trimisLa: '2026-12-08T10:05:00' })

/** fetch fals: raspunde din tabela de rute, ca backend-ul. */
function mockFetch(rute = {
  '/api/conversatii': [PRIVATA, GRUP],
  '/api/conversatii/1/mesaje': [mesaj(10, 1, MIHAI, 'Salut, Ana!')],
}) {
  const fetch = vi.fn(async (url) => rute[url] === undefined
    ? { ok: false, status: 404, json: async () => ({ detail: 'Conversatia nu exista' }) }
    : { ok: true, status: 200, json: async () => rute[url] })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** Ana logata, conversatia privata deschisa, STOMP conectat si abonat. */
async function deschideChat() {
  const fetch = mockFetch()
  const onIesire = vi.fn()
  const pagina = render(<Chat token="tok" eu={ANA} onIesire={onIesire} />)
  await screen.findByText('Salut, Ana!')
  await waitFor(() => expect(clientActiv().abonari.has('/user/queue/erori')).toBe(true))
  return { ...pagina, fetch, onIesire, client: clientActiv() }
}

describe('Chat in timp real', () => {
  it('incarca datele prin REST si se conecteaza la STOMP cu tokenul', async () => {
    const { fetch, client } = await deschideChat()

    expect(fetch).toHaveBeenCalledWith('/api/conversatii', { headers: { Authorization: 'Bearer tok' } })
    expect(client.connectHeaders).toEqual({ Authorization: 'Bearer tok' })
    expect([...client.abonari.keys()]).toEqual(['/user/queue/mesaje', '/user/queue/conversatii', '/user/queue/erori'])
  })

  it('arata mesajul primit doar in conversatia deschisa, fara dubluri', async () => {
    await deschideChat()

    act(() => emite('/user/queue/mesaje', mesaj(11, 1, MIHAI, 'Live!')))
    expect(await screen.findByText('Live!')).toBeInTheDocument()

    act(() => emite('/user/queue/mesaje', mesaj(11, 1, MIHAI, 'Live!'))) // acelasi id, de ex. din alt tab
    act(() => emite('/user/queue/mesaje', mesaj(12, 2, ADMIN, 'In grup')))
    expect(screen.getAllByText('Live!')).toHaveLength(1)
    expect(screen.queryByText('In grup')).not.toBeInTheDocument()
  })

  it('trimite mesajul prin STOMP si goleste campul', async () => {
    const { client } = await deschideChat()

    fireEvent.change(screen.getByLabelText('Mesaj'), { target: { value: '  Bună, Mihai!  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Trimite' }))

    expect(client.publicate).toHaveLength(1)
    expect(client.publicate[0].destination).toBe('/app/conversatii/1/mesaje')
    expect(client.publicate[0].headers).toEqual({ 'content-type': 'application/json' })
    expect(JSON.parse(client.publicate[0].body)).toEqual({ continut: 'Bună, Mihai!' })
    expect(screen.getByLabelText('Mesaj')).toHaveValue('')
  })

  it('fara conexiune anunta reconectarea si pastreaza textul nescris', async () => {
    const { client } = await deschideChat()

    act(() => client.pierdeConexiunea())
    expect(screen.getByRole('status')).toHaveTextContent('Conexiunea s-a întrerupt')
    expect(screen.getByRole('button', { name: 'Trimite' })).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Mesaj'), { target: { value: 'Ciornă' } })
    fireEvent.submit(screen.getByLabelText('Mesaj').closest('form')) // de ex. Enter in camp
    expect(screen.getByRole('alert')).toHaveTextContent('Nu există conexiune cu serverul')
    expect(screen.getByLabelText('Mesaj')).toHaveValue('Ciornă')
    expect(client.publicate).toHaveLength(0)
  })

  it('arata eroarea trimisa de server doar acestui utilizator', async () => {
    await deschideChat()

    act(() => emite('/user/queue/erori', { mesaj: 'Conversatia nu exista' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Conversatia nu exista')
  })

  it('adauga in lista conversatia noua in care am fost inclusi', async () => {
    await deschideChat()

    act(() => emite('/user/queue/conversatii', { id: 3, nume: 'Examen', membri: [ADMIN, ANA], creatLa: '2026-12-08T11:00:00' }))
    expect(await screen.findByText('Examen')).toBeInTheDocument()
  })

  it('cand serverul refuza tokenul, revine la login', async () => {
    const { client, onIesire } = await deschideChat()

    act(() => client.onStompError({ headers: { message: 'Token invalid sau expirat' } }))
    expect(onIesire).toHaveBeenCalled()
  })
})

describe('Prezenta prin SSE', () => {
  it('deschide fluxul cu tokenul in URL si il inchide la iesire', async () => {
    const { unmount } = await deschideChat()

    expect(sursaActiva().url).toBe('/api/prezenta?access_token=tok')
    unmount()
    expect(sursaActiva().inchis).toBe(true)
  })

  it('marcheaza cine e online si actualizeaza la CONECTAT / DECONECTAT', async () => {
    const { container } = await deschideChat()
    expect(screen.getByText('Conversație privată')).toBeInTheDocument()

    act(() => emiteSse('LISTA', ['ana@chatapp.ro', 'mihai@chatapp.ro']))
    expect(screen.getByText('Conversație privată · online')).toBeInTheDocument()
    expect(screen.getByText('mihai@chatapp.ro · online')).toBeInTheDocument() // antetul conversatiei
    expect(container.querySelectorAll('.avatar.online')).toHaveLength(3) // privata, grupul, antetul

    act(() => emiteSse('DECONECTAT', { email: 'mihai@chatapp.ro' }, '2'))
    expect(screen.getByText('Conversație privată')).toBeInTheDocument()
    expect(container.querySelector('.avatar.online')).toBeNull() // eu nu ma numar

    act(() => emiteSse('CONECTAT', { email: 'admin@chatapp.ro' }, '3'))
    expect(screen.getByText('3 membri · online')).toBeInTheDocument()
    expect(screen.getByText('Conversație privată')).toBeInTheDocument()
  })
})
