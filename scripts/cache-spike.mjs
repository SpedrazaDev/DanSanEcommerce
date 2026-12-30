// TEMPORAL (Fase 0): prueba updateTag y revalidateTag contra /dev/cache-spike.
// PowerShell: $env:CACHE_SPIKE_KEY = "..."; npm run spike:cache -- https://<worker>.workers.dev
const base = process.argv[2] && new URL(process.argv[2]).origin
const key = process.env.CACHE_SPIKE_KEY
if (!base || !key) {
  console.error("Uso: CACHE_SPIKE_KEY definida y npm run spike:cache -- <url>")
  process.exit(2)
}
const page = `${base}/dev/cache-spike`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const html = async () => {
  const response = await fetch(page, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`${page} respondió ${response.status}`)
  return response.text()
}
const valueOf = (body) => body.match(/data-spike="[^"]*">([^<]+)</)?.[1]

let failed = false
const report = (ok, message) => {
  console.log(`${ok ? "OK   " : "FALLA"} ${message}`)
  failed ||= !ok
}

/** El dato queda cacheado, se invalida y la primera visita siguiente ya trae el nuevo. */
async function trial(name, invalidate) {
  const before = valueOf(await html())
  await sleep(1500)
  const cached = valueOf(await html())
  report(before && before === cached, `${name}: antes de invalidar se sirve de la caché (${before} / ${cached})`)
  const status = await invalidate()
  const first = valueOf(await html())
  report(status < 400 && first && first !== cached, `${name}: respondió ${status}; la primera visita trae el dato nuevo (${first})`)
  await sleep(1500)
  const second = valueOf(await html())
  report(second === first, `${name}: el dato nuevo queda cacheado (${second})`)
}

const action = (secret) => async () => {
  const id = (await html()).match(/name="(\$ACTION_ID_[^"]+)"/)?.[1]
  if (!id) throw new Error("No se encontró la Server Action en la página")
  const form = new FormData()
  form.set(id, "")
  form.set("key", secret)
  return (await fetch(page, { method: "POST", body: form, headers: { origin: base }, redirect: "manual" })).status
}
const handler = async () =>
  (await fetch(`${page}/revalidate`, { method: "POST", headers: { authorization: `Bearer ${key}` } })).status

for (let round = 1; round <= 2; round++) {
  await trial(`updateTag #${round}`, action(key))
  await trial(`revalidateTag #${round}`, handler)
}
report((await action("clave-incorrecta")()) >= 400, "Server Action con clave incorrecta: rechazada")
process.exitCode = failed ? 1 : 0
