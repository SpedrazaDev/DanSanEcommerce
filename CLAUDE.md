@AGENTS.md
# Dan & San — reglas permanentes
- Spec: docs/ESPECIFICACION.md. Plan: docs/PLAN.md. Trabajá una fase por sesión; no construyas nada de Fase 2.
- Windows + PowerShell 5.1: sin `&&`. Gestor: npm. Antes de cerrar: `npm run check` y `npm run build`.
- Leé la guía en node_modules/next/dist/docs antes de usar una API de Next 16.
- `updateTag` solo en Server Actions del admin. En lo demás, `revalidateTag(tag, 'max' | { expire: 0 })`, siempre con 2 argumentos.
- No activar `cacheComponents`. Sin `loading.tsx` en categorías ni productos (Soft 404).
- El stock solo cambia por RPC. Nunca leer en JS y luego escribir. Bloqueo: pedido → variantes por id → promociones.
- Los sets no tienen stock propio: reservan piezas y liberan según `order_item_allocations`.
- `inventory_movements` y los snapshots de `order_items` son inmutables.
- Efectos externos (correo, push, CAPI, GA4) solo por `outbox`. `purchase` únicamente al pasar a `paid`.
- Precios, descuentos y envío se calculan en servidor. Colones enteros; ×100 solo en el adaptador de ONVO.
- Régimen Simplificado: nunca mostrar ni desglosar IVA al cliente. `customer_id_number` siempre TEXT.
- RLS en toda tabla nueva, con prueba. `service_role` solo en archivos con `server-only`.
- Toda tabla o función nueva nace sin permisos: su migración lleva los `GRANT` explícitos y `tests/db/permisos.test.ts` se actualiza. La disponibilidad se lee solo en `variant_availability`.
- `requireAdmin()` en cada acción y ruta del panel.
- Toda página pública nueva lleva título, descripción, canonical, JSON-LD, sitemap y un solo H1. Fuera del dominio final, `noindex`.
- `/producto/[slug]` es inmutable. Las categorías no se borran: se cambia `status`.
- Casillas de consentimiento desmarcadas. Sin urgencia falsa.
- `main` publica en producción. Cambios de base, stock o pagos: rama + PR con CI en verde. Nunca desplegar desde la PC. Migraciones: siempre nuevas y aplicadas antes del `push`.
