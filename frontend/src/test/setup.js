import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { EventSourceFals, reseteazaSse } from './eventSourceFals'
import { reseteazaStomp } from './stompFals'

// In teste nu exista server: STOMP si EventSource sunt inlocuite cu dubluri controlate din test
vi.mock('@stomp/stompjs', async () => ({ Client: (await import('./stompFals')).ClientFals }))
globalThis.EventSource = EventSourceFals

afterEach(() => {
  cleanup()
  reseteazaStomp()
  reseteazaSse()
  vi.unstubAllGlobals() // fetch-ul fals din fiecare test
})
