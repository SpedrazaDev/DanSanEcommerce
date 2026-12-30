// Control previo al build: lint, tipos y pruebas unitarias en paralelo.
import { spawn } from "node:child_process"

const run = (script) =>
  new Promise((resolve) => {
    const start = performance.now()
    const child = spawn(`npm run --silent ${script}`, { shell: true, env: { ...process.env, FORCE_COLOR: "1" } })
    let output = ""
    child.stdout.on("data", (d) => (output += d))
    child.stderr.on("data", (d) => (output += d))
    child.on("close", (code) => {
      const seconds = ((performance.now() - start) / 1000).toFixed(1)
      console.log(`${code === 0 ? "OK   " : "FALLA"} ${script} (${seconds} s)`)
      if (code !== 0) console.log(output)
      resolve(code === 0)
    })
  })

const results = await Promise.all(["lint", "typecheck", "test:unit"].map(run))
process.exit(results.every(Boolean) ? 0 : 1)
