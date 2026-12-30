import type { NextConfig } from "next"
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare"
import { securityHeaders } from "./lib/security/headers"

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Las fotos se suben ya en WebP y en 3 anchos; no se usa el optimizador de Next.
  images: { unoptimized: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders(process.env.NODE_ENV === "production") }]
  },
}

export default nextConfig

// Bindings de Cloudflare simulados, solo durante `next dev`.
if (process.env.NODE_ENV === "development") initOpenNextCloudflareForDev()
