# Dan & San

Tienda en línea para Costa Rica. Next.js 16 en Cloudflare Workers (OpenNext) y Supabase.

- Especificación: [docs/ESPECIFICACION.md](docs/ESPECIFICACION.md)
- Plan por fases: [docs/PLAN.md](docs/PLAN.md)
- Reglas de trabajo: [CLAUDE.md](CLAUDE.md)

## Empezar

Requiere Node 24.

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run check` | Lint, tipos y pruebas unitarias en paralelo |
| `npm run build` | Build de Next |
| `npm run test:e2e` | Playwright sobre el build (la primera vez: `npx playwright install chromium`) |
| `npm run preview` | Build y Worker local en el runtime real (necesita `.dev.vars`) |
| `npm run smoke -- <url>` | Revisa códigos HTTP, SEO y cabeceras de un sitio levantado |
| `npm run db:start` / `db:stop` | Enciende o apaga Supabase local (necesita Docker Desktop abierto) |
| `npm run db:reset` | Recrea la base **local** con las migraciones y los datos de prueba |
| `npm run test:db` | Pruebas de la base y de sus permisos |
| `npm run brand:assets` | Regenera logo, íconos e imagen social |

`main` publica en producción por Cloudflare Workers Builds. No se despliega desde la PC.
