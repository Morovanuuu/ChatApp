import { Client } from '@stomp/stompjs'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import './Chat.css'
import { usePrezenta } from './prezenta'

// Prin proxy-ul Vite: acelasi host ca pagina
const WS_URL = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`

function initiale(nume) {
  const p = nume.trim().split(/\s+/)
  return (p.length > 1 ? p[0][0] + p[1][0] : nume.slice(0, 2)).toUpperCase()
}

// trimisLa vine fara fus orar (LocalDateTime), deci e citit ca ora locala
const ora = (iso) => new Date(iso).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })

function ziua(iso) {
  const d = new Date(iso).toDateString()
  const ieri = new Date()
  ieri.setDate(ieri.getDate() - 1)
  if (d === new Date().toDateString()) return 'Azi'
  if (d === ieri.toDateString()) return 'Ieri'
  return new Date(iso).toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' })
}

const celalalt = (c, eu) => c.membri.find((m) => m.email !== eu.email)

// privata: celalalt e online; grup: macar un alt membru
const eOnline = (c, eu, online) => c.membri.some((m) => m.email !== eu.email && online.has(m.email))

const titlu = (c, eu) => c.nume || celalalt(c, eu)?.nume || 'Conversație'

function mesajEroare(err) {
  return err instanceof TypeError ? 'Serverul nu răspunde. Backend-ul este pornit?' : err.message
}

export default function Chat({ token, eu, onIesire }) {
  const [conversatii, setConversatii] = useState(null)
  const [selId, setSelId] = useState(null)
  const [mesaje, setMesaje] = useState(null)
  const [nou, setNou] = useState(false)
  const [text, setText] = useState('')
  const [eroare, setEroare] = useState(null)
  const [deconectat, setDeconectat] = useState(false)
  const [versiune, setVersiune] = useState(0) // creste la fiecare (re)conectare: reincarcam ce s-a pierdut
  const selRef = useRef(selId)
  const clientRef = useRef(null) // clientul STOMP, pentru trimitere
  const online = usePrezenta(token)
  useEffect(() => { selRef.current = selId }, [selId])

  // GET fara body, POST cu body JSON; erorile vin ca ProblemDetail
  const api = useCallback(async (cale, body) => {
    const headers = { Authorization: `Bearer ${token}` }
    const res = await fetch(cale, body === undefined ? { headers } : {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.status === 401) {
      onIesire() // token expirat: inapoi la login
      throw new Error('Sesiunea a expirat. Autentifică-te din nou.')
    }
    const date = await res.json().catch(() => null)
    if (!res.ok) {
      // validarea Spring (@Valid) intoarce un detail generic, in engleza
      throw new Error(date?.detail === 'Invalid request content.'
        ? 'Date invalide. Verifică ce ai completat.'
        : date?.detail ?? `Eroare ${res.status}`)
    }
    return date
  }, [token, onIesire])

  // Lista de conversatii si mesajele celei deschise; noutatile vin apoi pe WebSocket
  useEffect(() => {
    let anulat = false
    async function incarca() {
      try {
        const lista = await api('/api/conversatii')
        if (anulat) return
        setConversatii(lista)
        const id = selId ?? lista[0]?.id
        if (id == null) return
        if (selId == null) setSelId(id)
        const m = await api(`/api/conversatii/${id}/mesaje`)
        if (!anulat) {
          setMesaje(m)
          setEroare(null)
        }
      } catch (err) {
        if (!anulat) setEroare(mesajEroare(err))
      }
    }
    incarca()
    return () => { anulat = true }
  }, [api, selId, versiune])

  // Serverul impinge mesajele si conversatiile noi doar catre membrii lor; prin aceeasi conexiune trimitem mesaje
  useEffect(() => {
    const client = new Client({
      brokerURL: WS_URL,
      connectHeaders: { Authorization: `Bearer ${token}` },
      reconnectDelay: 3000,
      onConnect: () => {
        setDeconectat(false)
        setVersiune((v) => v + 1)
        client.subscribe('/user/queue/mesaje', (f) => {
          const m = JSON.parse(f.body)
          if (m.conversatieId !== selRef.current) return
          setMesaje((prev) => (prev ?? []).some((x) => x.id === m.id) ? prev : [...(prev ?? []), m])
        })
        client.subscribe('/user/queue/conversatii', (f) => {
          const c = JSON.parse(f.body)
          setConversatii((prev) => [c, ...(prev ?? []).filter((x) => x.id !== c.id)])
        })
        // erorile de la @MessageExceptionHandler vin doar acestui utilizator (@SendToUser)
        client.subscribe('/user/queue/erori', (f) => setEroare(JSON.parse(f.body).mesaj))
      },
      onWebSocketClose: () => setDeconectat(true),
      // serverul refuza doar tokenul (expirat sau invalid): inapoi la login, altfel s-ar reconecta la infinit
      onStompError: onIesire,
    })
    client.activate()
    clientRef.current = client
    return () => {
      clientRef.current = null
      client.deactivate()
    }
  }, [token, onIesire])

  function alege(id) {
    if (id !== selId) {
      setSelId(id)
      setMesaje(null)
    }
    setNou(false)
  }

  function laCreare(c) {
    setConversatii((prev) => [c, ...(prev ?? []).filter((x) => x.id !== c.id)])
    alege(c.id)
  }

  function trimite(e) {
    e.preventDefault()
    const continut = text.trim()
    if (!continut) return
    const client = clientRef.current
    if (!client?.connected) {
      setEroare('Nu există conexiune cu serverul. Încearcă din nou în câteva secunde.') // textul ramane in camp
      return
    }
    // Mesajul salvat vine inapoi pe /user/queue/mesaje, ca la ceilalti membri; o eroare, pe /user/queue/erori
    client.publish({
      destination: `/app/conversatii/${selId}/mesaje`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ continut }),
    })
    setText('')
    setEroare(null)
  }

  const activa = conversatii?.find((c) => c.id === selId)

  return (
    <div className="chat">
      <header className="chat-antet">
        <div className="chat-logo">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
               strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <h1>ChatApp</h1>
        </div>
        <div className="chat-eu">
          <span>{eu.email}</span>
          <button type="button" className="buton-secundar" onClick={onIesire}>Ieșire</button>
        </div>
      </header>

      {eroare && <p className="eroare chat-eroare" role="alert">{eroare}</p>}
      {deconectat && !eroare && (
        <p className="eroare chat-eroare" role="status">Conexiunea s-a întrerupt. Se reconectează…</p>
      )}

      <div className="chat-corp">
        <nav className="chat-lista" aria-label="Conversații">
          <button type="button" className="buton-principal" onClick={() => setNou(true)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
                 strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Conversație nouă
          </button>
          <h2 className="chat-lista-titlu">Conversațiile mele</h2>
          {conversatii === null && <p className="info">Se încarcă…</p>}
          {conversatii?.length === 0 && <p className="info">Nicio conversație încă.</p>}
          {conversatii?.map((c) => {
            const t = titlu(c, eu)
            return (
              <button key={c.id} type="button" className="conv" onClick={() => alege(c.id)}
                      aria-current={c.id === selId && !nou ? 'true' : undefined}>
                <span className={eOnline(c, eu, online) ? 'avatar online' : 'avatar'} aria-hidden="true">{initiale(t)}</span>
                <span className="conv-text">
                  <span className="conv-titlu">{t}</span>
                  <span className="conv-sub">
                    {c.nume ? `${c.membri.length} membri` : 'Conversație privată'}
                    {eOnline(c, eu, online) && ' · online'}
                  </span>
                </span>
              </button>
            )
          })}
        </nav>

        <main className="chat-panou">
          {nou && <ConversatieNoua api={api} onCreata={laCreare} onAnuleaza={() => setNou(false)} />}

          {!nou && !activa && conversatii?.length === 0 && (
            <p className="info gol">Creează o conversație ca să începi.</p>
          )}

          {!nou && activa && (
            <>
              <div className="panou-antet">
                <span className={eOnline(activa, eu, online) ? 'avatar online' : 'avatar'} aria-hidden="true">
                  {initiale(titlu(activa, eu))}
                </span>
                <div className="panou-titlu">
                  <h2>{titlu(activa, eu)}</h2>
                  <div className="panou-detalii">
                    {activa.nume
                      ? activa.membri.map((m) => m.nume + (m.email !== eu.email && online.has(m.email) ? ' (online)' : '')).join(', ')
                      : celalalt(activa, eu)?.email + (eOnline(activa, eu, online) ? ' · online' : '')}
                  </div>
                </div>
              </div>

              <div className="mesaje" role="log" aria-label="Mesaje">
                <ol>
                  {mesaje === null && <li className="info">Se încarcă…</li>}
                  {mesaje?.length === 0 && <li className="info">Niciun mesaj încă. Scrie primul mesaj mai jos.</li>}
                  {mesaje?.map((m, i) => {
                    const alMeu = m.autor.email === eu.email
                    const zi = ziua(m.trimisLa)
                    const ziNoua = i === 0 || ziua(mesaje[i - 1].trimisLa) !== zi
                    const arataNume = activa.nume && !alMeu && (ziNoua || mesaje[i - 1].autor.id !== m.autor.id)
                    return (
                      <Fragment key={m.id}>
                        {ziNoua && <li className="zi">{zi}</li>}
                        <li className={alMeu ? 'mesaj al-meu' : 'mesaj'}>
                          {arataNume && <span className="mesaj-autor">{m.autor.nume}</span>}
                          <div className="bula">{m.continut}</div>
                          <time className="mesaj-ora" dateTime={m.trimisLa}>{ora(m.trimisLa)}</time>
                        </li>
                      </Fragment>
                    )
                  })}
                </ol>
              </div>

              <form className="compune" onSubmit={trimite}>
                <label htmlFor="mesaj" className="sr-only">Mesaj</label>
                <input id="mesaj" type="text" autoComplete="off" maxLength={2000} placeholder="Scrie un mesaj…"
                       value={text} onChange={(e) => setText(e.target.value)} />
                <button type="submit" className="buton-principal" disabled={deconectat}>
                  Trimite
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                       strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M22 2 11 13" />
                    <path d="M22 2 15 22l-4-9-9-4 20-7z" />
                  </svg>
                </button>
              </form>
            </>
          )}
        </main>
      </div>
    </div>
  )
}

const EMAIL = /^[^\s@,;]+@[^\s@,;]+$/

const TIPURI = [
  {
    tip: 'privata',
    eticheta: 'Privată',
    icon: (
      <>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
      </>
    ),
  },
  {
    tip: 'grup',
    eticheta: 'Grup',
    icon: (
      <>
        <circle cx="9" cy="8" r="3.5" />
        <path d="M2.5 20v-.5A5.5 5.5 0 0 1 8 14h2a5.5 5.5 0 0 1 5.5 5.5v.5" />
        <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
        <path d="M18 14.2a5.5 5.5 0 0 1 3.5 5.3v.5" />
      </>
    ),
  },
]

// Designul ConversatieNoua.dc.html: privata = un email; grup = nume + membri ca etichete (Enter adauga, Backspace scoate)
function ConversatieNoua({ api, onCreata, onAnuleaza }) {
  const [tip, setTip] = useState('privata')
  const [email, setEmail] = useState('')
  const [nume, setNume] = useState('')
  const [membri, setMembri] = useState([])
  const [text, setText] = useState('')
  const [eroare, setEroare] = useState(null)
  const [seTrimite, setSeTrimite] = useState(false)

  // adauga emailurile scrise in camp (si cele lipite cu virgula); intoarce lista noua sau null daca unul e invalid
  function adauga() {
    const noi = text.split(/[\s,;]+/).map((x) => x.toLowerCase()).filter(Boolean)
    const gresit = noi.find((x) => !EMAIL.test(x))
    if (gresit) {
      setEroare(`Email invalid: ${gresit}`)
      return null
    }
    const lista = [...new Set([...membri, ...noi])]
    setMembri(lista)
    setText('')
    setEroare(null)
    return lista
  }

  function laTasta(e) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault() // Enter nu trimite formularul, doar adauga emailul
      adauga()
    } else if (e.key === 'Backspace' && !text && membri.length) {
      setMembri(membri.slice(0, -1))
    }
  }

  async function creeaza(e) {
    e.preventDefault()
    let cerere
    if (tip === 'privata') {
      if (!email.trim()) return setEroare('Scrie emailul persoanei.')
      cerere = { nume: null, membri: [email.trim()] }
    } else {
      if (!nume.trim()) return setEroare('Dă un nume grupului.')
      const lista = adauga() // si emailul ramas scris in camp
      if (!lista) return
      if (lista.length === 0) return setEroare('Adaugă cel puțin un membru.')
      cerere = { nume: nume.trim(), membri: lista }
    }
    setEroare(null)
    setSeTrimite(true)
    try {
      // regulile (emailuri existente, cel putin un alt membru) le verifica backend-ul
      onCreata(await api('/api/conversatii', cerere))
    } catch (err) {
      setEroare(mesajEroare(err))
      setSeTrimite(false)
    }
  }

  return (
    <div className="formular-nou-loc">
      <form className="formular-nou" onSubmit={creeaza} noValidate>
        <h2>Conversație nouă</h2>
        <p>Alege cu cine vorbești. Tu ești adăugat automat.</p>

        <div className="tip-conversatie" role="group" aria-label="Tip conversație">
          {TIPURI.map((t) => (
            <button key={t.tip} type="button" aria-pressed={tip === t.tip}
                    onClick={() => { setTip(t.tip); setEroare(null) }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                   strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{t.icon}</svg>
              {t.eticheta}
            </button>
          ))}
        </div>

        {tip === 'privata' ? (
          <>
            <label htmlFor="cu-cine">Cu cine vorbești?</label>
            <input id="cu-cine" type="email" autoComplete="off" placeholder="mihai@chatapp.ro"
                   aria-describedby="cu-cine-ajutor" value={email} onChange={(e) => setEmail(e.target.value)} />
            <span id="cu-cine-ajutor" className="ajutor">Emailul persoanei cu care începi conversația.</span>
          </>
        ) : (
          <>
            <label htmlFor="nume-grup">Nume grup</label>
            <input id="nume-grup" type="text" autoComplete="off" maxLength={100} placeholder="de exemplu Proiect Web"
                   value={nume} onChange={(e) => setNume(e.target.value)} />

            <label htmlFor="membri">Membri</label>
            <div className="membri-camp">
              {membri.map((m) => (
                <span key={m} className="eticheta-membru">
                  {m}
                  <button type="button" aria-label={`Elimină ${m}`}
                          onClick={() => setMembri(membri.filter((x) => x !== m))}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
                         strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </span>
              ))}
              <input id="membri" type="text" inputMode="email" autoComplete="off"
                     placeholder={membri.length ? 'Încă un email…' : 'mihai@chatapp.ro'} aria-describedby="membri-ajutor"
                     value={text} onChange={(e) => setText(e.target.value)} onKeyDown={laTasta} />
            </div>
            <span id="membri-ajutor" className="ajutor">Scrie un email și apasă Enter. Poți adăuga oricâți membri.</span>
          </>
        )}

        {eroare && <p className="eroare" role="alert">{eroare}</p>}
        <div className="formular-actiuni">
          <button type="button" className="buton-secundar" onClick={onAnuleaza}>Anulează</button>
          <button type="submit" className="buton-principal" disabled={seTrimite}>
            {seTrimite ? 'Se creează…' : 'Creează'}
          </button>
        </div>
      </form>
    </div>
  )
}
