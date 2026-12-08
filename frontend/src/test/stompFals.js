// Inlocuieste @stomp/stompjs in teste (vi.mock in setup.js): retine abonarile si ce se publica,
// iar emite(...) simuleaza un mesaj venit de la server.
const clienti = []

export class ClientFals {
  constructor(config) {
    Object.assign(this, config) // brokerURL, connectHeaders, onConnect, onStompError, ...
    this.connected = false
    this.abonari = new Map() // destinatie -> callback
    this.publicate = []
    clienti.push(this)
  }

  activate() {
    // ca in realitate, conectarea vine asincron
    queueMicrotask(() => this.conecteaza())
  }

  conecteaza() {
    this.connected = true
    this.onConnect?.()
  }

  subscribe(destinatie, callback) {
    this.abonari.set(destinatie, callback)
    return { unsubscribe: () => this.abonari.delete(destinatie) }
  }

  publish(mesaj) {
    if (!this.connected) throw new Error('There is no underlying STOMP connection')
    this.publicate.push(mesaj)
  }

  deactivate() {
    this.connected = false
    return Promise.resolve()
  }

  /** Serverul inchide conexiunea (de ex. backend oprit). */
  pierdeConexiunea() {
    this.connected = false
    this.onWebSocketClose?.()
  }
}

/** Clientul folosit acum de pagina (ultimul creat). */
export const clientActiv = () => clienti.at(-1)

/** Mesaj de la server pe o destinatie la care pagina e abonata. */
export function emite(destinatie, corp) {
  const callback = clientActiv()?.abonari.get(destinatie)
  if (!callback) throw new Error(`Nicio abonare la ${destinatie}`)
  callback({ body: JSON.stringify(corp) })
}

export function reseteazaStomp() {
  clienti.length = 0
}
