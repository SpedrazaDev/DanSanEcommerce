# **Dan & San — Especificación de Alcances del MVP (v2.0)**

**Proyecto:** Tienda e-commerce escalable (Joyería, Bolsos, Zapatos y futura línea de Ropa)  
**Stack principal:** Next.js 16 · Supabase (PostgreSQL, Auth, Storage) · Cloudflare (DNS, CDN, WAF, Turnstile, R2 / Email) · ONVO Pay \+ SINPE Móvil  
**Versión:** 2.1 — Régimen Simplificado Confirmado (Diciembre 2026\) · Incluye especificaciones completas de v1.0, blindaje de inventario transaccional, arquitectura Next.js 16, parametrización definitiva para Régimen de Tributación Simplificada en Costa Rica (2026–2027), cumplimiento legal, estándares UX para joyería y hoja de ruta de lanzamiento.

**Resumen de cambios respecto a v1.0:**

* Se completa y blinda la **Sección 13 (Inventario Transaccional)** con bloqueo atómico en PostgreSQL, TTL diferenciados por método de pago, liberación automática e idempotencia de webhooks.  
* Se corrige la estrategia de invalidación de caché para **Next.js 16**, diferenciando `updateTag` (Server Actions) de `revalidateTag(tag, 'max')` / `revalidateTag(tag, { expire: 0 })` (Route Handlers / webhooks).  
* Se añaden las **Secciones 14 a 18**: seguridad antifraude y analítica server-side, entregabilidad de correo y seguimiento sin cuenta, cumplimiento legal y tributario en Costa Rica (2026–2027), recomendaciones comerciales/UX/logística para joyería, bolsos y zapatos, y priorización Día 1 vs. Fase 2 con checklist de lanzamiento.  
* **Actualización v2.1 (Régimen fiscal confirmado):** se parametriza el sistema específicamente para el **Régimen de Tributación Simplificada** (sin desglose de IVA en ventas, exento de Factura Electrónica v4.4 obligatoria, exención de retenciones ISU/IVA en ONVO Pay, alertas de tope anual 2026–2027 de ₡85.969.200, control de compras trimestrales por tarifa, vencimientos de TRIBU-CR y aviso de límites diarios de SINPE Móvil vigentes desde junio de 2026).

# **1\. Objetivo del MVP**

Desarrollar una tienda e-commerce funcional, segura, escalable y lista para producción para **Dan & San**, enfocada en la venta minorista de bolsos, zapatos y joyería (con énfasis principal en joyería, especialmente piezas en plata 925 y piedras/esmeraldas), dejando la arquitectura preparada para incorporar ropa o nuevas líneas en futuras fases —y pausar, reorganizar o retirar categorías sin afectar el SEO ni requerir redespliegues— sin reescribir el núcleo del sistema.

# **Prioridades del MVP**

* Experiencia de compra rápida, visual e intuitiva.  
* Diseño premium, editorial y responsive (resaltando fotografía de detalle, escala real y acabados para joyería).  
* Catálogo multi-categoría elástico con variantes (talla, color, material, largo de cadena, etc.) administrable desde base de datos con ciclo de vida SEO completo.  
* Checkout sin necesidad de crear una cuenta (Guest Checkout), acompañado de consulta pública segura del pedido mediante enlace firmado.  
* Sistema de pagos híbrido y agnóstico: integración inicial de ONVO Pay (tarjeta/pasarela automatizada) y SINPE Móvil manual con controles antifraude (mientras se desarrolla la automatización propia vía API).  
* Inventario transaccional de doble estado a nivel de variante para evitar sobreventa en piezas únicas o de bajo stock.  
* Cumplimiento normativo costarricense desde el diseño (Ley N.° 7472, Ley N.° 8968, preparación para Ley N.° 10.946 y compatibilidad tributaria con TRIBU-CR).  
* Administración sencilla desde un panel PWA de categorías, productos, variantes, inventario, promociones y pedidos.  
* Arquitectura Serverless basada en Next.js 16, Supabase (PostgreSQL, Auth, Storage) y Cloudflare.

# **Fuera del alcance inicial**

* Cuentas obligatorias para clientes (OAuth, perfiles, historial).  
* Manejo de múltiples bodegas o sucursales físicas.  
* Motores de recomendación con IA, programas de lealtad avanzados o email marketing automatizado complejo.

# **2\. Alcance 1 — Página principal y navegación**

# **2.1 Página principal**

Diseñada para conversión, confianza y posicionamiento de marca. Incluye:

* **Hero configurable** (imagen, título, subtítulo y CTA) destacando colecciones clave (ej. nueva colección de joyería en plata 925 y esmeraldas).  
* **Secciones dinámicas:** productos destacados, nuevos ingresos, más vendidos y colecciones por categoría (Joyería en posición principal para concentrar peso visual y de enlazado interno, manteniendo visibles y activos Bolsos y Zapatos).  
* **Bloque de confianza y autenticidad:** garantía de Plata 925, certificados de esmeralda cuando aplique, transparencia sobre origen y naturaleza de las piedras, tiempos de entrega expresos en Costa Rica, política clara de cambios/retracto y bloque de "¿Qué incluye tu pedido?" (estuche, bolsa antihumedad, paño limpiador y tarjeta de garantía).  
* **Preguntas frecuentes (FAQ):** cuidado de plata 925, envíos GAM vs. resto del país, pagos con ONVO Pay y SINPE Móvil, guía de tallas y devoluciones.

# **2.2 Navegación dinámica desde BD**

* Alimentada exclusivamente por categorías con `status = 'active'` y `show_in_nav = true`, ordenadas por `nav_order` (Inicio, Joyería con submenú desplegable: Aretes, Dijes, Cadenas, Sets; Bolsos, Zapatos, Ofertas, Carrito).  
* Permite agregar Ropa, reordenar secciones o pausar líneas sin tocar código ni redesplegar.  
* Totalmente responsive (Mobile, Tablet, Desktop).

# **2.3 Experiencia visual**

* Diseño premium minimalista (paleta limpia en negro, blanco y grises neutros) que haga resaltar los acabados y destellos de las piezas.  
* Soporte para modo claro/oscuro, estados de carga y error cuidados, e indicadores claros de "Agotado" y "Últimas unidades".  
* Contenido principal (banners, textos, destacados, preguntas frecuentes) administrable desde el panel sin tocar código.

# **3\. Alcance 2 — Catálogo y Categorías Elásticas**

# **3.1 Catálogo público**

* Tarjetas con imagen principal sobre fondo limpio (y opción de segunda foto en hover, idealmente puesta en modelo o ángulo de detalle), categoría, nombre, material/atributos clave (ej. Plata 925, medidas), precio final neto en colones (CRC), sin línea separada de IVA por operar en Régimen de Tributación Simplificada (y precio anterior tachado si aplica), disponibilidad y etiquetas (Nuevo, Oferta, Certificado).

# **3.2 Búsqueda**

* Búsqueda rápida por nombre, categoría, material y colección (tolerante a tildes y mayúsculas/minúsculas).

# **3.3 Filtros dinámicos por categoría (combinables)**

* **Generales:** categoría, rango de precio, disponibilidad, ofertas, color, material.  
* **Joyería:** tipo de pieza (aretes, dijes, cadenas, anillos, sets), metal (Plata 925, baño de oro), piedra (esmeralda natural, circón, etc.), incluye certificado (Sí/No).  
* **Zapatos / Futura ropa:** talla, género, corte/estilo.  
* **Bolsos:** tamaño, tipo (bandolera, tote, clutch), material.

# **3.4 Ordenamiento**

* Relevancia, precio (menor a mayor / mayor a menor), más recientes y más vendidos.

# **3.5 Conjuntos / Sets y Add-ons**

* Posibilidad de mostrar sets (ej. dije \+ cadena, o aretes \+ dije) como productos independientes en el catálogo para facilitar su descubrimiento, manteniendo vínculo lógico con sus piezas individuales (y coherencia de inventario si comparten stock físico o se venden como SKU compuesto).

# **3.6 Jerarquía elástica y separación de URLs (blindaje SEO)**

* **Árbol de categorías configurable** de hasta 3 niveles mediante rutas dinámicas catch-all (`/[...slug]` o `/categoria/[...slug]`):  
  * Nivel 1: `/joyeria`, `/bolsos`, `/zapatos` — y futura `/ropa` como nodo hermano sin alterar las rutas existentes.  
  * Nivel 2: `/joyeria/aretes`, `/joyeria/dijes`, `/joyeria/cadenas`.  
  * Nivel 3 (cuando el catálogo lo amerite): `/joyeria/dijes/esmeraldas`, `/joyeria/aretes/plata-925`.  
* **Separación estricta producto vs. categoría:** todas las fichas de producto viven en una URL plana e inmutable (`/producto/[slug]`). Si un producto se mueve de categoría o aparece en varias mediante `product_categories`, su URL canónica jamás cambia ni genera contenido duplicado.  
* **Peso SEO priorizado hacia Joyería:** en lugar de eliminar Bolsos o Zapatos (que ya venden), Joyería lidera la navegación, el Hero y los bloques destacados, y recibe enlaces cruzados contextuales desde las páginas de bolsos y zapatos para concentrar autoridad interna.

# **3.7 Ciclo de vida de categorías (sin borrado destructivo DELETE)**

Para evitar páginas vacías de "0 resultados" o redirecciones masivas que Google clasifique como Soft 404, las categorías no se eliminan físicamente: se gestionan por `status`.

| Estado (status) | Cuándo usarlo | Respuesta HTTP y robots | Menú y sitemap.xml | Efecto SEO |
| :---- | :---- | :---- | :---- | :---- |
| **active** | Categoría con productos disponibles | 200 OK · `index, follow` | Visible en menú (si show\_in\_nav) y en sitemap (si is\_indexable) | Se indexa y posiciona con `CollectionPage` \+ `BreadcrumbList` |
| **draft** | Preparando una línea nueva (ej. Ropa) sin inventario | 404 público (vista previa solo para admin) | Oculta de ambos | Evita exponer páginas vacías o *thin content* antes de tiempo |
| **paused** | Sin stock temporalmente, pero la línea regresará | 200 OK · texto útil, piezas relacionadas o lista de espera (sin "0 resultados" seco ni `noindex` apresurado) | Opcional ocultarla del menú; mantener en sitemap solo si conserva valor | Preserva la autoridad ya ganada mientras se repone inventario |
| **redirected** | Renombre o fusión (ej. `/joyas` → `/joyeria`) | 301 (`permanentRedirect`) hacia `redirect_to_slug` (equivalente más cercano, nunca al Home de forma masiva) | Fuera de ambos | Transfiere la mayoría de señales SEO al nuevo slug |
| **archived** | Línea retirada definitivamente sin equivalente | 404 o 410 con página personalizada que enlace a Joyería, Bolsos y Zapatos | Fuera de ambos | Retiro limpio y natural sin penalización |

# **4\. Alcance 3 — Página de producto**

# **4.1 Información general**

* Nombre, categoría principal (y secundarias/colecciones), precio final neto en CRC (sin IVA desglosado, conforme al Régimen de Tributación Simplificada), descuento (si aplica), disponibilidad exacta por variante, descripción editorial y etiquetas de confianza (ej. certificado de autenticidad, sello 925).

# **4.2 Ficha técnica adaptable (atributos dinámicos)**

* **Joyería:** material, dimensiones exactas (alto × ancho en cm o mm), tipo y naturaleza de la piedra (especificar con transparencia si es esmeralda natural —aclarando que las inclusiones son señal de autenticidad—, tratada o sintética/circón, y origen cuando aplique), peso (opcional), guía de cuidados, si incluye cadena o no y **guía visual de largos de cadena** (ej. 40, 45, 50 y 60 cm sobre modelo).  
* **Zapatos:** tabla de equivalencia **EU / US / cm**, instrucciones para medir el pie y campo de ajuste (*"Horma fiel"*, *"Horma pequeña: pedir medio número más"*).  
* **Bolsos:** dimensiones exactas, material, cuidados y **capacidad práctica** (ej. *"Cabe teléfono 6.7", billetera larga, lentes y llaves"*), más foto de proporción en cuerpo (cruzado o al hombro).  
* **Futura línea de Ropa:** guía de tallas, composición, cuidados y calce.

# **4.3 Selector de variantes**

* Tallas, colores, largos de cadena o acabados. Actualiza precio, imagen asociada (si aplica) y stock disponible en tiempo real.

# **4.4 Estándar visual e imágenes (+ video opcional)**

* **Estándar recomendado de 4 fotos por pieza clave de joyería:**  
  * Foto limpia sobre fondo neutro (portada uniforme del catálogo).  
  * Detalle macro de engaste, piedra y sello `925`.  
  * Foto puesta en modelo o sobre la mano para escala real.  
  * Medida gráfica en mm/cm o guía de largos de cadena.  
* Galería con visualización ampliada (zoom).  
* **Fase 2 — Video corto:** clip de 5 a 8 segundos en luz natural (MP4/WebM comprimido, sin audio, *lazy-load* desde Cloudflare) para mostrar brillo y movimiento real de esmeraldas y acabados.

# **4.5 Compra, soporte contextual y SEO**

* Selector de cantidad, botón de agregar al carrito y selector rápido de complemento (ej. "Agregar cadena compatible" en dijes).  
* **Botón secundario contextual de WhatsApp:** enlace que abre WhatsApp con el nombre de la pieza, variante seleccionada y URL prellenados para consultas rápidas (disponibilidad inmediata, regalos urgentes o solicitud de video adicional) sin desviar la navegación del catálogo.  
* **Bloque "¿Qué incluye tu pedido?"** y aviso de plazo de entrega estimado y política de cambios/garantía.  
* URL plana e inmutable `/producto/[slug]` (ej. `/producto/dije-corazon-plata-925`), acompañada de `BreadcrumbList` basado en su categoría `is_primary = true` y schema `Product` en `CRC`.

# **5\. Alcance 4 — Carrito y opción de regalo**

* Persistente en el navegador. Permite modificar cantidades, cambiar variante si aplica, eliminar productos y ver subtotales, descuentos y costo de envío estimado.  
* **Flujo de regalo (alto impacto en joyería y bolsos):** casilla opcional *"Es para regalo — incluir tarjeta con mensaje"* con campo de texto breve para dedicatoria (almacenado en la orden para preparación del empaque).  
* **5.1 Validación estricta:** el servidor valida existencia, precio real, stock disponible por variante y promociones vigentes. Nunca se confía en el precio ni en los descuentos enviados desde el frontend.

# **6\. Alcance 5 — Recomendaciones de compra (Cross-sell / Upsell)**

Sistema basado en reglas (sin IA) orientado a elevar el ticket promedio (AOV) y reforzar el enlazado interno hacia Joyería y accesorios complementarios:

# **6.1 Ubicación**

* **Página de producto (hasta 4):** en un dije, recomendar primero las cadenas compatibles y aretes a juego; en un bolso o zapato, recomendar joyería destacada (reforzando además el SEO interno de joyería).  
* **Carrito (hasta 3):** piezas de menor ticket o complementos de impulso (ej. cadenas, aretes pequeños, kits de limpieza de plata) sin bloquear el pago.  
* **Checkout (hasta 2):** recomendaciones compactas de última hora sin obstaculizar la finalización.

# **6.2 Orden de prioridad de las reglas**

* Curación manual (definida por Admin).  
* Complementarios directos (ej. Dije → Cadena compatible).  
* Incentivo de envío gratis (*"Te faltan ₡X para envío gratis"*).  
* Similares de la misma colección.  
* Ofertas activas.

# **6.3 Exclusiones y comportamiento**

* No mostrar productos o variantes que ya estén en el carrito, agotados o inactivos.  
* Agregar una recomendación recalcula subtotales, barra de envío gratis y total sin recargar la página.

# **7\. Alcance 6 — Promociones**

* Descuentos porcentuales o fijos por rango de fechas, producto, categoría, colección o código promocional (con límites opcionales de usos totales o por correo electrónico).  
* Envío gratis automático por monto mínimo configurable desde el panel.  
* Todo cálculo y vigencia se valida exclusivamente en servidor.

# **8\. Alcance 7 — Checkout (Guest) y protección contra bots**

* Sin registro obligatorio. Solicita: Nombre completo, Email, Teléfono, Provincia, Cantón, Distrito, Dirección exacta e indicaciones de entrega.  
* **Comprobante de venta y datos opcionales para empresas:** al estar en Régimen de Tributación Simplificada, la tienda emite un comprobante de venta simplificado propio (sin cobrar ni desglosar IVA). Se ofrece un bloque opcional para compradores inscritos en Régimen General que requieran respaldo para emitir su propia Factura Electrónica de Compra (nombre o razón social y cédula/DIMEX/NITE, almacenados como tipo **`TEXT` alfanumérico**, nunca como entero, para compatibilidad con el formato alfanumérico de cédula jurídica del artículo 137 del [Decreto Ejecutivo N.° 44648](https://sinalevi.go.cr/ResultadosNormativa/Informacion?param1=102851&param2=142498&param3=3&param4=138)).  
* **Desglose transparente antes de pagar:** subtotal, descuentos, costo de envío (seleccionable entre Correos de Costa Rica y mensajería privada en GAM cuando aplique) y total final en CRC (sin línea separada de IVA).  
* **Consentimiento expreso:** casilla **desmarcada por defecto** para aceptación de Términos y Condiciones (con acceso previo y descargable/imprimible en español) y casilla independiente **desmarcada por defecto** si el cliente desea suscribirse al newsletter.  
* **Protección contra abuso:** validación con **Cloudflare Turnstile** y *rate limiting* en el endpoint de creación de pedidos y subida de comprobantes para evitar reservas falsas de stock o saturación de almacenamiento.  
* **Snapshot inmutable en `order_items`:** al crear la orden se copian `product_name`, `variant_label`, `sku`, `unit_price`, `discount_amount` y `image_url` vigentes en ese instante, garantizando que futuras ediciones o eliminaciones lógicas del catálogo nunca alteren órdenes históricas ni recibos contables.

# **9\. Alcance 8 — Sistema de Pagos (Híbrido: ONVO Pay \+ SINPE Móvil Manual)**

Arquitectura agnóstica con patrón **Strategy / Adapter** para soportar múltiples métodos y facilitar la futura integración de una API propia de validación de SINPE Móvil.

# **9.1 Flujo Automatizado — ONVO Pay (Tarjetas / Pasarela)**

* El cliente completa el checkout y selecciona Pago con tarjeta (ONVO Pay).  
* El servidor valida precios, aplica reserva atómica de inventario (TTL: 15–30 minutos), crea la orden en estado `pending` y genera el *payment intent* / sesión de pago usando las credenciales privadas de ONVO Pay.  
* El cliente realiza el pago.  
* El webhook de ONVO Pay (verificado con firma/secret) se registra en `webhook_events` (clave única `event_id` para garantizar idempotencia), actualiza automáticamente el pedido a `paid` o `failed` y ejecuta el descuento definitivo o la liberación de inventario.  
* **Invalidación de caché desde el webhook (Next.js 16):** al ejecutarse dentro de un **Route Handler**, no se puede invocar `updateTag`. El webhook debe invalidar los tags del producto/variante y listado usando `revalidateTag(tag, 'max')` o `revalidateTag(tag, { expire: 0 })` cuando se requiera expiración inmediata por agotamiento de la última unidad ([documentación oficial de revalidateTag en Next.js 16](https://nextjs.org/docs/app/api-reference/functions/revalidateTag)).  
* **Exención de retenciones en tarjetas (Régimen Simplificado):** como contribuyente del Régimen de Tributación Simplificada, Dan & San está excluido de la retención del 2% de renta sobre el 88% (1,76% efectivo, formularios 107/108 en TRIBU-CR) y de la retención de IVA en operaciones con tarjeta (hasta 6%, formulario 154). Se debe confirmar por escrito con ONVO Pay la parametrización de esta exención entregando la constancia de situación tributaria de TRIBU-CR.

# **9.2 Flujo Manual — SINPE Móvil (Transitorio) con controles antifraude**

* El cliente completa el checkout, selecciona SINPE Móvil y el servidor aplica una reserva atómica con TTL de **2 horas** para subir el comprobante. El cliente visualiza número destino, monto exacto y referencia única de pedido. **Aviso de topes diarios (reforma vigente desde el 1 de junio de 2026):** los pagos por canal no autenticado (SMS/WhatsApp) tienen un límite de **₡100.000 diarios**, mientras que desde la app bancaria o banca en línea permiten hasta **₡500.000 diarios**. Si el total del pedido supera los ₡100.000, la pantalla de pago debe mostrar un aviso claro indicando realizar la transferencia desde la app del banco (o pagar con tarjeta vía ONVO Pay) para evitar rechazos.  
* El cliente sube el comprobante (imagen o PDF, tamaño máximo 5 MB, MIME verificado en servidor) al bucket privado `receipts` en Supabase Storage, protegido por Cloudflare Turnstile y *rate limiting*.  
* El pedido pasa a `pending_verification` y la reserva de stock se mantiene retenida hasta la resolución del administrador.  
* El administrador visualiza el comprobante mediante **Signed URLs de corta duración** (nunca URLs públicas), **verifica el movimiento directamente en el estado bancario real** (no únicamente en la captura, para prevenir comprobantes alterados), ingresa el campo único **`bank_reference`** (con restricción `UNIQUE` en BD para impedir reutilizar la misma referencia en dos pedidos) y aprueba (`paid`, consumiendo definitivamente `reserved_quantity`) o rechaza (`cancelled`, devolviendo unidades a `available_quantity`).

# **9.3 Preparación para API propia de SINPE (Futuro)**

El campo `payment_method` y el JSONB `payment_metadata` permiten conectar un nuevo proveedor `sinpe_api` con webhook/polling automático sin alterar el esquema de órdenes ni de `order_items`.

# **9.4 Seguridad transversal de pagos**

* Credenciales y llaves secretas de ONVO Pay exclusivamente en variables de servidor.  
* Tabla `webhook_events` (`provider`, `event_id` único, `payload`, `processed_at`, `status`) e idempotency keys en la creación de órdenes para evitar cobros, pedidos o descuentos de inventario duplicados.  
* Prohibido almacenar datos de tarjetas en la base de datos.

# **10\. Alcance 9 — Confirmación del pedido, seguimiento y correos transaccionales**

* **Página de confirmación:** muestra número de pedido, resumen inmutable con variantes y nota de regalo (si aplica), método y estado de pago (`paid` para ONVO exitoso o `pending_verification` para SINPE), plazo estimado de entrega y datos de despacho.  
* **Seguimiento público sin cuenta (Guest Tracking):** como no se exigen cuentas de usuario, cada pedido genera un enlace privado con token firmado (ej. `/pedido/[codigo]?t=<token_firmado>`) donde el cliente consulta el estado actualizado (`pending_verification`, `paid`, `preparing`, `shipped`, `delivered`, `cancelled`) y el número de guía de rastreo de Correos de Costa Rica o mensajería GAM.  
* **Correos transaccionales:** envío automático de confirmación de pedido, notificación de pago aprobado/rechazado y correo de despacho con enlace de seguimiento y guía.  
* **Entregabilidad de correo:** independientemente del proveedor seleccionado (**Resend** o **Cloudflare Email Sending**), configurar un **subdominio dedicado** para correo transaccional (ej. `mail.dominio` o `pedidos.dominio`) con registros **SPF, DKIM y DMARC** verificados en Cloudflare para proteger la reputación del dominio raíz y evitar entregas en Spam (especialmente en Outlook/Hotmail).

# **11\. Alcance 10 — Newsletter**

* Independiente del proceso de compra (nunca obligatorio para pagar).  
* Almacena email, fecha/hora de suscripción, origen del consentimiento (`source`), texto/versión del aviso aceptado, `confirmed_at` (doble opt-in recomendado) y estado (`pending_confirmation`, `subscribed`, `unsubscribed`).  
* Casilla **desmarcada por defecto**, confirmación por correo (**doble opt-in** como mejor prueba de consentimiento), identificación clara del remitente, etiqueta visible de comunicación comercial y **enlace de baja inmediato** en cada correo.  
* Protegido con Cloudflare Turnstile y *rate limiting*.

# **12\. Alcance 11 — Panel administrativo (PWA)**

# **12.1 Dashboard**

* Ventas totales (desglosadas por ONVO Pay vs. SINPE Móvil), pedidos pendientes de verificar (con alerta de antigüedad), productos/variantes agotados o con bajo stock y alertas de reservas por expirar.  
* **Monitor de Régimen de Tributación Simplificada (comercio minorista):** resumen de **compras trimestrales con IVA incluido** (separadas por tarifa de compra: 13%, 2%, 1% y exentas), cálculo referencial del impuesto trimestral (1% renta; 2% / 0,33% / 0,125% IVA), barra de seguimiento del **límite anual de 186 salarios base (₡85.969.200 en 2026 y 2027\)** con alerta preventiva al acercarse al 80%, y recordatorio de fechas de presentación en TRIBU-CR (15 de abril, julio, octubre y enero) y Declaración 270 cuando corresponda.

# **12.2 Catálogo, Categorías Elásticas y SEO**

* CRUD de colecciones, productos, variantes (talla, color, largo, SKU, stock y precio propio si difiere), atributos dinámicos (JSONB), guía de tallas/largos, marca de "esmeralda natural / certificado" e imágenes/videos (directo a Supabase Storage / Cloudflare).  
* **Gestor de categorías elásticas:** crear subcategorías (`parent_id`), alternar `status` (`draft`, `active`, `paused`, `redirected`, `archived`), controlar visibilidad y orden en el menú (`show_in_nav`, `nav_order`), definir `is_indexable`, configurar `redirect_to_slug` para redirecciones 301 y editar campos SEO (`seo_title`, `seo_description`, `seo_intro`, `og_image_url`).  
* Asignación muchos-a-muchos de productos a múltiples categorías/colecciones marcando una categoría principal (`is_primary = true`) para migas de pan y canonical.

# **12.3 Gestión de pedidos, antifraude y postventa**

* Cola de verificación SINPE con visor de comprobantes por Signed URLs temporales, campo obligatorio `bank_reference` único al aprobar, motivo de rechazo, actualización de guía de rastreo y registro opcional de **foto de empaque armado** para pedidos de ticket alto.

# **12.4 Progressive Web App (PWA) y caché en Next.js 16**

* Instalable en teléfono y escritorio, autenticación con **Google OAuth** restringido a una lista blanca de correos admin autorizados y **notificaciones Push** ante cada nueva compra (tanto comprobantes SINPE pendientes como pagos ONVO confirmados listos para despacho).  
* **Estrategia de revalidación de caché en Next.js 16:**  
  * En **Server Actions** del panel admin (editar producto, categoría, precio o stock): usar **`updateTag(tag)`** para expiración inmediata (*read-your-own-writes*) y refresco instantáneo del panel, navegación y sitemap ([guía oficial de Revalidating en Next.js 16](https://nextjs.org/docs/app/getting-started/revalidating)).  
  * En **Route Handlers** (webhook de ONVO Pay, futura API SINPE y job de liberación de reservas): usar **`revalidateTag(tag, 'max')`** (revalidación *stale-while-revalidate* en segundo plano) o **`revalidateTag(tag, { expire: 0 })`** cuando se agota una variante y se exige expiración inmediata. **Recordatorio:** en Next.js 16 el segundo argumento de `revalidateTag` es obligatorio (la firma de un solo argumento está deprecada).

# **13\. Alcance 12 — Inventario Transaccional (a nivel de Variante)**

*(Sección completada y blindada para v2.0)*

En joyería de plata 925 y esmeraldas es habitual operar con **1 sola unidad disponible** por pieza o talla. El sistema implementa un modelo estricto de doble estado por variante (`available_quantity` y `reserved_quantity`) para impedir sobreventa ante compras simultáneas.

# **13.1 Estados y ciclo de vida del stock por variante**

* `available_quantity`: unidades libres disponibles para agregar y reservar en checkout (`CHECK (available_quantity >= 0)`).  
* `reserved_quantity`: unidades retenidas temporalmente por pedidos activos no finalizados (`CHECK (reserved_quantity >= 0)`).  
* **Regla de stock visible al público:** la tienda muestra únicamente `available_quantity`. Si `available_quantity = 0` pero `reserved_quantity > 0`, la interfaz puede indicar *"Reservado temporalmente"* (opcional) o *"Agotado"* sin permitir nuevas reservas.

# **13.2 Operación atómica en PostgreSQL (prevención de race conditions)**

Toda transición de stock debe ejecutarse dentro de una **función RPC transaccional en PostgreSQL** (llamada exclusivamente desde el servidor con `service_role`), nunca leyendo en JavaScript y actualizando después:

* **Al reservar (checkout):** ejecutar bloqueo de fila (`SELECT ... FOR UPDATE`) o actualización condicional atómica: `UPDATE product_variants SET available_quantity = available_quantity - p_qty, reserved_quantity = reserved_quantity + p_qty WHERE id = p_variant_id AND available_quantity >= p_qty;` (si `ROW_COUNT = 0`, se aborta toda la orden en transacción y se notifica stock insuficiente).  
* **Al confirmar pago (`paid`):** `reserved_quantity = reserved_quantity - p_qty` (verificando previamente que la transición de la orden no se haya aplicado antes, mediante bloqueo de fila de la orden \+ registro en `webhook_events`).  
* **Al cancelar, fallar o expirar TTL:** `reserved_quantity = reserved_quantity - p_qty, available_quantity = available_quantity + p_qty`.  
* **Auditoría inmutable (`inventory_movements`):** cada cambio registra `variant_id`, `order_id`, `delta_available`, `delta_reserved`, `reason` (`reserve`, `capture`, `release_ttl`, `cancel`, `admin_adjust`, `return_restock`), `actor` y `created_at`.

# **13.3 TTL de reserva diferenciado por método de pago**

| Escenario / Método | TTL de reserva | Comportamiento al vencer |
| :---- | :---- | :---- |
| **ONVO Pay (`pending`)** | **15 a 30 minutos** | Se libera `reserved_quantity` de vuelta a `available_quantity` y la orden pasa a `expired` (si luego llega un pago tardío por webhook, se marca para revisión manual / reembolso). |
| **SINPE Móvil (`pending_receipt`)** | **2 horas** | Si el cliente no subió comprobante dentro del plazo, se libera el stock y la orden pasa a `expired`. |
| **SINPE Móvil (`pending_verification`)** | **Retenido hasta revisión** | Al subir el comprobante dentro del plazo, se congela la expiración automática (`reservation_expires_at = NULL`) y el panel muestra alerta si supera X horas sin revisar (ej. 12–24 h). |

# **13.4 Liberación automática e idempotencia**

* **Job programado de limpieza:** ejecutar cada 1 a 5 minutos mediante `pg_cron` en Supabase o un Cron Trigger en Cloudflare que seleccione en lote órdenes vencidas (`FOR UPDATE SKIP LOCKED`), revierta sus reservas de forma atómica, registre el movimiento `release_ttl` e invalide los tags de caché de las variantes liberadas mediante un endpoint interno protegido (`revalidateTag(tag, { expire: 0 })`).  
* **Edición manual de stock por admin:** el panel nunca sobrescribe a ciegas `available_quantity` si existen reservas activas; ajusta el inventario físico total o aplica un delta auditado (`admin_adjust`) que respeta `reserved_quantity`.

# **14\. Alcance 13 — Seguridad, Protección contra Abuso y Analítica Server-Side**

* **Cloudflare WAF \+ Turnstile \+ Rate Limiting:** aplicados en creación de órdenes, subida de comprobantes SINPE, formulario de newsletter, endpoints de búsqueda intensiva y ruta de seguimiento de pedido.  
* **Supabase Row Level Security (RLS):** activado en todas las tablas. Lectura pública únicamente para categorías `active`/`paused`, productos publicados y variantes activas. Ningún acceso público directo a `orders`, `order_items`, `webhook_events`, `inventory_movements` ni al bucket privado `receipts`.  
* **Analítica y medición de conversión desde el Día 1:**  
  * **Google Analytics 4 (GA4):** eventos estándar e-commerce (`view_item`, `add_to_cart`, `begin_checkout`, `purchase`).  
  * **Meta Pixel \+ Conversions API (CAPI):** enviar el evento **`purchase` desde el servidor** (deduplicado con `event_id` basado en `order_id`) **únicamente cuando el pago se confirma (`paid`)**, evitando contabilizar pedidos SINPE rechazados o duplicar conversiones al recargar la página de confirmación.

# **15\. Alcance 14 — Cumplimiento Legal y Tributario en Costa Rica (2026–2027)**

Diseño alineado con la normativa costarricense vigente y de próxima entrada en vigor, reduciendo riesgo legal y evitando refactorizaciones forzadas.

# **15.1 Defensa del Consumidor ([Ley N.° 7472 y su Reglamento](https://mycostaricalawyer.com/es/leyes-de-costa-rica/proteccion-al-consumidor/))**

* **Precio final transparente (art. 187 Reglamento):** mostrar siempre el precio final neto en colones (CRC) sin cargos ocultos ni desglose separado de IVA (por operar en Régimen Simplificado) y el desglose de transporte/entrega y cualquier otro cargo antes de confirmar la compra.  
* **Información previa y consentimiento válido (arts. 186 y 190 Reglamento):** publicar en español los datos de identificación y contacto del comercio, condiciones de pago, entrega, retracto, garantía y Términos y Condiciones con capacidad de **descargarlos o imprimirlos** antes de aceptar expresamente.  
* **Derecho de retracto en línea (art. 40 Ley / art. 75 Reglamento):** 8 días hábiles desde la compra para desistir en ventas en línea, devolviendo el producto sin uso y completo, con reembolso en un máximo de **8 días naturales** por el mismo medio de pago. Documentar excepciones aplicables (como piezas hechas a la medida o grabadas) y colocar **sellos o etiquetas de higiene/seguridad** (especialmente en aretes perforados) cuya integridad sea requisito para cambios o devoluciones.  
* **Garantía mínima (art. 43 Ley / arts. 47 y 50 Reglamento):** mínimo **30 días hábiles** desde la entrega (si Dan & San ofrece una garantía mayor por autenticidad de plata 925 o esmeralda, prevalece el plazo mayor). Incluir procedimiento escrito de diagnóstico y canales de ejecución.  
* **Plazo de entrega expreso (art. 194 Reglamento / art. 465 Código de Comercio):** publicar siempre el plazo estimado de entrega por zona; si se omite, la normativa entiende que debe cumplirse dentro de las **24 horas siguientes**.  
* **Canal gratuito y eficaz de reclamos (art. 195 Reglamento):** ofrecer un mecanismo claro, gratuito y accesible en el mismo sitio web (ej. correo dedicado y formulario/enlace de soporte). Las infracciones a la Ley N.° 7472 exponen a multas de **1 a 40 salarios base** (10 a 40 en incumplimientos de garantía).

# **15.2 Nueva [Ley N.° 10.946 — Gobernanza de los Servicios Digitales y Comercio Electrónico](https://kpmg.com/cr/es/insights/2026/06/newsflash-jun-30.html)**

Publicada en *La Gaceta* el **24 de junio de 2026**, con plazo de adaptación de 12 meses (**plenamente exigible en junio de 2027**). Aplica a todo comercio dirigido al público costarricense, incluidas MiPYMEs y ventas por redes o WhatsApp ([resumen normativo Ley de Comercio Electrónico CR](https://legalcentercr.com/ley-de-comercio-electronico-en-costa-rica/)):

* **Identificación del vendedor y precio real desglosado** visibles antes del pago.  
* **Prohibición de patrones oscuros (*dark patterns*):** nada de casillas premarcadas, suscripciones difíciles de cancelar, costos ocultos al final ni urgencia artificial engañosa.  
* **Comunicaciones comerciales identificadas:** todo correo de mercadeo debe identificarse claramente como tal (ej. publicidad, oferta o invitación) y facilitar la baja.  
* **Protección reforzada para menores de 13 años** en interfaces y campañas.  
* **Buena práctica complementaria de transparencia:** si en Fase 2 se habilitan reseñas de clientes o colaboraciones con creadoras/influencers, mostrar por igual reseñas positivas y negativas verificadas e identificar visiblemente cualquier canje o patrocinio comercial.

# **15.3 Protección de Datos ([Ley N.° 8968 — PRODHAB](https://egobytes.com/blog/proteccion-datos-costa-rica-ley-8968-prodhab))**

* Consentimiento informado y expreso antes de tratar datos personales (nombre, email, teléfono, dirección); informar finalidad exacta y garantizar derechos de acceso, rectificación y eliminación.  
* Casillas de marketing/newsletter **desmarcadas por defecto**, doble opt-in recomendado y política de retención de datos (no conservar comprobantes o datos personales indefinidamente sin justificación legal/contable).  
* Sanciones de hasta **30 salarios base** y posibles medidas cautelares o suspensión temporal de bases de datos.

# **15.4 Régimen de Tributación Simplificada (confirmado) y TRIBU-CR**

* **Encuadre y base legal:** Dan & San opera bajo el **Régimen de Tributación Simplificada**, regulado por la Ley N.° 6826 (Capítulo VIII), el [Decreto Ejecutivo N.° 43881-H](https://sinalevi.go.cr/ResultadosNormativa/Informacion?param1=98767&param2=147960&param3=1) (con fe de erratas de factores en *La Gaceta* N.° 37 del 28 de febrero de 2023\) y la reforma del Decreto Ejecutivo N.° 45209-H. La reventa de joyería en plata 925/esmeraldas, bolsos y zapatos terminados sin transformación se clasifica como **comercio minorista** (no como elaboración artesanal de bisutería, la cual excluye materiales preciosos).  
* **Límites oficiales 2026 y 2027:** con el salario base fijado en **₡462.200** para 2026 y confirmado para **2027** por el Consejo Superior del Poder Judicial ([salario base 2027 en Costa Rica](https://blog.alegra.com/costa-rica/salario-base-costa-rica/)), el comercio debe mantenerse dentro de:  
  * Compras anuales acumuladas (con IVA incluido, incluyendo compras exentas): **≤ 186 salarios base (₡85.969.200)**.  
  * Activos fijos: **≤ 350 salarios base (₡161.770.000)**.  
  * Empleados: **máximo 5 empleados** sin contar al dueño o representante legal (Ley N.° 10512; confirmar con el contador si aplica el tope de 6 en alguna categoría del Decreto 45209-H).  
  * Un único establecimiento abierto al público.  
* **Cálculo trimestral (comercio minorista — solo compras, sin salarios):** se suman las facturas de compra del trimestre (monto total con IVA incluido, incluidas las exentas), separadas por la tarifa de IVA que traían:  
  * **Impuesto sobre la Renta:** factor **1%** sobre el total de compras.  
  * **IVA simplificado:** factor **2%** para compras al 13%, **0,33%** para compras al 2% y **0,125%** para compras al 1% ([guía de factores del Régimen Simplificado](https://www.inboxfactura.com/blog/regimen-simplificado-base-y-factores)).  
  * El comercio **no cobra IVA** por línea a sus clientes y **no tiene derecho a crédito fiscal** del IVA pagado en compras.  
* **Comprobantes y Facturación Electrónica:** está **exento de emitir Factura Electrónica v4.4 obligatoria** (salvo inscripción voluntaria como *emisor receptor electrónico no confirmante*, conforme al [Reglamento de Comprobantes Electrónicos](https://sinalevi.go.cr/ResultadosNormativa/Informacion?param1=103206&param2=143152&param3=1&param4=)). Dan & San entrega su propio comprobante de venta sin desglose de IVA; si compra un contribuyente del Régimen General, se le suministran los datos necesarios para que emita su **Factura Electrónica de Compra** (gasto deducible en renta, sin crédito fiscal de IVA).  
* **Exención de retenciones en tarjetas:** los contribuyentes del Régimen Simplificado están excluidos de la [retención del 2% del Impuesto sobre las Utilidades sobre el 88% (1,76% efectivo)](https://siemprealdia.co/costa-rica/impuestos/retencion-del-2-en-operaciones-con-tarjetas-costa-rica/) y de la retención de IVA en pagos con tarjeta ([artículo 41 numeral 7 del reglamento de IVA](https://journal-latam.com/retencion-iva-pagos-con-tarjeta-costa-rica)). Verificar en cada liquidación de ONVO Pay que no se apliquen retenciones.  
* **Calendario en TRIBU-CR y sanciones:**  
  * **Declaración trimestral** (formularios **104, 105 y 153** en la Oficina Virtual de TRIBU-CR): dentro de los primeros **15 días naturales** de abril, julio, octubre y enero ([guía Régimen Simplificado 2026](https://blog.alegra.com/costa-rica/regimen-simplificado/)). El IV trimestre 2026 vence el **15 de enero de 2027**. Multa por no presentar a tiempo: medio salario base (**₡231.100**), aunque el monto a pagar sea cero.  
  * **Declaración Informativa 270 (operaciones sin comprobante electrónico, ej. comisiones o intereses bancarios):** aplica también a contribuyentes del Régimen Simplificado cuando existan operaciones a reportar ([cambios tributarios TRIBU-CR](https://siemprealdia.co/costa-rica/impuestos/cambios-en-declaraciones-tributarias-con-tribu-cr/)). Los meses de enero a diciembre 2026 pueden presentarse hasta el **25 de enero de 2027** sin sanción; desde **2027** pasa a ser mensual dentro de los primeros 25 días naturales del mes siguiente (solo en meses con movimientos reportables).  
  * **Impuesto a las Personas Jurídicas** (únicamente si opera como sociedad y no cuenta con inscripción PYME vigente ante el MEIC): vencimiento anual en enero.  
* **Preparación para crecimiento futuro:** mantener `tax_regime = 'simplified'` configurable en BD y `customer_id_number` como `TEXT` alfanumérico (Decreto N.° 44648-MJ) para facilitar una eventual transición a Régimen General y Facturación Electrónica v4.4 solo si en el futuro se supera el tope anual de ₡85.969.200 o se abre más de un establecimiento físico.

# **16\. Alcance 15 — Operación Comercial, Logística y Postventa**

* **Envíos en dos velocidades:**  
  * Cobertura nacional mediante **Correos de Costa Rica** (tarifa plana o por peso/zona configurable en admin).  
  * Opción de mensajería privada dentro de la GAM para entregas rápidas o piezas delicadas de alto valor.  
* **Empaque discreto y control de calidad:** utilizar **empaque exterior neutro** (sin revelar "joyería", "plata" ni "esmeraldas" en la caja o etiqueta externa). Para pedidos de ticket alto, tomar una foto interna rápida del pedido armado (pieza, estuche, paño, certificado y dedicatoria) antes de sellar el paquete como respaldo ante reclamos.  
* **Política de cambio de talla (zapatos y futura ropa):** priorizar un flujo ágil de **cambio de talla** (además del derecho legal aplicable) para retener la venta sin fricción.  
* **Experiencia de unboxing:** estuche de presentación, bolsa protectora/antihumedad, paño limpiador para plata 925 y tarjeta de cuidados/garantía (con certificado físico o QR cuando la pieza incluya esmeralda certificada).

# **17\. Priorización y Hoja de Ruta: Día 1 (MVP) vs. Fase 2**

| Fase | Qué implementar | Por qué importa |
| :---- | :---- | :---- |
| **Día 1 (MVP Imprescindible)** | Reservas atómicas (`FOR UPDATE`) con TTL diferenciados (ONVO 15–30 min / SINPE 2 h) \+ Job cron (`pg_cron`/Cloudflare) \+ tabla `webhook_events` idempotente | Evita sobreventa en piezas únicas de joyería, cobros duplicados y stock congelado |
| **Día 1 (MVP Imprescindible)** | `updateTag` en Server Actions \+ `revalidateTag(tag, 'max')` / `{ expire: 0 }` en webhook de ONVO Pay y snapshots inmutables en `order_items` | Mantiene el stock exacto en Route Handlers (Next.js 16\) y blinda la contabilidad histórica |
| **Día 1 (MVP Imprescindible)** | Bucket privado `receipts` con Signed URLs \+ `bank_reference` único \+ Cloudflare Turnstile \+ rate limiting \+ cédula como `TEXT` | Previene comprobantes duplicados/editados, ataques de reserva falsa y mantiene compatibilidad con Decreto 44648-MJ |
| **Día 1 (MVP Imprescindible)** | Estándar de 4 fotos con escala real, guía de largos de cadena, tabla EU/US/cm, capacidad de bolsos y opción de tarjeta de regalo | Eleva la conversión y reduce devoluciones por tamaño o calce |
| **Día 1 (MVP Imprescindible)** | T\&C descargables (retracto 8 días hábiles, garantía 30 días hábiles, plazo de entrega expreso), casillas sin premarcar, canal de reclamos, SPF/DKIM/DMARC en subdominio, precios netos sin desglose de IVA \+ exención de retenciones ISU/IVA confirmada con ONVO Pay \+ aviso de tope ₡100.000 SMS/WhatsApp en SINPE Móvil \+ monitor de compras trimestrales y alerta de ₡85.969.200 en admin | Cumple Ley 7472 y Ley 8968, prepara para Ley 10.946 (junio 2027\) y protege entregabilidad de correo |
| **Día 1 (MVP Imprescindible)** | Enlace de seguimiento público con token firmado \+ GA4 \+ Meta Pixel/CAPI (`purchase` server-side) \+ WhatsApp contextual prellenado | Da tranquilidad al comprador invitado y permite medir retorno real de campañas |
| **Fase 2 (Con tracción)** | Videos cortos (5–8 s, luz natural) en fichas de joyería \+ opciones de cuotas/Tasa Cero según volumen | Incrementa el ticket promedio en piezas finas de esmeralda y bolsos |
| **Fase 2 (Con tracción)** | Reseñas verificadas post-compra (abiertas por igual a positivas y negativas) | Genera prueba social con transparencia comercial |
| **Fase 2 (Con tracción)** | Integración del adapter `sinpe_api` \+ preparación de Factura Electrónica v4.4 únicamente en caso de eventual traslado a Régimen General (compras \> ₡85.969.200/año o segundo local) \+ activación de línea `/ropa` | Automatiza conciliación y facturación al escalar volumen sin reescribir el núcleo |

# **18\. Checklist de Validación Pre-Lanzamiento**

* Pruebas de concurrencia en PostgreSQL: dos checkouts simultáneos sobre una variante con `available_quantity = 1` solo permiten una reserva exitosa.  
* Pruebas de TTL y cron: expiración automática en ONVO Pay (15–30 min) y SINPE sin comprobante (2 h) libera `reserved_quantity` correctamente y queda auditada en `inventory_movements`.  
* Prueba de idempotencia: reenviar el mismo webhook de ONVO Pay dos veces no descuenta stock ni envía doble correo ni duplica el evento `purchase` en Meta CAPI.  
* Prueba de caché Next.js 16: al agotarse la última unidad vía webhook (Route Handler), la página de producto y la categoría reflejan "Agotado" sin error de `updateTag`.  
* Prueba de seguridad SINPE: verificar que el bucket `receipts` niega acceso anónimo y que repetir el mismo `bank_reference` en dos pedidos es rechazado por la base de datos.  
* Prueba de entregabilidad de correo: confirmación, aprobación, rechazo y despacho pasan SPF, DKIM y DMARC (pruebas en Gmail y Outlook/Hotmail).  
* Revisión legal/comercial: precios en CRC sin línea separada de IVA, plazo de entrega visible, T\&C descargables en español, sellos de higiene definidos para aretes, casillas de consentimiento desmarcadas por defecto, canal de reclamos activo, comprobante simplificado con bloque opcional para datos de Factura Electrónica de Compra, aviso de límite ₡100.000/₡500.000 en instrucciones SINPE Móvil.  
* Revisión SEO: `/producto/[slug]` inmutable con canonical y `Product` schema en CRC, `BreadcrumbList` basado en `is_primary = true`, `sitemap.xml` respetando `status` e `is_indexable`, y enlaces internos priorizados hacia Joyería.  
* **Revisión tributaria (Régimen Simplificado):** confirmación escrita de ONVO Pay de no aplicar retención ISU (1,76%) ni IVA en liquidaciones; parametrización de alertas del monitor de compras trimestrales por tarifa (13%, 2%, 1%, exentas) y control del vencimiento del **15 de enero de 2027** (IV trimestre 2026\) y **25 de enero de 2027** (Declaración 270 de 2026 si aplica).

