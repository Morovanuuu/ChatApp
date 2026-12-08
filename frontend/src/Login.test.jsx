import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Login from './Login'

function completeaza(email, parola) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Parolă'), { target: { value: parola } })
  fireEvent.click(screen.getByRole('button', { name: 'Intră în cont' }))
}

/** fetch fals pentru /api/auth/login; raspuns = { status, date } sau o eroare de retea. */
function mockLogin(raspuns) {
  const fetch = vi.fn(async () => {
    if (raspuns instanceof Error) throw raspuns
    return { ok: raspuns.status < 400, status: raspuns.status, json: async () => raspuns.date }
  })
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('Login', () => {
  it('trimite emailul si parola si da tokenul mai departe', async () => {
    const fetch = mockLogin({ status: 200, date: { accessToken: 'tok', tokenType: 'Bearer' } })
    const onLogin = vi.fn()
    render(<Login onLogin={onLogin} />)

    completeaza('ana@chatapp.ro', 'ana12345')

    await vi.waitFor(() => expect(onLogin).toHaveBeenCalledWith('tok'))
    expect(fetch).toHaveBeenCalledWith('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'ana@chatapp.ro', parola: 'ana12345' }),
    })
  })

  it('cat se verifica, butonul e dezactivat', async () => {
    let raspunde
    vi.stubGlobal('fetch', vi.fn(() => new Promise((r) => { raspunde = r })))
    render(<Login onLogin={vi.fn()} />)

    completeaza('ana@chatapp.ro', 'ana12345')

    const buton = await screen.findByRole('button', { name: 'Se verifică…' })
    expect(buton).toBeDisabled()
    raspunde({ ok: false, status: 401, json: async () => null })
    expect(await screen.findByRole('button', { name: 'Intră în cont' })).toBeEnabled()
  })

  it.each([
    ['parola gresita (401)', { status: 401 }, 'Email sau parolă greșită.'],
    ['eroare de server (500)', { status: 500 }, 'Eroare de server. Încearcă din nou.'],
    ['server oprit', new TypeError('Failed to fetch'), 'Serverul nu răspunde. Backend-ul este pornit?'],
  ])('%s: arata mesajul si nu intra in cont', async (_, raspuns, text) => {
    mockLogin(raspuns)
    const onLogin = vi.fn()
    render(<Login onLogin={onLogin} />)

    completeaza('ana@chatapp.ro', 'gresit')

    expect(await screen.findByRole('alert')).toHaveTextContent(text)
    expect(onLogin).not.toHaveBeenCalled()
  })

  it('butonul cu ochi arata si ascunde parola', () => {
    render(<Login onLogin={vi.fn()} />)
    const parola = screen.getByLabelText('Parolă')
    const ochi = screen.getByRole('button', { name: 'Arată parola' })

    expect(parola).toHaveAttribute('type', 'password')
    expect(ochi).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(ochi)
    expect(parola).toHaveAttribute('type', 'text')
    expect(ochi).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(ochi)
    expect(parola).toHaveAttribute('type', 'password')
  })
})
