import { createHash, timingSafeEqual } from "node:crypto"

const digest = (v: string) => createHash("sha256").update(v).digest()

/** Compara en tiempo constante. Un secreto sin configurar nunca coincide. */
export function secretMatches(given: string | null | undefined, expected: string | undefined) {
  if (!given || !expected) return false
  return timingSafeEqual(digest(given), digest(expected))
}

export const bearer = (request: Request) => request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1]
