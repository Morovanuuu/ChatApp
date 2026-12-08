import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ADMIN, ANA, GRUP, MIHAI, PRIVATA, deschideChat } from './test/chatFals'

const NOUA = { id: 3, nume: null, membri: [ANA, ADMIN], creatLa: '2026-12-08T11:00:00' }

/**
 * Deschide formularul. raspunsPost(corp) => { status, date } joaca backend-ul la POST /api/conversatii;
 * conversatia creata intra in lista, ca sa o gaseasca si reincarcarea care urmeaza.
 */
async function deschideFormular(raspunsPost = () => ({ status: 500, date: null })) {
  const lista = [PRIVATA, GRUP]
  const chat = await deschideChat({
    '/api/conversatii': lista,
    '/api/conversatii/3/mesaje': [],
    'POST /api/conversatii': (corp) => {
      const r = raspunsPost(corp)
      if (r.status === 201) lista.unshift(r.date)
      return r
    },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Conversație nouă' }))
  return chat
}

const scrie = (eticheta, valoare) =>
  fireEvent.change(screen.getByLabelText(eticheta), { target: { value: valoare } })

const tasta = (key) => fireEvent.keyDown(screen.getByLabelText('Membri'), { key })

const creeaza = () => fireEvent.click(screen.getByRole('button', { name: 'Creează' }))

/** Corpurile cererilor POST /api/conversatii trimise pana acum. */
const cereri = (fetch) => fetch.mock.calls
  .filter(([url, o]) => url === '/api/conversatii' && o?.method === 'POST')
  .map(([, o]) => JSON.parse(o.body))

const etichete = () => [...document.querySelectorAll('.eticheta-membru')].map((e) => e.textContent)

describe('Conversatie noua', () => {
  it('privata: trimite un singur email si deschide conversatia creata', async () => {
    let cerere
    const { fetch } = await deschideFormular((corp) => {
      cerere = corp
      return { status: 201, date: NOUA }
    })

    expect(screen.getByRole('button', { name: 'Privată' })).toHaveAttribute('aria-pressed', 'true')
    scrie('Cu cine vorbești?', ' admin@chatapp.ro ')
    creeaza()

    expect(await screen.findByRole('heading', { level: 2, name: 'Admin ChatApp' })).toBeInTheDocument()
    expect(cerere).toEqual({ nume: null, membri: ['admin@chatapp.ro'] })
    expect(cereri(fetch)).toHaveLength(1)
    expect(screen.queryByRole('heading', { name: 'Conversație nouă' })).not.toBeInTheDocument()
  })

  it('grup: Enter, virgula si lipirea adauga etichete; x si Backspace le scot', async () => {
    let cerere
    await deschideFormular((corp) => {
      cerere = corp
      return { status: 201, date: { ...NOUA, nume: 'Examen', membri: [ANA, MIHAI, ADMIN] } }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Grup' }))
    expect(screen.getByRole('button', { name: 'Grup' })).toHaveAttribute('aria-pressed', 'true')
    scrie('Nume grup', ' Examen ')

    scrie('Membri', 'Mihai@ChatApp.ro')
    tasta('Enter')
    expect(etichete()).toEqual(['mihai@chatapp.ro'])
    expect(screen.getByLabelText('Membri')).toHaveValue('')

    scrie('Membri', 'admin@chatapp.ro, mihai@chatapp.ro; test@chatapp.ro') // lipite, cu un duplicat
    tasta(',')
    expect(etichete()).toEqual(['mihai@chatapp.ro', 'admin@chatapp.ro', 'test@chatapp.ro'])

    fireEvent.click(screen.getByRole('button', { name: 'Elimină admin@chatapp.ro' }))
    tasta('Backspace') // camp gol: scoate ultima eticheta
    expect(etichete()).toEqual(['mihai@chatapp.ro'])

    scrie('Membri', 'admin@chatapp.ro') // ramas scris, fara Enter
    creeaza()

    expect(await screen.findByRole('heading', { level: 2, name: 'Examen' })).toBeInTheDocument()
    expect(cerere).toEqual({ nume: 'Examen', membri: ['mihai@chatapp.ro', 'admin@chatapp.ro'] })
  })

  it.each([
    ['privata fara email', [], 'Scrie emailul persoanei.'],
    ['grup fara nume', [['grup'], ['Membri', 'mihai@chatapp.ro']], 'Dă un nume grupului.'],
    ['grup fara membri', [['grup'], ['Nume grup', 'Examen']], 'Adaugă cel puțin un membru.'],
    ['grup cu email invalid', [['grup'], ['Nume grup', 'Examen'], ['Membri', 'mihai']], 'Email invalid: mihai'],
  ])('%s: mesaj local, fara cerere la server', async (_, pasi, text) => {
    const { fetch } = await deschideFormular()
    for (const [camp, valoare] of pasi) {
      if (camp === 'grup') fireEvent.click(screen.getByRole('button', { name: 'Grup' }))
      else scrie(camp, valoare)
    }
    creeaza()

    expect(screen.getByRole('alert')).toHaveTextContent(text)
    expect(cereri(fetch)).toHaveLength(0)
  })

  it('arata eroarea de la server si lasa formularul deschis', async () => {
    await deschideFormular(() => ({ status: 400, date: { detail: 'Utilizator inexistent: nimeni@chatapp.ro' } }))
    scrie('Cu cine vorbești?', 'nimeni@chatapp.ro')
    creeaza()

    expect(await screen.findByRole('alert')).toHaveTextContent('Utilizator inexistent: nimeni@chatapp.ro')
    expect(screen.getByRole('button', { name: 'Creează' })).toBeEnabled()
    expect(screen.getByLabelText('Cu cine vorbești?')).toHaveValue('nimeni@chatapp.ro')
  })

  it('Anulează inchide formularul fara cerere', async () => {
    const { fetch } = await deschideFormular()
    const formular = screen.getByRole('heading', { name: 'Conversație nouă' }).closest('form')

    fireEvent.click(within(formular).getByRole('button', { name: 'Anulează' }))

    expect(screen.queryByRole('heading', { name: 'Conversație nouă' })).not.toBeInTheDocument()
    expect(cereri(fetch)).toHaveLength(0)
  })
})
