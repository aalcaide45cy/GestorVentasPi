import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { copiasSeguridad, emailsUsuarios, marcas, plantillasPlan, plantillasTarifasVn, sesiones, usuarios } from "@/db/schema";
import { crearUsuarioPrueba, reiniciarBd } from "../../../tests/ayudas";
import { copiaAutomaticaSiToca } from "./planificador";
import {
  aplicarRetencion,
  borrarCopia,
  copiasSobrantes,
  crearCopia,
  enMantenimiento,
  estadoCopias,
  guardarAjustesCopias,
  leerAjustesCopias,
  borrarCopiasInvalidas,
  asegurarCopiaReciente,
  listarCopias,
  motivoCopiaInvalida,
  restaurarCopiaCompleta,
  sha256DeFichero,
  anadirTrozoSubida,
  bytesDeSubida,
  iniciarRestauracion,
  leerEstadoRestauracion,
  terminarSubida,
} from "./copias";

/** Las pruebas que usan pg_dump/pg_restore se ejecutan con el cliente del contenedor de desarrollo si no hay uno local. */
function configurarPg(): boolean {
  try {
    execFileSync("pg_dump", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    /* sin cliente local */
  }
  try {
    const contenedor = process.env.PG_CONTENEDOR ?? "gestorventas-db";
    execFileSync("docker", ["exec", contenedor, "pg_dump", "--version"], { stdio: "ignore" });
    const clave = decodeURIComponent(new URL(process.env.DATABASE_URL as string).password);
    process.env.PG_DUMP_CMD = `docker exec -i -e PGPASSWORD=${clave} ${contenedor} pg_dump`;
    process.env.PG_RESTORE_CMD = `docker exec -i -e PGPASSWORD=${clave} ${contenedor} pg_restore`;
    return true;
  } catch {
    return false;
  }
}

const hayPg = configurarPg();
let dir = "";

beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "gv-copias-"));
  process.env.BACKUP_DIR = dir;
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(reiniciarBd);

describe("retención (sin PostgreSQL)", () => {
  const dia = (d: string) => new Date(`${d}T03:30:00`);
  it("conserva N diarias + M semanales + K mensuales y propone borrar el resto", () => {
    const copias = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, creadaEn: new Date(2026, 0, 1 + i, 3, 30) }));
    const sobran = copiasSobrantes(copias, { retDiarias: 14, retSemanales: 4, retMensuales: 2 });
    const quedan = copias.filter((c) => !sobran.includes(c.id));
    expect(quedan.length).toBeGreaterThanOrEqual(14);
    expect(quedan.length).toBeLessThanOrEqual(14 + 4 + 2);
    // las 14 más recientes siempre se conservan
    const recientes = copias.slice(-14).map((c) => c.id);
    for (const id of recientes) expect(sobran).not.toContain(id);
    // la más antigua (1 de enero) es la última de enero... no la del último día de enero: se borra
    expect(sobran).toContain(1);
  });
  it("una sola copia al día cuenta como diaria", () => {
    const c = [
      { id: 1, creadaEn: dia("2026-02-01") },
      { id: 2, creadaEn: new Date("2026-02-01T20:00:00") },
    ];
    expect(copiasSobrantes(c, { retDiarias: 1, retSemanales: 0, retMensuales: 0 })).toEqual([1]);
  });
});

describe("copias vacías o rotas (sin PostgreSQL)", () => {
  it("un fichero vacío o diminuto nunca se da por válido", async () => {
    const vacio = path.join(dir, "gv_20260101_000000_manual.dump");
    writeFileSync(vacio, "");
    expect(await motivoCopiaInvalida(vacio)).toMatch(/vacía/);
    writeFileSync(vacio, "x".repeat(300));
    expect(await motivoCopiaInvalida(vacio)).toMatch(/demasiado pequeña/);
    expect(await motivoCopiaInvalida(path.join(dir, "no-existe.dump"))).toMatch(/no existe/);
  });

  it("una copia vacía de la carpeta se registra como inválida y se puede borrar sin tocar las demás", async () => {
    const vacio = path.join(dir, "gv_20260102_000000_auto.dump");
    writeFileSync(vacio, "");
    const lista = await listarCopias(db);
    const mala = lista.find((c) => c.nombre === "gv_20260102_000000_auto.dump");
    expect(mala).toMatchObject({ estado: "error" });
    const r = await borrarCopiasInvalidas(db);
    expect(r.borradas).toBeGreaterThanOrEqual(1);
    expect(existsSync(vacio)).toBe(false);
    expect((await listarCopias(db)).some((c) => c.nombre === "gv_20260102_000000_auto.dump")).toBe(false);
  });
});

describe("ajustes", () => {
  it("valores por defecto y guardado validado", async () => {
    expect(await leerAjustesCopias(db)).toEqual({ automatica: true, hora: "03:30", retDiarias: 14, retSemanales: 8, retMensuales: 12, driveAutomatica: false, driveFrecuencia: "todas", driveCarpeta: "GestorVentasPi-Copias", driveMaximo: 0, avisoMaxCopias: 40, avisoMaxGb: 0, portables: true });
    await guardarAjustesCopias(db, { automatica: false, hora: "04:15", retDiarias: 7, retSemanales: 2, retMensuales: 3, driveAutomatica: true });
    expect((await leerAjustesCopias(db)).hora).toBe("04:15");
    await expect(guardarAjustesCopias(db, { automatica: true, hora: "25:99", retDiarias: 7, retSemanales: 2, retMensuales: 3, driveAutomatica: false })).rejects.toThrow();
  });
});

const flujo = (b: Buffer) => new Blob([new Uint8Array(b)]).stream();
const ID_SUBIDA = "0123456789abcdef0123456789abcdef";

describe("subida por trozos (sin PostgreSQL)", () => {
  it("añade los trozos en orden, avisa si no encajan y no duplica un trozo repetido", async () => {
    const id = "a".repeat(32);
    expect(await bytesDeSubida(id)).toBe(0);
    expect(await anadirTrozoSubida(id, 0, flujo(Buffer.from("hola ")))).toBe(5);
    // Un trozo que empieza donde no toca (por ejemplo, repetido tras perder la respuesta) no se añade
    await expect(anadirTrozoSubida(id, 0, flujo(Buffer.from("hola ")))).rejects.toMatchObject({ status: 409 });
    expect(await anadirTrozoSubida(id, 5, flujo(Buffer.from("mundo")))).toBe(10);
    expect(await bytesDeSubida(id)).toBe(10);
    expect(readFileSync(path.join(dir, `.subida-${id}.parcial`), "utf8")).toBe("hola mundo");
    // Un trozo vacío no cambia nada
    expect(await anadirTrozoSubida(id, 10, null)).toBe(10);
  });

  it("rechaza identificadores raros y cierres incompletos o sin fichero", async () => {
    await expect(bytesDeSubida("../../etc/passwd")).rejects.toMatchObject({ status: 400 });
    await expect(terminarSubida(db, ID_SUBIDA, "copia.dump", 10, 1)).rejects.toMatchObject({ status: 404 });
    await anadirTrozoSubida(ID_SUBIDA, 0, flujo(Buffer.from("1234")));
    await expect(terminarSubida(db, ID_SUBIDA, "copia.dump", 10, 1)).rejects.toMatchObject({ status: 409 });
    await expect(terminarSubida(db, ID_SUBIDA, "copia.txt", 4, 1)).rejects.toMatchObject({ status: 400 });
  });

  it("no hay restauración registrada al empezar", async () => {
    expect(await leerEstadoRestauracion()).toBeNull();
  });
});

describe.skipIf(!hayPg)("copias completas con PostgreSQL", () => {
  it("crea una copia .dump con su SHA-256, permisos y registro", async () => {
    const admin = await crearUsuarioPrueba("administrador");
    const c = await crearCopia(db, "manual", admin.idUsuario);
    expect(c.nombre).toMatch(/^gv_\d{8}_\d{6}_manual\.dump$/);
    expect(c.tamano).toBeGreaterThan(1000);
    const ruta = path.join(dir, c.nombre);
    expect(await sha256DeFichero(ruta)).toBe(c.sha256);
    expect(readFileSync(ruta).subarray(0, 5).toString()).toBe("PGDMP");
    const lista = await listarCopias(db);
    expect(lista[0]).toMatchObject({ nombre: c.nombre, archivoPresente: true, enDrive: false });
    expect((await estadoCopias(db)).ultima?.nombre).toBe(c.nombre);
    await borrarCopia(db, c.id);
    expect(existsSync(ruta)).toBe(false);
  });

  it("si se mira la lista de copias mientras se está creando una, no se apunta a medias ni falla el registro definitivo", async () => {
    const admin = await crearUsuarioPrueba("administrador");
    let creando = true;
    const mirando = (async () => {
      while (creando) {
        await listarCopias(db);
        await new Promise((r) => setTimeout(r, 5));
      }
    })();
    const copia = await crearCopia(db, "manual", admin.idUsuario);
    creando = false;
    await mirando;
    expect(copia.estado).toBe("ok");
    const filas = await db.select().from(copiasSeguridad).where(eq(copiasSeguridad.nombre, copia.nombre));
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ estado: "ok", tamano: copia.tamano });
    expect(filas[0].tamano).toBeGreaterThan(4096);
    await borrarCopia(db, copia.id);
  });

  it("una copia apuntada a medias por la lista se corrige sola cuando el fichero ya está completo", async () => {
    const admin = await crearUsuarioPrueba("administrador");
    const buena = await crearCopia(db, "manual", admin.idUsuario);
    // Se simula que la lista la vio con un tamaño parcial
    await db.update(copiasSeguridad).set({ tamano: 10, estado: "error", error: "Copia vacía o demasiado pequeña: no sirve para restaurar." }).where(eq(copiasSeguridad.id, buena.id));
    await new Promise((r) => setTimeout(r, 16_000));
    const lista = await listarCopias(db);
    expect(lista.find((c) => c.id === buena.id)).toMatchObject({ estado: "ok", tamano: buena.tamano });
    await borrarCopia(db, buena.id);
  }, 40_000);

  it("reutiliza una copia reciente y válida antes de una operación grande, o crea una nueva si no hay", async () => {
    const primera = await asegurarCopiaReciente(db, null);
    expect(primera.creadaAhora).toBe(true);
    const segunda = await asegurarCopiaReciente(db, null);
    expect(segunda).toMatchObject({ creadaAhora: false, nombre: primera.nombre });
  });

  it("aplica la retención solo a las automáticas", async () => {
    await guardarAjustesCopias(db, { automatica: true, hora: "03:30", retDiarias: 1, retSemanales: 0, retMensuales: 0, driveAutomatica: false });
    const manual = await crearCopia(db, "manual");
    const a1 = await crearCopia(db, "auto");
    await db.update(copiasSeguridad).set({ creadaEn: new Date(Date.now() - 3 * 86400000) }).where(eq(copiasSeguridad.id, a1.id));
    await crearCopia(db, "auto");
    const r = await aplicarRetencion(db);
    expect(r.borradas).toBe(1);
    const nombres = (await listarCopias(db)).map((c) => c.nombre);
    expect(nombres).toContain(manual.nombre);
    expect(nombres).not.toContain(a1.nombre);
  });

  it("restaura una copia: recupera los datos, crea copia previa, vacía sesiones y sale de mantenimiento", async () => {
    const admin = await crearUsuarioPrueba("administrador", "Admin copias");
    await db.insert(marcas).values({ nombre: "Marca original" });
    const copia = await crearCopia(db, "manual", admin.idUsuario);

    await db.insert(marcas).values({ nombre: "Marca posterior" });
    // Una plantilla creada después de la copia no debe perderse al restaurarla
    await db.insert(plantillasPlan).values({ ambito: "global", nombre: "Mi plantilla", datos: {} });
    await db.insert(sesiones).values({ idUsuario: admin.idUsuario, tokenHash: "x".repeat(10), caducaEn: new Date(Date.now() + 1e6), mfaVerificado: true });

    // Una copia que no existe no toca nada
    await expect(restaurarCopiaCompleta(db, admin.idUsuario, { id: copia.id + 9999 })).rejects.toBeTruthy();
    expect((await db.select().from(marcas)).length).toBe(2);

    const r = await restaurarCopiaCompleta(db, admin.idUsuario, { id: copia.id });
    expect(r.previa).toMatch(/_previa\.dump$/);
    // La copia previa explica en sus notas por qué se hizo
    const previa = (await listarCopias(db)).find((c) => c.nombre === r.previa);
    expect(previa?.notas).toMatch(/Antes de restaurar la copia/);
    expect(existsSync(path.join(dir, r.previa))).toBe(true);
    expect((await db.select().from(marcas)).map((m) => m.nombre)).toEqual(["Marca original"]);
    expect(await db.select().from(sesiones)).toHaveLength(0);
    expect((await db.select().from(plantillasPlan)).map((p) => p.nombre)).toContain("Mi plantilla");
    expect((await db.select().from(plantillasTarifasVn)).some((p) => p.sistema)).toBe(true);
    expect(enMantenimiento()).toBe(false);
    // La copia previa queda listada tras la restauración
    expect((await listarCopias(db)).some((c) => c.tipo === "previa")).toBe(true);
  });

  it("restaurar una copia deja los usuarios de esta instalación como están (contraseña, doble factor, rol) salvo que se pida lo contrario", async () => {
    const admin = await crearUsuarioPrueba("administrador", "Alfonso");
    // Estado de la copia (el PC): su contraseña y su doble factor
    await db.update(usuarios).set({ passwordHash: "hash-del-pc", totpActivo: true, rol: "administrador" }).where(eq(usuarios.idUsuario, admin.idUsuario));
    await db.insert(emailsUsuarios).values({ idUsuario: admin.idUsuario, email: "alfonso@pc.test", tipoEmail: "Principal" });
    const copia = await crearCopia(db, "manual", admin.idUsuario);
    // Estado de la instalación de destino (el Mac): otra contraseña, sin doble factor activado, otro rol y un usuario más
    await db.delete(emailsUsuarios);
    await db.update(usuarios).set({ passwordHash: "hash-del-mac", totpActivo: false, rol: "director" }).where(eq(usuarios.idUsuario, admin.idUsuario));
    await db.insert(usuarios).values({ loginEmail: "solo-mac@prueba.test", passwordHash: "hash-solo-mac", nombre: "Solo en el Mac", rol: "vendedor" });

    await restaurarCopiaCompleta(db, admin.idUsuario, { id: copia.id });
    const [conservado] = await db.select().from(usuarios).where(eq(usuarios.idUsuario, admin.idUsuario));
    expect(conservado).toMatchObject({ passwordHash: "hash-del-mac", totpActivo: false, rol: "director" });
    expect((await db.select().from(usuarios)).some((u) => u.loginEmail === "solo-mac@prueba.test" && u.passwordHash === "hash-solo-mac")).toBe(true);
    // Sus datos de contacto son los de esta instalación (los de la copia no se mezclan)
    expect((await db.select().from(emailsUsuarios).where(eq(emailsUsuarios.idUsuario, admin.idUsuario))).length).toBe(0);

    // Pidiendo usar los de la copia, los usuarios son los de la copia (la lista de copias se rehízo al restaurar: se busca la misma copia por su nombre)
    const mismaCopia = (await listarCopias(db)).find((c) => c.nombre === copia.nombre);
    if (!mismaCopia) throw new Error("La copia ya no está en la lista");
    await restaurarCopiaCompleta(db, admin.idUsuario, { id: mismaCopia.id, usuarios: "copia" });
    const [deCopia] = await db.select().from(usuarios).where(eq(usuarios.idUsuario, admin.idUsuario));
    expect(deCopia).toMatchObject({ passwordHash: "hash-del-pc", totpActivo: true, rol: "administrador" });
    expect((await db.select().from(usuarios)).some((u) => u.loginEmail === "solo-mac@prueba.test")).toBe(false);
  });

  it("rechaza restaurar un fichero que no es un dump", async () => {
    const admin = await crearUsuarioPrueba("administrador");
    const falso = path.join(dir, "gv_20260101_000000_manual.dump");
    writeFileSync(falso, "esto no es un volcado");
    const lista = await listarCopias(db);
    const id = lista.find((c) => c.nombre.endsWith("20260101_000000_manual.dump"))!.id;
    await expect(restaurarCopiaCompleta(db, admin.idUsuario, { id })).rejects.toMatchObject({ status: 400 });
    expect(enMantenimiento()).toBe(false);
  });

  it("la copia automática se hace una vez al día, pasada la hora, y no si está desactivada", async () => {
    const hora = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const base = { automatica: true, retDiarias: 14, retSemanales: 8, retMensuales: 12, driveAutomatica: false };
    const manana = new Date(new Date().setHours(23, 59, 0, 0));
    await guardarAjustesCopias(db, { ...base, hora: hora(manana) });
    expect(await copiaAutomaticaSiToca(db, new Date(manana.getTime() - 3600_000))).toBeNull(); // aún no es la hora
    await guardarAjustesCopias(db, { ...base, automatica: false, hora: "00:00" });
    expect(await copiaAutomaticaSiToca(db)).toBeNull();
    await guardarAjustesCopias(db, { ...base, hora: "00:00" });
    const nombre = await copiaAutomaticaSiToca(db);
    expect(nombre).toMatch(/_auto\.dump$/);
    expect(await copiaAutomaticaSiToca(db)).toBeNull(); // ya hay una de hoy
    expect((await estadoCopias(db)).avisoAntigua).toBe(false);
  });
  it("sube una copia por trozos, la valida y la registra", async () => {
    const admin = await crearUsuarioPrueba("administrador");
    const origen = await crearCopia(db, "manual", admin.idUsuario);
    const bytes = readFileSync(path.join(dir, origen.nombre));
    const id = "b".repeat(32);
    let desde = 0;
    while (desde < bytes.length) {
      const hasta = Math.min(bytes.length, desde + 4096);
      desde = await anadirTrozoSubida(id, desde, flujo(bytes.subarray(desde, hasta)));
    }
    const subida = await terminarSubida(db, id, "mi-copia.dump", bytes.length, admin.idUsuario);
    expect(subida).toMatchObject({ tipo: "manual", tamano: bytes.length, sha256: origen.sha256 });
    expect(existsSync(path.join(dir, `.subida-${id}.parcial`))).toBe(false);
    expect(await motivoCopiaInvalida(path.join(dir, subida.nombre))).toBeNull();
  });

  it("restaura en segundo plano: responde enseguida y el estado pasa a terminada", async () => {
    const admin = await crearUsuarioPrueba("administrador");
    await db.insert(marcas).values({ nombre: "Marca original" });
    const copia = await crearCopia(db, "manual", admin.idUsuario);
    await db.insert(marcas).values({ nombre: "Marca posterior" });
    await iniciarRestauracion(db, admin.idUsuario, { id: copia.id });
    expect(["en_curso", "terminada"]).toContain((await leerEstadoRestauracion())?.estado);
    // Una segunda restauración mientras hay una en curso se rechaza
    if ((await leerEstadoRestauracion())?.estado === "en_curso") await expect(iniciarRestauracion(db, admin.idUsuario, { id: copia.id })).rejects.toMatchObject({ status: 409 });
    for (let i = 0; i < 300 && (await leerEstadoRestauracion())?.estado === "en_curso"; i++) await new Promise((r) => setTimeout(r, 200));
    expect(await leerEstadoRestauracion()).toMatchObject({ estado: "terminada" });
    expect((await db.select().from(marcas)).map((m) => m.nombre)).toEqual(["Marca original"]);
  });
});
