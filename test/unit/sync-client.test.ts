import { expect } from 'chai'
import { describe, it } from 'mocha'
import { FetchFunction, FetchResponse } from 'serverlet'

import { makeSyncClient } from '../../src/client/sync-client'
import { delay } from '../../src/util/delay'

const goodServer = 'https://good.example.com'
const servers = [
  'https://bad1.example.com',
  'https://bad2.example.com',
  goodServer,
  'https://bad3.example.com',
  'https://bad4.example.com'
]

const makeSyncKey = (index: number): string =>
  index.toString(16).padStart(40, '0')

/**
 * Answers after 0 to 5ms, with success from `goodServer` only.
 * Records the servers each sync key was sent to.
 */
function makeFakeFetch(): {
  fetch: FetchFunction
  attempts: Map<string, string[]>
} {
  const attempts = new Map<string, string[]>()

  const fetch: FetchFunction = async uri => {
    const { origin, pathname } = new URL(uri)
    const syncKey = pathname.replace('/api/v2/store/', '')
    const tried = attempts.get(syncKey) ?? []
    tried.push(origin)
    attempts.set(syncKey, tried)

    await delay(Math.random() * 5)
    const ok = origin === goodServer
    const response: Partial<FetchResponse> = {
      ok,
      status: ok ? 200 : 503,
      text: async () => ''
    }
    return response as FetchResponse
  }

  return { fetch, attempts }
}

describe('SyncClient', function () {
  it('tries each server at most once in overlapping requests', async function () {
    const { fetch, attempts } = makeFakeFetch()
    const client = makeSyncClient({
      edgeServers: { infoServers: [], syncServers: [...servers] },
      fetch
    })

    // Start at random times, so some requests pick their server order
    // while others are between servers:
    const syncKeys = Array.from({ length: 200 }, (_, i) => makeSyncKey(i))
    const results = await Promise.all(
      syncKeys.map(async syncKey => {
        await delay(Math.random() * 20)
        return await client.createRepo(syncKey).then(
          () => true,
          () => false
        )
      })
    )

    const repeats = syncKeys.filter(syncKey => {
      const tried = attempts.get(syncKey) ?? []
      return new Set(tried).size !== tried.length
    })
    expect(repeats.length).equals(0, 'requests that tried a server twice')
    expect(results.filter(ok => !ok).length).equals(0, 'failed requests')
  })

  it("keeps the order of the caller's server list", async function () {
    const { fetch } = makeFakeFetch()
    const syncServers = [...servers]
    const client = makeSyncClient({
      edgeServers: { infoServers: [], syncServers },
      fetch
    })

    for (let i = 0; i < 20; ++i) await client.createRepo(makeSyncKey(i))

    expect(syncServers).deep.equals(servers)
  })
})
