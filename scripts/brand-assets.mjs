// Genera los recursos de marca a partir del logo original: npm run brand:assets
import { mkdir } from "node:fs/promises"
import sharp from "sharp"

const SOURCE = "Dan&SanLOgo.webp"
const INK = { r: 38, g: 38, b: 38 }

/** El logo es gris carbón sobre blanco: la oscuridad de cada píxel pasa a ser su opacidad. */
async function transparent(region) {
  const { data, info } = await sharp(SOURCE).extract(region).flatten({ background: "#fff" }).greyscale().raw().toBuffer({ resolveWithObject: true })
  const pixels = info.width * info.height
  const out = Buffer.alloc(pixels * 4)
  for (let i = 0; i < pixels; i++) {
    const alpha = Math.min(255, Math.max(0, Math.round(((248 - data[i * info.channels]) / (248 - INK.r)) * 255)))
    out.set([INK.r, INK.g, INK.b, alpha], i * 4)
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer().then((b) => sharp(b).trim().png().toBuffer())
}

const { width, height } = await sharp(SOURCE).metadata()
const full = await transparent({ left: 0, top: 0, width, height })
// El monograma ocupa la franja superior; el nombre empieza cerca del 50 % de la altura.
const monogram = await transparent({ left: 0, top: 0, width, height: Math.round(height * 0.485) })

/** Centra una pieza sobre blanco, ocupando como máximo `ratio` del lienzo. */
async function onWhite(input, w, h, ratio) {
  const art = await sharp(input).resize({ width: Math.round(w * ratio), height: Math.round(h * ratio), fit: "inside" }).toBuffer()
  return sharp({ create: { width: w, height: h, channels: 3, background: "#fff" } }).composite([{ input: art }])
}

await mkdir("public/brand", { recursive: true })
await Promise.all([
  sharp(full).webp({ quality: 92, alphaQuality: 100 }).toFile("public/brand/logo.webp"),
  sharp(monogram).webp({ quality: 92, alphaQuality: 100 }).toFile("public/brand/monogram.webp"),
  onWhite(full, 600, 600, 0.8).then((s) => s.png({ palette: true }).toFile("public/brand/logo-square.png")),
  onWhite(full, 1200, 630, 0.6).then((s) => s.jpeg({ quality: 88 }).toFile("public/brand/og-image.jpg")),
  onWhite(monogram, 192, 192, 0.8).then((s) => s.png({ palette: true }).toFile("app/icon.png")),
  onWhite(monogram, 180, 180, 0.68).then((s) => s.png({ palette: true }).toFile("app/apple-icon.png")),
])
for (const file of ["logo.webp", "monogram.webp"]) {
  const m = await sharp(`public/brand/${file}`).metadata()
  console.log(file, `${m.width}x${m.height}`)
}
