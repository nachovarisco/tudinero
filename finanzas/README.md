# Mis Finanzas

Aplicación privada para administración personal de finanzas. Incluye dashboard, historial, cuentas, inversiones y registro manual, desarrollada con Next.js App Router, TypeScript y Tailwind CSS.

## Estado de la etapa 1

- Interfaz mobile-first y responsive.
- Modo claro y oscuro persistente.
- Navegación inferior en iPhone y lateral en escritorio.
- Datos demo claramente identificados dentro de la interfaz.
- Formulario manual funcional de demostración.
- Preparación visual para lenguaje natural e IA.
- Esquema SQL inicial para Supabase con RLS.
- Manifest y service worker para instalación PWA.
- Sin integración real de Supabase, OpenAI, bancos ni cotizaciones.

## Onboarding y registro de gastos

- En `/onboarding`, tres preguntas definen qué cifra aparece primero en el resumen, qué acción conviene hacer al empezar y qué rutina de registro quiere seguir la persona. Las respuestas se guardan con el perfil o en este navegador si se continúa sin cuenta.
- Al entrar por primera vez con una cuenta de usuario, `/onboarding/configurar` permite agregar las cuentas donde se usa o se va a guardar la plata. El saldo inicial puede quedar en cero. Las carteras de inversión se pueden configurar ahí o más adelante.
- En `/registrar` se carga importe, categoría y cuenta. Si falta una cuenta para un movimiento real, se puede agregar en el mismo flujo y retomar la carga con los datos ya ingresados.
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
3. Copiar `.env.example` a `.env.local`.
4. Completar `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
5. Habilitar Email/Password en Authentication → Providers.
6. Configurar Redirect URLs para desarrollo y producción.

Si el proyecto ya tiene el esquema base y las carteras, volvé a ejecutar `20261129_investment_portfolios.sql` para actualizar el registro y luego aplicá `20261201_edit_investment_operations.sql`.

La clave anon de Supabase puede exponerse al navegador. Nunca colocar claves `service_role` ni secretos de OpenAI en variables públicas.

## PWA en iPhone

El proyecto incluye manifest, icono SVG, service worker y metadatos Apple. Recomendación: reemplazar `icon.svg` por iconos PNG de 192 px y 512 px antes de publicar en tiendas o usar la instalación avanzada de iOS.

1. Publicar la aplicación mediante HTTPS, por ejemplo con Vercel.
2. Abrirla en Safari.
3. Pulsar Compartir → Agregar a pantalla de inicio.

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

Desde Inversiones → Operaciones se pueden editar las compras y ventas que tienen un movimiento de cuenta vinculado. Historial también ofrece un acceso directo a cada operación. El importe en cuenta se ingresa como figura en el comprobante. Al guardar, Supabase actualiza la operación y el movimiento en una misma transacción.

## Próximas etapas funcionales

- Aplicar y probar las migraciones contra Supabase real.
- Cargar cuentas reales y probar todos los tipos de movimiento.
- Verificar RLS con dos usuarios distintos.
- Revisar BYMA/Open Data para activos argentinos.
- Agregar exportación Excel además de CSV si se necesita una plantilla más compleja.
- Integrar IA únicamente como una etapa posterior y separada.
