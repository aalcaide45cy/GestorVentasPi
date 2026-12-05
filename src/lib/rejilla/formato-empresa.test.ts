import { describe, expect, it } from "vitest";
import { cruzarRejilla, esFormatoAntiguo, esFormatoNuevo, estadoRejilla, eurosDeTexto, importeDeFilaAntigua, importesDeLineasAntiguas, lecturaAntigua, leerRejillaEmpresa, type DatosApp } from "./formato-empresa";

/** Líneas tal como las devuelve el OCR de la rejilla escaneada de octubre de 2026 (nombres y matrículas cambiados). */
const OCTUBRE = [
  "AUTOCARPE CONCESIONARIO, S.L. — Liquidación de comisiones",
  "Mes de realización: OCTUBRE 2026 • Abono en nómina de noviembre 2026",
  "Comercial  Vendedor PRUEBA  N° comercial  99",
  "Centro  Rivas  Esquema.  Comercial VN",
  "1. Realización del mes",
  "Concepto  Unidades  Concepto  Valor",
  "•VN Renault matriculados  2  ¡Objetivo VN  14",
  "VN Dacia matriculados  12  Objetivo VO",
  "IVO vendidos  Objetivo X (VN+VO)  151",
  "Vehículos +180 días (computables)  Desviación  -1",
  "Escalón aplicado  X-1",
  "REALIZACION  14  •Mínimo 6 vehículos  SI",
  "Financiadas MFS (sin refi.)  13",
  "Ventas base TI  14",
  "TI total (Renault + Dacia + VO)  92,9%  Tramo TI  Igual o superior a 65 %",
  "TI Renault VN  100,0%  TI Dacia VN  91,7%",
  "TI VO  MFS R VN • D VN • VO  2:11:0",
  "Excepción solo para octubre 2026, autorizada por la Dirección Comercial a petición del Jefe de Ventas de Rivas, Jefe de Ventas: no ha hecho los 4 pedidos Renault del",
  "mes y aun así se le paga la acción Bigster/Jogger/Duster.",
  "2. Cálculo de la comisión",
  "Concepto  Unidades  €/ unidad  Importe  Base",
  "IA • Tabla volumen Renault  2  80,00 €  160,00 € VN Renault x €/veh del escalón",
  "•A • Tabla volumen Dacia  12  30,00 €  360.00 € VN Dacia x €/veh del escalón",
  "B . VO vendidos  - 1°.150 €, 2° 200 €, 3° 250 €; el 4° empieza de nuevo. 50",
  "% si TI < 65 %",
  "iC Preference / Leasing / Fidelity  5  75,00 €  375,00 € Solo con TI ≥ 65%",
  "C • Plus Dacia VN financiado  11.  50,00 €  550,00 € Solo con TI global ≥ 65 % y T| Dacia VN ≥ 70 %",
  "C Otras financieras no MFS  50,00 €  - Solo con TI ≥ 65 %",
  "D • Venta de servicios  220,00 € Penetración servicios 143% (min. 135 %); prima",
  "generada 220 €",
  "Acciones del mes + calidad  378,00 € Detalle en la otra cara (hoja 2)",
  "Regularización mes anterior",
  "Otros ajustes",
  "TOTAL A PERCIBIR (bruto) = suma de los conceptos anteriores  2.043,00 €|Cuadra con Cálculo AACC",
  "3. Detalle de acciones del mes y calidad",
  "Concepto  Importe",
  "Acción Bigster/Jogger/Duster stock + 180 300,00 €",
  "Calidad Mes  78,00 €",
  "4. Pedidos VN hechos en el mes (informativo)",
  "Pedidos  Matriculados en el",
  "Marca  Pendientes (cartera)  Cómo cuentan",
  "del mes  mes",
  "Renault  3  2  1 Informativo",
  "Dacia  91  3 Informativo",
  "5. Vehículos que computan",
  "Marca • Modelo/",
  "Matricula  VN / VO  Fecha  Cliente  Financiado MFS",
  "Orinen",
  "1001BBC  VN  Renault • Nueva Espact  28/10/2026 CLIENTE PRUEBA 1  ISI",
  "1002BBD  VN  Renault • Austral  29/10/2026 CLIENTE PRUEBA 2SI",
  "1003BBF  VN  Dacia - Sandero  14/10/2026 CLIENTE PRUEBA 3 SI",
  "1004BBG  VN  Dacia • Sandero  14/10/2026 CLIENTE PRUEBA 4",
  "1005BBH  VN  Dacia • Sandero  30/10/2026 CLIENTE PRUEBA 5 SI",
  "1006BBJ  VN  Dacia • Sandero  29/10/2026 CLIENTE PRUEBA 6 NO",
  "1007BBK  VN  Dacia • Sandero  15/10/2026 CLIENTE PRUEBA 7 \\SI",
  "1008BBL  IVN  Dacia • Sandero  28/10/2026 CLIENTE PRUEBA 8 SI",
  "1009BBM  VN  Dacia • Sandero  05/10/2026 CLIENTE PRUEBA 9  NO",
  "1010BBN  VN  Dacia • Sandero  27/10/2026 CLIENTE PRUEBA 10 SI",
  "1011BBP  VN  Dacia • Sandero  27/10/2026 CLIENTE PRUEBA 11 ;SI",
  "1012BBR  VN  Dacia • JOGGER  26/10/2026 CLIENTE PRUEBA 12 SI",
  "1013BBS  VN  Dacia • DUSTER  19/10/2026 CLIENTE PRUEBA 13 SI",
  "1014BBT  VN  Dacia • BIGSTER  15/10/2026 CLIENTE PRUEBA 14,SI",
  "Conforme: Vendedor Prueba  Fecha:  02/12/2026",
];

describe("lectura de la rejilla de la empresa (formato nuevo)", () => {
  const r = leerRejillaEmpresa(OCTUBRE);
  it("mes, comercial y realización", () => {
    expect(r.mes).toBe("2026-10");
    expect(r.comercial).toBe("Vendedor PRUEBA");
    expect(r.realizacion).toEqual({ renault: 2, dacia: 12, vo: null, financiadas: 13, ventasBase: 14, tiTotal: 929, escalon: -1 });
  });
  it("conceptos con unidades, €/unidad e importe", () => {
    const c = Object.fromEntries(r.conceptos.map((x) => [x.clave, x]));
    expect(c.volumen_renault).toMatchObject({ unidades: 2, porUnidad: 8000, importe: 16000 });
    expect(c.volumen_dacia).toMatchObject({ unidades: 12, porUnidad: 3000, importe: 36000 });
    expect(c.vo.importe).toBe(0);
    expect(c.preference).toMatchObject({ unidades: 5, porUnidad: 7500, importe: 37500 });
    expect(c.plus_dacia).toMatchObject({ unidades: 11, porUnidad: 5000, importe: 55000 });
    expect(c.otras_financieras.importe).toBe(0);
    expect(c.servicios.importe).toBe(22000);
    expect(c.acciones.importe).toBe(37800);
    expect(c.regularizacion.importe).toBeNull();
    expect(r.total).toBe(204300);
  });
  it("acciones y calidad de la cara 2", () => {
    expect(r.acciones).toEqual([
      { concepto: "Acción Bigster/Jogger/Duster stock + 180", importe: 30000 },
      { concepto: "Calidad Mes", importe: 7800 },
    ]);
  });
  it("los 14 coches que computan, con la columna Financiado MFS", () => {
    expect(r.coches).toHaveLength(14);
    expect(r.coches[0]).toMatchObject({ matricula: "1001BBC", clase: "VN", fecha: "28/10/2026", cliente: "CLIENTE PRUEBA 1", financiado: true });
    expect(r.coches[1].financiado).toBeNull(); // «…2SI» pegado: no se puede saber
    expect(r.coches[3].financiado).toBeNull(); // sin leer
    expect(r.coches[5].financiado).toBe(false);
    expect(r.coches[7].clase).toBe("VN"); // «IVN»
    expect(r.coches[13]).toMatchObject({ marcaModelo: "Dacia · BIGSTER", financiado: true });
  });
  it("en el VO no confunde el «65 %» de la explicación con las unidades", () => {
    const r2 = leerRejillaEmpresa(["B . VO vendidos  % si TI < 65 %", "Liquidación de comisiones"]);
    expect(r2.conceptos.find((c) => c.clave === "vo")?.unidades ?? null).toBeNull();
  });
  it("importes con punto de miles o con punto en vez de coma", () => {
    expect(eurosDeTexto("2.043,00 € y 360.00 € y stock + 180 300,00 €")).toEqual([204300, 36000, 30000]);
  });
});

describe("cruce con la app", () => {
  const hoja = leerRejillaEmpresa(OCTUBRE);
  const app = (): DatosApp => ({
    coches: hoja.coches.map((c, i) => ({ idExpediente: i + 1, matricula: c.matricula, marca: c.marcaModelo.split(" ")[0], cliente: c.cliente, vehiculo: c.marcaModelo, financiado: c.financiado ?? true, importeCoche: 0 })),
    conceptos: {
      volumen_renault: { unidades: 2, importe: 16000 },
      volumen_dacia: { unidades: 12, importe: 36000 },
      vo: { unidades: 0, importe: 0 },
      preference: { unidades: 5, importe: 37500 },
      plus_dacia: { unidades: 11, importe: 55000 },
      otras_financieras: { unidades: 0, importe: 0 },
      servicios: { unidades: null, importe: 22000 },
      acciones: { unidades: null, importe: 37800 },
      regularizacion: { unidades: null, importe: 0 },
      otros: { unidades: null, importe: 0 },
    },
    realizacion: { renault: 2, dacia: 12, vo: 0, financiadas: 13, ventasBase: 14, tiTotal: 929, escalon: -1 },
    total: 204300,
  });

  it("si todo coincide no hay nada pendiente", () => {
    const l = cruzarRejilla(hoja, app());
    expect(l.filter((x) => x.estado !== "ok")).toEqual([]);
    expect(estadoRejilla(l, {}).estado).toBe("revisada");
  });

  it("un coche de la app que no está en la hoja sale el primero; uno de la hoja que no está en la app también se marca", () => {
    const a = app();
    a.coches.push({ idExpediente: 99, matricula: "9999ZZZ", marca: "Dacia", cliente: "OTRO", vehiculo: "Dacia Sandero", financiado: false, importeCoche: 0 });
    a.coches = a.coches.filter((c) => c.matricula !== "1005BBH");
    const l = cruzarRejilla(hoja, a);
    expect(l[0]).toMatchObject({ clave: "coche:9999ZZZ", estado: "falta_en_hoja" });
    expect(l.find((x) => x.clave === "coche:1005BBH")?.estado).toBe("falta_en_app");
  });

  it("importes distintos con su diferencia, y estados de validación", () => {
    const a = app();
    a.conceptos.acciones = { unidades: null, importe: 30000 };
    a.total = 196500;
    const l = cruzarRejilla(hoja, a);
    expect(l.find((x) => x.clave === "concepto:acciones")).toMatchObject({ estado: "distinto", diferencia: 7800 });
    expect(estadoRejilla(l, {})).toMatchObject({ estado: "pendiente", pendientes: 2 });
    const en = "2026-12-04T10:00:00Z";
    expect(estadoRejilla(l, { "concepto:acciones": { decision: "aparcado", nota: "Falta calidad", en }, total: { decision: "aparcado", nota: "", en } }).estado).toBe("aparcada");
    expect(estadoRejilla(l, { "concepto:acciones": { decision: "correcto", nota: "", en }, total: { decision: "correcto", nota: "", en } }).estado).toBe("revisada");
  });
});

describe("rejilla antigua («Resultado PROPIO»)", () => {
  const lineas = ["Resultado PROPIO  Alfonso ALCAIDE", "N° FASA / MATRICULA 6698NSJ 7191NSK 7666NSG 7243NSH", "IMPORTE 60,00 60,00 20,00 20,00"];
  it("saca los importes de la línea IMPORTE si el lector de la cuadrícula no los lee", () => {
    expect(importesDeLineasAntiguas(["CONTRATOS SERVICIO IMPORTE 60,00 60,00 20,00 20,00  RENAULT MÁSTER"], 4)).toEqual([6000, 6000, 2000, 2000]);
    expect(importesDeLineasAntiguas(["IMPORTE 60,00"], 4)).toBeNull();
  });
  it("saca el importe de la línea de cada matrícula", () => {
    const l = ["1  6698NSJ  VNR  60,00  60,00  4  2", "7666 NSG  VND  20,00  20,00  PENETRACION PART", "7243NSH VND 20,00 RIV RENAULT 6,07%"];
    expect(importeDeFilaAntigua(l, "6698NSJ")).toBe(6000);
    expect(importeDeFilaAntigua(l, "7666NSG")).toBe(2000);
    expect(importeDeFilaAntigua(l, "7243NSH")).toBe(2000);
    expect(importeDeFilaAntigua(l, "1111BBB")).toBeNull();
  });
  it("se distingue de la nueva", () => {
    expect(esFormatoAntiguo(lineas)).toBe(true);
    expect(esFormatoAntiguo(OCTUBRE)).toBe(false);
    expect(esFormatoNuevo(OCTUBRE)).toBe(true);
    expect(esFormatoNuevo(lineas)).toBe(false);
    // Un documento que no es rejilla (una nómina) no es de ningún formato
    const nomina = ["EMPRESA DOMICILIO", "Salario Base 1.292,16", "LIQUIDO A PERCIBIR 1.781,51"];
    expect(esFormatoAntiguo(nomina) || esFormatoNuevo(nomina)).toBe(false);
  });
  it("coteja el importe de cada coche y la suma", () => {
    const hoja = lecturaAntigua("2026-09", [
      { matricula: "6698NSJ", importe: 6000 },
      { matricula: "7191NSK", importe: 6000 },
      { matricula: "7666NSG", importe: 2000 },
    ]);
    expect(hoja.total).toBe(14000);
    const app: DatosApp = {
      coches: [
        { idExpediente: 1, matricula: "6698NSJ", marca: "Renault", cliente: "A", vehiculo: "Renault Clio", financiado: true, importeCoche: 6000 },
        { idExpediente: 2, matricula: "7191NSK", marca: "Renault", cliente: "B", vehiculo: "Renault Clio", financiado: true, importeCoche: 8000 },
        { idExpediente: 3, matricula: "7243NSH", marca: "Dacia", cliente: "C", vehiculo: "Dacia Sandero", financiado: false, importeCoche: 2000 },
      ],
      conceptos: Object.fromEntries(["volumen_renault", "volumen_dacia", "vo", "preference", "plus_dacia", "otras_financieras", "servicios", "acciones", "regularizacion", "otros"].map((k) => [k, { unidades: null, importe: 0 }])) as DatosApp["conceptos"],
      realizacion: { renault: 2, dacia: 1, vo: 0, financiadas: 2, ventasBase: 3, tiTotal: 667, escalon: 0 },
      total: 16000,
    };
    const l = cruzarRejilla(hoja, app);
    expect(l.find((x) => x.clave === "coche:7243NSH")?.estado).toBe("falta_en_hoja");
    expect(l.find((x) => x.clave === "coche:7666NSG")?.estado).toBe("falta_en_app");
    expect(l.find((x) => x.clave === "coche:7191NSK")).toMatchObject({ estado: "distinto", diferencia: -2000 });
    expect(l.find((x) => x.clave === "coche:6698NSJ")?.estado).toBe("ok");
    expect(l.find((x) => x.clave === "total")).toMatchObject({ estado: "distinto", diferencia: 14000 - 16000 });
    // La antigua no tiene conceptos ni realización
    expect(l.some((x) => x.bloque === "importes" || x.bloque === "realizacion")).toBe(false);
  });
});
