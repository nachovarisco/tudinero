# Fluo

Aplicación privada para administración personal de finanzas. Incluye dashboard, historial, cuentas, inversiones y registro manual, desarrollada con Next.js App Router, TypeScript y Tailwind CSS.

## Estado de la aplicación

- Interfaz mobile-first y responsive.
- Modo claro y oscuro persistente.
- Navegación inferior en iPhone y lateral en escritorio.
- Datos demo claramente identificados dentro de la interfaz.
- Formulario manual funcional de demostración.
- Preparación visual para lenguaje natural e IA.
- Esquema SQL inicial para Supabase con RLS.
- Manifest y service worker para instalación PWA.
- Datos reales y autenticación con Supabase. Cotizaciones públicas de referencia para criptomonedas y dólar argentino.

## Onboarding y registro de gastos

- En `/onboarding` podés elegir un objetivo con un toque antes de crear un usuario o entrar a la demo. Después de iniciar sesión por primera vez, `/onboarding/configurar` pide una primera cuenta y te lleva a registrar un gasto. Podés dejar el saldo inicial en cero.
- Desde Inicio, **Personalizar mi resumen** permite cambiar el objetivo y ajustar la rutina de registro. Los cambios se guardan con el perfil o en este navegador en la demo. Las carteras se crean desde **Inversiones**.
- En `/registrar` podés cargar el importe y guardar con la última cuenta usada. Tocá la línea de la cuenta para cambiar categoría, cuenta, detalle o fecha. **Escribir o dictar un gasto** prepara el importe y el concepto de una frase como «Café 2800» para que los revises antes de guardar.
- Los gastos del modo demostración se guardan en el navegador y aparecen en el historial de la demo.

## Ejecutar localmente

Requisitos: Node.js 20 o superior y npm.

```powers
npm install
npm run dev
```

Abrir http://localhost:3000.

## Configuración de Supabase

1. Crear un proyecto en https://supabase.com.
2. Para un proyecto nuevo, ejecutar en orden desde el SQL Editor:
   - `supabase/migrations/20261129_setup_from_zero.sql`
   - `supabase/migrations/20261129_investment_portfolios.sql`
   - `supabase/migrations/20261201_edit_investment_operations.sql`
   - `supabase/migrations/20261203_personalization_and_opening_positions.sql`
   - `supabase/migrations/20261203150000_account_and_portfolio_management.sql`
3. Copiar `.env.example` a `.env.local`.
4. Completar `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
5. Habilitar Email/Password en Authentication → Providers.
6. Configurar Redirect URLs para desarrollo y producción.

Si el proyecto tiene el esquema base pero todavía no tiene edición de inversiones, ejecutá `20261129_investment_portfolios.sql`, `20261201_edit_investment_operations.sql` y por último la migración del 3 de diciembre.

Para actualizar una instalación que ya tiene la edición de inversiones, aplicá únicamente `20261203_personalization_and_opening_positions.sql`. Esa migración reemplaza las funciones de registro y edición, por lo que los scripts anteriores se aplican antes.

Si ya aplicaste la migración de personalización y posiciones iniciales, para habilitar el menú de gestión aplicá `20261203150000_account_and_portfolio_management.sql`.

La clave anon de Supabase puede exponerse al navegador. Nunca colocar claves `service_role` ni secretos de OpenAI en variables públicas.

## PWA en iPhone

El proyecto incluye manifest, iconos PNG de 192 px y 512 px, service worker y metadatos Apple.

1. Publicar la aplicación mediante HTTPS, por ejemplo con Vercel.
2. Abrirla en Safari.
3. Pulsar Compartir → Agregar a pantalla de inicio.

Para abrir el registro desde un widget del iPhone, creá un atajo con la acción **Abrir URLs** y la URL pública de Fluo terminada en `/registrar`. Después agregá el widget **Atajos** y elegí ese atajo.

## Verificaciones

```powershell
npm test
npm run lint
npm run build
```

## Prueba privada

Antes de compartir la versión de Vercel, probala con dos usuarios distintos y datos de prueba. Verificá que cada persona vea solo sus propias cuentas, movimientos, inversiones y exportaciones. Probá el alta, la confirmación de correo, la recuperación de contraseña y el ingreso desde el celular. Si usás el servicio predeterminado de Supabase, configurá un servidor SMTP propio para llegar a usuarios externos al equipo del proyecto. [Documentación de Supabase](https://supabase.com/docs/guides/auth/auth-smtp)

Para verificar el saldo, empezá con $10.000 en una cuenta y $0 en otra. Registrá un gasto de $1.200, un ingreso de $3.000 y una transferencia de $2.000 a la segunda cuenta. Los saldos deben quedar en $9.800 y $2.000. Si editás la transferencia a $2.500, deben pasar a $9.300 y $2.500. El total se mantiene en $11.800. Exportá Movimientos y verificá que el CSV refleje ambas cuentas y ambos importes.

Durante el mes de prueba, conciliá una cuenta por semana con el saldo real y usá **Inicio → Cierre semanal** para comparar los gastos registrados con los mismos días de la semana anterior. Anotá qué movimiento costó registrar, cuál hubo que corregir y cualquier diferencia de saldo. Al guardar un problema, alcanza con la pantalla, los pasos y el resultado esperado.

## Cotizaciones públicas

- Criptomonedas: CoinGecko Demo, con respaldo público de Binance para BTC/USD.
- Dólar argentino: DolarAPI público para dólar oficial y blue.
- Caché bajo demanda: 300 segundos en las consultas públicas.
- El sistema permite ingreso manual si el proveedor falla.
- Las cotizaciones deben mostrarse como referencia y no sustituir el precio real registrado por el usuario.
- BYMA/Open Data no está integrado hasta verificar disponibilidad y condiciones de uso.

## Operaciones de inversión

Desde **Registrar inversión** podés cargar una posición que ya tenías, una compra o una venta. La posición inicial lleva cantidad y costo promedio. Se guarda en inversiones sin crear un movimiento de efectivo. Las compras y ventas nuevas calculan el importe con cantidad, precio y comisión. Las operaciones anteriores conservan el importe de su comprobante.

La cartera calcula el costo promedio por activo, cartera y moneda. Al editar, el sistema comprueba que las ventas conserven respaldo de unidades en sus fechas. El flujo guarda los movimientos y las operaciones de compra o venta en una sola transacción.

## Segunda etapa · Fase 1

- **Auditoría.** Antes de los cambios, el flujo de inversiones tenía ocho pantallas, ingresaba manualmente el débito y agrupaba el costo por símbolo. Cuentas y Registro de gastos ya tenían sus propios flujos. El cierre semanal y el CSV de movimientos ya estaban disponibles.
- **Personalización.** En **Configuración → Personalizá tu Fluo** podés ocultar Inversiones y decidir por separado si su costo integra el patrimonio registrado. Las preferencias reales se guardan en el perfil. La demo usa el almacenamiento del navegador. Los movimientos de efectivo vinculados siguen en el historial.
- **Patrimonio registrado.** Suma saldos de cuentas y, según tu preferencia, el costo de las posiciones vigentes. El saldo disponible usa solo cuentas activas. ARS y USD se muestran por separado. Cuando Inversiones está oculto se evita consultar cotizaciones. Para incluirla en el patrimonio alcanza con consultar cantidades y costos.
- **Verificación.** `npm test`, `npm run lint` y `npm run build`. La prueba SQL en `supabase/tests/personalization_and_opening_positions.sql` usa dos usuarios ficticios en una base aislada. Verifica apertura, compras, ventas, reintentos, edición, saldos y aislamiento. La migración también se probó dos veces sobre un esquema con una compra previa y su movimiento vinculado.
- **Pendientes de aceptación.** Aplicar la migración en un entorno autorizado y probar el flujo con usuarios de prueba en Safari y con la PWA del iPhone. Los otros módulos pueden guardar preferencias para cuando estén disponibles. Compromisos, conciliación, presupuesto diario y privacidad corresponden a la fase 2. Planificación, análisis y herramientas avanzadas corresponden a las fases 3 y 4.

## Gestión de cuentas y portfolios

En ambos módulos, el menú de tres puntos reúne edición, archivado y eliminación. Un portfolio permite editar nombre y descripción. Las cuentas también pueden ajustar su saldo mediante un movimiento «Ajuste», por la diferencia respecto del saldo que muestra Fluo.

Una cuenta archivada conserva su saldo en el patrimonio y sale del saldo disponible y de los selectores de nuevos movimientos. Un portfolio archivado conserva sus operaciones y posiciones. Podés reactivar ambos desde la lista de archivados.

La eliminación se confirma y solo se permite sin saldo ni historial. Las referencias de inversiones quedan protegidas en la base. El ajuste usa una clave de idempotencia y comprueba que el saldo no haya cambiado antes de guardar. La prueba SQL en `supabase/tests/account_and_portfolio_management.sql` comprueba ambos flujos con usuarios ficticios.

## Próximas etapas funcionales

- Aplicar y probar las migraciones contra Supabase real.
- Cargar cuentas reales y probar todos los tipos de movimiento.
- Verificar RLS con dos usuarios distintos.
- Revisar BYMA/Open Data para activos argentinos.
- Agregar exportación Excel además de CSV si se necesita una plantilla más compleja.
- Integrar IA únicamente como una etapa posterior y separada.
