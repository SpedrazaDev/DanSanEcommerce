import { defineCloudflareConfig } from "@opennextjs/cloudflare"
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache"
import { withRegionalCache } from "@opennextjs/cloudflare/overrides/incremental-cache/regional-cache"
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue"
import doShardedTagCache from "@opennextjs/cloudflare/overrides/tag-cache/do-sharded-tag-cache"

/**
 * Caché de producción (https://opennext.js.org/cloudflare/caching):
 * - incrementalCache: páginas y `fetch` cacheados en R2, con copia por data center.
 * - tagCache: registro de tags en Durable Objects; lo usan updateTag y revalidateTag.
 * - queue: revalidación en segundo plano (ISR).
 */
export default defineCloudflareConfig({
  incrementalCache: withRegionalCache(r2IncrementalCache, { mode: "long-lived" }),
  tagCache: doShardedTagCache({ baseShardSize: 4 }),
  queue: doQueue,
  enableCacheInterception: true,
})
