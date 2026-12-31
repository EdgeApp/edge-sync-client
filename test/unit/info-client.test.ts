import { expect } from 'chai'
import { describe, it } from 'mocha'
import { FetchFunction, FetchResponse } from 'serverlet'

import { makeInfoClient } from '../../src/client/info-client'
import { delay } from '../../src/util/delay'

const infoA = 'https://info-a.example.com'
const infoB = 'https://info-b.example.com'
const sync1 = 'https://sync1.example.com'
const sync2 = 'https://sync2.example.com'

const makeResponse = (text: () => Promise<string>): FetchResponse => {
  const response: Partial<FetchResponse> = { ok: true, status: 200, text }
  return response as FetchResponse
}

const neverAnswers = async (): Promise<never> =>
  await new Promise(() => undefined)

describe('InfoClient lookups', function () {
  // The first server hangs before its headers, or before its body:
  const hangs: { [name: string]: () => Promise<FetchResponse> } = {
    'never answers': neverAnswers,
    'never finishes its answer': async () => makeResponse(neverAnswers)
  }
  for (const name of Object.keys(hangs)) {
    it(`asks the next server when one ${name}`, async function () {
      const asked: string[] = []
      const logs: string[] = []
      const fetch: FetchFunction = async uri => {
        const { origin } = new URL(uri)
        asked.push(origin)
        if (origin === infoA) return await hangs[name]()
        return makeResponse(async () =>
          JSON.stringify({ infoServers: [infoB], syncServers: [sync2] })
        )
      }
      const client = makeInfoClient({
        edgeServers: { infoServers: [infoA, infoB], syncServers: [sync1] },
        edgeServersTimeout: 20,
        fetch,
        log: message => logs.push(message)
      })

      // The lookup does not block, so the starting list is ready at once:
      expect((await client.getEdgeServers()).syncServers).deep.equals([sync1])

      await delay(60)
      expect(asked).deep.equals([infoA, infoB])
      expect((await client.getEdgeServers()).syncServers).deep.equals([sync2])
      expect(logs.filter(line => /timed out/i.test(line))).has.lengthOf(1)
    })
  }

  it('keeps looking after an answer with no info servers', async function () {
    const asked: string[] = []
    let syncServers = [sync1]
    const fetch: FetchFunction = async uri => {
      asked.push(new URL(uri).origin)
      return makeResponse(async () =>
        JSON.stringify({ infoServers: [], syncServers })
      )
    }
    const client = makeInfoClient({
      edgeServers: { infoServers: [infoA] },
      edgeServersCacheTTL: 10,
      fetch
    })
    await delay(20)
    expect((await client.getEdgeServers()).syncServers).deep.equals([sync1])

    syncServers = [sync2]
    await delay(20)
    await client.getEdgeServers()
    await delay(5)
    expect((await client.getEdgeServers()).syncServers).deep.equals([sync2])
    expect(new Set(asked)).deep.equals(new Set([infoA]))
  })

  it('looks nothing up when the caller lists no info servers', async function () {
    let lookups = 0
    const client = makeInfoClient({
      edgeServers: { infoServers: [], syncServers: [sync1] },
      edgeServersCacheTTL: 5,
      fetch: async () => {
        ++lookups
        throw new Error('Unexpected lookup')
      }
    })
    await delay(10)
    expect((await client.getEdgeServers()).syncServers).deep.equals([sync1])
    expect(lookups).equals(0)
  })
})
