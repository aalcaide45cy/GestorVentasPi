# Rejilla de Comisionamiento - Nueva version

> Copia del documento «Nueva rejilla de comisiones: comparación con la app y plan de adaptación» (3/12/2026). Análisis de la rejilla de octubre 2026; sin cambios en la app.


3 de diciembre de 2026

## Resumen

La app calcula para octubre **1.745,00 €** y la rejilla paga **2.043,00 €**. La diferencia de **298,00 €** son solo dos conceptos que la app no tiene: venta de servicios (220,00 €) y calidad del mes (78,00 €).

Todo lo demás coincide al céntimo. Coinciden los 14 coches que computan, el escalón X−1, las tasas de intervención (92,9 % total y 91,7 % Dacia) y los 5 Preference. También los 11 Dacia financiados y la acción Bigster de 300 €. Los pedidos del mes (Renault 3, Dacia 12) y la cartera pendiente (1 y 3) también salen iguales.

El formato nuevo trae además reglas que la app aún no sabe aplicar: mínimo de 6 coches, condiciones de tasa total y doble tasa, escala de VO al 50 %, otras financieras y conceptos mensuales. No he tocado ningún expediente ni el plan: solo he leído datos.

## Cuadre de octubre, línea a línea

Datos de la app: plan «Octubre 2026» y liquidación calculada el 25/11/2026. Los he leído sin modificarlos.

| Concepto de la rejilla | Rejilla | App | Cómo lo hace la app hoy |
| --- | --- | --- | --- |
| A · Volumen Renault (2 × 80 €) | 160,00 € | 160,00 € | Tarifa por modelo, columna X−1 = 80 € |
| A · Volumen Dacia (12 × 30 €) | 360,00 € | 360,00 € | Tarifa por modelo, columna X−1 = 30 € |
| B · VO vendidos | — | — | No hay VO en octubre; el plan no tiene escala de VO |
| C · Preference / Leasing / Fidelity (5 × 75 €) | 375,00 € | 375,00 € | Financiación Preference 75 €, por fecha RCI |
| C · Plus Dacia VN financiado (11 × 50 €) | 550,00 € | 550,00 € | Dacia Crédito 50 € + Dacia Preference 50 € |
| C · Otras financieras no MFS | — | — | No existe el tipo de venta |
| D · Venta de servicios | 220,00 € | **0,00 €** | No existe |
| Acción Bigster/Jogger/Duster stock +180 | 300,00 € | 300,00 € | Concepto especial a mano en 4497NTH |
| Calidad del mes | 78,00 € | **0,00 €** | No existe |
| Regularización / otros ajustes | — | — | No existe como línea del mes |
| **Total** | **2.043,00 €** | **1.745,00 €** | Diferencia 298,00 € |

Datos de realización que también cuadran:

- **Objetivo X = 15** (VN 14 + VO 1). En la app está como base 12 + arrastre 3, que da lo mismo.
- **Realización 14 → escalón X−1.** La app da 14,00 puntos y tramo −1.
- **TI total 92,9 % (13/14) y TI Dacia 91,7 % (11/12).** La empresa cuenta el numerador por fecha de financiación y el denominador por coche que computa, igual que la app. Por eso 3967NTZ (RCI 30/10, matrícula en noviembre) suma a la tasa de octubre. Y por eso 2697NTC (RCI en septiembre) sale «NO» en el listado. Esto confirma la duda 6 del Anexo A.
- **Columna «Financiado MFS» de la hoja 2.** Marca 12 «SÍ» y la cabecera dice 13 financiadas. La diferencia es 3967NTZ, que no está en el listado porque computa en noviembre. No es un error.

## Reglas nuevas que la app aún no sabe aplicar

Octubre cuadra porque se cumplió todo. En un mes con la tasa por debajo del 65 % o con VO, la app pagaría de más. Estas son las diferencias de fondo:

| # | Regla de la rejilla | Qué hace la app hoy | Qué hace falta |
| --- | --- | --- | --- |
| 1 | Tabla de volumen: un importe por coche y por escalón, uno para Renault y otro para Dacia | Tarifa por modelo, con fila de tasa cumplida y no cumplida | Solo ajustar el plan: el mismo importe en todos los modelos de la marca y en las dos filas. Falta la tabla completa de escalones |
| 2 | Mínimo 6 vehículos | No hay mínimo (el Anexo A lo prohibía) | Regla nueva en el plan: mínimo de coches y qué se pierde si no se llega |
| 3 | Objetivo X = objetivo VN + objetivo VO | Base + arrastre | Mostrar los dos objetivos por separado. El cálculo no cambia |
| 4 | Realización = VN + VO + vehículos +180 días computables | Cada coche suma sus puntos | Saber si un +180 suma una unidad extra al objetivo |
| 5 | VO: 150, 200 y 250 €, y el 4.º vuelve a empezar; **50 % si TI < 65 %** | La escala rotativa ya existe; el 50 % no | Añadir «porcentaje si no se cumple la tasa» a la escala |
| 6 | Preference y otras financieras **solo con TI total ≥ 65 %** | Tasa de marca, sin condición | Solo ajustar el plan: la app ya permite «tasa global ≥ 65» |
| 7 | Plus Dacia: **TI total ≥ 65 % y TI Dacia ≥ 70 %** a la vez | Una sola condición de tasa por tarifa | Permitir dos condiciones de tasa en la misma tarifa |
| 8 | Otras financieras no MFS: 50 € por coche | No existe | Tipo de venta nuevo, «Otra financiera», que no suma a la tasa MFS |
| 9 | D · Venta de servicios: prima si la penetración ≥ 135 % | No existe | Dato mensual: penetración e importe de la prima |
| 10 | Calidad del mes, regularización del mes anterior y otros ajustes | Solo «comisiones pendientes», fuera del total | Líneas mensuales por vendedor que sí suman al total |
| 11 | Acción Bigster/Jogger/Duster stock +180: 300 € si hay 4 pedidos Renault en el mes | Concepto especial a mano | Bonus con condición «N pedidos de una marca en el mes», con opción de excepción manual |
| 12 | «Financiadas MFS (sin refi.)» | No distingue refinanciaciones | Marca «refinanciación» en el expediente para que no cuente |
| 13 | Pedidos del mes, matriculados y cartera por marca (informativo) | Los datos están, pero no hay resumen | Bloque informativo en la liquidación |
| 14 | Hoja de liquidación con este formato | La liquidación es por expediente | Vista o PDF «Liquidación (formato empresa)» con las 5 secciones, para cotejar en un vistazo |

## Plan de adaptación propuesto

Lo divido en tres pasos. Así octubre y noviembre cuadran pronto y lo más delicado se hace con tus respuestas.

1. **Conceptos mensuales (cuadra octubre).** Líneas por vendedor y mes que suman al total: venta de servicios (con penetración y mínimo 135 %), calidad del mes, regularización del mes anterior y otros ajustes. Con esto octubre daría 2.043,00 €.
2. **Reglas del motor que faltan.** Son las filas 2, 5, 7, 8, 11 y 12 de la tabla anterior: mínimo de coches, VO al 50 % si no se llega a la tasa, doble condición de tasa, tipo «Otra financiera», bonus por número de pedidos y marca de refinanciación. Cada una llevará sus pruebas en el motor, igual que T1–T28.
3. **Hoja «Liquidación (formato empresa)».** Una vista imprimible con las mismas secciones y orden que la rejilla: realización, cálculo, acciones, pedidos y vehículos que computan. Así la cotejas con la hoja de la empresa de un vistazo.

Aparte, con la tabla de escalones completa, ajustaría el plan de noviembre y diciembre al formato nuevo. Sería la tabla de volumen por marca, las condiciones de tasa total y la escala de VO. Eso es configuración, no código.

No cambio ningún expediente en ningún paso. Solo se añaden campos nuevos vacíos, como el tipo «Otra financiera» o la marca de refinanciación.

## Lo que necesito que me confirmes

- [ ] **Tabla de volumen completa.** La rejilla solo muestra X−1: Renault 80 € y Dacia 30 €. Necesito el importe por coche de cada escalón (X−4 … X+3) para Renault y para Dacia. ¿Depende de la tasa o es igual se cumpla o no?
- [ ] **Mínimo 6 vehículos.** Si no se llega a 6, ¿se pierde toda la comisión del mes o solo la de volumen (A)?
- [ ] **Vehículos +180 días computables.** ¿Un coche de stock +180 suma una unidad extra a la realización? En octubre la casilla sale vacía aunque el Bigster era +180.
- [ ] **VO al 50 %.** ¿Se aplica con la TI total < 65 % o con la TI de VO?
- [ ] **Otras financieras no MFS.** ¿Cuentan para la tasa total o solo cobran los 50 €?
- [ ] **Venta de servicios.** ¿Te llega solo el importe de la prima en la hoja o quieres apuntar los servicios en cada expediente para que la app calcule la penetración?
- [ ] **Acción del mes.** ¿Las acciones cambian cada mes? Si es así, mejor un bonus configurable en el plan, con sus condiciones, que un concepto a mano en el expediente.

Con la tabla de escalones y estas respuestas empiezo por el paso 1, que no depende de ninguna.
