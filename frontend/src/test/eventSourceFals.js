// jsdom nu are EventSource; il inlocuim (vi.stubGlobal in setup.js) cu unul controlat din test.
const surse = []

export class EventSourceFals {
  constructor(url) {
    this.url = url
    this.inchis = false
    this.ascultatori = new Map() // nume eveniment -> [callback]
    surse.push(this)
  }

  addEventListener(nume, callback) {
    this.ascultatori.set(nume, [...(this.ascultatori.get(nume) ?? []), callback])
  }

  close() {
    this.inchis = true
  }
}

export const sursaActiva = () => surse.at(-1)

/** Un eveniment SSE cu nume ("event: CONECTAT"), ca de la server. */
export function emiteSse(nume, corp, id = '1') {
  const sursa = sursaActiva()
  if (!sursa || sursa.inchis) throw new Error('Niciun flux SSE deschis')
  const ev = { data: JSON.stringify(corp), lastEventId: id }
  ;(sursa.ascultatori.get(nume) ?? []).forEach((cb) => cb(ev))
}

export function reseteazaSse() {
  surse.length = 0
}
