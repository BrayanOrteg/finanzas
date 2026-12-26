# Finanzas · cómo funciona el modelo

> Guía interna de reglas: duplicados, deudas compartidas, ciclos de tarjeta,
> prestaciones y normativa colombiana. Para instalar y usar la app, mira el
> [README](../README.md).

App local de finanzas personales para Colombia (COP). Todo vive en tu computador:
una base de datos SQLite en `data/finanzas.db`, sin nube, sin cuentas y sin telemetría.

## Qué incluye

- **Resumen**: ingresos, gastos, flujo del mes, presupuesto vs. real, panorama de deudas,
  saldo familiar y proyección a 6 meses. Incluye el dinero libre hasta el próximo pago de
  nómina y la lista de los próximos pagos con fecha. En *Dinero disponible* hay un
  **"ver desglose"** que muestra el saldo de cada cuenta y las obligaciones que restan hasta
  la nómina.
- **Calendario**: mes en rejilla con nómina, recurrentes, cuotas de deuda, recordatorios de
  tarjeta y compras planeadas, más un flujo de caja día por día con el saldo proyectado y
  el día más crítico. **Cada día es clicable**: abre un popup con todos los eventos de esa
  fecha (incluidos los "+N más"), el saldo proyectado del día y un botón para registrar un
  movimiento con esa fecha.
- **Plan de compras**: simulas una compra en efectivo o con tarjeta y la app evalúa si te
  alcanza hoy, si te queda colchón de emergencia, cuánto ocupa de tu dinero libre mensual y
  en qué fecha conviene hacerla. Con tarjeta calcula el ciclo de corte, la fecha límite de
  pago y el plan de cuotas. Además proyecta **con cuánta plata quedarías en la fecha de
  pago** (o de compra): suma tu sueldo, los pagos recurrentes y las cuotas de deuda hasta
  esa fecha y resta la cuota de esta compra.
- **Movimientos**: registro manual, importación CSV (con mapeo de columnas, vista previa y
  deduplicación; un año de dos dígitos se lee 19xx desde el 70 y 20xx antes: "31/12/99" es 1999), filtros, edición, borrado y movimientos recurrentes.
  - **"Ya pagué"** marca el **próximo pago** de un recurrente (si es de este mes o ya pasó) como
    hecho por fuera: esa fecha no se cuenta en el calendario ni en la proyección y no se
    registra. Las demás fechas siguen igual: en uno semanal solo se salta esa semana, no el
    mes. "Deshacer" la vuelve a contar. Si cambias la fecha o la frecuencia, la marca se quita.
  - **"Registrar ahora"** registra el próximo pago. No funciona si el recurrente está en
    pausa, si ese pago cae en la pausa, si ya terminó o si ese pago está marcado como pagado.
    Si era el último antes de la fecha de fin, el recurrente termina.
  - **Inicio en el pasado**: al crear un recurrente con fecha de inicio anterior a hoy, empieza
    desde hoy (si hoy toca, se registra hoy). Para registrar también los pagos anteriores,
    marca "Registrar también los N movimientos anteriores a hoy".
  - En una **mensual con día fijo**, el primer pago cae en ese día: inicio el 10 con día 30 →
    primer pago el 30 de ese mes.
  - Un recurrente con "Registrar automáticamente" apagado no se registra solo, pero las fechas
    marcadas o en pausa sí se pasan, para que "Registrar ahora" tome la siguiente.
  Un gasto recurrente también puede ser un **apartado** ("Solo apartar la plata, no
  descontarla"): desde su fecha se resta de lo disponible, del calendario y del plan, pero el
  saldo de la cuenta no cambia. "Lo usé" registra el gasto por lo que de verdad salió (lo que
  sobre queda libre) y "Liberar" devuelve la plata sin gasto. Mientras uno siga abierto no se
  aparta otro, aunque pasen meses, y el calendario y el plan cuentan solo ese. La Proyección
  cuenta además cada periodo siguiente como gasto en su fecha.
- **Deudas**: amortización francesa con tasa EA (27,9 % por defecto), cuota, intereses,
  abonos extra, fecha de liberación y simulador de pago *avalancha* vs. *bola de nieve*. Puedes registrar una deuda
  **ya en curso**: escribe el capital original, el plazo total y las **cuotas ya pagadas**; la
  app ajusta la fecha de inicio y calcula el saldo actual (p. ej. 3 de 9 cuotas pagadas →
  saldo del 66,7 % y 6 cuotas pendientes). Si tu banco te da otro saldo, usa el saldo actual
  como capital y 0 cuotas pagadas.
- **Proyección**: tu saldo día a día, de 3 a 24 meses, con los mismos eventos del calendario
  (sueldo, prima, recurrentes, cuotas reales) más lo que debes a la familia, el plan de compras,
  el saldo de tarjeta sin cuotas y tu gasto variable promedio por categoría. Muestra el día más
  apretado y el primer día en negativo, escenarios "¿y si…?" y la sección **Crédito** (antes la
  página Capacidad, que ahora redirige ahí). Ver [Proyección](#proyección).
- **Prestaciones**: prima de servicios (proporcional a tu tiempo trabajado, con tu fecha de
  ingreso) y cesantías acumuladas. Los pagos de prima entran al calendario, al flujo de caja y a las
  proyecciones del plan de compras; las cesantías se ven aparte y no tocan tu liquidez.
- **Impuestos**: sueldo bruto → neto con salud (4 %), pensión (4 %) y fondo de solidaridad;
  estimación de renta con la tabla del art. 241 ET y los topes de declaración (1.400 /
  4.500 / 1.400 UVT), con proyección de cuándo llegarías al tope.
- **Presupuestos**: límites por categoría, copiado del mes anterior y avisos de exceso.
- **Familia**: préstamos y deudas informales en ambas direcciones, abonos y gastos compartidos,
  además de las **deudas compartidas** (partes de deudas o de tarjetas que le corresponden a
  otra persona).
- **Ajustes**: perfil, sueldo y descuentos, cuentas, categorías, recurrentes,
  exportación/backup y acceso por API/bot.

## Estilo visual (TVA · Loki)

La interfaz usa la estética de la **Time Variance Authority**: papel envejecido, tinta
marrón, naranja quemado, dorado y verde oliva, con titulares condensados y sellos.

- **Tokens** en `src/app/globals.css`: `--paper`, `--ink`, `--orange`, `--gold`, `--olive`,
  `--forest` y los semánticos (`--background`, `--foreground`, `--primary`, `--positive`,
  `--negative`, `--warning`, `--info`). Cambiar la paleta es editar esas variables.
- **Tipografía**: *Special Elite* (máquina de escribir) para titulares (mayúsculas), *IBM Plex Sans* para el texto y
  *IBM Plex Mono* para etiquetas, tablas y sellos.
- **Utilidades**: `.tv-label`, `.tv-display`, `.tv-stamp`, `.tv-stripes`, `.tv-paper-shadow`.
- **Textura**: grano de papel generado con un SVG embebido (sin imágenes externas).

> **Next 16.4.6.** La app estaba en 16.4.3, que cayó en avisos de GitHub (GHSA-mfr8-8qww-v76h,
> GHSA-vc7v-qv4w-wrv8 y otros del release de noviembre de 2026): `next build` se niega a compilar
> con *"Your version of Next.js is affected by a known security vulnerability"*. Los avisos de
> caché requieren `use cache` / Cache Components, que esta app no usa; el que sí aplica es el DoS
> por Server Actions. El fix es el bump de parche, sin cambios de código.

## Requisitos

- Node.js 24 o superior (usa `node:sqlite`, sin dependencias nativas).
- pnpm.

## Puesta en marcha

```bash
pnpm install
pnpm dev            # http://localhost:3000 (solo este equipo)
pnpm dev:lan        # lo mismo, pero escucha en 0.0.0.0 (celular en la misma WiFi)
```

O con el script de control (recomendado):

```bash
./finanzas.sh install   # dependencias
./finanzas.sh start     # levanta el servidor en segundo plano
./finanzas.sh status    # ¿está arriba? + URLs
./finanzas.sh stop      # lo detiene
```

Carga datos de ejemplo para explorar la app:

```bash
pnpm seed           # borra lo que haya y carga datos demo
pnpm reset          # borra todos los datos y deja la app vacía
```

También puedes hacerlo desde **Ajustes → Datos**. Borrar todo también deja en cero el perfil
(fecha de ingreso, auxilios, días de nómina). Se conservan los valores de ley, tus límites de
endeudamiento y el token de la API.

## Script de control (`finanzas.sh`)

Un solo archivo para manejar todo, sin dejar procesos colgados:

| Comando | Qué hace |
| --- | --- |
| `./finanzas.sh install` | Instala dependencias |
| `./finanzas.sh start` | Levanta el servidor de desarrollo en segundo plano (log en `run/dev.log`) |
| `./finanzas.sh stop` | Detiene el servidor (desarrollo o producción) y limpia el árbol de procesos |
| `./finanzas.sh restart` | Reinicia el servidor |
| `./finanzas.sh status` | Estado, PID y URLs (PC + celular) |
| `./finanzas.sh logs 200` | Últimas 200 líneas del log |
| `./finanzas.sh prod` | Compila y levanta el servidor de producción |
| `./finanzas.sh seed` / `reset` | Datos de ejemplo / borrar todo |
| `./finanzas.sh bot` | Bot de Telegram en primer plano |
| `./finanzas.sh ip` | IP local para abrir la app desde el celular |

El puerto se puede cambiar con `FINANZAS_PORT=3001 ./finanzas.sh start`.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `pnpm dev` | Servidor de desarrollo en `localhost:3000` |
| `pnpm dev:lan` | Servidor de desarrollo en `0.0.0.0:3000`, para entrar desde la red local |
| `pnpm build` / `pnpm start` | Build y arranque de producción |
| `pnpm typecheck` | Revisión de tipos |
| `pnpm test` | Todas las pruebas (`src/**/*.test.ts`): cálculos, acciones, consultas y migraciones sobre una base temporal |
| `pnpm seed` | Carga datos de ejemplo |
| `pnpm reset` | Borra todos los datos |
| `pnpm bot` | Bot de Telegram (long polling) |

## Sueldo, aportes y renta

En **Ajustes → Perfil** puedes escribir tu **sueldo bruto mensual** y la app calcula el
neto con los aportes de ley:

| Concepto | Valor por defecto |
| --- | --- |
| Salud | 4 % del IBC |
| Pensión | 4 % del IBC |
| Fondo de solidaridad pensional | automático (1 % desde 4 SMMLV, hasta 2 %) |
| Otros descuentos | los que agregues (retención, libranza, etc.) |

Los porcentajes son editables y el IBC se topa en 25 SMMLV. El neto calculado pasa a ser
tu **ingreso neto mensual** y alimenta capacidad de endeudamiento y proyecciones.

En **Impuestos** encuentras:

- Si estás obligado a declarar según los tres topes del art. 592 ET: **1.400 UVT** de
  ingresos brutos, **4.500 UVT** de patrimonio bruto y **1.400 UVT** de compras/consumos.
- La misma cuenta en el **dashboard**: la tarjeta de renta usa la misma fórmula y los mismos
  tres topes (`taxInputsFromSettings`, `src/lib/finance/tax-inputs.ts`) y dice cuál superas.
- Si no configuraste el sueldo bruto, se usa como aproximación tu **ingreso promedio de los
  últimos 3 meses** (o, sin historial, el neto de Ajustes), con un aviso de que el impuesto
  puede quedar subestimado. Antes `/impuestos` usaba solo el neto.
- La prima ya está incluida en el ingreso bruto; las cesantías no se suman (son exentas hasta
  350 UVT de ingreso mensual promedio).
- Una estimación del impuesto de renta con la tabla del art. 241 ET, la renta exenta del
  25 % (tope 790 UVT) y las deducciones, con el límite conjunto del art. 336 ET (40 % del
  ingreso neto y 1.340 UVT).
- En cuántos años llegarías al tope, comparando el crecimiento de tu salario con el de la UVT.

Valores por defecto para el **año gravable 2026** (declaración en 2027):

- **UVT: $52.374** (Resolución DIAN 000238 del 15 de diciembre de 2025).
- **SMMLV: $1.750.905**.
- Topes: $73.323.600 (ingresos), $235.683.000 (patrimonio) y $73.323.600 (consumos).

Todos estos valores se pueden ajustar en la misma pantalla cuando la DIAN publique los de
2027. La estimación es informativa y no reemplaza la declaración oficial ni la asesoría de
un contador.

## Fechas: nómina, cuotas y compras con tarjeta

La app trabaja con fechas reales, no solo con promedios:

- **Día de nómina** (Ajustes → Perfil): el día del mes en que llega tu sueldo. Si te pagan
  quincenal, defines un segundo día y el ingreso se reparte entre los dos pagos. Con esa
  fecha la app calcula el **dinero libre hasta el próximo pago** (saldo líquido menos las
  obligaciones que vencen antes de la nómina).
- **La regla del sueldo**: la app mantiene un recurrente "Salario" (y "Salario (2º pago)" si te
  pagan dos veces al mes) que registra el movimiento cuando llega el día. **Ajustes manda** sobre
  su monto y su día; en Recurrentes puedes cambiarle el nombre, la cuenta o la categoría, y
  pausarla, pero no eliminarla.
  - Si cambias el día y ese día ya pasó este mes, el pago pendiente conserva su fecha y el día
    nuevo rige desde el siguiente.
  - Si pones el ingreso en cero, la regla se pausa; al volver a ponerlo, se reactiva.
  - Si ya tenías una regla de sueldo, la app usa esa. Las que ella misma había duplicado
    ("Salario" repetida) quedan en pausa, con un aviso en Recurrentes.
- **Pausar un recurrente**: desde ese momento deja de contarse en calendario, plan, "libre este
  mes" y proyección, todos a la vez. Con el sueldo en pausa tampoco se proyecta la prima. Al
  reactivarlo sigue en la próxima fecha: lo que venció durante la pausa no se registra.
  - **Pausa por fechas**: en el recurrente, "Pausar desde / hasta" lo pausa solo entre esas dos
    fechas (ambas incluidas): esos pagos no se cuentan ni se registran, y después sigue solo.
    Sin fecha de fin, la pausa sigue hasta que lo reactives. Hay una sola pausa por recurrente:
    guardar otra la reemplaza. No aplica a los apartados.
  - Para pausar desde hoy sin fecha de fin se usa el botón de pausa, no las fechas.
  - Reactivar termina la pausa que esté corriendo y conserva una que todavía no empieza. Un
    apartado conserva su fecha.
  - La regla del sueldo también se puede pausar por fechas; en esos días tampoco llega la
    prima.
- **Fechas de las cuotas**: en una **tarjeta**, la primera cuota sale del ciclo real
  (compra → corte → pago): una compra del 31 de octubre con corte el 14 y pago el 4 se paga el
  **4 de diciembre**. El diálogo muestra el ciclo calculado. En deudas que no son tarjeta usas
  el **día de pago** (si lo dejas vacío, se usa el día de la fecha de inicio).
  - Desde la segunda cuota todas caen en el **día de pago** (el de la tarjeta, o el que
    escribiste), recortado al último día si el mes es corto. Con pago el 31: 28-feb, 31-mar,
    30-abr. Si pones a mano la primera cuota otro día, solo esa cambia: las demás siguen en el
    día de pago.
  - Calendario, "Pagos por fecha", la tabla de amortización y el formulario usan el mismo
    cronograma (`scheduleInputFor` en `finance/card.ts`).
  - Antes, desde la segunda cuota se repetía el día de la primera (un 28 de febrero dejaba todo
    en 28). Al arrancar, la app movió una sola vez a la fecha nueva las cuotas marcadas como
    pagadas y los abonos ligados a una cuota (`migrations/payment-dates.ts`).
- **Tarjetas de crédito**: en Ajustes → Cuentas cada tarjeta guarda **fecha de corte**,
  **fecha límite de pago** y **cupo**. Al evaluar una compra con tarjeta, la app arma el
  ciclo real: la compra entra en el primer corte posterior a la fecha de compra y el pago
  vence en el primer día de pago siguiente a ese corte.

  Ejemplo con corte el 14 y pago el 4: una compra del 17 de octubre entra en el corte del
  14 de noviembre y se paga el 4 de diciembre.

  Al pagar con cuotas, la compra se reparte en cuotas iguales (la última ajusta los centavos),
  una por cada corte siguiente, y se muestra el calendario completo de pagos. **Por ahora no
  se calculan intereses** (1 cuota = sin intereses); el detalle por banco (NU,etc.) queda
  pendiente.

- **Plan de compras**: la evaluación distingue entre lo que sale de tu bolsillo hoy (efectivo o
  débito) y lo que solo te compromete (tarjeta). Para la tarjeta se muestra cuánto debes
  **apartar** para respaldar la compra, el saldo disponible después de apartarlo, la fecha del
  primer pago y el último, y si tu flujo libre alcanza para pagar cada cuota. Al confirmar
  "Ya la compré", la compra se registra como gasto en la cuenta correspondiente (en la
  tarjeta, como deuda).

## Una plata, una sola vez (evitar duplicados)

La misma obligación puede estar en dos sitios: el **saldo de una cuenta** (tarjeta o crédito)
y el **módulo de deudas** (amortización, cuota, fecha de liberación). Para que no se sume dos
veces:

- **Deudas ↔ cuenta**: en el diálogo de deuda eliges la cuenta donde vive la deuda y cómo se
  cuenta:
  - **Automático** (recomendado): si la deuda está vinculada a una tarjeta o crédito, manda el
    **saldo de la cuenta** (que es lo que realmente debes hoy) y la deuda queda solo como
    **plan de pago** (cuota, intereses, fecha de liberación). No se suma otra vez.
  - **Ya está en el saldo de la cuenta**: igual, pero de forma explícita.
  - **Es una deuda aparte**: la deuda suma por su amortización y el saldo de esa cuenta se
    excluye del total.

  La app avisa cuando una cuenta tiene deudas con conteo mixto y cuando el saldo de la tarjeta
  tiene plata que todavía no está detallada como deuda ("saldo sin cuotas detalladas").

- **Movimientos informativos**: en el diálogo de movimiento hay una casilla **"No afecta el
  saldo de la cuenta"**. Úsala para compras o pagos que ya están dentro del saldo de corte:
  quedan en el historial (con la etiqueta *No afecta saldo*) pero no descuentan la cuenta ni
  cuentan en los totales del mes. **No aplica a las transferencias**: una transferencia es una
  sola fila con dos piernas (cargo y abono), así que marcarla como informativa borraría el
  dinero de las dos cuentas a la vez. Para transferencias la casilla no aparece y el servidor
  fuerza el movimiento como contado.

- **Familia**: cada registro familiar puede vincularse a una cuenta y marcar si **el movimiento
  ya está registrado**. Si no lo está, la app crea el movimiento en la cuenta y lo vincula, de
  modo que la deuda familiar y el movimiento no se registren dos veces. Al eliminar el registro
  familiar se eliminan también los movimientos que creó la app (el del préstamo y los de sus
  abonos); antes de borrar te dice cuántos son y cómo queda tu saldo disponible.

### Gasto del mes vs consumo con tarjeta

Son dos preguntas distintas y la app responde las dos, etiquetadas:

- **Gasto del mes** (*lo que sale de tu bolsillo*): excluye los gastos registrados en tarjetas y
  créditos. Comprar con tarjeta no saca plata hoy, y esa misma plata ya se descuenta cada mes como
  cuota; contarla aquí la restaría dos veces del "libre este mes".
- **Gastos por categoría** (*lo que consumiste*): sí incluye la tarjeta, porque ahí está lo que
  compraste. Lleva un cubeto **"Sin categoría"** para los movimientos que no la tienen: sin él,
  esos gastos no aparecían en ninguna parte y el total del donut no cuadraba.

La tarjeta del dashboard muestra el gasto del bolsillo y, debajo, `+ $X con tarjeta (van a tu
deuda)`, para que los dos números se puedan sumar y reconciliar. La regla vive en
`POCKET_EXPENSES_SQL` (`src/lib/queries.ts`) y la usan los tres cálculos que dependen de ella:
`getMonthSummary`, `getCashflow` y `getMonthlyAverages`.

Qué movimientos cuentan, en el resumen, el donut y los presupuestos por igual
(`COUNTED_SPENDING_SQL`):

- El **ámbito** (`personal` / `family`) es solo una etiqueta: un gasto familiar cuenta en los tres,
  porque la plata salió igual. Antes el resumen lo contaba y el donut y los presupuestos no.
- Los abonos de partes de una deuda (`origin = 'share'`) no cuentan: ya están en la cuota.
- Limitación: el desembolso de un préstamo registrado como gasto sí cuenta.

El **promedio mensual** divide por la ventana (3 meses), no por los meses que tienen movimientos —
si solo un mes de tres tuviera datos, ese mes anomalísimo pasaría por "tu promedio"— con la
excepción de que nunca divide por más meses de los que existen en tu historial.

### Prestaciones sociales (prima y cesantías)

Nueva página **Prestaciones** (`/prestaciones`). Pide tu **fecha de ingreso** y con eso calcula lo
que te toca por ley, proporcional al tiempo trabajado:

- **Prima de servicios** — un mes de salario por año, en dos partes (1er semestre ene–jun, pagado
  en junio; 2º semestre jul–dic, pagado en diciembre). El **día** de pago sigue el día de tu nómina
  (`salary_day`), no el límite legal: cada empleador paga cuando puede dentro del plazo.
  Base legal: salario ordinario bruto (`salary_gross`).
  **Ya fluye a donde importa**: calendario, flujo de caja, plan de compras y su "saldo estimado",
  y próximos eventos. Una compra cuya cuota venza el 4-ene ve la prima del 27-dic en su proyección.
  Prorrateo con año comercial (semestre = 180 días, año = 360), así un año completo da exactamente
  un mes y nunca se pasa.
  *Un semestre empezado después del pago de junio no se pierde: roda al siguiente pago (junio →
  diciembre, diciembre → junio del año que sigue), porque nadie puede pagarte un semestre antes de
  que entraras.*
  **Cuando te llega**, la registras como ingreso y en Prestaciones pulsas **"Ya la recibí"** para
  vincularla a ese movimiento (`prima_receipts`). Desde ahí ese semestre deja de esperarse en el
  calendario y en la proyección, y Prestaciones, Impuestos y el dashboard usan **lo que llegó** en
  vez del cálculo. Si borras el movimiento, o la desvinculas, la prima vuelve a esperarse.
- **Cesantías** — un mes por año, acumulado día a día y consignado hasta el **28 de febrero** del
  año siguiente. Se muestran **solo en esta página**: **no** suman a tu liquidez, **no** tocan el
  saldo de ninguna cuenta y **no** aparecen en el calendario, porque están en el fondo y no son
  plata disponible hasta que las retiras o las consignes a vivienda. Los rendimientos del fondo
  tampoco están contados (la app no los conoce).
- Sin fecha de ingreso, prima y cesantías valen **0**: la app no inventa un año trabajado. Eso
  importa porque el monto anual de prima alimenta el cálculo de renta.

**En `/impuestos`**: la prima del año **sí entra al ingreso bruto** (es un pago laboral del año en
que se recibe y se exime dentro del 25 % global del art. 206 num. 10 del Estatuto Tributario — no
existe una exención separate por prima). Las **cesantías no entran**: son renta exenta (art. 206
num. 4) mientras tu ingreso mensual promedio no pase de 350 UVT. Por eso el campo "Otros pagos del
año" ahora dice *"bonos, comisiones, honorarios"* y ya no menciona prima ni cesantías: meterlas ahí
las contaría dos veces o pagaría de más.

> Consecuencia práctica: la prima convierte el año en 13 salarios, así que el tope de ingresos de
> 1.400 UVT se cruza con un bruto mensual de ~107,7 UVT (**~$5.640.000** con la UVT de 2026). Mucha
> gente que hoy se ve "fuera" de la declaración entra por ese mes extra. Declarar no implica pagar:
> la tabla del art. 241 y la exención del 25 % pueden dejar el impuesto en 0.

## Deudas compartidas (partes de terceros)

Puedes registrar que **parte de una deuda o del saldo de una tarjeta no es tuya**, sin cambiar
el saldo real del banco:

- **Desde una deuda**: en el diálogo de deuda, sección *Partes de otras personas*. Elige la
  persona y el porcentaje o el monto. La parte se calcula sobre la deuda **completa** (capital +
  intereses). Las cuotas que ya habían vencido al asignar la parte se anotan como pagadas
  (`prior`): quedan en el historial y se pueden borrar si esa persona no las pagó.
- **Desde una tarjeta o crédito**: en Deudas → *Saldos de tarjetas y créditos* → **Compartir**.
  Asignas un monto fijo del saldo (útil para compras grandes que aún no están detalladas).

Cómo se refleja:

| Lugar | Qué muestra |
|---|---|
| Deudas → *Tu deuda* | Tu parte (banco − partes de terceros), con el total del banco y cuánto te deben |
| Tarjeta | Su saldo real del banco, sin cambios |
| Familia | *Me deben* por persona, con la tabla **Deudas compartidas** (su parte, pagado, pendiente) |
| Proyección | Usa tu parte de la deuda y de la cuota, en su fecha real (también en el resumen) |

La cuota de tu parte sigue el cronograma (vence o la marcas como pagada); la parte ajena
**solo baja con plata que llegó a la tarjeta** (un pago suyo o un adelanto tuyo). Que la cuota
venza no significa que la persona pagó. Su parte incluye los
intereses de las cuotas que ya pasaron: el banco ya los cobró y están en el saldo de la tarjeta.

Para **registrar un abono** de esa persona usa *Me pagó* (en la deuda, en la tarjeta o en
Familia). Eliges la cuota que cierra o *Abono libre*, y cómo pagó:

- **Directo a la tarjeta**: la plata entró a la tarjeta y baja el saldo del banco.
- **A una cuenta mía**: entra a tu banco o efectivo; si no marcas la casilla, queda como
  *Falta pagar \<tarjeta\>* en el historial, con el botón *Ya lo pagué* para crear la
  transferencia después.
- **Cruce de cuentas**: no entró plata; igual elige si ya le pagaste a la tarjeta (*Ya le pagué
  esto a \<tarjeta\>*, que crea la transferencia) o si queda pendiente.
- **Solo anotarlo**: sin movimiento, los saldos ya lo tienen incluido.

El abono crea el movimiento correspondiente (ingreso en la cuenta o transferencia a la tarjeta) y
queda el historial con fecha y monto. Si borras el abono, se borra también el movimiento que creó
la app.

### Abonos de préstamos familiares

En Familia, *Abonar* mueve la cuenta que elijas (por defecto, la del préstamo): entra si te pagan
y sale si pagas tú. No cuenta como ingreso ni gasto del mes. Con *Cruce de cuentas* solo baja lo
pendiente. Si borras ese movimiento, el préstamo vuelve a quedar pendiente.

### Pago manual, automático o sin cuotas

Cada persona elige en cada deuda cómo se registran sus pagos:

- **Pago manual** (por defecto): tú confirmas cada pago con *Me pagó*.
- **Pago automático**: al abrir la app, las cuotas que venzan desde que lo activaste se registran
  como pagadas directo a la tarjeta, con su movimiento. Cada pago queda ligado a su cuota, así que
  no se repite.
- **Sin cuotas**: debe un total y abona cuando puede. El cronograma solo aporta los intereses y
  nada aparece como vencido.

### Historial de pagos

En Deudas, **Historial de pagos** lista las cuotas y abonos tuyos y los de cada persona, con
filtro por persona. Cada fila se puede eliminar o deshacer (borra también los movimientos que
creó la app).

### Cuotas ajenas no cuentan como obligaciones tuyas

En el calendario, el plan de compras, el "Libre este mes" y la proyección, la cuota de una
deuda compartida se descuenta **solo por tu fracción**: si el 100 % de una deuda es de otra
persona, esa cuota no aparece en "Otras obligaciones" ni reduce tu saldo proyectado. Las deudas
al 100 % de otra persona tampoco suman al saldo de la deuda ni al saldo sin mapear; en el
dashboard y en Proyección se muestra "De otro". En el % de endeudamiento (sección Crédito y
tarjeta del dashboard) se sigue contando la cuota completa porque el banco evalúa la deuda a tu
nombre.

### Cuotas pagadas (`debt_paid_marks` / `debt_payment_batches`)

El cronograma de una deuda es **proyección**: sus filas no tienen estado. Cuando pagás un corte,
la app guarda en `debt_paid_marks` cuánto salió de **tu bolsillo** para esa fila (`paid_amount`,
varias filas por deuda y fecha si pagaste en varios lotes) y el lote en `debt_payment_batches`.

`paid_amount` no es un sí/no: es una **fracción de la cuota**. Si la cuota es $178.000 y es mitad
de tu mamá, pagar tu parte guarda $89.000 → 50 %. Eso arregla el bug de marcar la fila entera,
que le perdonaba a la otra persona su mitad. Consecuencias:

- `debtPaymentsInRange` resta esa fracción a tu parte de cada fila → calendario, plan de compras,
  "pendiente hasta la nómina" y proyección dejan de contar lo pagado **sin tocar el cronograma**.
- `currentBalanceFromSchedule` baja el saldo solo por la fracción pagada, y se detiene en la
  primera fila sin terminar de pagar: la amortización es secuencial, no se puede consumir la
  fila 7 sin la 6.

Dos modos de pagar un corte:

| Modo | Qué marca | Qué mueve |
|---|---|---|
| **Mi parte** | tu fracción de cada cuota | solo tu plata; la parte ajena sigue debiéndose y sigue apareciendo |
| **Todo el corte** | la fila entera (100 %) | adelanta la parte ajena: baja la tarjeta pero la persona te la sigue debiendo; no crea abonos de la persona |

Si el total supera el saldo de la cuenta origen, el diálogo avisa en cuánto quedaría (para tu
parte o para todo el corte), pero deja pagar: la app permite sobregiros en otros flujos.

Una deuda 100 % ajena nunca entra: de ahí no sale plata tuya. El movimiento lleva
`transactions.payment_batch_id`. "Deshacer" borra el lote y la cascada se lleva marcas y
movimiento; la deuda no se toca. Los abonos viejos creados por este modo llevan
`debt_share_payments.batch_id` y no vuelven a restar el saldo.

### Compras del plan registradas como deuda

Al marcar una compra **con tarjeta** como "Ya la compré", se abre el mismo formulario de deuda
(tasa EA, plazo, cuota calculada, abono extra, "cuotas ya pagadas", primera cuota editable,
cómo se cuenta y partes de otras personas), prellenado con la compra:

- Nombre, capital = monto de la compra, entidad = la tarjeta, plazo = número de cuotas.
- Tasa 27,9 % EA por defecto; **1 cuota → 0 %** (pago único, sin intereses).
- Primera cuota según el ciclo real de la tarjeta (compra hasta el corte 14 → paga el 4 del mes
  siguiente; si compraste después del corte, paga el 4 del mes siguiente a ese).
- Modo `account`: la deuda vive **dentro** del saldo de la tarjeta. La plata cuenta una sola vez:
  el gasto sube el saldo de la cuenta (fuente de verdad) y la deuda solo aporta el plan de cuotas.

Al guardar se escriben las dos cosas **en una sola transacción**: el gasto en la tarjeta y la
deuda vinculada (`wishlist_items.purchased_transaction_id` + `purchased_debt_id`). El movimiento
usa el **capital de la deuda** del formulario, no el monto del plan: si pusiste el total que cobró
el banco (no solo tu parte), se registra eso. La compra aparece entonces en Movimientos, en Deudas
(con su saldo, cuota, intereses y fecha de liberación), en "Pagos por fecha" y en
calendario/plan/proyección. Compras en efectivo o débito siguen igual: solo el movimiento, sin
deuda. El servidor fuerza el modo `account` en las compras con tarjeta: permitir "deuda aparte"
desde el formulario contaría la misma plata dos veces.

**Restaurar una compra ya registrada la deshace.** El botón "Restaurar" del historial borra el
gasto y la deuda que la app creó (con confirmación que dice el monto y la cuenta) y libera los
vínculos; si no, comprarla de nuevo sumaría un segundo gasto y el primero quedaría sin nada que
lo apunte. **Eliminar** la compra del historial sí conserva el movimiento: esa plata se gastó.

Si eliminas la deuda desde Deudas, el vínculo se libera solo (`ON DELETE SET NULL`) y el gasto de
la tarjeta no se toca: puedes registrarla de nuevo con otras condiciones.

### Cómo se estima el riesgo de una compra

Un solo motor (`projectSeries` en `src/lib/finance/wishlist.ts`): recorre tu flujo de caja con
**fechas reales** (sueldo, recurrentes, cuotas de deuda) sumando las cuotas de la compra o del
plan, y devuelve el saldo proyectado en cada fecha hito y el punto más bajo del recorrido.

- El semáforo ("Recomendado / Ajustado / No recomendado") y el bloque "Con cuánta plata
  quedarías" salen del **mismo número**. Antes eran dos fórmulas: el veredicto usaba
  `disponible + libre-este-mes × meses`, que no veía cuándo cae el sueldo y podía decir "No
  recomendado" con un saldo proyectado de $10.700.000 al lado.
- El gasto promedio mensual **excluye** los gastos en tarjetas y créditos: comprar con tarjeta no
  saca plata hoy, y esa misma plata ya se descuenta como cuota. Contarla en el promedio la resta
  dos veces del "libre este mes".
- La cuota simulada lleva la **misma tasa** que la deuda que se crea al comprar: 27,9 % EA, y
  **0 % si es una sola cuota** (pago único, no crédito). La regla vive en un solo lugar
  (`purchaseRateEa` en `src/lib/finance/card.ts`) y un test compara fecha por fecha la cuota del
  plan contra la que produciría `buildSchedule`.

### Pagos por fecha (Deudas)

Bloque "Pagos por fecha" en Deudas: agrupa todas las cuotas futuras por fecha de vencimiento.
Cada fecha muestra lo que cobra el banco y lo que te corresponde a ti (descontando las partes
de otras personas); se despliega para ver el desglose por deuda. Muestra las próximas 6 fechas
y permite ver todas.

### 'auto' y 'account' no son conteo mixto

El aviso "Deudas con conteo mixto en la misma cuenta" solo se muestra cuando el **efecto** difiere:
`auto` y `account` terminan igual (la deuda vive dentro del saldo de la cuenta) mientras la cuenta
tenga saldo de deuda; `separate` es el único que suma por su propio lado. Mezclar los dos primeros
no es un error y ya no genera alerta.

### Cuando el saldo de la cuenta no alcanza tus planes de pago

Si las deudas vinculadas a una tarjeta suman más que el saldo real de esa tarjeta, la app muestra
un aviso rojo con la diferencia exacta y las deudas sospechosas (ordenadas de la más reciente).
Manda el saldo del banco — así la plata se cuenta una sola vez — y el sobrante queda señalado.
Los avisos de saldos se disparan a partir de **$100.000** de diferencia (`NOISE_FLOOR_CENTS`):
una diferencia menor es redondeo o un abono reciente, no un problema que merezca un aviso rojo.

Se dispara cuando olvidas registrar la compra de una deuda en la tarjeta (el gasto real) o cuando
esa deuda no es de esa tarjeta: en ese caso márcala como *deuda aparte* en
*Editar deuda → Cómo se cuenta*. Una deuda marcada como aparte no resta del saldo de su cuenta:
su plata ya sumó por su propio lado.

### Saldo sin mapear de una tarjeta

En Deudas aparece el aviso *"Saldo de tarjetas sin cuotas detalladas"* cuando parte del saldo
de una tarjeta todavía no está registrada como deuda. Con **Ajustar** puedes indicar cuánto de
ese saldo **te corresponde**:

- **Todo mío** (por defecto): cuenta completo como tu deuda.
- **Una parte**: escribes el monto que es tuyo; el resto no suma a tu deuda.
- **Nada mío**: no suma a tu deuda.

El saldo del banco no cambia y el aviso **sigue apareciendo** (la plata sigue sin mapear). Solo
cambia cuánto suma a *Tu deuda* y a la proyección. Si después detallas esas compras como deudas,
la marca deja de aplicar.

## Proyección

`/proyeccion` recorre tu saldo **día a día** desde el saldo líquido de hoy hasta el final del
horizonte (de 3 a 24 meses) y lo agrupa por mes. Cada mes muestra el saldo al cierre y el
**mínimo del mes**: un mes que cierra en positivo puede tener días en negativo antes del sueldo.
Cada fila se abre y muestra el desglose del mes: saldo al empezar, ingresos y "plata del mes"
(saldo + ingresos), los **gastos seguros** (fijos, cuotas y tarjeta) con su total, los **posibles**
(familia, plan y gasto variable, que pueden cambiar) con su total, y el saldo al cierre. Al lado,
"Cómo se llega al mínimo": lo que entra y sale desde el día 1 hasta el día del saldo más bajo.

Qué entra (`getProjectionData` en `src/lib/queries.ts`, motor en `src/lib/finance/projection.ts`):

- **Los eventos del calendario** con sus reglas: sueldo (uno o dos pagos, con auxilios), prima,
  ingresos y gastos recurrentes, pausas, fechas de fin y tu parte de cada cuota en su fecha real.
- **Lo vencido de este mes y sin pagar** (una cuota sin marcar, un recurrente que no se registró)
  sale mañana como "Pendiente": el saldo de hoy todavía no lo descuenta.
- **Apartados**: el vigente y cada periodo siguiente.
- **Familia**: lo que debes, en su fecha; sin fecha (o vencido), mañana. Lo que **te deben no
  entra**: se lista aparte, porque esa plata puede no llegar. La base es conservadora a propósito.
- **Plan de compras**: las compras planeadas con las mismas cuotas del Plan de compras
  (`wishlistPlanOutflows`, con el ciclo de la tarjeta). Sin fecha objetivo, mañana.
- **Saldo de tarjeta sin cuotas** (`unmodeled` de Deudas): se paga una vez, en la próxima fecha de
  pago de esa tarjeta, y ahí baja la línea de deuda.
- **Gasto variable**, un evento por día (abajo).

**Gasto variable.** Es **consumo**, incluida la tarjeta: excepción declarada a la regla del
bolsillo, porque en la proyección el pago de la tarjeta no es un evento. Cuenta los gastos
contados que no vienen de una regla, ni de un pago en lote, ni son la parte de otra persona, ni
están enlazados a una compra del plan. El promedio es una **tasa diaria por categoría** sobre los
días observados (hasta 90; la pantalla avisa con menos de 30). En el mes en curso entra solo lo
que falta: por categoría, `máx(0, promedio del mes − lo ya gastado)`, repartido en los días que
quedan.

**Ajustes del variable.** En la tarjeta "Gasto variable por categoría" puedes escribir cuánto
esperas gastar al mes en una categoría (reemplaza su promedio) y un ajuste general en % para las
demás. La proyección cambia en vivo; con **Guardar ajustes** quedan como la base, también en el
dashboard. Se guardan en el ajuste `projection_settings` (JSON validado al guardar y al leer): si
no se puede leer, la pantalla avisa y usa el promedio; un ajuste de una categoría borrada se
ignora con aviso. Si se guarda desde dos equipos, gana el último.

**Una compra a cuotas con tarjeta no se cuenta dos veces.** Es un gasto de la tarjeta y además
una deuda cuyas cuotas ya salen en Cuotas. Por tarjeta y mes se resta del variable el capital de
las deudas que viven dentro de ese saldo y nacieron ese mes (sin pasar de lo gastado), repartido
entre las categorías de esa tarjeta y mes en proporción a lo gastado. Las deudas que salieron de
una compra del plan no se restan: su gasto ya se excluyó por el enlace.

**La deuda** al cierre de cada mes parte de tu saldo real de hoy y le resta lo que el cronograma
amortiza hasta ese día (por tu fracción). Una deuda 100 % de otra persona se muestra "De otro".

**Escenarios ("¿y si…?").** Cambios encima de la base que se activan o desactivan; se guardan al
crearlos, activarlos o borrarlos (en el mismo `projection_settings`). Cada uno se traduce en
movimientos con fecha (grupo "Escenarios") y, si crea o cambia una deuda, en su línea de deuda. Con
alguno activo, el gráfico muestra la base y una línea por escenario (la base con ese escenario
solo) con el nombre y el color que le pongas; con varios activos, además "Todos juntos". Las
tarjetas y la tabla muestran todos los activos juntos, con la base al lado. "El mes X" es el día 1 de ese mes, o mañana si es el mes en curso;
un escenario nuevo no puede empezar en un mes que ya pasó.

| Escenario | Qué hace |
|---|---|
| Cambio de sueldo | Cada pago de sueldo desde ese mes cambia en la proporción nuevo ÷ "Ingreso mensual" de Ajustes. La prima no cambia |
| Gasto o ingreso puntual | Un movimiento ese mes |
| Préstamo nuevo | Entra el monto; las cuotas (`buildSchedule`) desde el día de pago del mes siguiente; su saldo suma a la deuda |
| Compra a cuotas con tarjeta | No entra plata; las cuotas siguen el ciclo de la tarjeta (como el Plan de compras), tasa por defecto 0 % a 1 cuota y 27,9 % a más |
| Abono extra a una deuda | Recalcula el cronograma desde la próxima cuota pendiente con el abono (sumado al ya guardado); los movimientos son la diferencia de cuota en cada fecha. Dice cuándo termina y cuánto interés ahorras. Una deuda admite un solo abono extra |
| Presto plata | Sale ese mes y vuelve en uno o N meses desde el mes de devolución |
| Plata que me deben | Una entrada de Familia o un monto en un mes, o todas las que tienen fecha, cada una en su fecha (vencidas: mañana) |

**Crédito (`#credito`).** Siempre visible en Proyección; reemplaza la página Capacidad (`/capacidad`
redirige aquí) y la tarjeta del dashboard enlaza a ella.
- **% de endeudamiento** = cuotas al mes ÷ ingreso (`dtiInputs`, el mismo en la tarjeta del
  dashboard). El ingreso es "Ingreso mensual" de Ajustes (lo que miraría un banco); si no hay, el
  promedio de ingresos de 3 meses. Las cuotas son las completas (con abono guardado) de las
  deudas **con saldo y de 2 o más cuotas**: una compra de 1 cuota es el pago de la tarjeta, no una
  cuota mensual, y una deuda pagada no tiene cuota.
- Sin un préstamo o compra a cuotas entre los escenarios activos: tu % de hoy y la cuota máxima
  que cabe en tu límite (`dti_limit`).
- Con uno: **"¿Me lo aprobarían?"** compara el % antes y después (sumando la primera cuota
  completa del crédito nuevo) contra tu límite, con la clasificación de `riskFromDti`, y muestra
  la cuota máxima y el monto equivalente con la tasa y el plazo del escenario
  (`computeCapacity`). Es una aproximación: el banco puede usar el ingreso certificado. **"¿Me alcanza?"** muestra el día más apretado con los escenarios
  activos y si el saldo baja de cero en el horizonte.

El dashboard usa el mismo motor para "Proyección a 6 meses" (el mes en curso y 6 más), con los
ajustes guardados del variable y sin escenarios.

## API REST

El token se genera en **Ajustes → Bot / API**. Se exige **siempre**: si la tabla de ajustes
llegara vacía o torcida, abrir la puerta sería el peor fallo posible, porque esas rutas descargan
la base entera (`/api/backup`) y escriben movimientos. Envíalo así:

```
Authorization: Bearer <token>
```

| Endpoint | Método | Descripción |
| --- | --- | --- |
| `/api/summary` | GET | Resumen del mes, liquidez, deudas, familia y promedios. `?month=2026-11` |
| `/api/transactions` | GET | Movimientos paginados. `?limit=30&month=2026-11&type=expense` |
| `/api/transactions` | POST | Registra un movimiento |
| `/api/export?format=json` | GET | Exporta todas las tablas (JSON), sin el token de la API ni marcas internas |
| `/api/export?format=csv` | GET | Exporta los movimientos (CSV) |
| `/api/backup` | GET | Descarga la base de datos SQLite |

Ejemplos:

```bash
TOKEN=tu_token

curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/summary

curl -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"expense","amount":"25.000","description":"Mercado","categoryName":"Mercado"}' \
  http://localhost:3000/api/transactions
```

En `POST /api/transactions` puedes enviar `amount` (pesos, acepta `25.000`) o `amountCents`,
y opcionalmente `date`, `description`, `categoryId`, `categoryName`, `accountId`,
`toAccountId`, `scope` (`personal` | `family`) y `familyMemberId`. Si mandas un `accountId`,
`toAccountId` o `familyMemberId` que no existe (o una cuenta archivada), responde **400** con
`{ error }` y no guarda nada; antes el movimiento caía en la cuenta por defecto sin avisar.

Las descargas de **Ajustes** (export JSON, CSV y la base SQLite) piden el archivo con la cabecera
`Authorization`, así que el token no queda en la URL ni en el historial del navegador. La API
sigue aceptando `?token=` para uso externo (curl, scripts), con ese riesgo: queda en el historial
y en los logs. El token se compara en tiempo constante.

### Un solo constructor de eventos

Las rutas que necesitan calendario (`/`, `/plan`, `/calendario`, `/movimientos`) ya no arman cada
una su lista de entradas: `calendarSources()` deriva una vez (días de nómina, ingreso, recurrentes,
familia, prima) y `eventsFor()` produce los eventos de cualquier rango. Antes eran cinco bloques
casi idénticos, y una regla nueva (como la prima) había que acordarse de pasarla en los cinco.
Costo medido por ruta: sin cambio (`/plan` 12 sentencias, `/` 53, `/calendario` 24); `upcoming`
bajó de 13 a 12.

## Bot de Telegram

Lee los números con **las mismas funciones que la app** (`getLiquidBalance`, `getMonthSummary`,
`getDebtOverview`, `getFamilySummary`): `/saldo`, `/deudas` y `/familia` responden lo mismo en el
teléfono que en el laptop, sobre el mismo archivo, a la misma hora. El `offset` de Telegram (cuántos
mensajes ya fueron procesados) se guarda en la base **en la misma transacción que el gasto**, así
que reiniciar el bot no reentrega mensajes ni duplica movimientos.


1. Crea el bot con [@BotFather](https://t.me/BotFather) y copia el token.
2. Crea `.env.local` en la raíz (copia `.env.example`):

   ```
   TELEGRAM_BOT_TOKEN=123456:ABCDEF
   TELEGRAM_CHAT_ID=987654321   # obligatorio: sin esto el bot no obedece a nadie
   ```

3. En otra terminal: `pnpm bot`.

Comandos:

```
/gasto 25.000 mercado
/ingreso 6500000 salario
/saldo
/deudas
/familia
/ayuda
```

El bot usa la cuenta de efectivo/banco/ahorro más antigua y la categoría "Otros" por
defecto; el chat autorizado se fija en `.env.local` (`TELEGRAM_CHAT_ID`) o en
**Ajustes → Bot / API**. Sin chat autorizado el bot no hace nada: responde con tu chat ID
para que lo copies y lo pegues en la configuración. Responde una sola vez por mensaje, también
a un chat ajeno ("Este bot es privado"); antes repetía la respuesta sin parar.

## Acceso desde el celular

Con `./finanzas.sh start` (o `pnpm dev:lan`) el servidor escucha en `0.0.0.0`, así que cualquier
equipo de la misma WiFi puede abrir la app. `pnpm dev` solo escucha en `localhost`:

1. En la PC: `./finanzas.sh start` (o `status` para ver la IP).
2. En el celular (misma WiFi): abre `http://IP_DE_LA_PC:3000`.
3. La URL exacta también aparece en **Ajustes → Bot / API → Desde el celular**, con botón
   para copiarla.

El diseño es responsive: en el celular se oculta la barra lateral y aparece el menú ☰ con
todas las secciones; las tablas se desplazan horizontalmente y los formularios se apilan.

**Como app en la pantalla de inicio**: la app incluye `manifest.webmanifest`, íconos (192/512
y apple-touch-icon) y `theme-color`, así que Chrome/Safari pueden **"Añadir a pantalla de
inicio"** y abrirla sin barra del navegador. No es una PWA completa: sin HTTPS no hay service
worker, por lo que no funciona sin conexión ni envía notificaciones.

Si no carga desde el celular:

- Verifica que los dos equipos estén en la misma red (no en datos móviles ni en una red de
  invitados con aislamiento de clientes).
- Permite el puerto 3000 en el firewall de la PC (`sudo ufw allow 3000/tcp` si usas ufw).
- Comprueba la IP con `./finanzas.sh ip` (prioriza la interfaz de la ruta por defecto, así que
  ignora VPN y Docker).

> **Nota para desarrollo:** Next.js bloquea por defecto los recursos de desarrollo pedidos
> desde orígenes distintos a `localhost`. `next.config.ts` ya incluye
> `allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local"]`; si tu red usa otro
> rango (por ejemplo `192.0.0.x` o un dominio), agrégalo ahí y reinicia. Sin eso la página
> carga pero los botones no responden en el celular.

## Datos y respaldos

- Base de datos: `data/finanzas.db` (SQLite, WAL).
- Exportación JSON/CSV y respaldo del archivo `.db` desde **Ajustes → Datos**.
- El respaldo del `.db` usa `VACUUM INTO` (el backup nativo de SQLite): escribe una copia
  consistente en un temporal, lee ese archivo y lo borra. Antes copiaba el `.db` a mano después
  de un `wal_checkpoint` cuyo resultado se descartaba, así que si otro proceso (el bot) escribía
  al mismo tiempo, los últimos movimientos podían quedar fuera del respaldo y seguir viviendo
  solo en el `-wal`. La copia sale verificada con `PRAGMA integrity_check`.
- El CSV de movimientos se exporta **en pesos** y con columnas `debito` / `credito`, que son las
  que el importador ya reconoce: exportar y reimportar devuelve el mismo monto y el mismo signo.
  Antes exportaba `monto_centavos`, el importador lo enganchaba por la palabra "monto" y, al no
  haber columna de signo, cada gasto de $25.000 volvía como **ingreso de $2.500.000**.
  *Limitación conocida:* las transferencias salen con `debito` y `credito` en 0 porque el
  importador no crea transferencias (una fila, dos piernas); al reimportar se cuentan como filas
  inválidas y el aviso te dice cuántas.
- El export agrega `'` antes de los textos que empiezan con `=`, `+`, `-`, `@` o tabulador: para
  Excel y LibreOffice eso es una fórmula, no texto, y un concepto del banco podría ejecutarse al
  abrir el archivo.
- **Borrar una categoría está protegido**: la app solo la elimina si no tiene movimientos,
  presupuestos ni subcategorías. Si tiene algo, te lo dice y sugiere marcarla inactiva, que es
  la operación que no destruye histórico (el borrado se llevaba en cascada todos los presupuestos
  de esa categoría y dejaba sin clasificar los movimientos).
- Rendimiento: el layout raíz usa `getFamilyMemberRefs()` (una sentencia) en lugar de
  `getFamilyMembers()` (seis, más la amortización de todas las deudas) porque solo llena un `select`.
  `getDebtOverview` comparte sus métricas con `getDebtShares` en vez de recalcularlas. Hay índice en
  `transactions(to_account_id)`: sin él, el saldo de cada cuenta escaneaba todos los movimientos por
  la pierna destino del `OR`.
- Todo el dinero se guarda como centavos enteros; los montos se muestran con
  `Intl.NumberFormat("es-CO", { style: "currency", currency: "COP" })`.
- Las tasas de interés son **efectivas anuales (EA)** y se convierten a tasa mensual con
  `i = (1 + EA)^(1/12) − 1`.
