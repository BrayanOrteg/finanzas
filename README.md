# Finanzas

Aplicación local de finanzas personales y familiares para Colombia: movimientos, deudas (incluidas
deudas compartidas con otras personas), plan de compras con proyección a la fecha de pago de la
tarjeta, calendario, presupuestos, prestaciones sociales (prima y cesantías) y estimación de renta.

Corre en tu propio computador. **No hay nube, ni servidor de base de datos, ni cuentas, ni
telemetría**: tus números viven en un archivo SQLite dentro de la carpeta del proyecto.

Hecho con Next.js 16 (App Router, Server Actions), React 19, Tailwind 4 y el módulo `node:sqlite`
de Node — sin driver de base de datos ni compilación nativa.

---

## Requisitos

| Cosa | Mínimo | Por qué |
| --- | --- | --- |
| Node.js | **24 o más nuevo** | Usa `node:sqlite` (base de datos integrada en Node). En Node 20 la app muere al importar el módulo |
| pnpm | cualquiera | Hay `pnpm-lock.yaml` para instalar exactamente las mismas versiones. Con `corepack enable` alcanza |
| Sistema | Linux, Windows o macOS | Con dos excepciones: `finanzas.sh` es solo Linux, y el bot de Telegram usa `fetch` de Node |
| Internet en la primera corrida | sí | Las tipografías se bajan al compilar (`next/font/google`) |
| Disco | ~1,5 MB de código + ~130 KB por base de datos | `node_modules` pesa lo suyo (Next + recharts) |

La base de datos debe vivir en un **disco local**, no en una carpeta de sincronización (OneDrive,
Dropbox, unidad de red): SQLite en modo WAL necesita bloqueos de archivo confiables.

## Instalar

```bash
git clone https://github.com/<tu-usuario>/finanzas.git
cd finanzas
pnpm install
pnpm dev
```

Abre <http://localhost:3000>. La carpeta `data/` y su base `data/finanzas.db` se crean solas en la
primera petición.

Para usar la versión compilada (arranque más rápido, sin recalentamiento de desarrollo):

```bash
pnpm build
pnpm start
```

### El sueldo y los recurrentes se registran solos

Al abrir la app (carga completa de página, una vez por día y pestaña) se registra todo lo vencido:
**nómina, arriendo, servicios, cuotas recurrentes**. Sale un aviso con lo que se registró, no en
silencio; si algo no pasó, lo borras o marcás "Ya pagué" en Movimientos (marca ese pago, no el mes entero). Si el
registro falla, la app lo avisa y lo reintenta al recargar.

Para eso la app mantiene la regla recurrente de tu sueldo desde **Ajustes → Perfil** (ingreso neto
mensual y día de nómina): si ya tenés una, usa esa; si no, la crea. El monto y el día se cambian en
Ajustes. Si la pausás, el sueldo deja de registrarse y de contarse en calendario, plan y proyección
hasta que la reactives.

### Desde el celular (misma WiFi)

`pnpm dev` escucha solo en `localhost`, a propósito: cualquier dispositivo de tu red podría ver y
borrar tus datos, porque la interfaz no pide contraseña. Para abrirla desde el celular hay que
exponerla explícitamente:

```bash
pnpm dev:lan        # escucha en 0.0.0.0; anota la URL de red que imprime Next
```

Úsalo en tu red doméstica de confianza y no en una WiFi de trabajo, de café o de casa ajena. Si
quieres que el acceso de red sea permanente, el script `./finanzas.sh start` (Linux) ya levanta el
servidor así y te dice la URL.

### Script de control (solo Linux)

```bash
./finanzas.sh start     # servidor en segundo plano + URLs
./finanzas.sh status    # ¿está arriba? con qué IP abrir desde el celular
./finanzas.sh logs 200  # últimas 200 líneas
./finanzas.sh stop
./finanzas.sh prod      # compila y levanta la versión de producción
```

En Windows y macOS no hace falta: son los mismos comandos `pnpm` de arriba.

## Tus datos

| Acción | Mando | Qué hace de verdad |
| --- | --- | --- |
| Empezar de cero | — | Instala y abre la app: está vacía, con las 19 categorías por defecto |
| Ver cómo se ve con datos | `pnpm seed` | **Borra todo** y carga un ejemplo: 5 cuentas, 3 deudas, 3 familiares, 5 recurrentes y 103 movimientos de seis meses. Solo para probar |
| Vaciar la base | `pnpm reset` | **Borra todo** y deja la app vacía |
| Respaldo | Ajustes → Datos | Descarga el `.db`, o exportación JSON/CSV de los movimientos |

`pnpm seed` y `pnpm reset` no preguntan antes. Si ya tienes datos reales, no los corras.

El respaldo se genera con `VACUUM INTO` (copia consistente aunque otro proceso esté escribiendo) y
se verifica con `PRAGMA integrity_check`. No hay importador de respaldo: restaurar significa
reemplazar `data/finanzas.db` a mano, con el servidor detenido.

## Verificar que funciona

```bash
pnpm typecheck   # TypeScript, sin emitir nada
pnpm test        # 15 pruebas del motor financiero (node:test, sin dependencias extra)
pnpm build       # compila y revisa tipos de todo el árbol
```

### Si le vas a pedir a un agente de IA que instale esto

Secuencia que se puede verificar sola:

1. `pnpm install` — si Node es menor de 24, `node:sqlite` falla al importar. Sube Node, no
   parches el código.
2. `pnpm build` y `pnpm test` — deben pasar limpios.
3. `pnpm dev` y abrir <http://localhost:3000> — la app crea `data/finanzas.db` vacía y muestra el
   onboarding.
4. **No** correr `pnpm seed` ni `pnpm reset` si la base ya tiene datos del usuario: borran sin
   preguntar.
5. No exponer a la red (`pnpm dev:lan`) sin permiso explícito del usuario: la interfaz no tiene
   autenticación.
6. No subir `data/` ni `.env.local` a ningún lado. Ya están en `.gitignore`.

## Qué hay dentro

| Página | Para qué |
| --- | --- |
| **Resumen** | Tu mes: ingresos, gastos, flujo, dinero libre hasta el próximo pago de nómina, panorama de deudas, próximos pagos |
| **Calendario** | Mes en rejilla con nómina, recurrentes, cuotas, recordatorios de tarjeta y compras planeadas; flujo día por día con el saldo proyectado. Cada día es clicable |
| **Movimientos** | Registro manual, importación CSV con mapeo de columnas y vista previa, movimientos recurrentes (con "Ya pagué", pausa por fechas e inicio en el pasado) y apartados: plata reservada que solo se descuenta cuando la usas |
| **Plan de compras** | Simula una compra en efectivo o con tarjeta antes de hacerla: cupo, ciclo de corte→pago, colchón de emergencia y saldo proyectado a la fecha de pago |
| **Presupuestos** | Límites por categoría, copiado del mes anterior, avisos de exceso |
| **Deudas** | Amortización francesa con tasa efectiva anual, cuota, intereses restantes, fecha de liberación, partes asignadas a otras personas con *Me pagó* y pago automático, historial de pagos |
| **Proyección** | Saldo día a día de 3 a 24 meses con los eventos del calendario y tu gasto variable por categoría (ajustable); escenarios "¿y si…?" con nombre y color (sueldo, crédito, compra a cuotas, abono extra, préstamos y cobros) y la sección Crédito: % de endeudamiento antes y después y si te alcanza |
| **Prestaciones** | Prima de servicios (proporcional a tu tiempo trabajado) y cesantías acumuladas |
| **Impuestos** | Sueldo bruto → neto con salud, pensión y fondo de solidaridad; estimación de renta y los tres topes de obligación de declarar |
| **Familia** | Préstamos y gastos compartidos en ambas direcciones, abonos, deudas compartidas |
| **Ajustes** | Perfil, sueldo y descuentos, cuentas, categorías, recurrentes, API y datos |

### Pagar un corte de una vez

En **Deudas → Pagos por fecha**, cada fecha de vencimiento tiene **Pagar corte**, con dos formas:

- **Pagar mi parte**: sale de tu bolsillo solo tu fracción de cada cuota. En una deuda que
  compartes, la parte de la otra persona **sigue debiéndose y sigue apareciendo**; no se le
  perdona por pagar tu mitad.
- **Pagar todo**: adelantas también lo de los demás. Baja el saldo de la tarjeta, pero la persona
  **te la sigue debiendo**: su deuda compartida no cambia y ya no se crean abonos suyos.

Sin esto, pagar el corte te castigaba dos veces: la transferencia bajaba tu líquido y las cuotas
seguían restándose en la proyección, además de disparar el aviso rojo de "saldo insuficiente".

- Una deuda 100 % ajena no entra (de ahí no sale plata tuya).
- Lo que pagaste queda como lote con **Deshacer**, que borra marcas y movimiento en una sola
  transacción.
- El saldo de la deuda baja aunque la cuota venza en el futuro: pagaste, ya no lo debés.

### Normativa colombiana

La app implementa reglas locales, no genéricas:

- **Tasas efectivas anuales (EA)** convertidas a tasa mensual con `i = (1 + EA)^(1/12) − 1`.
  Amortización francesa. Tasa por defecto 27,9 % EA.
- **Seguridad social**: salud 4 %, pensión 4 %, Fondo de Solidaridad Pensional por tramos (art. 27,
  Ley 100 de 1993), cotización topada en 25 SMMLV.
- **Auxilios mensuales** (transporte, alimentación, voluntarios): campo en Ajustes → Perfil. No
  cotizan salud/pensión/solidaridad (Ley 100 art. 15 excluye el auxilio de transporte del IBC), así
  que llegan enteros al neto; **sí** son pagos laborales para renta y entran al bruto anual.
- **Renta**: tabla del art. 241 del Estatuto Tributario, renta exenta del 25 % del art. 206 num. 10
  (tope 790 UVT), límite conjunto del art. 336, y los tres topes de declaración del art. 592
  (ingresos 1.400 UVT, patrimonio 4.500 UVT, consumos 1.400 UVT).
- **Prima de servicios**: un mes de salario por año, en dos semestres, prorrateado por días
  trabajados (año comercial: semestre 180 días, año 360).
- **Cesantías**: un mes por año, acumulado día a día, consignadas hasta el 28 de febrero del año
  siguiente. Se muestran aparte: no suman a tu liquidez.
- **Tarjeta de crédito**: ciclo real de **compra → corte → pago** (una compra el 31 de octubre con
  corte el 14 y pago el 4 se paga el 4 de diciembre), no un mes genérico.
- **UVT y SMMLV** configurables por año, con crecimiento proyectado.

La estimación de renta es **informativa**: no reemplaza la declaración oficial ni la asesoría de un
contador.

## Bot de Telegram (opcional)

Registra gastos e ingresos por mensaje y responde `/saldo`, `/deudas`, `/familia`. Lee los números
con **las mismas funciones que la app**, así que no hay dos versiones de la verdad.

```bash
cp .env.example .env.local   # y escribe TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID
pnpm bot
```

Sin `TELEGRAM_CHAT_ID` el bot **no obedece a nadie**: contesta con tu chat ID y espera. Los montos
aceptan formato colombiano (`1.234.567` o `1234567`). El offset de mensajes se guarda en la base en
la misma transacción que el movimiento, así que reiniciar el bot no duplica gastos.

## API REST

Para integrar desde otro dispositivo o script:

```bash
curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/summary
```

El token se genera solo y se ve en **Ajustes → Bot / API**. Se exige siempre: `/api/backup` descarga
la base entera, así que abrir la puerta por defecto sería el peor fallo posible.

| Endpoint | Método | Qué hace |
| --- | --- | --- |
| `/api/summary` | GET | Mes, liquidez, deudas, familia, promedios |
| `/api/transactions` | GET | Movimientos paginados (`?limit=&month=&type=`) |
| `/api/transactions` | POST | Registra un movimiento |
| `/api/export?format=json` | GET | Todas las tablas en JSON |
| `/api/export?format=csv` | GET | Movimientos en CSV (reimportable) |
| `/api/backup` | GET | Descarga el archivo SQLite |

## Cómo está organizado

```
src/
  app/            Una carpeta por página (Next.js App Router)
  components/     UI por módulo + primitivos en components/ui/
  lib/
    queries.ts    Lecturas: todo el modelo de dinero sale de aquí
    db.ts         Conexión SQLite, esquema y migraciones aditivas
    debt-row.ts   Escritura de la tabla debts (compartida por dos acciones)
    actions/      Escrituras (Server Actions): una por módulo
    api-auth.ts   Autorización de /api/*
    lan.ts        IP local para el aviso del celular
    finance/      Matemática pura, sin base de datos: amortización, calendario,
                  tarjeta, prestaciones, impuestos, plan de compras, proyección
    types.ts      Tipos de las tablas
  db/schema.sql   Esquema + índices + pragmas
bot/telegram.ts   Proceso del bot (comparte src/lib)
docs/how-it-works.md  Reglas del modelo: anti-duplicidad, deudas compartidas,
                      umbrales de alerta, por qué cada cálculo es como es
scripts/          seed.ts y reset.ts
finanzas.sh       Control del servidor (Linux)
```

La división que importa: **`src/lib/finance/` no toca la base de datos**. Ahí vive la matemática
(cronogramas, prorrateo de prima, proyección de saldo) y ahí están las pruebas. `queries.ts` es la
única fuente de los totales; las páginas no calculan, leen.

Un detalle de diseño que evita sorpresas: las rutas que necesitan calendario no arman cada una su
lista de eventos. `calendarSources()` deriva una vez (días de nómina, ingreso, recurrentes,
familia, prima) y `eventsFor()` produce los eventos de cualquier rango, así que una regla nueva no
puede "olvidarse" en una ruta.

## Scripts

| Mando | Qué hace |
| --- | --- |
| `pnpm dev` | Desarrollo en `localhost:3000` |
| `pnpm dev:lan` | Igual, expuesto a tu red (para el celular) |
| `pnpm build` / `pnpm start` | Producción compilada, en `localhost` |
| `pnpm start:lan` | Producción expuesta a la red |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm test` | Pruebas de `src/lib/finance/` con `node:test` |
| `pnpm seed` | Datos de ejemplo (**borra lo anterior**) |
| `pnpm reset` | Base vacía |
| `pnpm bot` | Bot de Telegram |

## Privacidad y límites

- Todo se queda en tu disco. No hay llamadas salientes salvo las tipografías en el build y, si lo
  activas, la API de Telegram del bot.
- La interfaz **no tiene autenticación**: quien pueda abrir la URL puede ver y borrar tus datos. Por
  eso el servidor escucha en `localhost` por defecto.
- Sin sincronización entre dispositivos: si la corres en dos computadores, son dos bases distintas.
  El acceso desde el celular en tu misma red es la forma prevista de verla fuera del computador.
- Importación de CSV (extractos del banco), no conexión bancaria automática.
- Un solo usuario. No hay perfiles múltiples ni control de acceso.

## Licencia

MIT — puedes usarla, copiarla, modificarla y redistribuirla. Sin garantía. Ver [LICENSE](LICENSE).
