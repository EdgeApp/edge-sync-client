import crossFetch from 'cross-fetch'
import { FetchFunction } from 'serverlet'

import { asEdgeServers, EdgeServers } from '../types/base-types'
import { NetworkError } from '../types/error'
import { withTimeout } from '../util/timeout'
import { makeTtlCache } from '../util/ttl-cache'

const defaultEdgeServers: Required<EdgeServers> = {
  infoServers: ['https://info-eu1.edge.app', 'https://info-us1.edge.app'],
  syncServers: [
    'https://sync-us1.edge.app',
    'https://sync-us2.edge.app',
    'https://sync-us3.edge.app',
    'https://sync-us4.edge.app',
    'https://sync-us5.edge.app',
    'https://sync-us6.edge.app',
    'https://sync-eu.edge.app'
  ]
}

export interface InfoClient {
  getEdgeServers: () => Promise<Required<EdgeServers>>
}

interface InfoClientOptions {
  fetch?: FetchFunction
  log?: (message: string) => void
  edgeServers?: EdgeServers
  edgeServersCacheTTL?: number
  edgeServersTimeout?: number
}

export function makeInfoClient(opts: InfoClientOptions = {}): InfoClient {
  const { log = () => {} } = opts
  const edgeServers: Required<EdgeServers> = {
    ...defaultEdgeServers,
    ...opts.edgeServers
  }

  // 10 min TTL by default
  const { edgeServersCacheTTL = 10 * 60 * 1000 } = opts

  const edgeServerInfoCache = makeTtlCache(
    (cache: { current: Required<EdgeServers> } = { current: edgeServers }) => {
      // Only update edge servers if there exist infoServers to query
      if (cache.current.infoServers.length > 0) {
        // Update cache value in the background
        fetchEdgeServers(cache.current.infoServers, opts)
          .then(
            value =>
              (cache.current = {
                ...cache.current,
                ...value,
                // Treat infoServers specially in order to avoid disconnection.
                // An empty list would turn off every later lookup:
                infoServers:
                  value.infoServers?.length === 0
                    ? cache.current.infoServers
                    : value.infoServers ?? defaultEdgeServers.infoServers
              })
          )
          .catch(async err => {
            // Log the fetch error
            log(String(err))
          })
      }
      return cache
    },
    edgeServersCacheTTL
  )

  return {
    /**
     * Returns the cached edgeServerInfo
     */
    async getEdgeServers() {
      const { current } = await edgeServerInfoCache.get()

      return current
    }
  }
}

/**
 * Fetches list of servers from the info server(s)
 */
async function fetchEdgeServers(
  infoServers: string[],
  opts: InfoClientOptions = {}
): Promise<EdgeServers> {
  const {
    log = () => {},
    fetch = crossFetch,
    // 10 seconds by default, so a silent server can't stop the lookup
    edgeServersTimeout = 10 * 1000
  } = opts
  let error: unknown = new Error('No info servers')

  // Retrieve the server lists from one of the info servers
  for (const infoServer of infoServers) {
    const [method, endpoint] = ['GET', '/v1/edgeServers']
    const start = Date.now()
    const uri = `${infoServer}${endpoint}`

    try {
      const response = await withTimeout(
        fetch(uri, {
          method,
          headers: {
            'Content-Type': 'application/json'
          }
        }),
        edgeServersTimeout,
        `Timed out after ${edgeServersTimeout}ms`
      ).catch(error => {
        const time = Date.now() - start
        const message = `${method} ${uri} failed in ${time}ms, ${String(error)}`
        log(message)
        throw new NetworkError(message)
      })
      const { ok, status } = response
      const timeElapsed = Date.now() - start
      const message = `${method} ${uri} returned ${status} in ${timeElapsed}ms`

      // HTTP Error Response
      if (!ok) {
        log(message)
        throw new NetworkError(message)
      }

      // Successful response
      log(message)
      const responseBody = await withTimeout(
        response.text(),
        edgeServersTimeout,
        `${method} ${uri} timed out sending its answer`
      ).catch(error => {
        log(String(error))
        throw error
      })
      const out = JSON.parse(responseBody)
      return asEdgeServers(out)
    } catch (e) {
      error = e
      continue
    }
  }

  // If no successful response from the info servers, then throw the last error
  throw error
}
