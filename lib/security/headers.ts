/**
 * Cabeceras de seguridad de todas las respuestas. La CSP permite scripts en línea
 * porque Next los inyecta: un nonce obligaría a renderizar cada visita sin caché.
 * Cada fase agrega acá los dominios que necesite (Turnstile, Supabase, ONVO…).
 */
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "manifest-src 'self'",
  "upgrade-insecure-requests",
].join("; ")

export function securityHeaders(isProd: boolean) {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    // `next dev` necesita eval y websockets.
    ...(isProd
      ? [
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          { key: "Content-Security-Policy", value: csp },
        ]
      : []),
  ]
}
