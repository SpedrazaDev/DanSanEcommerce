"use server"

import { updateTag } from "next/cache"
import { tags } from "@/lib/cache/tags"
import { secretMatches } from "@/lib/security/secret"

// TEMPORAL (Fase 0).
export async function expireFromAction(form: FormData) {
  const key = form.get("key")
  if (typeof key !== "string" || !secretMatches(key, process.env.CACHE_SPIKE_KEY)) throw new Error("No autorizado")
  updateTag(tags.cacheSpike)
}
