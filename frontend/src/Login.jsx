import { useState } from 'react'

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('')
  const [parola, setParola] = useState('')
  const [arataParola, setArataParola] = useState(false)
  const [eroare, setEroare] = useState(null)
  const [seTrimite, setSeTrimite] = useState(false)

  async function trimite(e) {
    e.preventDefault()
    setEroare(null)
    setSeTrimite(true)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, parola }),
      })
      if (!res.ok) {
        setEroare(res.status === 401 ? 'Email sau parolă greșită.' : 'Eroare de server. Încearcă din nou.')
        return
      }
      const { accessToken } = await res.json()
      onLogin(accessToken)
    } catch {
      setEroare('Serverul nu răspunde. Backend-ul este pornit?')
    } finally {
      setSeTrimite(false)
    }
  }

  return (
    <main className="login">
      <div className="login-antet">
        <span className="login-logo" aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
               strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </span>
        <h1>ChatApp</h1>
        <p>Intră în cont ca să începi o conversație.</p>
      </div>

      <form className="card" onSubmit={trimite}>
        <label htmlFor="email">Email</label>
        <input id="email" type="email" autoComplete="username" required placeholder="nume@chatapp.ro"
               value={email} onChange={(e) => setEmail(e.target.value)} />

        <label htmlFor="parola">Parolă</label>
        <div className="parola">
          <input id="parola" type={arataParola ? 'text' : 'password'} autoComplete="current-password" required
                 value={parola} onChange={(e) => setParola(e.target.value)} />
          <button type="button" className="parola-ochi" aria-label="Arată parola" aria-pressed={arataParola}
                  onClick={() => setArataParola((a) => !a)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                 strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {arataParola ? (
                <>
                  <path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.9 3.9" />
                  <path d="M6.6 6.6C3.7 8.5 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
                  <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
                  <path d="M2 2l20 20" />
                </>
              ) : (
                <>
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                  <circle cx="12" cy="12" r="3" />
                </>
              )}
            </svg>
          </button>
        </div>

        {eroare && <p className="eroare" role="alert">{eroare}</p>}

        <button type="submit" className="login-trimite" disabled={seTrimite}>
          {seTrimite ? 'Se verifică…' : 'Intră în cont'}
        </button>
      </form>
    </main>
  )
}
