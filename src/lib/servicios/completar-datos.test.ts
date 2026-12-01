import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import {
  clientes,
  emailsClientes,
  estadoVehiculo,
  expedientes,
  importacionesBloques,
  marcas,
  modelos,
  pagosRci,
  tipoDeVenta,
} from "@/db/schema";
import { crearUsuarioPrueba, reiniciarBd } from "../../../tests/ayudas";
import {
  aplicarCompletado,
  deshacerBloque,
  esquemaFilaCompletar,
  previsualizarCompletado,
} from "./completar-datos";
import { candidatosDePago, procesarPago } from "./pagos-rci";

beforeEach(reiniciarBd);

const fila = (o: Record<string, unknown>) =>
  esquemaFilaCompletar.parse({ fila: 2, ...o });

async function escenario(clase: "VN" | "VO" = "VN") {
  const admin = await crearUsuarioPrueba("administrador");
  const [cli] = await db
    .insert(clientes)
    .values({ clienteId: "c1", nombre: "Fernando Prado Soler" })
    .returning();
  const [est] = await db
    .insert(estadoVehiculo)
    .values({ nombreEstadoVehiculo: clase === "VO" ? "Usado" : "Nuevo", clase })
    .returning();
  const [exp] = await db
    .insert(expedientes)
    .values({
      idUsuario: admin.idUsuario,
      idCliente: cli.id,
      idEstadoVehiculo: est.idEstadoVehiculo,
      vin: "UU1DJF00000000001",
      matricula: "5913NPZ",
      fechaExpediente: "2026-09-02",
    })
    .returning();
  return { admin, cli, exp };
}

describe("completar datos desde un listado", () => {
  it("encuentra el expediente por bastidor, propone rellenar y corregir, y nunca crea nada", async () => {
    const { admin, exp } = await escenario();
    const r = await previsualizarCompletado(db, admin, [
      fila({
        cliente: "FERNANDO PRADO SOLER",
        nif: "36914792E",
        bastidor: "UU1DJF00000000001",
        matricula: "7226NTG",
        marca: "DACIA",
        modelo: "Nueva Sandero",
        fFactura: null,
        fMatriculacion: "2026-10-14",
        fEntrega: "2026-10-15",
        email: "f.prado@hotmail.com",
        telefono: "606184618",
      }),
      fila({ fila: 3, cliente: "NADIE QUE EXISTA", bastidor: "ZZZ" }),
      fila({ fila: 4, cliente: "ANULADO", estado: "Anulado" }),
    ]);
    const f = r.filas[0];
    expect(f.idExpediente).toBe(exp.idExpediente);
    expect(f.coincide).toBe("bastidor");
    const campos = Object.fromEntries(f.propuestas.map((p) => [p.campo, p]));
    expect(campos.matricula).toMatchObject({
      tipo: "corregir",
      actual: "5913NPZ",
      nuevo: "7226NTG",
    });
    expect(campos.fecha_matriculacion.tipo).toBe("rellenar");
    expect(campos.dni.tipo).toBe("rellenar");
    expect(campos.email).toBeDefined();
    expect(campos.vin).toBeUndefined();
    expect(r.filas[1].estado).toBe("sin_coincidencia");
    expect(r.filas[2].estado).toBe("anulado");
    expect(await db.select().from(expedientes)).toHaveLength(1);
  });

  it("si el listado trae el mismo pedido dos veces (uno anulado y otro vivo) y los dos caen en el mismo expediente, manda el vivo y el anulado no toca nada", async () => {
    const { admin, exp } = await escenario();
    const viva = {
      cliente: "FERNANDO PRADO SOLER",
      bastidor: "UU1DJF00000000001",
      estado: "Distribución",
    };
    const anulada = {
      cliente: "FERNANDO PRADO SOLER",
      bastidor: "VF1OTROBASTIDOR001",
      estado: "Anulado",
      fCreado: "2026-08-20",
    };
    // En los dos órdenes posibles del Excel
    for (const filas of [
      [fila({ ...anulada, fila: 2 }), fila({ ...viva, fila: 3 })],
      [fila({ ...viva, fila: 2 }), fila({ ...anulada, fila: 3 })],
    ]) {
      const r = await previsualizarCompletado(db, admin, filas);
      const fa = r.filas.find((f) => f.estadoListado === "Anulado")!;
      const fv = r.filas.find((f) => f.estadoListado === "Distribución")!;
      expect(fv.idExpediente).toBe(exp.idExpediente);
      expect(fv.propuestas.find((p) => p.campo === "estado_intranet")?.nuevo).toBe("Distribución");
      expect(fv.motivo).toMatch(/pedido anterior anulado/);
      // La fila anulada ya no apunta al expediente ni propone nada (ni cambiarle el bastidor, ni dejarlo «Anulado», ni deshabilitarlo)
      expect(fa.estado).toBe("anulado");
      expect(fa.idExpediente).toBeNull();
      expect(fa.propuestas).toEqual([]);
      expect(fa.motivo).toMatch(/el que vale es el de la fila/);
    }
    // Un pedido que SOLO viene anulado sigue proponiendo marcarlo como anulado
    const solo = await previsualizarCompletado(db, admin, [
      fila({ cliente: "FERNANDO PRADO SOLER", estado: "Anulado" }),
    ]);
    expect(solo.filas[0].idExpediente).toBe(exp.idExpediente);
    expect(solo.filas[0].propuestas.find((p) => p.campo === "estado_intranet")?.nuevo).toBe("Anulado");
  });

  it("solo localiza por las referencias que se elijan", async () => {
    const { admin, exp } = await escenario();
    const f = fila({
      cliente: "Fernando Prado Soler",
      bastidor: "UU1DJF00000000001",
    });
    expect(
      (await previsualizarCompletado(db, admin, [f], ["matricula", "nif"]))
        .filas[0].estado,
    ).toBe("sin_coincidencia");
    const r = await previsualizarCompletado(db, admin, [f], ["nombre"]);
    expect(r.filas[0].idExpediente).toBe(exp.idExpediente);
    expect(r.filas[0].coincide).toBe("nombre");
  });

  it("en un usado no toca la fecha de matriculación del vehículo", async () => {
    const { admin } = await escenario("VO");
    const r = await previsualizarCompletado(db, admin, [
      fila({
        bastidor: "UU1DJF00000000001",
        fMatriculacion: "2017-11-28",
        fEntrega: "2026-10-15",
      }),
    ]);
    const campos = r.filas[0].propuestas.map((p) => p.campo);
    expect(campos).not.toContain("fecha_matriculacion");
    expect(campos).toContain("fecha_primera_matriculacion");
    expect(campos).toContain("fecha_entrega");
  });

  it("en un usado la fecha de facturación sale de la «Fra. prevista» del listado", async () => {
    const { admin } = await escenario("VO");
    const r = await previsualizarCompletado(db, admin, [
      fila({ bastidor: "UU1DJF00000000001", fFactura: "2026-10-31" }),
    ]);
    expect(
      r.filas[0].propuestas.find((p) => p.campo === "fecha_facturacion"),
    ).toMatchObject({ nuevo: "2026-10-31", tipo: "rellenar" });
  });

  it("encuentra al cliente por NIF aunque uno traiga ceros delante y otro no, y limpia la matrícula del listado", async () => {
    const { admin, exp, cli } = await escenario();
    await db
      .update(clientes)
      .set({ dni: "02111122K" })
      .where(eq(clientes.id, cli.id));
    await db
      .update(expedientes)
      .set({ vin: null, matricula: null })
      .where(eq(expedientes.idExpediente, exp.idExpediente));
    const r = await previsualizarCompletado(db, admin, [
      fila({ nif: "2111122K", matricula: "E1234ABC(28-11-2017)" }),
    ]);
    expect(r.filas[0].idExpediente).toBe(exp.idExpediente);
    expect(r.filas[0].coincide).toBe("nif");
    const campos = Object.fromEntries(
      r.filas[0].propuestas.map((p) => [p.campo, p]),
    );
    expect(campos.matricula.nuevo).toBe("1234ABC");
    // 02111122K y 2111122K son el mismo documento: no se propone corregirlo
    expect(campos.dni).toBeUndefined();
  });

  it("si el documento no coincide pero es muy parecido, lo sugiere para elegir a mano y se puede asignar el expediente", async () => {
    const { admin, exp, cli } = await escenario();
    await db
      .update(clientes)
      .set({ dni: "36914792E" })
      .where(eq(clientes.id, cli.id));
    const dudosa = fila({ nif: "36914792F", fEntrega: "2026-10-15" });
    const r = await previsualizarCompletado(db, admin, [dudosa]);
    expect(r.filas[0].estado).toBe("sin_coincidencia");
    expect(r.filas[0].candidatos.map((c) => c.id)).toEqual([exp.idExpediente]);
    const manual = await previsualizarCompletado(
      db,
      admin,
      [dudosa],
      undefined,
      { "2": exp.idExpediente },
    );
    expect(manual.filas[0].idExpediente).toBe(exp.idExpediente);
    expect(manual.filas[0].coincide).toBe("manual");
    expect(manual.filas[0].propuestas.map((p) => p.campo)).toContain(
      "fecha_entrega",
    );
  });

  it("con varios pedidos del mismo cliente elige por bastidor o por modelo, y si no puede, avisa de la duda con los candidatos", async () => {
    const { admin, exp, cli } = await escenario();
    await db
      .update(clientes)
      .set({ dni: "36914792E" })
      .where(eq(clientes.id, cli.id));
    await db
      .update(expedientes)
      .set({ vin: null, matricula: null })
      .where(eq(expedientes.idExpediente, exp.idExpediente));
    const [otro] = await db
      .insert(expedientes)
      .values({
        idUsuario: admin.idUsuario,
        idCliente: cli.id,
        fechaExpediente: "2026-09-03",
      })
      .returning();
    const duda = await previsualizarCompletado(db, admin, [
      fila({ nif: "36914792E" }),
    ]);
    expect(duda.filas[0].estado).toBe("ambiguo");
    expect(duda.filas[0].candidatos.map((c) => c.id).sort()).toEqual(
      [exp.idExpediente, otro.idExpediente].sort(),
    );
    await db
      .update(expedientes)
      .set({ vin: "UU1DJF00000000001" })
      .where(eq(expedientes.idExpediente, otro.idExpediente));
    const porBastidor = await previsualizarCompletado(db, admin, [
      fila({ nif: "36914792E", bastidor: "UU1DJF00000000001" }),
    ]);
    expect(porBastidor.filas[0].idExpediente).toBe(otro.idExpediente);
  });

  it("un anulado en el listado se revisa a mano: se ve su expediente y sus cambios, y se puede deshabilitar y deshacer", async () => {
    const { admin, exp } = await escenario();
    const r = await previsualizarCompletado(db, admin, [
      fila({
        bastidor: "UU1DJF00000000001",
        estado: "Anulado",
        fEntrega: "2026-10-15",
      }),
    ]);
    expect(r.filas[0].estado).toBe("anulado");
    expect(r.filas[0].idExpediente).toBe(exp.idExpediente);
    expect(r.filas[0].propuestas.map((p) => p.campo)).toContain(
      "fecha_entrega",
    );
    expect(r.filas[0].motivo).toContain("Anulado en el listado");
    expect(r.resumen.anuladas).toBe(1);
    const a = await aplicarCompletado(db, admin, {
      archivo: "a.xlsx",
      deshabilitar: [exp.idExpediente],
      cambios: [],
    });
    expect(a.expedientesCambiados).toBe(1);
    expect(
      (
        await db
          .select()
          .from(expedientes)
          .where(eq(expedientes.idExpediente, exp.idExpediente))
      )[0].deshabilitado,
    ).toBe(true);
    const [bloque] = await db.select().from(importacionesBloques);
    await deshacerBloque(db, admin, bloque.id);
    expect(
      (
        await db
          .select()
          .from(expedientes)
          .where(eq(expedientes.idExpediente, exp.idExpediente))
      )[0].deshabilitado,
    ).toBe(false);
  });

  it("la hora de «Entrega fijada» se propone con la fecha, se guarda, se quita si cambia el día sin hora nueva y se deshace", async () => {
    const { admin, exp } = await escenario();
    const leer = async () =>
      (
        await db
          .select()
          .from(expedientes)
          .where(eq(expedientes.idExpediente, exp.idExpediente))
      )[0];
    const r = await previsualizarCompletado(db, admin, [
      fila({
        bastidor: "UU1DJF00000000001",
        fEntrega: "2026-11-12",
        hEntrega: "10:30",
      }),
    ]);
    const campos = Object.fromEntries(
      r.filas[0].propuestas.map((p) => [p.campo, p]),
    );
    expect(campos.fecha_entrega).toMatchObject({
      tipo: "rellenar",
      nuevo: "2026-11-12",
    });
    expect(campos.hora_entrega).toMatchObject({
      tipo: "rellenar",
      nuevo: "10:30",
      etiqueta: "Hora de entrega",
    });
    await aplicarCompletado(db, admin, {
      archivo: "a.xlsx",
      cambios: [
        {
          id_expediente: exp.idExpediente,
          campos: [
            { campo: "fecha_entrega", valor: "2026-11-12" },
            { campo: "hora_entrega", valor: "10:30" },
          ],
        },
      ],
    });
    expect(await leer()).toMatchObject({
      fechaEntrega: "2026-11-12",
      horaEntrega: "10:30",
    });
    // Mismo día y misma hora: no hay nada que proponer
    const igual = await previsualizarCompletado(db, admin, [
      fila({
        bastidor: "UU1DJF00000000001",
        fEntrega: "2026-11-12",
        hEntrega: "10:30",
      }),
    ]);
    expect(
      igual.filas[0].propuestas.filter(
        (p) => p.campo === "hora_entrega" || p.campo === "fecha_entrega",
      ),
    ).toHaveLength(0);
    // Otro día sin hora nueva: la hora antigua se quita
    await aplicarCompletado(db, admin, {
      archivo: "b.xlsx",
      cambios: [
        {
          id_expediente: exp.idExpediente,
          campos: [{ campo: "fecha_entrega", valor: "2026-11-13" }],
        },
      ],
    });
    expect(await leer()).toMatchObject({
      fechaEntrega: "2026-11-13",
      horaEntrega: null,
    });
    // Una hora que no es una hora se rechaza
    const mala = await aplicarCompletado(db, admin, {
      archivo: "c.xlsx",
      cambios: [
        {
          id_expediente: exp.idExpediente,
          campos: [{ campo: "hora_entrega", valor: "25:99" }],
        },
      ],
    });
    expect(mala.omitidos[0]).toMatch(/hora de entrega/);
    // Deshacer el último bloque con cambios devuelve la hora
    const bloques = await db.select().from(importacionesBloques);
    await deshacerBloque(db, admin, bloques[1].id);
    expect(await leer()).toMatchObject({
      fechaEntrega: "2026-11-12",
      horaEntrega: "10:30",
    });
  });

  it("un expediente que ya tenía fecha de entrega pero no hora recibe la hora del listado, sin tocar la fecha", async () => {
    const { admin, exp } = await escenario();
    await db
      .update(expedientes)
      .set({ fechaEntrega: "2026-11-12" })
      .where(eq(expedientes.idExpediente, exp.idExpediente));
    const r = await previsualizarCompletado(db, admin, [
      fila({
        bastidor: "UU1DJF00000000001",
        fEntrega: "2026-11-12",
        hEntrega: "16:00",
      }),
    ]);
    const campos = r.filas[0].propuestas.map((p) => p.campo);
    expect(campos).toContain("hora_entrega");
    expect(campos).not.toContain("fecha_entrega");
    await aplicarCompletado(db, admin, {
      archivo: "h.xlsx",
      cambios: [
        {
          id_expediente: exp.idExpediente,
          campos: [{ campo: "hora_entrega", valor: "16:00" }],
        },
      ],
    });
    expect(
      (
        await db
          .select()
          .from(expedientes)
          .where(eq(expedientes.idExpediente, exp.idExpediente))
      )[0],
    ).toMatchObject({ fechaEntrega: "2026-11-12", horaEntrega: "16:00" });
  });

  it("guarda el estado de la intranet (Archivado, Anulado…) para poder filtrar y revisar a mano, y se deshace", async () => {
    const { admin, exp } = await escenario();
    const r = await previsualizarCompletado(db, admin, [
      fila({ bastidor: "UU1DJF00000000001", estado: "Archivado" }),
    ]);
    expect(
      r.filas[0].propuestas.find((p) => p.campo === "estado_intranet"),
    ).toMatchObject({ nuevo: "Archivado", tipo: "rellenar" });
    expect(r.resumen.archivadas).toBe(1);
    await aplicarCompletado(db, admin, {
      archivo: "a.xlsx",
      cambios: [
        {
          id_expediente: exp.idExpediente,
          campos: [{ campo: "estado_intranet", valor: "Archivado" }],
        },
      ],
    });
    expect(
      (
        await db
          .select()
          .from(expedientes)
          .where(eq(expedientes.idExpediente, exp.idExpediente))
      )[0].estadoIntranet,
    ).toBe("Archivado");
    // Con el mismo estado ya no se propone
    expect(
      (
        await previsualizarCompletado(db, admin, [
          fila({ bastidor: "UU1DJF00000000001", estado: "archivado" }),
        ])
      ).filas[0].propuestas.filter((p) => p.campo === "estado_intranet"),
    ).toHaveLength(0);
    const [bloque] = await db.select().from(importacionesBloques);
    await deshacerBloque(db, admin, bloque.id);
    expect(
      (
        await db
          .select()
          .from(expedientes)
          .where(eq(expedientes.idExpediente, exp.idExpediente))
      )[0].estadoIntranet,
    ).toBeNull();
  });

  it("un nuevo que el listado deja cobrado (Matriculación, Post-venta, Archivado) sin fecha de facturación la recibe propuesta; en Comercial o Distribución, no", async () => {
    const { admin } = await escenario();
    const propuesta = (estado: string) =>
      previsualizarCompletado(db, admin, [
        fila({ bastidor: "UU1DJF00000000001", estado }),
      ]).then((r) =>
        r.filas[0].propuestas.find((p) => p.campo === "fecha_facturacion"),
      );
    for (const estado of ["Matriculación", "Post-venta", "Archivado"])
      expect(await propuesta(estado), estado).toMatchObject({
        tipo: "rellenar",
        nuevo: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      });
    for (const estado of ["Comercial", "Distribución"])
      expect(await propuesta(estado), estado).toBeUndefined();
  });

  it("al pasar a Post-venta un expediente con retoma, lo devuelve para ofrecer el correo; sin retoma o ya en Post-venta, no", async () => {
    const { admin, exp } = await escenario();
    const aplicar = (estado: string) =>
      aplicarCompletado(db, admin, {
        archivo: "a.xlsx",
        cambios: [{ id_expediente: exp.idExpediente, campos: [{ campo: "estado_intranet", valor: estado }] }],
      });
    expect((await aplicar("Post-venta")).entregadosConRetoma).toEqual([]);
    await aplicar("Distribución");
    await db.update(expedientes).set({ retomaMatricula: "1234BCD", retomaVehiculo: "RENAULT Clio" }).where(eq(expedientes.idExpediente, exp.idExpediente));
    const r = await aplicar("Post-venta");
    expect(r.entregadosConRetoma).toMatchObject([{ id_expediente: exp.idExpediente, retoma_matricula: "1234BCD", retoma_vehiculo: "RENAULT Clio" }]);
    expect((await aplicar("Archivado")).entregadosConRetoma).toEqual([]);
  });

  it("rechaza una fecha escrita mal en lugar de guardarla", async () => {
    const { admin, exp } = await escenario();
    const r = await aplicarCompletado(db, admin, {
      archivo: "a",
      cambios: [
        {
          id_expediente: exp.idExpediente,
          campos: [{ campo: "fecha_entrega", valor: "15/10/2026" }],
        },
      ],
    });
    expect(r.camposCambiados).toBe(0);
    expect(r.omitidos[0]).toContain("no es una fecha válida");
  });

  it("aplica solo lo elegido, queda en el log y se puede deshacer", async () => {
    const { admin, exp, cli } = await escenario();
    const catalogosAntes = JSON.stringify([
      await db.select().from(marcas),
      await db.select().from(modelos),
      await db.select().from(tipoDeVenta),
      await db.select().from(estadoVehiculo),
    ]);
    const r = await aplicarCompletado(db, admin, {
      archivo: "Expedientes.csv",
      cambios: [
        {
          id_expediente: exp.idExpediente,
          campos: [
            { campo: "matricula", valor: "7226NTG" },
            { campo: "dni", valor: "36914792E" },
            { campo: "email", valor: "f@x.com" },
          ],
        },
      ],
    });
    expect(r.expedientesCambiados).toBe(1);
    expect(r.camposCambiados).toBe(3);
    const [e1] = await db
      .select()
      .from(expedientes)
      .where(eq(expedientes.idExpediente, exp.idExpediente));
    expect(e1.matricula).toBe("7226NTG");
    expect(e1.fechaEntrega).toBeNull();
    expect(
      (await db.select().from(clientes).where(eq(clientes.id, cli.id)))[0].dni,
    ).toBe("36914792E");
    const [bloque] = await db.select().from(importacionesBloques);
    expect(bloque.modificados).toBe(1);
    // Nunca se crea ni se cambia una marca, un modelo, un tipo de venta ni un estado
    expect(
      JSON.stringify([
        await db.select().from(marcas),
        await db.select().from(modelos),
        await db.select().from(tipoDeVenta),
        await db.select().from(estadoVehiculo),
      ]),
    ).toBe(catalogosAntes);
    expect(e1.idModelo).toBe(exp.idModelo);

    const d = await deshacerBloque(db, admin, bloque.id);
    expect(d.revertidos).toBe(3);
    const [e2] = await db
      .select()
      .from(expedientes)
      .where(eq(expedientes.idExpediente, exp.idExpediente));
    expect(e2.matricula).toBe("5913NPZ");
    expect(
      (await db.select().from(clientes).where(eq(clientes.id, cli.id)))[0].dni,
    ).toBeNull();
    expect(await db.select().from(emailsClientes)).toHaveLength(0);
    expect(await db.select().from(importacionesBloques)).toHaveLength(0);
  });

  it("al deshacer conserva lo que se haya cambiado después", async () => {
    const { admin, exp } = await escenario();
    await aplicarCompletado(db, admin, {
      archivo: "a.csv",
      cambios: [
        {
          id_expediente: exp.idExpediente,
          campos: [{ campo: "matricula", valor: "7226NTG" }],
        },
      ],
    });
    await db
      .update(expedientes)
      .set({ matricula: "1111AAA" })
      .where(eq(expedientes.idExpediente, exp.idExpediente));
    const [bloque] = await db.select().from(importacionesBloques);
    const d = await deshacerBloque(db, admin, bloque.id);
    expect(d.revertidos).toBe(0);
    expect(d.conservados[0]).toContain("se cambió después");
    expect(
      (
        await db
          .select()
          .from(expedientes)
          .where(eq(expedientes.idExpediente, exp.idExpediente))
      )[0].matricula,
    ).toBe("1111AAA");
  });

  it("pedido a nombre del hijo y pago e intranet a nombre de la madre: se sugiere el expediente por pistas, se cambia el titular dejando nota y el pago pendiente se engancha solo", async () => {
    const admin = await crearUsuarioPrueba("administrador");
    const [tipo] = await db
      .insert(tipoDeVenta)
      .values({
        nombreTipoVenta: "Preference",
        categoria: "preference",
        requiereRciAlMatricular: true,
      })
      .returning();
    const [est] = await db
      .insert(estadoVehiculo)
      .values({ nombreEstadoVehiculo: "Nuevo", clase: "VN" })
      .returning();
    const [marca] = await db
      .insert(marcas)
      .values({ nombre: "Dacia" })
      .returning();
    const [modelo] = await db
      .insert(modelos)
      .values({ marcaId: marca.idMarca, nombreModelo: "Sandero Stepway" })
      .returning();
    const [hijo] = await db
      .insert(clientes)
      .values({
        clienteId: "h1",
        nombre: "Diego Fuentes Herrera",
        dni: "01234589H",
      })
      .returning();
    const [exp] = await db
      .insert(expedientes)
      .values({
        idUsuario: admin.idUsuario,
        idCliente: hijo.id,
        idTipoDeVenta: tipo.idTipoDeVenta,
        idEstadoVehiculo: est.idEstadoVehiculo,
        idModelo: modelo.idModelo,
        fechaExpediente: "2026-03-30",
      })
      .returning();
    // Otro expediente que no debe ganar: otra fecha y otro cliente
    const [otroCli] = await db
      .insert(clientes)
      .values({ clienteId: "o1", nombre: "Pedro Gomez Ruiz", dni: "11111111H" })
      .returning();
    const [otro] = await db
      .insert(expedientes)
      .values({
        idUsuario: admin.idUsuario,
        idCliente: otroCli.id,
        idTipoDeVenta: tipo.idTipoDeVenta,
        fechaExpediente: "2026-08-01",
      })
      .returning();

    // El pago llega a nombre de la madre: no hay expediente suyo, queda pendiente
    const PDF = Buffer.from("%PDF-1.4\n%prueba\n");
    const textoPago = [
      "DETALLE DE LA LIQUIDACIÓN DE PAGO",
      "RCI Banque S.A.",
      "NÚMERO DE OPERACIÓN  FECHA DE PAGO  PUNTO DE RED",
      "202600000010  09/04/2026  5081",
      "DATOS VEHÍCULO",
      "Marca  Modelo  Matrícula  Fecha Matriculación  Número de Chasis",
      "DACIA  SANDERO  UU1DJF00X76729081",
      "DATOS ADQUIRIENTE",
      "Nombre y Apellidos/Razón Social:  Ana Isabel HERRERA MARIN  N.I.F.:  65667791P",
      "Domicilio:  CALLE X  Código postal: 28522",
      "DATOS DE LA PERSONA QUE REPRESENTA A RCI BANQUE S.A.",
      "Nombre y Apellidos/Razón Social:  OTRA PERSONA  N.I.F.:  61223357W",
    ].join("\n");
    const pago = await procesarPago(
      db,
      admin,
      { datos: PDF, nombre: "pago.pdf" },
      textoPago,
    );
    expect(pago.estado).toBe("pendiente");
    // En el propio pago también se sugiere el expediente del hijo por pistas (otro titular, mismo coche)
    const sugeridos = await candidatosDePago(db, admin, pago.id);
    expect(sugeridos.motivo).toContain("podrían ser el suyo");
    expect(sugeridos.candidatos[0]).toMatchObject({ id: exp.idExpediente });
    expect(sugeridos.candidatos[0].motivo).toContain(
      "apellido en común (Herrera)",
    );

    // El listado trae a la madre: ningún dato exacto coincide, pero las pistas señalan el expediente del hijo
    const excel = fila({
      cliente: "Ana Isabel HERRERA MARIN",
      nif: "65667791P",
      bastidor: "UU1DJF00X76729081",
      marca: "DACIA",
      modelo: "Sandero Stepway",
      fCreado: "2026-04-02",
      estado: "Archivado",
      fMatriculacion: "2026-04-20",
    });
    const r = await previsualizarCompletado(db, admin, [excel]);
    expect(r.filas[0].estado).toBe("sin_coincidencia");
    expect(r.filas[0].motivo).toContain("pago de RCI pendiente");
    expect(r.filas[0].candidatos[0]).toMatchObject({
      id: exp.idExpediente,
      probable: true,
    });
    expect(r.filas[0].candidatos[0].motivo).toContain(
      "apellido en común (Herrera)",
    );
    expect(r.filas[0].candidatos.map((c) => c.id)).not.toContain(
      otro.idExpediente,
    );

    // Se asocia a mano: se propone cambiar el titular además de rellenar bastidor y fechas
    const manual = await previsualizarCompletado(
      db,
      admin,
      [excel],
      undefined,
      { "2": exp.idExpediente },
    );
    const campos = Object.fromEntries(
      manual.filas[0].propuestas.map((p) => [p.campo, p]),
    );
    expect(campos.cliente_nombre).toMatchObject({
      actual: "Diego Fuentes Herrera",
      nuevo: "Ana Isabel HERRERA MARIN",
    });
    expect(campos.dni.nuevo).toBe("65667791P");
    expect(campos.vin.nuevo).toBe("UU1DJF00X76729081");

    const a = await aplicarCompletado(db, admin, {
      archivo: "Expedientes_VN.xlsx",
      cambios: [
        {
          id_expediente: exp.idExpediente,
          campos: manual.filas[0].propuestas.map((p) => ({
            campo: p.campo,
            valor: p.nuevo,
          })),
        },
      ],
    });
    expect(a.pagosEnlazados).toBe(1);
    const [e1] = await db
      .select()
      .from(expedientes)
      .where(eq(expedientes.idExpediente, exp.idExpediente));
    const [c1] = await db
      .select()
      .from(clientes)
      .where(eq(clientes.id, hijo.id));
    expect(c1).toMatchObject({
      nombre: "Ana Isabel HERRERA MARIN",
      dni: "65667791P",
    });
    expect(c1.comentarios).toContain("Diego Fuentes Herrera (01234589H)");
    expect(e1.comentarios).toContain("Cambio de titular");
    expect(e1.fechaRci).toBe("2026-04-09");
    expect(
      (await db.select().from(pagosRci).where(eq(pagosRci.id, pago.id)))[0],
    ).toMatchObject({ estado: "aplicado", idExpediente: exp.idExpediente });

    // Deshacer el listado devuelve el titular y quita las notas
    const [bloque] = await db.select().from(importacionesBloques);
    await deshacerBloque(db, admin, bloque.id);
    const [c2] = await db
      .select()
      .from(clientes)
      .where(eq(clientes.id, hijo.id));
    expect(c2).toMatchObject({
      nombre: "Diego Fuentes Herrera",
      dni: "01234589H",
      comentarios: null,
    });
    expect(
      (
        await db
          .select()
          .from(expedientes)
          .where(eq(expedientes.idExpediente, exp.idExpediente))
      )[0].comentarios,
    ).toBeNull();
  });
});
