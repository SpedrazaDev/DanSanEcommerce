# Dan & San — Plan de implementación del MVP (spec v2.1)

## Contexto

Dan & San necesita una tienda e-commerce para Costa Rica (joyería como foco, bolsos y zapatos) con piezas que muchas veces tienen **1 sola unidad**. La spec v2.1 está definida, pero deja sin decidir hosting, imágenes, correo, sets y tarifas. Este plan cierra esas decisiones y divide el Día 1 en 18 fases, cada una del tamaño de un PR.

**Cambios de esta versión:** despliegue automático a Cloudflare con cada `push`, SEO e indexación desde la Fase 0, y catálogo público **antes** del carrito y los pagos.

**Decisiones que ya tomaste**

| Tema | Decisión |
|---|---|
| Hosting | Cloudflare Workers + OpenNext |
| Código previo | Se adapta código de `C:\Users\spedrazadev\ParfumsDeLuxeEcommerce` (abajo: "PDL") |
| SINPE | Manual en Día 1; SINPE automático de ONVO después, como un adaptador más |
| Sets | Comparten stock físico con sus piezas; el set no tiene stock propio |
| Repo y despliegue | GitHub + Cloudflare Workers Builds, como PDL. El repo se crea pronto |
| Dominio | Se compra pronto. Mientras tanto, `workers.dev` sin indexar |
| Primera apertura | **Catálogo con compra por WhatsApp**; carrito y pagos después |
| Zona | Solo en línea, todo Costa Rica |

---

## 1. Estado del repo y arquitectura

### Estado
- **Se partió de cero.** Al inicio solo había `docs/` y el logo (`Dan&SanLOgo.webp`, monograma DS gris carbón sobre blanco). Repositorio git local desde la Fase 0A.
- **Entorno:** Node 24.14, npm 11.9, pnpm 11.9, git 2.45, PowerShell 5.1. Docker 29.7 está instalado pero **apagado**, y hace falta para probar la base en local. No están `gh`, `supabase` ni `wrangler`; los dos últimos irán como dependencias del proyecto.
- **Carpeta:** `C:\Users\spedrazadev\DanSanEcommerce`. Ya no lleva `&`, que rompía los ejecutables de npm en Windows. No volver a usarlo en rutas.
- **PDL usa el mismo stack** y ya resuelve pedidos, reservas, cola SINPE, push, correos y despliegue. No tiene variantes, sets, `inventory_movements`, `webhook_events` ni pruebas automáticas.

### Arquitectura

| Capa | Elección | Motivo |
|---|---|---|
| App | Next.js ≥ 16.5.2, React 19, TypeScript, Tailwind 4, Zod | OpenNext 1.21 exige ese mínimo de Next |
| Runtime | Cloudflare Workers con `worker.ts` propio (fetch + cron) | Patrón que ya funciona en PDL |
| Caché | `fetch` con `next.tags`, R2 + Durable Objects. **Sin `cacheComponents`** | Ver riesgo R1 |
| Datos | Supabase Postgres, RLS y RPC. Escrituras críticas solo con `service_role` | Spec §13 |
| Imágenes públicas | **R2 con dominio propio** (`img.<dominio>`), WebP en 3 anchos generados al subir | No pasa por el Worker ni usa el egress de Supabase |
| Archivos privados | Supabase Storage: `receipts` y `order-evidence`, con Signed URLs | Spec §9.2 |
| Correo | **Resend** | Cloudflare Email Sending figura en beta pública; PDL ya integra Resend |
| Cron | **Cloudflare Cron Trigger cada 2 min** → Route Handler interno | Debe consultar ONVO e invalidar caché; `pg_cron` solo no puede |
| Admin | Google OAuth de Supabase + tabla `admin_users`; `requireAdmin()` en cada acción | Evita depender de `proxy.ts`, experimental en OpenNext |
| Pruebas | Vitest (unitarias), Vitest + `pg` (base y concurrencia), Playwright (e2e) | La concurrencia requiere dos conexiones reales |

**Costo fijo esperado:** Workers Paid (desde ~US$5/mes) y Supabase Pro (desde US$25/mes). El plan gratis de Supabase se pausa tras 1 semana sin actividad y no trae respaldos: sirve para desarrollar, no para vender.

### Riesgos y contradicciones encontradas en la spec

| # | Hallazgo | Qué hago |
|---|---|---|
| R1 | OpenNext documenta `revalidateTag`, pero **no menciona `updateTag` ni Cache Components**. Además, con PPR un `notFound()` tardío responde 200: justo el Soft 404 que querés evitar | No activar `cacheComponents`. Probar `updateTag` desplegado en la Fase 0. Si falla, te consulto antes de cambiar la regla |
| R2 | ONVO tiene dos formatos de webhook. El nuevo firma con HMAC (`X-Onvo-Signature`) y trae `id` único; el viejo solo manda un secreto fijo y ya no se puede crear | Usar solo el nuevo |
| R3 | ONVO cobra en céntimos: `500000` = ₡5.000 | Convertir ×100 solo dentro del adaptador y comparar el monto recibido contra el pedido |
| R4 | Los intents de ONVO no tienen vencimiento documentado: alguien podría pagar una reserva ya liberada | El cron **cancela el intent en ONVO antes** de liberar stock. Si aun así entra un pago, se marca `late_payment_at` y se avisa |
| R5 | La spec libera stock cuando la tarjeta falla, pero el cliente puede reintentar con otra | Un rechazo **no** libera: la reserva dura hasta su TTL. *Cambio a §9.1* |
| R6 | Los **₡500.000 no son un tope regulatorio**: en la app, el límite lo fija cada banco. Los ₡100.000 por SMS sí están confirmados | El aviso dirá "según el límite de tu banco". *Cambio a §9.2* |
| R7 | Algunos bancos limitan o cobran la **recepción** por SINPE sobre ₡2 millones al mes | Confirmar con tu banco; mostrar el acumulado mensual SINPE en el dashboard |
| R8 | `permanentRedirect` responde **308**, no 301 | Aceptarlo: Google los trata igual. *Cambio a §3.7* |
| R9 | Next no tiene 410 nativo en páginas | `archived` responde 404 con página útil (la spec lo permite) |
| R10 | Falta el estado de reembolso, aunque el retracto obliga a reembolsar en 8 días | Agregar `refunded` y la RPC `refund_order` |
| R11 | Google Analytics y Meta reciben la URL completa: filtrarían el token de `/pedido/...?t=` | Sin scripts de analítica en esa ruta, `no-referrer` y `noindex` |
| R12 | La lectura pública se limita a `active`/`paused`, pero hay que leer `redirected` para poder redirigir | Función `resolve_category_path` que devuelve solo estado y destino |
| R13 | El régimen pide "un único establecimiento **abierto al público**" y vos vendés **solo en línea**. No encontré fuente que confirme ese caso ni el de joyería | Pregunta 18 a tu contador **antes de abrir el catálogo** (Fase 7) |
| R14 | Cloudflare no documenta que Workers Builds espere a GitHub Actions: un `push` con pruebas rotas podría publicarse | Las pruebas rápidas corren **dentro** del build de Cloudflare |
| R15 | Indexar `workers.dev` crearía duplicados que después habría que migrar al dominio real | Todo lo que no sea el dominio final responde `noindex` |

**Simplificaciones propuestas:** modo oscuro preparado pero apagado (pregunta 12); secciones de portada con tipos fijos en lugar de constructor de páginas; descuentos no acumulables; búsqueda con índice en memoria (PDL `lib/search`); atributos por tipo de producto definidos en un archivo y no en tablas; un solo rol de administrador; campañas de newsletter desde Resend y no desde el panel.

### Qué reutilizar de PDL y qué no copiar

**Reutilizar:** `worker.ts`, `open-next.config.ts`, `wrangler.jsonc`, `lib/push/*`, `lib/email/*`, `lib/security/*`, `lib/cr-locations/*`, `lib/cart/*`, `lib/promotions/engine.ts`, `lib/recommendations/*`, `lib/payments/{types,registry,csp,simulator}.ts`, `lib/analytics/*`, `components/ui/*`, `components/admin/*` y la migración `20261111120000_pedidos_inventario.sql`.

**No copiar:**
- `greatest(0, reserved_quantity - n)`: esconde descuadres. Acá el `CHECK` debe fallar.
- `expire_pending_orders()` dentro de `create_order`: bloquea filas en distinto orden y puede causar deadlocks.
- `revalidateTag` en acciones del panel (acá va `updateTag`) y el tag único `catalog` para todo.
- El bucket real de R2 usado en desarrollo (`"remote": true`).
- `app/(store)/loading.tsx` sobre categorías y productos: puede enviar 200 antes del 404.

### CI/CD: cada cambio llega solo a Cloudflare

```
push a main → Workers Builds → lint + tipos + pruebas unitarias → build → deploy
                                   └─ si algo falla, no se publica y sigue la versión actual
```

- **Build command:** `npm run ci:build` (= `npm run check` y luego `npx opennextjs-cloudflare build`). **Deploy command:** `npx opennextjs-cloudflare deploy`. Es el flujo de PDL más el control previo, que PDL no tiene.
- **GitHub Actions** (desde la Fase 1): pruebas de base de datos y e2e con Supabase local en Linux. Avisan, pero no frenan a Cloudflare (R14).
- **Forma de trabajo:** cambios visuales o de texto, directo a `main`. Cambios de base, stock o pagos, en rama con PR y Actions en verde.
- **Migraciones:** se aplican con `npm run db:push` **antes** del `push`, y primero solo agregan; nunca se borra una columna en el mismo cambio que deja de usarla.
- **Volver atrás:** Cloudflare → Deployments → versión anterior. Revierte el código, no la base.
- **Después de publicar:** `npm run smoke -- <url>` revisa códigos HTTP, sitemap, robots y canonical.
- **Variables:** las `NEXT_PUBLIC_*` van en build **y** en el Worker; los secretos, cifrados en Cloudflare. `keep_vars: true` para que un deploy no las borre.
- **Vistas previas por rama:** apagadas al inicio. Necesitan recursos propios para no tocar datos reales.

### SEO e indexación desde el principio

| Momento | Qué se hace |
|---|---|
| Fase 0 | `lib/seo/*`, sitemap, robots, datos de la marca (`OnlineStore`), imagen social e íconos desde el logo, `es-CR`. Todo en `noindex` hasta tener dominio |
| Comprás el dominio | La portada con contenido real (marca, líneas, WhatsApp) queda indexable; alta en Search Console y Bing con el sitemap |
| Fases 4 y 5 | Categorías y productos con título, descripción, canonical y datos estructurados propios |
| **Fase 7** | **Se abre el catálogo:** Google empieza a indexar productos reales |
| Fases 8–17 | Carrito y pagos se suman **sin cambiar ninguna URL** |

**Reglas:**
- `NEXT_PUBLIC_SITE_URL` es la única fuente del dominio. Cambiarlo no exige tocar código.
- `NEXT_PUBLIC_STORE_MODE` = `landing`, `catalogo` o `tienda`. En `landing` solo existe la portada; las demás rutas dan 404, sin repetir la portada en cada URL como hace PDL.
- Una página se indexa solo si tiene contenido propio. **No** se crean páginas por provincia: vendés en línea y serían casi iguales entre sí.
- Datos estructurados: `ProductGroup` para variantes, envío y devoluciones reales, precio en CRC. Sin calificaciones hasta tener reseñas verificadas.
- `lastmod` real en el sitemap. `/carrito` y `/checkout` llevan `noindex`, no bloqueo en robots (si se bloquean, Google no llega a leer el `noindex`).
- Las pruebas fallan si una página pública no tiene título único, descripción, canonical y un solo H1, o si una URL del sitemap no responde 200.
- `llms.txt` y buscadores de IA permitidos; feeds para Google Merchant y Meta (PDL `lib/feeds`).

**Expectativa realista:** la base técnica se puede dejar completa, pero nadie garantiza el primer lugar. Pesan el tiempo, las fotos y descripciones propias y los enlaces de otros sitios. Google Business Profile exige trato en persona con clientes, así que no aplica a una tienda solo en línea.

---

## 2. Preguntas abiertas

Si respondés "todo por defecto", uso la columna de la derecha. Las marcadas **[dato]** no tienen valor por defecto posible.

### P0 — Antes de la Fase 0/1
| # | Pregunta | Recomendación |
|---|---|---|
| 1 | ¿Renombramos la carpeta? **Respondida** | Hecho: `C:\Users\spedrazadev\DanSanEcommerce` |
| 2 | ¿Dónde va el código? **Respondida** | Repo privado en GitHub conectado a Workers Builds. Nunca desplegar desde tu PC: Next incrustaría tu `.env.local` |
| 3 | ¿Cuántos proyectos de Supabase? | Local con Docker para desarrollar y uno de producción, que pasa a Pro al abrir el catálogo (Fase 7). **Aprobar este plan la confirma** |
| 4 | ¿Dominio final? **[dato]**, pronto | Un dominio no admite `&`: elegí la forma más fácil de dictar y usala igual en redes. `.cr` indica Costa Rica a Google; `.com` también sirve. Hace falta para indexar, así que conviene comprarlo durante las fases 0–2 |

### P1 — Antes de la fase indicada
| # | Pregunta | Recomendación | Fase |
|---|---|---|---|
| 5 | ¿Tenés cuenta ONVO y llaves de prueba? **[dato]** | SDK embebido + payment intent, cancelable por API. Si no está activa al lanzar, se abre solo con SINPE | 11 |
| 6 | ¿Tarifas de envío y mínimo para envío gratis? **[dato]** | Tabla editable; el lanzamiento se bloquea si está vacía | 7 y 9 |
| 7 | ¿Qué cantones cubre la mensajería GAM y con qué proveedor? **[dato]** | Lista de cantones editable en el panel | 9 |
| 8 | ¿Número, titular y banco de SINPE? **[dato]** | Editable en Ajustes | 10 |
| 9 | ¿TTL de tarjeta (15–30 min)? | 20 min, configurable | 9 |
| 10 | ¿Subdominio de correo? | `pedidos.<dominio>` con Resend | 12 |
| 11 | ¿Logo en **SVG** o PNG transparente, y fotos reales? **[dato]** | El WebP que subiste alcanza para empezar. Las fotos reales hacen falta para abrir el catálogo | 3 y 7 |
| 12 | ¿Modo oscuro en Día 1? | Posponerlo: duplica la revisión visual de cada foto | 3 |
| 13 | ¿Cómo registrar facturas de compra? | Formulario manual (proveedor, número, fecha, montos por tarifa) con adjunto opcional | 16 |
| 14 | ¿Correos administradores y WhatsApp? **[dato]** | Un solo rol. El WhatsApp hace falta antes: al indexar la portada | 5 y 6 |
| 15 | ¿Se acumulan promociones? | No: gana el mayor descuento; el envío gratis va aparte | 8 |

### P2 — Antes de abrir el catálogo (16–18 y 20) o de lanzar con pagos (19)
| # | Pregunta | Recomendación |
|---|---|---|
| 16 | ¿Textos legales? | Redacto borradores según la spec; los revisa un abogado |
| 17 | ¿Garantía mayor a 30 días hábiles? | Dejar el mínimo legal |
| 18 | **Para tu contador** | (a) ¿Aplica el régimen a venta solo en línea y a joyería en plata? (b) ¿5 o 6 empleados? Las fuentes difieren. (c) ¿Factor de IVA para compras exentas? (d) ¿Qué artículo sustenta la exención de retención? La spec cita el 41; otra fuente cita el 29. (e) ¿Qué hacer si un cliente exige factura electrónica? |
| 19 | ¿Cuánto guardar los comprobantes SINPE? | 12 meses, salvo que el contador indique otro plazo |
| 20 | ¿Aviso de cookies? | Sí, mínimo. Sin aceptación no se carga GA4 ni Meta |

> **Vence pronto y no depende del sitio:** la declaración del IV trimestre 2026 vence el **15 de enero de 2027** y la D-270 de 2026 el **25 de enero de 2027**, según tu spec.

### Trámites que resolvés fuera del código
| Trámite | Dónde | Antes de |
|---|---|---|
| Crear repo privado y vacío en GitHub | GitHub | Cierre de la Fase 0 |
| Encender Docker Desktop | PC | Fase 1 |
| Comprar dominio y ponerlo en Cloudflare | Registrador / Cloudflare | Ideal en fases 0–2; límite: Fase 7 |
| Search Console (propiedad de dominio) y Bing Webmaster | Google / Microsoft | Apenas exista el dominio |
| Workers Paid y conexión con el repo | Cloudflare | Cierre de la Fase 0 |
| Proyecto Supabase de producción | Supabase | Fase 6 (Pro: Fase 7) |
| Widget de Turnstile y reglas WAF | Cloudflare | Fases 7 (WAF) y 9 (Turnstile) |
| Cuenta ONVO, llaves y webhook (solo se crea en su Dashboard) | ONVO | Fase 11 |
| Confirmación **escrita** de ONVO sobre retenciones, con constancia de TRIBU-CR | ONVO | Fase 17 |
| SPF, DKIM y DMARC del subdominio | Resend + Cloudflare | Fase 12 |
| GA4 (Measurement ID y API secret), Meta Pixel y token CAPI | Google / Meta | GA4: Fase 7 · resto: Fase 13 |
| Cliente OAuth de Google | Google Cloud + Supabase | Fase 6 |

---

## Día 1 vs. Fase 2

**Día 1:** las fases 0–17 de este plan.

**Fase 2 (no se construye):** solo queda el punto de extensión mínimo.

| Elemento | Qué existe desde Día 1 |
|---|---|
| Videos cortos | Columna `product_media.kind` (Día 1 solo acepta `image`) |
| Reseñas verificadas | Nada extra: `order_items` y `delivered_at` ya permiten verificar la compra |
| `sinpe_api` / SINPE por ONVO | Interfaz `PaymentProvider`, webhook en `/api/payments/[provider]/webhook` y `payment_metadata` |
| Factura Electrónica v4.4 | `tax_regime`, `customer_id_type`, `customer_id_number TEXT` y consecutivo de venta |
| `/ropa` | Categoría en `draft`, opciones de variante en JSONB y registro de atributos por tipo |
| Cuotas / Tasa Cero | `payment_metadata` |

---

## 3. Resumen de fases

| Fase | Nombre | Objetivo | Depende de | Riesgo principal | Tamaño |
|---|---|---|---|---|---|
| 0 | Fundaciones, CI/CD y base SEO | `push` a `main` publica solo; caché verificada en Workers | P0 | `updateTag` en OpenNext | **L** |
| 1 | Esquema de catálogo y RLS | Categorías, productos, variantes, sets | 0 | Árbol y redirecciones | M |
| 2 | Pedidos e inventario transaccional | RPC atómicas probadas con concurrencia | 1 | Deadlocks y sets | **L** |
| 3 | Base visual, navegación y portada | Tienda navegable desde BD | 1 | Coherencia visual | M |
| 4 | Categorías elásticas, filtros y SEO | Listados indexables | 3 | Soft 404 | **L** |
| 5 | Página de producto | Ficha completa con WhatsApp | 4 | Variantes y sets | M |
| 6 | Panel: acceso, catálogo e inventario | Cargar productos sin código | 2, 5 | Permisos; reservas activas | **L** |
| 7 | **Apertura del catálogo** | Sitio público e indexado, venta por WhatsApp | 6 | Dominio, fotos y textos legales | M |
| 8 | Carrito, promociones y recomendaciones | Cotización en servidor | 2, 5 | Precios manipulados | M |
| 9 | Checkout invitado | Pedido con reserva real | 8 | Reservas falsas | **L** |
| 10 | SINPE manual y expiración | Comprobante + cron | 9 | Archivos maliciosos | M |
| 11 | ONVO Pay | Tarjeta con webhook idempotente | 10 | Pagos tardíos | **L** |
| 12 | Seguimiento y correos | Post-compra del cliente | 10 | Correos duplicados | M |
| 13 | Newsletter y conversiones | Suscripción y medición de ventas | 12 | Consentimiento | M |
| 14 | Panel: pedidos y push | Operar pedidos desde el teléfono | 6, 11, 12 | Doble aprobación | **L** |
| 15 | Panel: contenido, promociones y ajustes | Autonomía comercial | 6, 8 | Alcance creciente | M |
| 16 | Dashboard y monitor fiscal | Ventas y tope del régimen | 14 | Cálculo tomado como oficial | M |
| 17 | QA, seguridad y lanzamiento con pagos | Checklist §18 completo | Todas | Trámites externos | M |

Entre las fases 7 y 17 el catálogo ya está en línea: cada fase se publica con `push`, pero el carrito queda oculto hasta pasar a `NEXT_PUBLIC_STORE_MODE=tienda`. Hasta la Fase 14, las aprobaciones SINPE se prueban llamando a la RPC.

---

## 4. Detalle por fase

**Checklist §18 numerado:** C1 concurrencia · C2 TTL y cron · C3 idempotencia · C4 caché · C5 seguridad SINPE · C6 correo · C7 legal/comercial · C8 SEO · C9 tributario.

**Verificación común a todas las fases** (PowerShell 5.1 no admite `&&`):
```powershell
npm run check       # lint, typecheck y test:unit en paralelo
npm run build
```
Extras según la fase: `npx supabase start`, `npm run db:reset`, `npm run test:db`, `npm run test:e2e`, `npm run preview` (runtime real de Workers). `test:db` corre aparte porque sus pruebas comparten una sola base.

### Fase 0 — Fundaciones, CI/CD y base SEO
- **Cubre:** stack, §2.3 (marca), §12.4 (caché), §14 (cabeceras), base de §3.6 (SEO).
- **0A, en tu PC (no necesita repo, dominio ni cuentas):** `git init`; proyecto Next con TypeScript estricto; ESLint (`eslint .`, ya no existe `next lint`); Vitest y Playwright; `wrangler.jsonc`, `open-next.config.ts` y `worker.ts` adaptados de PDL; `lib/env.ts` con Zod; `CLAUDE.md`; logo en `public/brand/` con íconos e imagen social; portada "Próximamente"; `lib/seo/{metadata,structured-data}.ts`, `lib/site.ts`, `app/sitemap.ts`, `app/robots.ts` y `llms.txt` adaptados de PDL; scripts `check`, `ci:build` y `smoke`.
- **Estado al 29-dic-2026:** 0A terminada y probada en el Worker local (`npm run preview`): caché, cron, 404 y `noindex` correctos. Versiones fijadas: TypeScript 6.0 y ESLint 9, porque `eslint-config-next` 16.5 todavía no admite TypeScript 7 ni sus plugins ESLint 10.
- **Para la 0B:** el Worker debe llamarse `dan-san-ecommerce` y el bucket R2 `dan-san-cache`. Variables de build: `NEXT_PUBLIC_SITE_URL` (sin ella el build se corta a propósito), `NEXT_PUBLIC_STORE_MODE`. Variables del Worker: `NEXT_PUBLIC_SITE_URL` y `CRON_SECRET` (secreto).
- **Estado al 2-ene-2027:** publicado en `https://dan-san-ecommerce.b-mendez-1.workers.dev` con smoke y e2e correctos. Verificado ahí: `updateTag` y `revalidateTag(tag,{expire:0})` muestran el dato nuevo en la primera visita (**R1 resuelto**), un `push` con una prueba rota no se publica y uno correcto sale en poco más de un minuto. `/dev/cache-spike` ya se borró. El cron corre cada 2 minutos con resultado `ok`. **Fase 0 cerrada.**
- **0B, cuando exista el repo:** primer `push`, conexión con Workers Builds, variables, bucket R2 y Durable Objects; ruta temporal `/dev/cache-spike`, que se borra al cerrar la fase.
- **Variables:** `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_STORE_MODE`, `CRON_SECRET`, `NODE_VERSION` (build).
- **Invariantes:** `lib/cache/tags.ts` es el único lugar que nombra tags; `revalidateTag` siempre con dos argumentos; bucket R2 de desarrollo separado del real; cabeceras y CSP desde el inicio; fuera del dominio final, `X-Robots-Tag: noindex`.
- **Aceptación (C4 y C8 parciales):** en `workers.dev`: (1) un `push` publica solo; (2) un `push` con una prueba rota **no** publica; (3) `updateTag` en una Server Action muestra el dato nuevo en la siguiente visita; (4) `revalidateTag(tag,{expire:0})` en un Route Handler también; (5) el cron se ejecuta; (6) una ruta inexistente da 404 real; (7) todo responde `noindex`.
- **Verificación extra:** `npm run preview`, `npm run smoke -- <url>`

### Fase 1 — Esquema de catálogo y RLS
- **Estado al 2-ene-2027:** construida y probada en local (rama `fase-1-catalogo`). Cambios respecto a lo escrito abajo:
  - La redirección guarda la categoría destino (`redirect_to_id`) y no su texto: renombrarla no la rompe.
  - Nadie escribe desde el navegador, tampoco un administrador. El panel escribe desde el servidor con `service_role`, que no tiene permiso sobre las columnas de stock.
  - El precio vive solo en la variante. Las piezas de un set se eligen por variante.
  - La disponibilidad pública, también la de los sets, se lee solo en `variant_availability`.
  - Una categoría visible no puede quedar bajo una oculta.
- **Cubre:** §3.3, §3.5–3.7, §4.2, §14 (RLS), §15.4 (`tax_regime`).
- **Entregables:** migraciones de `categories`, `products`, `product_variants` (con `available_quantity` y `reserved_quantity`), `product_categories`, `collections`, `product_media`, `product_relations`, `set_components`, `store_settings` y `admin_users`; función `is_admin()`; `resolve_category_path(path)`; vista `variant_availability`; seed con joyería, bolsos, zapatos y un set. La línea principal se llama **Joyería**, en general; **Plata 925 es una subcategoría** (`/joyeria/plata-925`), junto a aretes, dijes, cadenas y sets. Un mismo producto puede estar en varias.
- **Invariantes y bordes:**
  - Máximo 3 niveles, sin ciclos; `full_path` único mantenido por trigger; `DELETE` de categorías bloqueado.
  - Slugs reservados: `producto`, `carrito`, `checkout`, `pedido`, `admin`, `api`, `buscar`, `ofertas`, `legal`, `reclamos`, `feeds`, `img`, `dev`.
  - `redirect_to_id` obligatorio si `status='redirected'`; se rechazan ciclos.
  - Un solo `is_primary = true` por producto (índice único parcial).
  - Slug de producto inmutable después de publicarse (trigger).
  - Dinero en colones enteros. `CHECK >= 0` en ambas cantidades.
  - Disponibilidad de un set = mínimo entre sus piezas; un set no puede contener otro set.
- **Aceptación:** con la llave pública no se leen borradores, ajustes privados ni `admin_users`; pruebas de ciclos, niveles, slugs reservados y slug inmutable.
- **Verificación extra:** `npx supabase start`, `npm run db:reset`, `npm run test:db`

### Fase 2 — Pedidos e inventario transaccional
- **Estado al 1-ene-2027:** construida y probada en local (rama `fase-2-pedidos-inventario`). Para las fases que la usan:
  - **Total:** la base lee los precios con las piezas bloqueadas y los compara con `expected_total`. Si no coinciden, responde `total_changed` y no reserva. El descuento por línea y el envío los calcula el servidor (Fase 9).
  - **Plazos:** tarjeta 20 min, SINPE 120 min; se cambian en `store_settings`.
  - **Rechazo de tarjeta:** no libera las piezas; se puede reintentar hasta que venza.
  - **Cron (Fases 10 y 11):** `expire_orders()` omite los pedidos con `payment_id`. Primero se cancela el cobro en ONVO y después se piden por id.
  - **Pagos tardíos, duplicados o de otro monto:** no mueven stock. Quedan en `review_reason` y avisan con `push_payment_review`; el panel debe mostrarlos (Fase 14).
  - **Uso de promociones:** se cuenta desde los pedidos vigentes, así un pedido vencido o cancelado devuelve su uso.
  - **Nada se escribe por fuera:** `service_role` solo lee pedidos, líneas y movimientos; todo cambio pasa por una RPC.
  - Una RPC que modifica y luego lee debe hacerlo en dos instrucciones: anidada devuelve el estado anterior.
- **Cubre:** §8 (snapshots), §9.4, §13 completa.
- **Tablas:** `orders`, `order_items`, `order_item_allocations`, `inventory_movements`, `webhook_events`, `promotions`, `outbox`.
- **RPC** (`search_path=''`, ejecutables solo por `service_role`): `create_order`, `attach_receipt`, `approve_sinpe`, `settle_card_payment`, `release_order`, `expire_orders`, `adjust_inventory`, `advance_fulfillment`, `refund_order`.
- **Estados:** `pending` (tarjeta) · `pending_receipt` · `pending_verification` → `paid` → `preparing` → `shipped` → `delivered`; salidas `failed`, `expired`, `cancelled`, `refunded`. Las transiciones inválidas fallan.
- **Invariantes y bordes:**
  - Orden de bloqueo único: pedido → variantes por `id` → promociones.
  - Antes de comparar stock se suma por **variante física**: el mismo dije puede venir suelto y dentro de un set en el mismo carrito.
  - `order_item_allocations` guarda qué piezas se reservaron. Liberar usa eso, no la composición actual del set.
  - `expire_orders` usa `FOR UPDATE SKIP LOCKED`, por lotes y en transacción propia.
  - `inventory_movements` es de solo inserción: un trigger rechaza `UPDATE` y `DELETE`, incluso con `service_role`.
  - `bank_reference` se normaliza y es `UNIQUE`. `customer_id_number` es `TEXT`.
  - `webhook_events` es único por `(provider, event_id)`. Un evento solo se omite si quedó `processed`; si falló a medias, el reintento lo procesa.
  - `outbox` es único por `(order_id, kind)` y se escribe en la misma transacción del cambio de estado: de ahí salen correos, push y conversiones sin duplicados.
  - Cada RPC devuelve los productos afectados, **incluidos los sets que contienen la pieza**, y si alguno se agotó.
- **Aceptación:** **C1** (20 compras simultáneas sobre 1 unidad: 1 éxito; set contra pieza suelta: 1 éxito; dos carritos cruzados sin deadlock), **C2** (parte BD), **C3** (parte BD), **C5** (`bank_reference` repetido). Invariante global: la suma de movimientos coincide con el stock.
- **Verificación extra:** `npm run test:db`

### Fase 3 — Base visual, navegación y portada
- **Cubre:** §2 completa.
- **Entregables:** tokens de diseño (negro, blanco, grises), componentes `ui/*`, encabezado con submenú, menú móvil, pie; `content_blocks` (hero, destacados, confianza, qué incluye, FAQ); `lib/catalog/repository.ts`.
- **Invariantes:** menú solo con `status='active'` y `show_in_nav`, ordenado por `nav_order`; Joyería primero; "Últimas unidades" solo con stock real bajo (Ley 10.946); navegable con teclado y contraste AA.
- **Aceptación:** cambiar `nav_order` o pausar una categoría en BD cambia el menú sin desplegar; e2e en móvil, tablet y escritorio.
- **Verificación extra:** `npm run test:e2e -- navegacion`

### Fase 4 — Categorías elásticas, filtros y SEO
- **Cubre:** §3 completa.
- **Entregables:** `app/(store)/[...slug]/page.tsx`, `/buscar`, `/ofertas`, filtros y orden por URL, `sitemap.ts`, `robots.ts`, JSON-LD `CollectionPage` y `BreadcrumbList`, enlaces internos hacia Joyería, `lib/catalog/attribute-schemas.ts`.
- **Invariantes y bordes:**
  - `active` 200 · `paused` 200 con contenido útil y sin `noindex` · `draft` 404 · `redirected` 308 directo al destino final, sin cadenas · `archived` 404 con enlaces.
  - El estado HTTP se decide **antes** de enviar contenido: sin `loading.tsx` en estas rutas.
  - URLs con filtros: canonical a la categoría base y `noindex`.
  - Sitemap solo con `is_indexable` y estado válido. Precio final en CRC, sin mencionar IVA.
- **Aceptación (C8 parcial):** prueba e2e del código HTTP y robots de los 5 estados; búsqueda "aretes" = "ARÉTES".
- **Verificación extra:** `npm run test:e2e -- categorias`

### Fase 5 — Página de producto
- **Cubre:** §4 completa, salvo video.
- **Entregables:** `/producto/[slug]`, galería con zoom, selector de variantes, ficha por tipo (joyería, zapatos, bolsos), guía de largos de cadena, tabla EU/US/cm, capacidad de bolsos, "¿Qué incluye tu pedido?", botón de WhatsApp prellenado, JSON-LD `Product`/`ProductGroup` con envío y devoluciones.
- **Invariantes y bordes:** URL plana y canonical único aunque cambie de categoría; migas según `is_primary`; pieza agotada sigue en 200 con `OutOfStock` y alternativas; en un set se muestran sus piezas y no se ofrece si falta una; aviso de esmeralda natural o sintética obligatorio cuando hay piedra.
- **Aceptación (C8):** cambiar la categoría principal no altera la URL; JSON-LD validado; al agotar una pieza, su set también aparece agotado.
- **Verificación extra:** `npm run test:e2e -- producto`

### Fase 6 — Panel: acceso, catálogo e inventario
- **Cubre:** §12.2, §12.4 (acceso), §13.4 (ajuste manual), §3.7, §4.4.
- **Entregables:** `/admin` con login de Google y lista de correos autorizados; editor de productos, variantes y sets; carga de fotos a R2 con guía de las 4 tomas; gestor de categorías (estado, orden, SEO, redirección); campos SEO con vista previa de Google; ajuste de inventario con motivo (incluida "venta por WhatsApp"); historial de movimientos.
- **Invariantes y bordes:** `requireAdmin()` en **cada** acción y ruta, no solo en el layout; `updateTag` en estas acciones; el stock se cambia por **diferencia** con `adjust_inventory`, nunca sobrescribiendo; no se puede bajar de lo reservado; renombrar una categoría crea la redirección de ella y sus hijas; quitar una variante vendida la desactiva, no la borra; avisar qué sets se afectan al pausar una pieza.
- **Aceptación (C4, C8):** cuenta de Google fuera de la lista sin acceso, incluso llamando la acción directamente; editar precio se ve al instante; ajustar stock con una reserva activa conserva `reserved_quantity`; renombrar una categoría con subcategorías redirige todas las URLs.
- **Variables:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` en Cloudflare (en local, desde la Fase 1).
- **Verificación extra:** `npm run test:db`, `npm run test:e2e -- admin-catalogo`

### Fase 7 — Apertura del catálogo
- **Cubre:** §3 y §4 en producción, §14 (GA4 básico), §15.1–15.3 (textos legales).
- **Entregables:** `/legal/{terminos,privacidad,cambios-y-garantia,envios}` con versión, impresión y PDF; `/reclamos` con contacto; datos del comercio en el pie; tabla `shipping_rates` con tarifas y plazos reales (alimenta la página de envíos y los datos para Google); aviso de cookies y GA4; feeds de Google Merchant y Meta; dominio conectado; Supabase Pro; `docs/SEO.md` con los pasos de Search Console y Bing.
- **Variables:** `NEXT_PUBLIC_GA4_ID`; `NEXT_PUBLIC_STORE_MODE=catalogo`; `NEXT_PUBLIC_SITE_URL` con el dominio real.
- **Invariantes y bordes:**
  - Las ventas por WhatsApp también están sujetas a las leyes 7472 y 10.946: precio final, plazo de entrega, retracto y garantía visibles desde esta apertura.
  - Solo se publican productos con fotos reales, precio y stock verificado. Ningún dato de prueba en producción.
  - Redirección única entre `www` y el dominio base; `workers.dev` sigue en `noindex`.
  - Revisar que Cloudflare no bloquee buscadores de IA ni reemplace `robots.txt`.
  - Cada venta por WhatsApp se descuenta en el panel; si no, el sitio ofrece piezas ya vendidas.
- **Aceptación (C7 y C8 parciales):** `npm run smoke` sobre el dominio sin errores; prueba de resultados enriquecidos de Google válida en una categoría y tres productos; sitemap aceptado en Search Console; inspección de URL muestra "Se puede indexar"; Lighthouse SEO 100 en móvil; respuesta del contador sobre R13 archivada.
- **Verificación extra:** `npm run test:e2e -- seo legal`, `npm run smoke -- https://<dominio>`

### Fase 8 — Carrito, promociones y recomendaciones
- **Cubre:** §5, §6, §7.
- **Entregables:** carrito en `localStorage`, Server Function `getCartQuote`, `lib/pricing/quote.ts`, motores de promociones y recomendaciones de PDL adaptados a variantes, opción de regalo, barra de envío gratis.
- **Invariantes y bordes:** el navegador envía solo variante y cantidad, **nunca precios**; cotización sin caché; dije suelto + set con ese dije cuentan juntos contra el stock; recomendaciones 4/3/2 sin agotados ni repetidos; mensaje de regalo con límite de largo y escapado; códigos promocionales no enumerables.
- **Aceptación:** alterar el precio en `localStorage` no cambia el total; casos límite de fechas en `America/Costa_Rica`.
- **Verificación extra:** `npm run test:unit -- pricing promotions`

### Fase 9 — Checkout invitado
- **Cubre:** §8, §15.1 (precio y entrega), §15.4 (datos para compradores del Régimen General), §16 (envíos).
- **Entregables:** `/checkout`, acción `placeOrder`, cálculo de envío sobre `shipping_rates`, `lib/security/{turnstile,rate-limit}.ts`, bloque opcional de Factura Electrónica de Compra, comprobante de venta simplificado.
- **Variables:** `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`.
- **Invariantes y bordes:**
  - T&C y newsletter en casillas separadas y **desmarcadas**; se guarda la versión aceptada y la fecha.
  - Clave de idempotencia por intento: doble clic = un pedido.
  - Máximo 2 pedidos pendientes por correo o teléfono, además de Turnstile y límite por IP.
  - Si el total cambió, se muestra el nuevo antes de reservar.
  - Snapshot completo en `order_items`, plazo de entrega y `tax_regime` copiados al pedido.
  - `placeOrder` es una Server Action **pública**: usa `revalidateTag`, no `updateTag`.
- **Aceptación (C1, C7 parcial):** dos navegadores compran la última unidad y solo uno lo logra; editar un producto no cambia pedidos anteriores; cédula jurídica alfanumérica aceptada.
- **Verificación extra:** `npm run test:e2e -- checkout`

### Fase 10 — SINPE manual y expiración automática
- **Cubre:** §9.2, §9.3, §13.3, §13.4.
- **Entregables:** `lib/payments/{types,registry}.ts` y proveedor `sinpe_manual`; pantalla de pago con número, monto, referencia y cuenta regresiva; `POST /api/orders/[code]/receipt`; bucket privado `receipts`; `POST /api/cron/tick` cada 2 min (vencer, despachar `outbox`, alertar demoras).
- **Invariantes y bordes:**
  - 5 MB máximo; tipo verificado por **bytes reales** en servidor, no por extensión. Nombre de archivo generado por nosotros.
  - Subir a tiempo pone `reservation_expires_at = NULL`; subir tarde se rechaza con mensaje claro.
  - Aviso automático si el total es **mayor a ₡100.000**, según R6.
  - El cron exige `CRON_SECRET` y usa `revalidateTag(tag,{expire:0})` al liberar stock.
  - Si el cron se atrasa, `placeOrder` vence reservas antes, en una transacción separada.
- **Aceptación (C2, C5):** pedido vencido a las 2 h devuelve stock y deja movimiento `release_ttl`; carrera entre comprobante y vencimiento con un solo ganador; acceso anónimo al bucket denegado; `.exe` renombrado a `.jpg` rechazado.
- **Verificación extra:** `npm run test:db`, `npm run test:e2e -- sinpe`

### Fase 11 — ONVO Pay
- **Cubre:** §9.1, §9.4.
- **Entregables:** proveedor `onvo_pay` (`createIntent`, `retrieve`, `cancelIntent`, `verifyWebhook`), formulario con su SDK, `POST /api/payments/[provider]/webhook`, simulador solo para desarrollo, dominios en la CSP.
- **Variables:** `ONVO_SECRET_KEY`, `NEXT_PUBLIC_ONVO_PUBLISHABLE_KEY`, `ONVO_WEBHOOK_SECRET`, `CARD_PROVIDER` (`off` lo apaga).
- **Invariantes y bordes:**
  - Firma HMAC sobre el **cuerpo crudo**, comparación en tiempo constante, tolerancia de 300 s, varias firmas `v1` durante rotación.
  - Se verifican monto (×100), moneda, `mode` y pedido antes de marcar `paid`.
  - Responder en menos de 10 s: correos y conversiones van por `outbox`. ONVO pausa el webhook tras 10 fallos seguidos, así que el cron también consulta pagos pendientes.
  - Eventos desconocidos o desordenados responden 200 sin efecto. Confirmar en pruebas si el nombre usa guion o guion bajo: su documentación se contradice.
  - Al vencer: cancelar el intent → confirmar estado → liberar. Si ya estaba pagado, se cobra normalmente.
  - Pago sobre pedido vencido: `late_payment_at`, alerta y reembolso manual; nunca descuenta stock ajeno.
  - Reembolsos y disputas: se registran y alertan. `revalidateTag`, nunca `updateTag`.
- **Aceptación (C3, C4):** mismo webhook 2 veces = 1 descuento, 1 correo, 1 `purchase`; tarjetas de prueba aprobada, rechazada y 3DS; pestaña cerrada durante el pago; última unidad vendida se ve "Agotado" en ficha y categoría.
- **Verificación extra:** `npm run test:db`, `npm run test:e2e -- onvo`, `npm run preview`

### Fase 12 — Seguimiento y correos
- **Cubre:** §10.
- **Entregables:** `/pedido/[codigo]?t=...`, confirmación, línea de tiempo, guía de rastreo; plantillas de pedido recibido, pago aprobado, rechazado y despacho; `lib/email/send.ts` con Resend.
- **Variables:** `ORDER_TOKEN_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`.
- **Invariantes y bordes:** token HMAC con versión para poder revocarlo; código de pedido no secuencial; token inválido y pedido inexistente dan la misma respuesta; R11; un correo caído nunca revierte un pago y se reintenta.
- **Aceptación (C6 parcial):** token alterado rechazado; reenvío del `outbox` no duplica correos; SPF, DKIM y DMARC en verde en Gmail y Outlook cuando exista el dominio.
- **Verificación extra:** `npm run test:e2e -- seguimiento`

### Fase 13 — Newsletter y conversiones
- **Cubre:** §11, §14 (analítica), §15.2–15.3.
- **Entregables:** newsletter con doble opt-in y baja; eventos GA4 de comercio, Meta Pixel y CAPI; formulario en `/reclamos`; textos legales actualizados con pagos y retracto en línea.
- **Variables:** `GA4_API_SECRET`, `NEXT_PUBLIC_META_PIXEL_ID`, `META_CAPI_TOKEN`, `NEWSLETTER_TOKEN_SECRET`.
- **Invariantes y bordes:** `purchase` sale **solo del servidor y solo al pasar a `paid`**, también en GA4: un SINPE se aprueba horas después, con el cliente ausente. `event_id` = `order_id`. Sin consentimiento no se envía nada. Baja con un clic. Limpieza de comprobantes según la pregunta 19.
- **Aceptación (C3, C7):** un SINPE rechazado no genera `purchase`; recargar la confirmación no lo duplica; casillas desmarcadas verificadas en e2e.
- **Verificación extra:** `npm run test:e2e -- newsletter`

### Fase 14 — Panel: pedidos y push
- **Cubre:** §12.3, §12.4, §16 (evidencia de empaque).
- **Entregables:** `/admin` instalable como PWA, lista y detalle de pedidos, cola SINPE con visor, aprobar o rechazar, guía de rastreo, foto de empaque (bucket `order-evidence`), reembolso con o sin reingreso de stock, notificaciones push.
- **Variables:** `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- **Invariantes y bordes:** Signed URLs de 60 s; aprobar exige `bank_reference` y recuerda verificar en el banco; dos administradores a la vez = una sola aprobación; `updateTag` en estas acciones; en iPhone el push requiere instalar la PWA.
- **Aceptación (C4, C5):** referencia repetida rechazada con mensaje claro; push recibido en un teléfono real.
- **Verificación extra:** `npm run test:e2e -- admin-pedidos`

### Fase 15 — Panel: contenido, promociones y ajustes
- **Cubre:** §2.3, §6.2 (curación), §7, §16 (tarifas).
- **Entregables:** editor de portada y FAQ, promociones, recomendaciones manuales, tarifas y cantones GAM, datos SINPE, TTL, umbral de envío gratis, WhatsApp.
- **Invariantes:** contenido validado con Zod, sin HTML libre; los cambios de ajustes registran autor y fecha; cambiar una tarifa no altera pedidos existentes.
- **Aceptación:** cambiar el Hero y una tarifa se refleja sin desplegar.
- **Verificación extra:** `npm run test:e2e -- admin-contenido`

### Fase 16 — Dashboard y monitor fiscal
- **Cubre:** §12.1, §15.4.
- **Entregables:** ventas por método, pendientes con antigüedad, bajo stock, reservas por vencer, acumulado mensual SINPE; tablas `purchase_invoices` y `tax_parameters` (por año); cálculo trimestral, barra anual y recordatorios.
- **Reglas:** renta 1% del total de compras con IVA incluido; IVA 2% / 0,33% / 0,125% para compras al 13% / 2% / 1%; tope 186 × ₡462.200 = **₡85.969.200**, alerta al 80% (**₡68.775.360**); recordatorios 104, 105, 153 y D-270.
- **Invariantes y bordes:** rótulo "Referencial, confirmar con el contador"; se mide sobre **compras**, no ventas; una factura puede mezclar tarifas; parámetros por año y no en código; trimestres en hora de Costa Rica; factura repetida del mismo proveedor rechazada.
- **Aceptación (C9):** pruebas unitarias con trimestres calculados a mano, alerta al 80% y cambio de año.
- **Verificación extra:** `npm run test:unit -- fiscal`

### Fase 17 — QA, seguridad y lanzamiento con pagos
- **Cubre:** §18 completa.
- **Entregables:** `docs/LANZAMIENTO.md`, limpieza de datos de prueba, reglas WAF, alertas de errores y de cron caído, respaldo **restaurado** de prueba, revisión con `/security-review`.
- **Aceptación:** C1–C9 repetidos **en producción** antes de abrir; compra real pequeña con SINPE y con ONVO, reembolsada; Lighthouse móvil; Search Console sin errores de cobertura; confirmación escrita de ONVO archivada; textos legales revisados.
- **Apertura:** `NEXT_PUBLIC_STORE_MODE=tienda`. Las URLs indexadas no cambian. Si ONVO no está listo, se abre con `CARD_PROVIDER=off`.
- **Verificación extra:** `npm run test:db`, `npm run test:e2e`, `npm run preview`

---

## 5. Propuesta de `CLAUDE.md`

```markdown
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
```

---

## 6. Al aprobar

1. Hecho: plan guardado y carpeta renombrada a `DanSanEcommerce`.
2. Hecho: sesión abierta en la carpeta nueva.
3. Arranca la **Fase 0A**, que no necesita repo ni dominio.
4. Creás el repo privado y vacío en GitHub: con eso sigue la **Fase 0B** y desde ahí cada `push` publica solo.
5. Comprás el dominio, idealmente durante las fases 0–2, y se indexa la portada.

**Cómo se comprueba el resultado final:** la Fase 7 valida la indexación sobre el dominio real y la Fase 17 repite los 9 puntos del checklist §18 sobre producción, con compras reales por ambos métodos.

## Fuentes consultadas (29-dic-2026)
- ONVO: [webhooks](https://docs.onvopay.com/webhooks), [firmas](https://docs.onvopay.com/webhooks/verify-signatures), [SINPE Móvil](https://docs.onvopay.com/payments/sinpe-mobile), [pruebas](https://docs.onvopay.com/payments/testing), [cancelar intent](https://docs.onvopay.com/api/cancelar-una-intencion-de-pago)
- OpenNext: [Cloudflare](https://opennext.js.org/cloudflare), [caché](https://opennext.js.org/cloudflare/caching), [worker propio](https://opennext.js.org/cloudflare/howtos/custom-worker)
- Cloudflare: [Next.js en Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/), [vinext](https://github.com/cloudflare/vinext), [precios de Email Service](https://developers.cloudflare.com/email-service/platform/pricing/)
- CI/CD: [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/), [ramas](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/), [vistas previas](https://developers.cloudflare.com/workers/previews/)
- Google: [fichas de comercio](https://developers.google.com/search/docs/appearance/structured-data/merchant-listing), [variantes](https://developers.google.com/search/docs/appearance/structured-data/product-variants), [devoluciones](https://developers.google.com/search/docs/appearance/structured-data/return-policy)
- Supabase: [precios](https://supabase.com/pricing), [respaldos](https://supabase.com/docs/guides/platform/backups)
- SINPE: [El Financiero](https://www.elfinancierocr.com/finanzas/banco-central-acordo-cambio-en-sinpe-movil-tendra/TMRL4VDZZVBUPNRJGNWNYLEPYM/story/), [La Nación](https://www.nacion.com/economia/cuanto-se-puede-transferir-por-sinpe-movil-sin/2LYGHB3IKZDUJGMCMJVT3MSBXE/story/)
- Régimen Simplificado: [Siempre al Día](https://siemprealdia.co/costa-rica/impuestos/regimen-simplificado-costa-rica/), [Alegra](https://blog.alegra.com/costa-rica/regimen-simplificado/), [retenciones de IVA](https://siemprealdia.co/costa-rica/impuestos/retenciones-y-percepciones-del-iva-en-costa-rica/)
- Next.js: documentación incluida en el paquete 16.4.5 (`revalidateTag`, `updateTag`)
