import type { Metadata } from "next"
import { expireFromAction } from "./actions"
import { readSpike } from "./data"

// TEMPORAL (Fase 0). Estática a propósito: prueba la caché de página y la de datos.
export const dynamic = "force-static"
export const metadata: Metadata = { title: "Prueba de caché", robots: { index: false, follow: false } }

export default async function CacheSpikePage() {
  return (
    <main className="p-6">
      <h1>Prueba de caché</h1>
      <p>
        Valor: <output data-spike>{await readSpike()}</output>
      </p>
      <form action={expireFromAction} className="mt-4 flex gap-2">
        <input name="key" type="password" aria-label="Clave" autoComplete="off" className="border px-2" />
        <button type="submit" className="border px-3">
          updateTag
        </button>
      </form>
    </main>
  )
}
