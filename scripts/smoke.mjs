// Revisa un sitio ya publicado: npm run smoke -- https://dominio
// En localhost y workers.dev exige `noindex`; en cualquier otro dominio exige que se pueda indexar.
const arg = process.argv[2]
if (!arg) {
  console.error("Uso: npm run smoke -- <url>")
  process.exit(2)
}
const base = new URL(arg).origin
const { hostname } = new URL(base)
const provisional = hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".workers.dev")

const failures = []
let passed = 0
const check = (ok, message) => (ok ? passed++ : failures.push(message))
const get = async (path) => {
  const response = await fetch(new URL(path, base), { redirect: "manual", signal: AbortSignal.timeout(20_000) })
  return { path, status: response.status, headers: response.headers, body: await response.text() }
}
const count = (html, regex) => [...html.matchAll(regex)].length

function checkPage({ path, status, headers, body }, titles) {
  check(status === 200, `${path}: respondió ${status}, se esperaba 200`)
  const title = body.match(/<title>([^<]+)<\/title>/)?.[1]
  check(title, `${path}: sin <title>`)
  check(!titles.has(title), `${path}: título repetido "${title}"`)
  titles.add(title)
  check(/<meta name="description" content="[^"]{50,}"/.test(body), `${path}: descripción ausente o muy corta`)
  check(count(body, /<h1[\s>]/g) === 1, `${path}: debe tener un solo <h1>`)
  const canonical = body.match(/<link rel="canonical" href="([^"]+)"/)?.[1]
  check(canonical, `${path}: sin canonical`)
  if (canonical) {
    check(new URL(canonical).pathname === new URL(path, base).pathname, `${path}: canonical apunta a ${canonical}`)
    if (!provisional) check(new URL(canonical).origin === base, `${path}: canonical en otro dominio (${canonical})`)
  }
  for (const [, json] of body.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) {
    try {
      JSON.parse(json)
      passed++
    } catch {
      failures.push(`${path}: JSON-LD inválido`)
    }
  }
  const blocked = /noindex/.test(headers.get("x-robots-tag") ?? "") || /<meta name="robots" content="[^"]*noindex/.test(body)
  check(blocked === provisional, `${path}: ${provisional ? "debería llevar noindex" : "está en noindex"}`)
}

const [home, robots, sitemap, llms, missing, cron] = await Promise.all([
  get("/"),
  get("/robots.txt"),
  get("/sitemap.xml"),
  get("/llms.txt"),
  get(`/no-existe-${Date.now()}`),
  fetch(new URL("/api/cron/tick", base), { method: "POST", signal: AbortSignal.timeout(20_000) }),
])

for (const file of [robots, sitemap, llms]) check(file.status === 200, `${file.path}: respondió ${file.status}`)
check(/Sitemap: \S+\/sitemap\.xml/i.test(robots.body), "/robots.txt: no indica el sitemap")
check(missing.status === 404, `Ruta inexistente: respondió ${missing.status}, se esperaba 404`)
check(cron.status === 401, `/api/cron/tick sin clave: respondió ${cron.status}, se esperaba 401`)
for (const header of ["content-security-policy", "strict-transport-security", "x-content-type-options", "x-frame-options", "referrer-policy"]) {
  check(home.headers.has(header), `/: falta la cabecera ${header}`)
}
if (provisional) {
  for (const r of [home, robots, sitemap, llms, missing]) {
    check(/noindex/.test(r.headers.get("x-robots-tag") ?? ""), `${r.path}: falta X-Robots-Tag: noindex`)
  }
}

// Cada URL del sitemap responde 200 y tiene su SEO completo.
const paths = [...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => new URL(url).pathname)
check(paths.includes("/"), "/sitemap.xml: no incluye la portada")
const titles = new Set()
for (let i = 0; i < paths.length; i += 8) {
  const pages = await Promise.all(paths.slice(i, i + 8).map((p) => (p === "/" ? home : get(p))))
  for (const page of pages) checkPage(page, titles)
}

for (const failure of failures) console.error(`FALLA ${failure}`)
console.log(`${base}: ${passed} revisiones correctas, ${failures.length} con error`)
process.exitCode = failures.length ? 1 : 0
