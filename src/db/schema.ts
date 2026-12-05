import { sql } from "drizzle-orm";
import type { ReglaEstado } from "../lib/reglas-semaforo";
import type { DefinicionAlerta } from "../lib/alertas";import {
  bigint,
  bigserial,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  inet,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Catálogos                                                           */
/* ------------------------------------------------------------------ */

export const tiendas = pgTable("tiendas", {
  idTienda: serial("id_tienda").primaryKey(),
  nombre: text("nombre").notNull(),
  ciudad: varchar("ciudad", { length: 255 }),
  /** Borrado lógico: fecha en que se «eliminó». Nunca se borra la fila, así el histórico y las estadísticas se conservan. */
  eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
});

export const marcas = pgTable("marcas", {
  idMarca: serial("id_marca").primaryKey(),
  nombre: text("nombre").notNull(),
  activo: boolean("activo").default(true),
  accesoRapido: boolean("acceso_rapido").default(false),
  sistemaComisiones: boolean("sistema_comisiones").notNull().default(false),
  /** Color de la marca (#RRGGBB): marca y modelo se enseñan en una cápsula de este color. Sin color, texto normal. */
  color: varchar("color", { length: 50 }),
  /** Símbolo de la columna del punto (un punto, una coma, un emoticono…); sin símbolo pero con color, un punto «●». */
  punto: varchar("punto", { length: 8 }),
  /** Color del símbolo de la columna del punto (#RRGGBB). */
  puntoColor: varchar("punto_color", { length: 50 }),
  /** Borrado lógico: fecha en que se «eliminó». Nunca se borra la fila, así el histórico y las estadísticas se conservan. */
  eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
});

export const modelos = pgTable(
  "modelos",
  {
    idModelo: serial("id_modelo").primaryKey(),
    marcaId: integer("marca_id").references(() => marcas.idMarca, { onDelete: "cascade" }),
    nombreModelo: text("nombre_modelo").notNull(),
    accesoRapido: boolean("acceso_rapido").default(false),
    ordenAccesoRapido: integer("orden_acceso_rapido").default(0),
    /** Borrado lógico: fecha en que se «eliminó». Nunca se borra la fila, así el histórico y las estadísticas se conservan. */
    eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
  },
  (t) => [index("modelos_marca_idx").on(t.marcaId)],
);

/** Correcciones enseñadas al leer pedidos: texto del pedido (normalizado) → modelo del catálogo. */
export const aliasModelos = pgTable(
  "alias_modelos",
  {
    id: serial("id").primaryKey(),
    alias: text("alias").notNull(),
    idModelo: integer("id_modelo")
      .notNull()
      .references(() => modelos.idModelo, { onDelete: "cascade" }),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("alias_modelos_alias_uq").on(t.alias)],
);

export const tipoDeVenta = pgTable("tipo_de_venta", {
  idTipoDeVenta: serial("id_tipo_de_venta").primaryKey(),
  nombreTipoVenta: text("nombre_tipo_venta").notNull(),
  color: varchar("color", { length: 50 }).default("#3b82f6"),
  orden: integer("orden").notNull().default(0),
  /** CONTADO | CREDITO | PREFERENCE | RENTING */
  categoria: varchar("categoria", { length: 20 }).notNull().default("CONTADO"),
  /** Si es true, un expediente de este tipo no puede matricularse sin fecha RCI (fecha de contratación de la financiera). */
  requiereRciAlMatricular: boolean("requiere_rci_al_matricular").notNull().default(false),
  /** Si es true, los expedientes de este tipo suman al numerador de la tasa de intervención financiera (cuando su fecha RCI cae en el mes). */
  cuentaParaTasa: boolean("cuenta_para_tasa").notNull().default(false),
  /** Borrado lógico: fecha en que se «eliminó». Nunca se borra la fila, así el histórico y las estadísticas se conservan. */
  eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
});

export const estadoVehiculo = pgTable("estado_vehiculo", {
  idEstadoVehiculo: serial("id_estado_vehiculo").primaryKey(),
  nombreEstadoVehiculo: text("nombre_estado_vehiculo").notNull(),
  predeterminado: boolean("predeterminado").default(false),
  /** VN | VO */
  clase: varchar("clase", { length: 2 }).notNull().default("VN"),
  /** USADO | KM0 | DEMO | BUYBACK … */
  subtipoVo: varchar("subtipo_vo", { length: 30 }),
  /** Color de la etiqueta en las listas (#RRGGBB); sin color se usa el de siempre. */
  color: varchar("color", { length: 7 }),
  /** Borde de la cápsula de marca y modelo para los coches de este estado (#RRGGBB o #RRGGBBAA). */
  capsulaColor: varchar("capsula_color", { length: 50 }),
  /** Símbolo y color del punto de los coches de este estado (como en las marcas). */
  punto: varchar("punto", { length: 8 }),
  puntoColor: varchar("punto_color", { length: 50 }),
  /** Qué manda cuando la marca y el estado tienen color: «marca» (la de la marca) o «estado» (la de este estado). */
  prevalece: varchar("prevalece", { length: 10 }).notNull().default("marca"),
  /** Borrado lógico: fecha en que se «eliminó». Nunca se borra la fila, así el histórico y las estadísticas se conservan. */
  eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
});

export const ajustes = pgTable("ajustes", {
  clave: varchar("clave", { length: 255 }).primaryKey(),
  valor: text("valor").notNull(),
});

/* ------------------------------------------------------------------ */
/* Usuarios                                                            */
/* ------------------------------------------------------------------ */

export const usuarios = pgTable(
  "usuarios",
  {
    idUsuario: serial("id_usuario").primaryKey(),
    loginEmail: varchar("login_email", { length: 255 }).notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    debeCambiarPassword: boolean("debe_cambiar_password").notNull().default(true),
    totpSecretoCifrado: text("totp_secreto_cifrado"),
    totpActivo: boolean("totp_activo").notNull().default(false),
    /** Último contador TOTP aceptado: impide reutilizar el mismo código (5.4). */
    totpUltimoContador: bigint("totp_ultimo_contador", { mode: "number" }),
    intentosFallidos: integer("intentos_fallidos").notNull().default(0),
    bloqueadoHasta: timestamp("bloqueado_hasta", { withTimezone: true }),
    ultimoAcceso: timestamp("ultimo_acceso", { withTimezone: true }),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    nombre: varchar("nombre", { length: 255 }),
    /** administrador | director | jefe_zona | jefe_tienda | vendedor | invitado */
    rol: varchar("rol", { length: 50 }),
    fechaDeRegistro: date("fecha_de_registro"),
    /** Cuenta suspendida por un administrador. */
    bloqueado: boolean("bloqueado").default(false),
    /** VN | VO */
    tipoVendedor: varchar("tipo_vendedor", { length: 50 }).notNull().default("VN"),
    patronVo: varchar("patron_vo", { length: 100 }).default("Estándar VO"),
    tiendaPredeterminadaId: integer("tienda_predeterminada_id").references(() => tiendas.idTienda, {
      onDelete: "set null",
    }),
  },
);

export const usuariosTiendas = pgTable(
  "usuarios_tiendas",
  {
    idUsuarioTienda: serial("id_usuario_tienda").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    idTienda: integer("id_tienda")
      .notNull()
      .references(() => tiendas.idTienda, { onDelete: "cascade" }),
  },
  (t) => [index("usuarios_tiendas_usuario_idx").on(t.idUsuario)],
);

export const emailsUsuarios = pgTable("emails_usuarios", {
  idEmailUsuario: serial("id_email_usuario").primaryKey(),
  idUsuario: integer("id_usuario").references(() => usuarios.idUsuario, { onDelete: "cascade" }),
  email: varchar("email", { length: 255 }).notNull(),
  tipoEmail: varchar("tipo_email", { length: 100 }),
});

export const telefonosUsuarios = pgTable("telefonos_usuarios", {
  idTelefonoUsuario: serial("id_telefono_usuario").primaryKey(),
  idUsuario: integer("id_usuario").references(() => usuarios.idUsuario, { onDelete: "cascade" }),
  telefono: varchar("telefono", { length: 50 }).notNull(),
  tipoTelefono: varchar("tipo_telefono", { length: 100 }),
});

/* ------------------------------------------------------------------ */
/* Clientes                                                            */
/* ------------------------------------------------------------------ */

export const clientes = pgTable(
  "clientes",
  {
    id: serial("id").primaryKey(),
    clienteId: varchar("cliente_id", { length: 255 }).notNull().unique(),
    dni: varchar("dni", { length: 50 }),
    nombre: varchar("nombre", { length: 255 }),
    fechaDeNacimiento: date("fecha_de_nacimiento"),
    /** Dirección postal (para informes por zona): calle y número, población y código postal. */
    domicilio: varchar("domicilio", { length: 255 }),
    poblacion: varchar("poblacion", { length: 120 }),
    codigoPostal: varchar("codigo_postal", { length: 10 }),
    tiendaId: integer("tienda_id").references(() => tiendas.idTienda),
    /** Adjunto (miniatura) con la cara del cliente, tomada del DNI. */
    fotoAdjuntoId: integer("foto_adjunto_id"),
    /** Notas libres sobre el cliente. */
    comentarios: text("comentarios"),
    /** No enviarle correos automáticos (los de las reglas quedan en la cola como «no enviar»). */
    noEnviarCorreos: boolean("no_enviar_correos").notNull().default(false),
    /** Borrado lógico: fecha en que se «eliminó». Nunca se borra la fila, así el histórico y las estadísticas se conservan. */
    eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
  },
  (t) => [index("clientes_dni_idx").on(t.dni), index("clientes_nombre_lower_idx").on(sql`lower(${t.nombre})`)],
);

export const emailsClientes = pgTable(
  "emails_clientes",
  {
    idEmailCliente: serial("id_email_cliente").primaryKey(),
    idCliente: integer("id_cliente").references(() => clientes.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 255 }).notNull(),
    tipoEmail: varchar("tipo_email", { length: 100 }),
  },
  (t) => [index("emails_clientes_cliente_idx").on(t.idCliente)],
);

export const telefonosClientes = pgTable(
  "telefonos_clientes",
  {
    idTelefonoCliente: serial("id_telefono_cliente").primaryKey(),
    idCliente: integer("id_cliente").references(() => clientes.id, { onDelete: "cascade" }),
    telefono: varchar("telefono", { length: 50 }).notNull(),
    tipoTelefono: varchar("tipo_telefono", { length: 100 }),
  },
  (t) => [index("telefonos_clientes_cliente_idx").on(t.idCliente)],
);

/* ------------------------------------------------------------------ */
/* Expedientes                                                         */
/* ------------------------------------------------------------------ */

export interface ConceptoEspecial {
  titulo: string;
  importe_centimos: number;
  descripcion: string;
  evento: "pedido" | "afectacion" | "rci" | "matriculacion" | "fecha_matriculacion" | "facturacion" | "entrega" | "cobro";
  cobrado: boolean;
}

/** Regla de un plan que sube o baja el objetivo X según los coches del mes (ver `ReglaObjetivoMotor`). */
export interface ReglaObjetivoPlan {
  nombre: string;
  activa: boolean;
  metrica: "vo" | "vn" | "total";
  comparador: "menos_de" | "al_menos";
  cantidad: number;
  puntos: number;
}

export const expedientes = pgTable(
  "expedientes",
  {
    idExpediente: serial("id_expediente").primaryKey(),
    idUsuario: integer("id_usuario").references(() => usuarios.idUsuario),
    idCliente: integer("id_cliente").references(() => clientes.id),
    idModelo: integer("id_modelo").references(() => modelos.idModelo),
    idTienda: integer("id_tienda").references(() => tiendas.idTienda),
    fechaExpediente: date("fecha_expediente"),
    fechaAfectacion: date("fecha_afectacion"),
    fechaMatriculacion: date("fecha_matriculacion"),
    /** Fecha en que se matriculó por primera vez el vehículo (en un usado, la de hace años). Solo informativa: no cuenta para las comisiones. */
    fechaPrimeraMatriculacion: date("fecha_primera_matriculacion"),
    /** Estado del expediente en la intranet del fabricante (Archivado, Anulado, Matriculación…), tal como viene en sus listados. */
    estadoIntranet: varchar("estado_intranet", { length: 40 }),
    fechaEntrega: date("fecha_entrega"),
    /** Hora de la entrega (HH:MM), opcional. */
    horaEntrega: varchar("hora_entrega", { length: 5 }),
    /** Vehículo de retoma (usado que deja el cliente como parte del pago, «Reprise»): matrícula, bastidor, marca y modelo, y lo que se paga por él (céntimos). */
    retomaMatricula: varchar("retoma_matricula", { length: 50 }),
    retomaVin: varchar("retoma_vin", { length: 100 }),
    retomaVehiculo: varchar("retoma_vehiculo", { length: 200 }),
    retomaValorCentimos: integer("retoma_valor_centimos"),
    fechaRci: date("fecha_rci"),
    fechaFacturacion: date("fecha_facturacion"),
    /** Notas libres sobre el expediente. */
    comentarios: text("comentarios"),
    matricula: varchar("matricula", { length: 50 }),
    idTipoDeVenta: integer("id_tipo_de_venta").references(() => tipoDeVenta.idTipoDeVenta),
    idEstadoVehiculo: integer("id_estado_vehiculo").references(() => estadoVehiculo.idEstadoVehiculo),
    vin: varchar("vin", { length: 100 }),
    cobradoOtraFecha: boolean("cobrado_otra_fecha").notNull().default(false),
    fechaCobrado: date("fecha_cobrado"),
    comisionCobrada: boolean("comision_cobrada").notNull().default(false),
    comisionCocheCobrada: boolean("comision_coche_cobrada").notNull().default(false),
    comisionUsadoCobrada: boolean("comision_usado_cobrada").notNull().default(false),
    comisionFinanciacionCobrada: boolean("comision_financiacion_cobrada").notNull().default(false),
    comisionPreferenceCobrada: boolean("comision_preference_cobrada").notNull().default(false),
    comisionBonusCobrada: boolean("comision_bonus_cobrada").notNull().default(false),

    /* Motor nuevo (centésimas de punto / céntimos). Se usan a partir de F3. */
    puntos: integer("puntos"),
    idPromocion: integer("id_promocion").references(() => promocionesPuntos.id, { onDelete: "restrict" }),
    comisionCocheManual: integer("comision_coche_manual"),
    comisionFinanciacionManual: integer("comision_financiacion_manual"),
    conceptosEspeciales: jsonb("conceptos_especiales").$type<ConceptoEspecial[]>().notNull().default([]),
    /** Bonus del plan con evento «Manual» que se aplican a este expediente (claves de las reglas). */
    bonusManuales: jsonb("bonus_manuales").$type<string[]>().notNull().default([]),
    /** Expediente deshabilitado: sigue en la lista, pero no cuenta en las comisiones, la tasa ni las liquidaciones mientras lo esté. */
    deshabilitado: boolean("deshabilitado").notNull().default(false),

    /* Columnas heredadas (solo lectura, para importar copias antiguas) */
    valorObjetivo: doublePrecision("valor_objetivo"),
    minCochesMultiplicador: integer("min_coches_multiplicador").notNull().default(0),
    comisionCocheReal: doublePrecision("comision_coche_real"),
    comisionFinanciacionReal: doublePrecision("comision_financiacion_real"),
    conceptosAdicionales: text("conceptos_adicionales"),
    /** Borrado lógico: fecha en que se «eliminó». Nunca se borra la fila, así el histórico y las estadísticas se conservan. */
    eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
    /** Si el expediente es un duplicado hecho con «Duplicar» (para pruebas), id del expediente del que se copió. */
    copiaDe: integer("copia_de"),
    /** Si la copia lleva la etiqueta visible «COPIA» en la tabla (se decide al duplicar; la marca interna `copia_de` se guarda siempre). */
    copiaEtiqueta: boolean("copia_etiqueta").notNull().default(false),
  },
  (t) => [
    index("expedientes_usuario_idx").on(t.idUsuario),
    index("expedientes_cliente_idx").on(t.idCliente),
    index("expedientes_modelo_idx").on(t.idModelo),
    index("expedientes_tienda_idx").on(t.idTienda),
    index("expedientes_fecha_exp_idx").on(t.fechaExpediente),
    index("expedientes_fecha_mat_idx").on(t.fechaMatriculacion),
    index("expedientes_fecha_rci_idx").on(t.fechaRci),
    index("expedientes_fecha_cobrado_idx").on(t.fechaCobrado),
    index("expedientes_vin_idx").on(t.vin),
    index("expedientes_matricula_idx").on(t.matricula),
    index("expedientes_estado_idx").on(t.idEstadoVehiculo),
  ],
);

/* ------------------------------------------------------------------ */
/* Importaciones                                                       */
/* ------------------------------------------------------------------ */

export const importacionesBloques = pgTable("importaciones_bloques", {
  id: serial("id").primaryKey(),
  fecha: varchar("fecha", { length: 100 }).notNull(),
  nombreArchivo: varchar("nombre_archivo", { length: 255 }).notNull(),
  tipoArchivo: varchar("tipo_archivo", { length: 50 }).notNull(),
  usuarioId: integer("usuario_id").references(() => usuarios.idUsuario, { onDelete: "set null" }),
  creados: integer("creados").notNull().default(0),
  modificados: integer("modificados").notNull().default(0),
  omitidos: integer("omitidos").notNull().default(0),
});

export const importacionesRegistros = pgTable("importaciones_registros", {
  id: serial("id").primaryKey(),
  bloqueId: integer("bloque_id")
    .notNull()
    .references(() => importacionesBloques.id, { onDelete: "cascade" }),
  idExpediente: integer("id_expediente").references(() => expedientes.idExpediente, { onDelete: "set null" }),
  tipoAccion: varchar("tipo_accion", { length: 50 }).notNull(),
  clienteNombre: varchar("cliente_nombre", { length: 255 }).notNull(),
  matricula: varchar("matricula", { length: 50 }),
  bastidor: varchar("bastidor", { length: 100 }),
  cambios: text("cambios"),
});

/* ------------------------------------------------------------------ */
/* Sesiones y auditoría (la autenticación completa llega en F2)         */
/* ------------------------------------------------------------------ */

export const sesiones = pgTable(
  "sesiones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    ultimoUso: timestamp("ultimo_uso", { withTimezone: true }).notNull().defaultNow(),
    caducaEn: timestamp("caduca_en", { withTimezone: true }).notNull(),
    ip: inet("ip"),
    userAgent: text("user_agent"),
    mfaVerificado: boolean("mfa_verificado").notNull().default(false),
    revocadaEn: timestamp("revocada_en", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("sesiones_token_hash_uq").on(t.tokenHash),
    index("sesiones_usuario_idx").on(t.idUsuario),
    index("sesiones_caduca_idx").on(t.caducaEn),
  ],
);

/** Códigos de recuperación del segundo factor: de un solo uso y guardados solo como hash. */
export const codigosRecuperacion = pgTable(
  "codigos_recuperacion",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    codigoHash: text("codigo_hash").notNull(),
    usadoEn: timestamp("usado_en", { withTimezone: true }),
  },
  (t) => [index("codigos_recuperacion_usuario_idx").on(t.idUsuario)],
);

export const loginIntentos = pgTable(
  "login_intentos",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    /** Hash de ip|email */
    clave: text("clave").notNull(),
    en: timestamp("en", { withTimezone: true }).notNull().defaultNow(),
    exito: boolean("exito").notNull(),
  },
  (t) => [index("login_intentos_clave_idx").on(t.clave, t.en)],
);

export const auditoria = pgTable("auditoria", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  en: timestamp("en", { withTimezone: true }).notNull().defaultNow(),
  idUsuario: integer("id_usuario").references(() => usuarios.idUsuario, { onDelete: "set null" }),
  accion: text("accion").notNull(),
  entidad: text("entidad"),
  entidadId: text("entidad_id"),
  detalle: jsonb("detalle"),
  ip: inet("ip"),
});

/**
 * Historial de cambios para deshacer y rehacer. Lo rellenan unos disparadores de la base de datos (ver la migración del historial):
 * cada fila cambiada guarda cómo estaba antes y cómo quedó, agrupada por petición (`grupo`) y por usuario.
 */
export const historialCambios = pgTable(
  "historial_cambios",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    grupo: uuid("grupo").notNull(),
    en: timestamp("en", { withTimezone: true }).notNull().defaultNow(),
    idUsuario: integer("id_usuario").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    /** Texto legible de lo que hizo la petición («Editar expediente»…). */
    accion: text("accion").notNull(),
    tabla: text("tabla").notNull(),
    /** I (alta), U (modificación) o D (borrado). */
    operacion: varchar("operacion", { length: 1 }).notNull(),
    pk: jsonb("pk").notNull(),
    antes: jsonb("antes"),
    despues: jsonb("despues"),
    /** aplicado | deshecho | descartado (un cambio nuevo descarta lo que se podía rehacer). */
    estado: varchar("estado", { length: 12 }).notNull().default("aplicado"),
  },
  (t) => [index("historial_cambios_usuario_idx").on(t.idUsuario, t.estado, t.id), index("historial_cambios_grupo_idx").on(t.grupo)],
);

/* ------------------------------------------------------------------ */
/* Sistema de comisiones (F3). Importes en céntimos, puntos en centésimas */
/* ------------------------------------------------------------------ */

export const commissionPlans = pgTable("commission_plans", {
  idPlan: serial("id_plan").primaryKey(),
  nombre: text("nombre").notNull(),
  fechaInicio: date("fecha_inicio").notNull(),
  fechaFin: date("fecha_fin").notNull(),
  /** borrador | activo | cerrado */
  estado: varchar("estado", { length: 20 }).notNull().default("borrador"),
  tramoMin: integer("tramo_min").notNull().default(-4),
  tramoMax: integer("tramo_max").notNull().default(3),
  puntosPorPedido: integer("puntos_por_pedido").notNull().default(0),
  /** Fecha que hace contar a un usado: «cobro» (la de siempre) o «facturacion». */
  voFecha: varchar("vo_fecha", { length: 12 }).notNull().default("facturacion"),
  /** Puntos de los usados: «cuentan» (suman puntos al objetivo) o «no» (solo comisión). */
  voPuntosModo: varchar("vo_puntos_modo", { length: 10 }).notNull().default("cuentan"),
  /** Puntos por usado (centésimas); sin valor se usan los del modelo, la marca o el predeterminado. */
  voPuntos: integer("vo_puntos"),
  /** Objetivo de la tasa de intervención financiera GLOBAL (todos los coches nuevos): 70 = 70 % o nº de unidades; sin valor = sin objetivo. */
  tasaGlobalTipo: varchar("tasa_global_tipo", { length: 20 }).notNull().default("porcentaje"),
  tasaGlobalObjetivo: integer("tasa_global_objetivo"),
  /** Lo mismo para los usados (VO). */
  tasaVoTipo: varchar("tasa_vo_tipo", { length: 20 }).notNull().default("porcentaje"),
  tasaVoObjetivo: integer("tasa_vo_objetivo"),
  /** Los usados financiados cuentan también en la tasa global y en la de cada marca (por defecto, sí). */
  tasaIncluyeVo: boolean("tasa_incluye_vo").notNull().default(true),
  penalizacionImporte: integer("penalizacion_importe").notNull().default(0),
  penalizacionTitulo: text("penalizacion_titulo"),
  penalizacionDescripcion: text("penalizacion_descripcion"),
  notas: text("notas"),
  /** Reglas que suben o bajan el objetivo X de un vendedor según los coches del mes (p. ej. «sin ningún usado, +1 punto»). */
  reglasObjetivo: jsonb("reglas_objetivo").$type<ReglaObjetivoPlan[]>().notNull().default([]),
});

export const commissionPlanVendedores = pgTable(
  "commission_plan_vendedores",
  {
    id: serial("id").primaryKey(),
    idPlan: integer("id_plan")
      .notNull()
      .references(() => commissionPlans.idPlan, { onDelete: "cascade" }),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario),
    objetivoBase: integer("objetivo_base").notNull().default(1300),
    arrastre: integer("arrastre").notNull().default(0),
  },
  (t) => [uniqueIndex("commission_plan_vendedores_uq").on(t.idPlan, t.idUsuario)],
);

export const promocionesPuntos = pgTable("promociones_puntos", {
  id: serial("id").primaryKey(),
  idPlan: integer("id_plan")
    .notNull()
    .references(() => commissionPlans.idPlan, { onDelete: "cascade" }),
  nombre: text("nombre").notNull(),
  puntosEspeciales: integer("puntos_especiales").notNull(),
  minimoUnidades: integer("minimo_unidades").notNull(),
  puntosSiNoCumple: integer("puntos_si_no_cumple").notNull().default(100),
});

const refPlan = () =>
  integer("id_plan")
    .notNull()
    .references(() => commissionPlans.idPlan, { onDelete: "cascade" });

export const commissionPlanModelRates = pgTable(
  "commission_plan_model_rates",
  {
    idRate: serial("id_rate").primaryKey(),
    idPlan: refPlan(),
    idModelo: integer("id_modelo")
      .notNull()
      .references(() => modelos.idModelo, { onDelete: "cascade" }),
    tasaCumplida: boolean("tasa_cumplida").notNull(),
    /** Mapa tramo → céntimos, p. ej. {"-4":15000,"0":20000}. */
    importes: jsonb("importes").$type<Record<string, number>>().notNull().default({}),
    activo: boolean("activo").notNull().default(true),
    orden: integer("orden").notNull().default(0),
  },
  (t) => [uniqueIndex("commission_plan_model_rates_uq").on(t.idPlan, t.idModelo, t.tasaCumplida)],
);

export const commissionModelPoints = pgTable(
  "commission_model_points",
  {
    id: serial("id").primaryKey(),
    idPlan: refPlan(),
    idModelo: integer("id_modelo")
      .notNull()
      .references(() => modelos.idModelo, { onDelete: "cascade" }),
    puntos: integer("puntos").notNull(),
  },
  (t) => [uniqueIndex("commission_model_points_uq").on(t.idPlan, t.idModelo)],
);

export const commissionUsedRates = pgTable("commission_used_rates", {
  idUsedRate: serial("id_used_rate").primaryKey(),
  idPlan: refPlan(),
  subtipo: varchar("subtipo", { length: 30 }).notNull(),
  importePrimera: integer("importe_primera").notNull().default(0),
  importeResto: integer("importe_resto").notNull().default(0),
  minAplicar: integer("min_aplicar").notNull().default(0),
  activo: boolean("activo").notNull().default(true),
});

export const commissionVoPatterns = pgTable("commission_vo_patterns", {
  idVoPattern: serial("id_vo_pattern").primaryKey(),
  idPlan: refPlan(),
  nombre: text("nombre").notNull(),
  aplicaAVn: boolean("aplica_a_vn").notNull().default(false),
  /** Rotativo: tras el último escalón se vuelve a empezar por el primero (si no, se repite el último). */
  rotativo: boolean("rotativo").notNull().default(false),
  activo: boolean("activo").notNull().default(true),
  tiers: jsonb("tiers").$type<{ unidad: number; importe: number }[]>().notNull().default([]),
});

export const commissionFinanceRates = pgTable(
  "commission_finance_rates",
  {
    idFinanceRate: serial("id_finance_rate").primaryKey(),
    idPlan: refPlan(),
    idMarca: integer("id_marca")
      .notNull()
      .references(() => marcas.idMarca, { onDelete: "cascade" }),
    /** CREDITO | PREFERENCE | RENTING | CONTADO */
    tipoFinanciacion: varchar("tipo_financiacion", { length: 20 }).notNull(),
    /** A qué coches se aplica: VN (nuevos), VO (usados), VO:SUBTIPO o TODOS. */
    aplicaA: varchar("aplica_a", { length: 40 }).notNull().default("VN"),
    importe: integer("importe").notNull().default(0),
    /** Solo se cobra si la tasa de intervención está cumplida / no cumplida (indiferente = siempre). */
    tasaIntervencion: varchar("tasa_intervencion", { length: 20 }).notNull().default("indiferente"),
    /** Qué tasa se mira: la de la marca del coche, la global (todos los nuevos) o la de usados. */
    tasaAmbito: varchar("tasa_ambito", { length: 10 }).notNull().default("marca"),
    /** Columna de comisiones a la que va el importe: «financiacion», «preference» o «extra:Nombre». Vacío = la habitual (Preference en ventas Preference, Financiación en las demás). */
    concepto: varchar("concepto", { length: 80 }).notNull().default(""),
    /** Si tiene valor, la condición de la tasa compara la tasa real con este % en lugar de con el objetivo del plan. */
    tasaUmbral: integer("tasa_umbral"),
    /** Condiciones de tasa adicionales (todas deben cumplirse además de la principal). */
    condicionesExtra: jsonb("condiciones_extra").$type<{ tasaIntervencion: "cumplida" | "no_cumplida" | "indiferente"; tasaAmbito: "marca" | "global" | "vo"; tasaUmbral: number | null }[]>().notNull().default([]),
  },
  (t) => [uniqueIndex("commission_finance_rates_uq").on(t.idPlan, t.idMarca, t.tipoFinanciacion, t.aplicaA, t.tasaIntervencion, t.tasaAmbito, t.concepto, sql`coalesce(${t.tasaUmbral}, -1)`)],
);

export const commissionPreferenceRules = pgTable("commission_preference_rules", {
  idPrefRule: serial("id_pref_rule").primaryKey(),
  idPlan: refPlan(),
  nombre: text("nombre"),
  idMarca: integer("id_marca").references(() => marcas.idMarca, { onDelete: "cascade" }),
  idModelo: integer("id_modelo").references(() => modelos.idModelo, { onDelete: "cascade" }),
  tipoFinanciacion: varchar("tipo_financiacion", { length: 20 }),
  /** A qué coches se aplica: VN (nuevos), VO (usados), VO:SUBTIPO o TODOS. */
  aplicaA: varchar("aplica_a", { length: 40 }).notNull().default("VN"),
  importe: integer("importe").notNull().default(0),
  activa: boolean("activa").notNull().default(true),
  /** Solo se cobra si la tasa de intervención está cumplida / no cumplida (indiferente = siempre). */
  tasaIntervencion: varchar("tasa_intervencion", { length: 20 }).notNull().default("indiferente"),
  /** Qué tasa se mira: la de la marca del coche, la global (todos los nuevos) o la de usados. */
  tasaAmbito: varchar("tasa_ambito", { length: 10 }).notNull().default("marca"),
  /** Columna de comisiones a la que va el importe: «financiacion», «preference» o «extra:Nombre». Vacío = la habitual (Preference en ventas Preference, Financiación en las demás). */
  concepto: varchar("concepto", { length: 80 }).notNull().default(""),
  /** Si tiene valor, la condición de la tasa compara la tasa real con este % en lugar de con el objetivo del plan. */
  tasaUmbral: integer("tasa_umbral"),
  /** Condiciones de tasa adicionales (todas deben cumplirse además de la principal). */
  condicionesExtra: jsonb("condiciones_extra").$type<{ tasaIntervencion: "cumplida" | "no_cumplida" | "indiferente"; tasaAmbito: "marca" | "global" | "vo"; tasaUmbral: number | null }[]>().notNull().default([]),
});

/** Columnas comunes de reglas y bonus (las penalizaciones son bonus con `es_penalizacion`). */
const columnasRegla = () => ({
  idPlan: refPlan(),
  nombre: text("nombre").notNull(),
  /** pedido | afectacion | matriculacion | cobro | credito | preference */
  evento: varchar("evento", { length: 20 }).notNull(),
  /** nuevo | usado | usado:SUBTIPO | cualquiera */
  tipoVehiculo: varchar("tipo_vehiculo", { length: 40 }).notNull().default("cualquiera"),
  fechaInicio: date("fecha_inicio"),
  fechaFin: date("fecha_fin"),
  idMarca: integer("id_marca").references(() => marcas.idMarca, { onDelete: "cascade" }),
  idModelo: integer("id_modelo").references(() => modelos.idModelo, { onDelete: "cascade" }),
  /** cumplida | no_cumplida | indiferente */
  tasaIntervencion: varchar("tasa_intervencion", { length: 20 }).notNull().default("indiferente"),
  puntos: integer("puntos").notNull().default(0),
  importe: integer("importe").notNull().default(0),
  esPenalizacion: boolean("es_penalizacion").notNull().default(false),
  ligarACredito: boolean("ligar_a_credito").notNull().default(false),
  activa: boolean("activa").notNull().default(true),
  /** Identificador estable de la regla dentro del plan: los expedientes lo guardan para elegir un bonus «manual» (los ids cambian al guardar el plan). */
  clave: varchar("clave", { length: 60 }).notNull().default(""),
});

export const commissionRules = pgTable("commission_rules", { idRule: serial("id_rule").primaryKey(), ...columnasRegla() });
export const commissionBonusRules = pgTable("commission_bonus_rules", {
  idBonusRule: serial("id_bonus_rule").primaryKey(),
  ...columnasRegla(),
});

export const commissionBrandInterventionRates = pgTable(
  "commission_brand_intervention_rates",
  {
    idInterventionRate: serial("id_intervention_rate").primaryKey(),
    idPlan: refPlan(),
    idMarca: integer("id_marca")
      .notNull()
      .references(() => marcas.idMarca, { onDelete: "cascade" }),
    /** porcentaje | unidades */
    tipoTasa: varchar("tipo_tasa", { length: 20 }).notNull().default("porcentaje"),
    objetivo: integer("objetivo").notNull().default(70),
    puntosDefecto: integer("puntos_defecto").notNull().default(100),
  },
  (t) => [uniqueIndex("commission_brand_intervention_rates_uq").on(t.idPlan, t.idMarca)],
);

export const commissionLiquidations = pgTable(
  "commission_liquidations",
  {
    idLiquidation: serial("id_liquidation").primaryKey(),
    idPlan: integer("id_plan")
      .notNull()
      .references(() => commissionPlans.idPlan, { onDelete: "restrict" }),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario),
    mes: varchar("mes", { length: 7 }).notNull(),
    /** borrador | calculada | revisada | cerrada */
    estado: varchar("estado", { length: 20 }).notNull().default("calculada"),
    version: integer("version").notNull().default(1),
    objetivoX: integer("objetivo_x").notNull().default(0),
    puntosMes: integer("puntos_mes").notNull().default(0),
    tramo: integer("tramo").notNull().default(0),
    tasaIntervencion: jsonb("tasa_intervencion").$type<unknown[]>().notNull().default([]),
    avisos: jsonb("avisos").$type<string[]>().notNull().default([]),
    bruto: integer("bruto").notNull().default(0),
    penalizacion: integer("penalizacion").notNull().default(0),
    neto: integer("neto").notNull().default(0),
    mesPago: varchar("mes_pago", { length: 7 }).notNull(),
    calculadaEn: timestamp("calculada_en", { withTimezone: true }).notNull().defaultNow(),
    /** motor | importada_antigua */
    origen: varchar("origen", { length: 30 }).notNull().default("motor"),
  },
  (t) => [uniqueIndex("commission_liquidations_uq").on(t.idPlan, t.idUsuario, t.mes)],
);

export const commissionLiquidationLines = pgTable(
  "commission_liquidation_lines",
  {
    idLine: serial("id_line").primaryKey(),
    idLiquidation: integer("id_liquidation")
      .notNull()
      .references(() => commissionLiquidations.idLiquidation, { onDelete: "cascade" }),
    idExpediente: integer("id_expediente"),
    clase: varchar("clase", { length: 2 }).notNull(),
    mesComputo: varchar("mes_computo", { length: 7 }),
    cuenta: boolean("cuenta").notNull().default(false),
    unidades: integer("unidades").notNull().default(0),
    puntos: integer("puntos").notNull().default(0),
    importe: integer("importe").notNull().default(0),
  },
  (t) => [index("commission_liquidation_lines_liq_idx").on(t.idLiquidation)],
);

export const commissionLiquidationLineItems = pgTable(
  "commission_liquidation_line_items",
  {
    idItem: serial("id_item").primaryKey(),
    idLine: integer("id_line")
      .notNull()
      .references(() => commissionLiquidationLines.idLine, { onDelete: "cascade" }),
    orden: integer("orden").notNull().default(0),
    concepto: varchar("concepto", { length: 80 }).notNull(),
    descripcion: text("descripcion").notNull(),
    importe: integer("importe").notNull().default(0),
    puntos: integer("puntos").notNull().default(0),
    evento: varchar("evento", { length: 30 }),
    mesEvento: varchar("mes_evento", { length: 7 }),
    aviso: text("aviso"),
  },
  (t) => [index("commission_liquidation_line_items_line_idx").on(t.idLine)],
);

export const commissionLiquidationVersions = pgTable(
  "commission_liquidation_versions",
  {
    id: serial("id").primaryKey(),
    idLiquidation: integer("id_liquidation")
      .notNull()
      .references(() => commissionLiquidations.idLiquidation, { onDelete: "restrict" }),
    version: integer("version").notNull(),
    motivo: text("motivo").notNull(),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    snapshot: jsonb("snapshot").notNull(),
    netoAnterior: integer("neto_anterior").notNull(),
    netoNuevo: integer("neto_nuevo").notNull(),
  },
  (t) => [index("commission_liquidation_versions_liq_idx").on(t.idLiquidation)],
);

/** Registro de solo inserción: las correcciones son apuntes negativos. */
export const libroPuntos = pgTable(
  "libro_puntos",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario),
    idExpediente: integer("id_expediente"),
    /** PEDIDO | MATRICULACION | COBRO | REGLA | AJUSTE */
    evento: varchar("evento", { length: 20 }).notNull(),
    fecha: date("fecha").notNull(),
    mes: varchar("mes", { length: 7 }).notNull(),
    puntos: integer("puntos").notNull(),
    regla: text("regla"),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("libro_puntos_usuario_mes_idx").on(t.idUsuario, t.mes)],
);

export const pendientesCobro = pgTable("pendientes_cobro", {
  id: serial("id").primaryKey(),
  idUsuario: integer("id_usuario")
    .notNull()
    .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
  concepto: text("concepto").notNull(),
  importe: integer("importe").notNull(),
  fecha: date("fecha"),
  mesNominaPrevisto: varchar("mes_nomina_previsto", { length: 7 }),
  cobrado: boolean("cobrado").notNull().default(false),
  fechaCobro: date("fecha_cobro"),
  notas: text("notas"),
});

/** Conceptos mensuales de la rejilla de la empresa por vendedor (venta de servicios, calidad, regularización, otros ajustes). Suman al neto. */
export const comisionConceptosMes = pgTable(
  "comision_conceptos_mes",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    mes: varchar("mes", { length: 7 }).notNull(),
    /** servicios | calidad | regularizacion | otros */
    tipo: varchar("tipo", { length: 20 }).notNull(),
    concepto: text("concepto").notNull().default(""),
    /** Céntimos; negativo para descontar. */
    importe: integer("importe").notNull(),
    notas: text("notas").notNull().default(""),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("comision_conceptos_mes_usuario_mes_idx").on(t.idUsuario, t.mes)],
);

export const commissionPlanPending = pgTable("commission_plan_pending", {
  id: serial("id").primaryKey(),
  idPlan: refPlan(),
  concepto: text("concepto").notNull(),
  importe: integer("importe").notNull(),
  mesOrigen: varchar("mes_origen", { length: 7 }),
});

/* ------------------------------------------------------------------ */
/* Copias de seguridad y Google Drive (F5)                              */
/* ------------------------------------------------------------------ */

export const copiasSeguridad = pgTable(
  "copias_seguridad",
  {
    id: serial("id").primaryKey(),
    /** Nombre del fichero dentro de la carpeta de copias. */
    nombre: text("nombre").notNull(),
    /** manual | auto | previa */
    tipo: varchar("tipo", { length: 10 }).notNull(),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    tamano: bigint("tamano", { mode: "number" }).notNull().default(0),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    creadaPor: integer("creada_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    /** Identificador del fichero en Google Drive, si se ha subido. */
    driveFileId: text("drive_file_id"),
    subidaDriveEn: timestamp("subida_drive_en", { withTimezone: true }),
    /** ok | error */
    estado: varchar("estado", { length: 10 }).notNull().default("ok"),
    error: text("error"),
    /** Nota libre del administrador sobre esta copia («antes de importar…», «mes cerrado»…). */
    notas: text("notas"),
  },
  (t) => [uniqueIndex("copias_seguridad_nombre_uq").on(t.nombre), index("copias_seguridad_creada_idx").on(t.creadaEn)],
);

/** Copias «internas» de una sección de datos (clientes, planes…): se guardan dentro de la propia aplicación para restaurar esa sección sola. */
export const copiasSeccion = pgTable(
  "copias_seccion",
  {
    id: serial("id").primaryKey(),
    /** Sección (clientes, expedientes, planes…). */
    seccion: varchar("seccion", { length: 30 }).notNull(),
    nombre: text("nombre").notNull(),
    nota: text("nota"),
    /** manual | automatica (la que se hace sola antes de importar o sustituir) */
    origen: varchar("origen", { length: 12 }).notNull().default("manual"),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    creadaPor: integer("creada_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    registros: integer("registros").notNull(),
    /** Tamaño del contenido en bytes. */
    tamano: integer("tamano").notNull(),
    /** El mismo paquete JSON que se descarga al exportar la sección. */
    datos: jsonb("datos").$type<unknown>().notNull(),
  },
  (t) => [index("copias_seccion_seccion_idx").on(t.seccion, t.creadaEn)],
);

/** Plantillas de «Tarifas de modelos VN por tramo»: marcas y modelos por nombre, para aplicarlas a cualquier plan. */
export const plantillasTarifasVn = pgTable(
  "plantillas_tarifas_vn",
  {
    id: serial("id").primaryKey(),
    nombre: text("nombre").notNull(),
    descripcion: text("descripcion"),
    /** Plantilla incluida con la aplicación (no se puede borrar ni modificar). */
    sistema: boolean("sistema").notNull().default(false),
    datos: jsonb("datos").$type<unknown>().notNull(),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    actualizadaEn: timestamp("actualizada_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("plantillas_tarifas_vn_nombre_uq").on(t.nombre)],
);

/**
 * Plantillas de partes de un plan de comisionamiento. `ambito` es la pestaña (resumen, objetivo, usados, reglas, bonus,
 * penalizaciones, notas) o «global» para el plan entero. Marcas, modelos y vendedores se guardan por nombre.
 */
export const plantillasPlan = pgTable(
  "plantillas_plan",
  {
    id: serial("id").primaryKey(),
    ambito: text("ambito").notNull(),
    nombre: text("nombre").notNull(),
    descripcion: text("descripcion"),
    datos: jsonb("datos").$type<unknown>().notNull(),
    /** Plantilla base («grabada a fuego»): viene de serie en una instalación nueva y «Borrar absolutamente todo» no la borra. Se puede editar y borrar a mano. */
    sistema: boolean("sistema").notNull().default(false),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    actualizadaEn: timestamp("actualizada_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("plantillas_plan_ambito_nombre_uq").on(t.ambito, t.nombre)],
);

/**
 * Paletas de colores guardadas: los colores de tipos de venta (botones de creación rápida), marcas y estados, por nombre, para poder
 * cambiar de un conjunto a otro, exportarlo e importarlo. El formato lleva versión y tolera campos nuevos o que falten.
 */
export const plantillasColores = pgTable(
  "plantillas_colores",
  {
    id: serial("id").primaryKey(),
    nombre: text("nombre").notNull(),
    descripcion: text("descripcion"),
    datos: jsonb("datos").$type<unknown>().notNull(),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    actualizadaEn: timestamp("actualizada_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("plantillas_colores_nombre_uq").on(t.nombre)],
);

/** Conexión con Google Drive: solo se guarda el refresh token, cifrado. */
export const conexionDrive = pgTable("conexion_drive", {
  id: integer("id").primaryKey().default(1),
  refreshTokenCifrado: text("refresh_token_cifrado").notNull(),
  email: text("email"),
  carpetaId: text("carpeta_id"),
  conectadaEn: timestamp("conectada_en", { withTimezone: true }).notNull().defaultNow(),
  /** El último intento falló por token caducado o revocado. */
  requiereReconexion: boolean("requiere_reconexion").notNull().default(false),
});

/* ------------------------------------------------------------------ */
/* Validación de comisiones con la «rejilla» de la empresa              */
/* ------------------------------------------------------------------ */

/** Hoja de comisiones que entrega la empresa a un vendedor para un mes de liquidación. Una por vendedor y mes. */
export const rejillas = pgTable(
  "rejillas",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario),
    /** Mes de la liquidación que se valida (AAAA-MM). */
    mes: varchar("mes", { length: 7 }).notNull(),
    /** excel | csv | pdf | imagen | manual */
    origen: varchar("origen", { length: 20 }).notNull(),
    nombreArchivo: text("nombre_archivo"),
    /** Total que indica la hoja (céntimos), si lo trae. */
    totalHoja: integer("total_hoja"),
    notas: text("notas"),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    creadaPor: integer("creada_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
  },
  (t) => [uniqueIndex("rejillas_usuario_mes_uq").on(t.idUsuario, t.mes)],
);

export const rejillaFilas = pgTable(
  "rejilla_filas",
  {
    id: serial("id").primaryKey(),
    idRejilla: integer("id_rejilla")
      .notNull()
      .references(() => rejillas.id, { onDelete: "cascade" }),
    /** Matrícula tal y como aparece en la hoja. */
    matricula: varchar("matricula", { length: 50 }).notNull(),
    cliente: text("cliente"),
    financiacion: text("financiacion"),
    concepto: text("concepto"),
    /** Céntimos; null si la hoja no trae importe legible. */
    importe: integer("importe"),
    /** Línea original (OCR) para poder revisar lo leído. */
    textoOriginal: text("texto_original"),
    /** Confianza del OCR (0-100), si procede. */
    confianza: integer("confianza"),
  },
  (t) => [index("rejilla_filas_rejilla_idx").on(t.idRejilla)],
);

/** Sobres ✉️ de las fechas cambiados a mano (verde sin enviar nada, o de vuelta a azul). Un correo enviado DESPUÉS del cambio vuelve a mandar. */
export const correoSobres = pgTable(
  "correo_sobres",
  {
    idExpediente: integer("id_expediente")
      .notNull()
      .references(() => expedientes.idExpediente, { onDelete: "cascade" }),
    campo: varchar("campo", { length: 24 }).notNull(),
    verde: boolean("verde").notNull(),
    cambiadoEn: timestamp("cambiado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.idExpediente, t.campo] })],
);

/** Histórico de lo hecho a mano con los botones de envío (abrir un WhatsApp con su texto, pasar a verde o a azul), para el Centro de envíos. */
export const correoSobresHistorial = pgTable(
  "correo_sobres_historial",
  {
    id: serial("id").primaryKey(),
    idExpediente: integer("id_expediente")
      .notNull()
      .references(() => expedientes.idExpediente, { onDelete: "cascade" }),
    campo: varchar("campo", { length: 24 }).notNull(),
    verde: boolean("verde").notNull(),
    /** Texto del WhatsApp abierto (vacío si solo se cambió el color). */
    texto: text("texto").notNull().default(""),
    /** A quién (teléfono o nombre). */
    para: varchar("para", { length: 255 }).notNull().default(""),
    idUsuario: integer("id_usuario").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("correo_sobres_historial_exp_idx").on(t.idExpediente)],
);

/** Coches que el vendedor ha marcado como «no se cobra» (nunca van a venir en una rejilla): dejan de salir como pendientes de cobro. */
export const expedientesNoSeCobra = pgTable("expedientes_no_se_cobra", {
  idExpediente: integer("id_expediente")
    .primaryKey()
    .references(() => expedientes.idExpediente, { onDelete: "cascade" }),
  motivo: text("motivo"),
  creadoPor: integer("creado_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
});

/** Estado que el vendedor da a cada coche de un mes: pagado, pendiente o reclamado a la empresa. */
export const validacionesComision = pgTable(
  "validaciones_comision",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario),
    mes: varchar("mes", { length: 7 }).notNull(),
    idExpediente: integer("id_expediente")
      .notNull()
      .references(() => expedientes.idExpediente),
    /** pagado | pendiente | reclamado */
    estado: varchar("estado", { length: 12 }).notNull(),
    nota: text("nota"),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("validaciones_comision_uq").on(t.idUsuario, t.mes, t.idExpediente)],
);

/* ------------------------------------------------------------------ */
/* Adjuntos (DNI, pedidos, PDF…) con vista previa                       */
/* ------------------------------------------------------------------ */

const bytea = customType<{ data: Buffer; default: false }>({
  dataType() {
    return "bytea";
  },
});

/** Metadatos de un fichero adjunto. El contenido (cifrado) vive aparte, en `adjuntos_datos`, para no cargarlo nunca por error. */
export const adjuntos = pgTable(
  "adjuntos",
  {
    id: serial("id").primaryKey(),
    /** cliente | expediente | pendiente (subido pero aún no vinculado a un registro guardado) */
    ambito: varchar("ambito", { length: 12 }).notNull(),
    idCliente: integer("id_cliente").references(() => clientes.id),
    idExpediente: integer("id_expediente").references(() => expedientes.idExpediente),
    /** dni_frente | dni_reverso | pedido | foto_cliente | otro */
    tipo: varchar("tipo", { length: 20 }).notNull().default("otro"),
    nombre: text("nombre").notNull(),
    mime: varchar("mime", { length: 60 }).notNull(),
    tamano: integer("tamano").notNull(),
    tieneMiniatura: boolean("tiene_miniatura").notNull().default(false),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    creadoPor: integer("creado_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    /** Borrado lógico: el fichero se conserva pero deja de mostrarse. */
    eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
  },
  (t) => [index("adjuntos_cliente_idx").on(t.idCliente), index("adjuntos_expediente_idx").on(t.idExpediente)],
);

/**
 * Pagos de la financiera (RCI / Mobilize) subidos para fijar la fecha de contratación de la financiación de cada expediente. Cada
 * documento subido deja una fila: `aplicado` (ya fijó la fecha RCI de su expediente), `pendiente` (hay que decidir a qué expediente
 * va) o `ignorado` (no era un pago de la financiera, o se descartó). El PDF se guarda como adjunto y, al aplicarse, pasa al expediente.
 */
export const pagosRci = pgTable(
  "pagos_rci",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    nombreArchivo: text("nombre_archivo").notNull(),
    idAdjunto: integer("id_adjunto").references(() => adjuntos.id, { onDelete: "set null" }),
    /** aplicado | pendiente | ignorado */
    estado: varchar("estado", { length: 12 }).notNull().default("pendiente"),
    /** Por qué está pendiente o ignorado (o cómo se encontró el expediente). */
    motivo: text("motivo"),
    numeroOperacion: varchar("numero_operacion", { length: 40 }),
    fechaPago: date("fecha_pago"),
    nif: varchar("nif", { length: 20 }),
    nombre: text("nombre"),
    bastidor: varchar("bastidor", { length: 30 }),
    matricula: varchar("matricula", { length: 20 }),
    marca: varchar("marca", { length: 60 }),
    modelo: text("modelo"),
    importeNominalCent: integer("importe_nominal_cent"),
    totalLiquidoCent: integer("total_liquido_cent"),
    idExpediente: integer("id_expediente").references(() => expedientes.idExpediente, { onDelete: "set null" }),
    /** Fecha RCI que tenía el expediente antes de aplicar el pago (para poder deshacerlo). */
    fechaRciAnterior: date("fecha_rci_anterior"),
    /** Al aplicar el pago se copió su bastidor al expediente (que no lo tenía): al deshacer, se quita. */
    vinAplicado: boolean("vin_aplicado").notNull().default(false),
    /** Domicilio y código postal del adquiriente que trae el pago. */
    domicilio: text("domicilio"),
    codigoPostal: varchar("codigo_postal", { length: 10 }),
    /** Si al aplicar el pago se cambió el titular del expediente: sus datos anteriores, para poder deshacerlo. */
    titularAnterior: jsonb("titular_anterior").$type<{ idCliente: number; nombre: string | null; dni: string | null; domicilio: string | null; codigoPostal: string | null; comentariosCliente: string | null; comentariosExpediente: string | null; nombreNuevo: string; comentariosClienteNuevo: string; comentariosExpedienteNuevo: string } | null>(),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    resueltoEn: timestamp("resuelto_en", { withTimezone: true }),
  },
  (t) => [index("pagos_rci_estado_idx").on(t.estado), index("pagos_rci_operacion_idx").on(t.numeroOperacion), index("pagos_rci_expediente_idx").on(t.idExpediente)],
);

export const adjuntosDatos = pgTable("adjuntos_datos", {
  idAdjunto: integer("id_adjunto")
    .primaryKey()
    .references(() => adjuntos.id, { onDelete: "cascade" }),
  /** Contenido cifrado con AES-256-GCM (clave derivada de APP_SECRET). Vacío si el mismo archivo está guardado una sola vez en `contenidos_compartidos` (ver `contenidoHash`). */
  datos: bytea("datos"),
  /** SHA-256 del contenido sin cifrar: con `datos` vacío, indica dónde está el archivo (`contenidos_compartidos`). */
  contenidoHash: varchar("contenido_hash", { length: 64 }),
  miniatura: bytea("miniatura"),
});

/**
 * Archivos idénticos guardados una sola vez: cuando el mismo documento está en varios sitios (el pedido de un expediente y su copia en la biblioteca, o
 * subido dos veces), cada ficha deja `datos` vacío y apunta aquí por el hash de su contenido. Un disparador borra el archivo cuando ya nada lo usa.
 */
export const contenidosCompartidos = pgTable("contenidos_compartidos", {
  hash: varchar("hash", { length: 64 }).primaryKey(),
  /** Contenido cifrado igual que en `adjuntos_datos`. */
  datos: bytea("datos").notNull(),
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Biblioteca de archivos de trabajo (pedidos, pagos de RCI, rejillas, listados Excel…): se guardan una vez en el servidor y desde cualquier
 * zona de subida se pueden elegir sin volver a buscarlos en el equipo. El contenido (cifrado) vive aparte, en `biblioteca_datos`.
 */
export const biblioteca = pgTable(
  "biblioteca",
  {
    id: serial("id").primaryKey(),
    /** pedido | pago_rci | rejilla | listado | otro */
    categoria: varchar("categoria", { length: 12 }).notNull().default("otro"),
    nombre: text("nombre").notNull(),
    /** Nombre con el que se subió el archivo (el de escáner o móvil): se conserva al renombrarlo. */
    nombreOriginal: text("nombre_original"),
    /** Borrado lógico: el archivo sigue guardado (en la Papelera) hasta que se purga. */
    eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
    mime: varchar("mime", { length: 120 }).notNull(),
    tamano: integer("tamano").notNull(),
    /** SHA-256 del contenido: el mismo archivo no se guarda dos veces. */
    huella: varchar("huella", { length: 64 }).notNull(),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    creadoPor: integer("creado_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    /**
     * Cliente o expediente al que se ha asignado el archivo (si es de un expediente, también va el cliente de ese expediente). Sin clave foránea a
     * propósito: «Borrar todos los datos» usa TRUNCATE … CASCADE y una clave foránea arrastraría la biblioteca; así los archivos sobreviven y solo se
     * quita la asignación (lo hace `vaciarBaseDeDatos`).
     */
    idCliente: integer("id_cliente"),
    idExpediente: integer("id_expediente"),
  },
  (t) => [uniqueIndex("biblioteca_huella_idx").on(t.huella), index("biblioteca_cliente_idx").on(t.idCliente), index("biblioteca_expediente_idx").on(t.idExpediente)],
);

export const bibliotecaDatos = pgTable("biblioteca_datos", {
  idArchivo: integer("id_archivo")
    .primaryKey()
    .references(() => biblioteca.id, { onDelete: "cascade" }),
  /** Contenido cifrado con AES-256-GCM (clave derivada de APP_SECRET). Vacío si está en `contenidos_compartidos` (ver `contenidoHash`). */
  datos: bytea("datos"),
  /** SHA-256 del contenido sin cifrar: con `datos` vacío, indica dónde está el archivo (`contenidos_compartidos`). */
  contenidoHash: varchar("contenido_hash", { length: 64 }),
});

/**
 * Lista persistente de pedidos subidos para leer con OCR. Cada PDF o foto se guarda (cifrado) nada más subirse y lo van
 * cogiendo los lectores en paralelo; si el servidor se reinicia, lo pendiente se retoma. `datos` se borra al terminar
 * (un pedido pasa a ser un adjunto; lo que no es un pedido no se conserva).
 */
export const lecturasPedidos = pgTable(
  "lecturas_pedidos",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario").references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    nombre: text("nombre").notNull(),
    tamano: integer("tamano").notNull(),
    /** SHA-256 del fichero: el mismo archivo subido otra vez no se vuelve a leer. */
    huella: varchar("huella", { length: 64 }).notNull(),
    datos: bytea("datos"),
    /** Dónde está el fichero (cifrado) mientras espera su lectura: en disco, no en la base, para no engordarla ni sus copias con miles de PDF. */
    ruta: text("ruta"),
    /** subiendo | pendiente | leyendo | pedido | descartado | error | cancelado */
    estado: varchar("estado", { length: 12 }).notNull().default("pendiente"),
    resultado: jsonb("resultado").$type<unknown>(),
    error: text("error"),
    intentos: integer("intentos").notNull().default(0),
    /** Modelo y pago elegidos al soltarlo sobre un acceso rápido, o expediente que se va a completar. */
    destino: jsonb("destino").$type<unknown>(),
    permitirDuplicados: boolean("permitir_duplicados").notNull().default(false),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    empezadaEn: timestamp("empezada_en", { withTimezone: true }),
    terminadaEn: timestamp("terminada_en", { withTimezone: true }),
    /** Cuando el navegador ya ha recogido el pedido leído y lo ha puesto en la cola. */
    recogidaEn: timestamp("recogida_en", { withTimezone: true }),
    /** Qué se hizo después con un pedido leído: creado | completado | quitado (descartado a mano de la cola). */
    resolucion: varchar("resolucion", { length: 12 }),
    /** Expediente que se creó o completó con este pedido. */
    idExpediente: integer("id_expediente"),
  },
  (t) => [index("lecturas_pedidos_estado_idx").on(t.estado, t.id), index("lecturas_pedidos_usuario_idx").on(t.idUsuario, t.huella)],
);

/**
 * Incidencias: todo lo que falla o va mal, reunido en un solo sitio (errores del servidor y del navegador, avisos de error en pantalla, tareas
 * fallidas, lentitud, avisos del equipo y fallos que avisa una persona). Las repetidas se juntan por `huella` y cuentan cuántas veces ocurrieron.
 * Nunca se guardan contraseñas, tokens ni valores de formularios: solo mensajes, rutas y los pasos previos (qué botón se pulsó, qué petición fue).
 */
/**
 * Papelera de elementos sueltos: cada vez que algo se elimina (una rejilla, una plantilla, un pendiente de cobro…) se guarda aquí una copia exacta de
 * sus filas (`datos`, en JSON) antes de borrarlo de su tabla; desde la Papelera se restaura (se vuelve a insertar tal cual) o se purga (se borra de
 * verdad). Sin claves foráneas a propósito: es una copia de seguridad del elemento, no depende de que sus tablas sigan teniendo esas filas.
 */
export const papeleraElementos = pgTable(
  "papelera_elementos",
  {
    id: serial("id").primaryKey(),
    /** rejilla | plantilla_plan | plantilla_tarifas | paleta | pendiente_cobro | validacion */
    tipo: varchar("tipo", { length: 30 }).notNull(),
    etiqueta: text("etiqueta").notNull(),
    detalle: text("detalle"),
    datos: jsonb("datos").$type<Record<string, unknown>>().notNull(),
    bytes: integer("bytes").notNull().default(0),
    eliminadoEn: timestamp("eliminado_en", { withTimezone: true }).notNull().defaultNow(),
    eliminadoPor: integer("eliminado_por"),
  },
  (t) => [index("papelera_elementos_tipo_idx").on(t.tipo, t.eliminadoEn)],
);

export const incidencias = pgTable(
  "incidencias",
  {
    id: serial("id").primaryKey(),
    huella: varchar("huella", { length: 40 }).notNull(),
    /** servidor | navegador | peticion | aviso | tarea | lectura | rendimiento | equipo | manual */
    origen: varchar("origen", { length: 16 }).notNull(),
    /** error | aviso */
    nivel: varchar("nivel", { length: 8 }).notNull().default("error"),
    titulo: text("titulo").notNull(),
    detalle: text("detalle"),
    /** Pantalla (navegador) o ruta de la API donde ocurrió. */
    ruta: text("ruta"),
    contexto: jsonb("contexto").$type<Record<string, unknown>>(),
    veces: integer("veces").notNull().default(1),
    primeraVez: timestamp("primera_vez", { withTimezone: true }).notNull().defaultNow(),
    ultimaVez: timestamp("ultima_vez", { withTimezone: true }).notNull().defaultNow(),
    /** nueva | revisada | resuelta | ignorada */
    estado: varchar("estado", { length: 10 }).notNull().default("nueva"),
    nota: text("nota"),
    idUsuario: integer("id_usuario").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    version: varchar("version", { length: 20 }),
    /** Equipo desde el que llegó este reporte (otro dispositivo que lo reenvió); null si se creó aquí. */
    equipo: text("equipo"),
    /** Cuándo se reenvió este reporte al servidor principal (en un equipo secundario); null si aún no. */
    enviadaEn: timestamp("enviada_en", { withTimezone: true }),
  },
  (t) => [uniqueIndex("incidencias_huella_uq").on(t.huella), index("incidencias_estado_idx").on(t.estado, t.ultimaVez)],
);

/** Capturas de pantalla de las incidencias manuales (cifradas, aparte para no cargarlas nunca por error). */
export const incidenciasCapturas = pgTable("incidencias_capturas", {
  id: serial("id").primaryKey(),
  idIncidencia: integer("id_incidencia").notNull().references(() => incidencias.id, { onDelete: "cascade" }),
  mime: varchar("mime", { length: 40 }).notNull(),
  datos: bytea("datos").notNull(),
  creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Preferencias de cada usuario (las mismas en cualquier equipo)       */
/* ------------------------------------------------------------------ */

/** Ajustes de pantalla de cada usuario (orden de paneles, reglas de color, columnas…): antes solo vivían en el navegador. */
export const preferenciasUsuario = pgTable(
  "preferencias_usuario",
  {
    idUsuario: integer("id_usuario").notNull().references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    clave: varchar("clave", { length: 120 }).notNull(),
    valor: text("valor").notNull(),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.idUsuario, t.clave] })],
);

/* ------------------------------------------------------------------ */
/* Apuntes de los expedientes (SEGURO, VO de retoma…)                  */
/* ------------------------------------------------------------------ */

/** Apuntes predefinidos: cada uno con su título, descripción, texto de la etiqueta y si sale en la lista. Los que tienen botón rápido se añaden con un clic (solo uno por expediente). */
export const apuntesPredefinidos = pgTable(
  "apuntes_predefinidos",
  {
    id: serial("id").primaryKey(),
    /** Clave fija de los que la aplicación usa por su cuenta (p. ej. `vo-retoma`, que se añade al leer un pedido con retoma). */
    clave: varchar("clave", { length: 40 }),
    titulo: varchar("titulo", { length: 80 }).notNull(),
    descripcion: text("descripcion").notNull().default(""),
    /** Texto de la etiqueta que sale junto al icono del cliente en la lista de Expedientes. */
    etiqueta: varchar("etiqueta", { length: 24 }).notNull().default(""),
    color: varchar("color", { length: 7 }).notNull().default("#3b82f6"),
    /** Si el apunte creado con este predefinido sale por defecto como etiqueta en la lista. */
    mostrarEtiqueta: boolean("mostrar_etiqueta").notNull().default(false),
    /** Si tiene botón rápido en el expediente. */
    rapido: boolean("rapido").notNull().default(true),
    /** Si se añade solo a todos los expedientes (los que ya hay y los nuevos). */
    porDefecto: boolean("por_defecto").notNull().default(false),
    /** Si funciona como un semáforo: cada expediente tiene un estado (0, 1 o 2) con su color y su significado en `semaforoEstados`. */
    semaforo: boolean("semaforo").notNull().default(false),
    semaforoEstados: jsonb("semaforo_estados").$type<{ color: string; texto: string; apagado?: boolean; icono?: string; modo?: "color" | "icono" | "icono_fondo" | "texto"; efecto?: "ninguno" | "parpadeo" | "pulso" | "destello" | "latido" | "brillo" }[]>().notNull().default(sql`'[]'::jsonb`),
    /** Cómo se pinta la etiqueta: con el color de fondo (`relleno`) o con el texto y el borde en color (`texto`). */
    estiloEtiqueta: varchar("estilo_etiqueta", { length: 10 }).notNull().default("relleno"),
    /** Si los emoticonos del texto de la etiqueta se pintan del color del estado (silueta) o conservan sus colores. Solo con el estilo «texto». */
    colorearEmoticonos: boolean("colorear_emoticonos").notNull().default(true),
    /** Estado en el que empiezan los expedientes (posición en `semaforoEstados`). */
    estadoInicial: integer("estado_inicial").notNull().default(0),
    /** Reglas que cambian solas el estado del semáforo cuando el expediente cumple unas condiciones (ver `reglas-semaforo.ts`). */
    reglasEstado: jsonb("reglas_estado").$type<ReglaEstado[]>().notNull().default(sql`'[]'::jsonb`),
    /** A qué lado del icono del cliente sale la etiqueta en la lista: izquierda o derecha. */
    lado: varchar("lado", { length: 10 }).notNull().default("derecha"),
    /** En qué columna de la lista de expedientes sale la etiqueta (clave de columna; «cliente» por defecto). */
    columna: varchar("columna", { length: 40 }).notNull().default("cliente"),
    orden: integer("orden").notNull().default(0),
  },
  (t) => [uniqueIndex("apuntes_predefinidos_clave_uq").on(t.clave).where(sql`${t.clave} is not null`)],
);

export const apuntesExpediente = pgTable(
  "apuntes_expediente",
  {
    id: serial("id").primaryKey(),
    idExpediente: integer("id_expediente")
      .notNull()
      .references(() => expedientes.idExpediente, { onDelete: "cascade" }),
    /** De qué predefinido viene (si viene de uno): solo puede haber uno por expediente. */
    idPredefinido: integer("id_predefinido").references(() => apuntesPredefinidos.id, { onDelete: "set null" }),
    titulo: varchar("titulo", { length: 80 }).notNull(),
    descripcion: text("descripcion").notNull().default(""),
    etiqueta: varchar("etiqueta", { length: 24 }).notNull().default(""),
    color: varchar("color", { length: 7 }).notNull().default("#3b82f6"),
    mostrarEtiqueta: boolean("mostrar_etiqueta").notNull().default(false),
    /** Solo en los de tipo semáforo: el estado (0 = rojo, 1 = amarillo, 2 = verde por defecto). */
    estadoSemaforo: integer("estado_semaforo"),
    /** Comentario del estado de este expediente (por ejemplo, el motivo de una incidencia): sale al pasar el ratón por la etiqueta. */
    comentario: text("comentario").notNull().default(""),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("apuntes_expediente_exp_idx").on(t.idExpediente),
    uniqueIndex("apuntes_expediente_predefinido_uq").on(t.idExpediente, t.idPredefinido).where(sql`${t.idPredefinido} is not null`),
  ],
);

/* ------------------------------------------------------------------ */
/* Alertas                                                             */
/* ------------------------------------------------------------------ */

/** Reglas de alerta (Configuración › Expedientes › Alertas): cuando un expediente pasa a cumplir las condiciones, se avisa para que no se pase nada. */
export const alertasReglas = pgTable("alertas_reglas", {
  id: serial("id").primaryKey(),
  nombre: varchar("nombre", { length: 80 }).notNull(),
  activa: boolean("activa").notNull().default(true),
  /** Texto del aviso; admite {cliente}, {matricula}, {vendedor} y {expediente}. */
  mensaje: text("mensaje").notNull().default(""),
  /** También avisa a los administradores (además del vendedor del expediente). */
  avisarAdmin: boolean("avisar_admin").notNull().default(false),
  /** Las condiciones, con la misma forma que las reglas de color: `combinar`, `condiciones`, `grupos` y `unir`. */
  definicion: jsonb("definicion").$type<DefinicionAlerta>().notNull(),
  orden: integer("orden").notNull().default(0),
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
});

/** Una alerta concreta: una regla, un expediente y la persona a la que avisa. Cuando la condición deja de cumplirse se resuelve sola. */
export const alertas = pgTable(
  "alertas",
  {
    id: serial("id").primaryKey(),
    /** La regla que la generó (nula en los avisos del calendario). */
    idRegla: integer("id_regla").references(() => alertasReglas.id, { onDelete: "cascade" }),
    /** El expediente al que se refiere (nulo en un aviso del calendario sin expediente). */
    idExpediente: integer("id_expediente").references(() => expedientes.idExpediente, { onDelete: "cascade" }),
    /** La nota del calendario que la generó (solo en los avisos del calendario). */
    idEvento: integer("id_evento").references(() => calendarioEventos.id, { onDelete: "cascade" }),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    mensaje: text("mensaje").notNull(),
    /** pendiente, pospuesta o resuelta. */
    estado: varchar("estado", { length: 12 }).notNull().default("pendiente"),
    pospuestaHasta: timestamp("pospuesta_hasta", { withTimezone: true }),
    /** Si la regla avisa «N días antes/después de una fecha»: cuándo toca (para saber si la fecha cambió). */
    venceEn: timestamp("vence_en", { withTimezone: true }),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    resueltaEn: timestamp("resuelta_en", { withTimezone: true }),
    /** Cómo se resolvió: «hecho» (la persona) o «automatica» (la condición dejó de cumplirse). */
    motivo: varchar("motivo", { length: 12 }),
  },
  (t) => [uniqueIndex("alertas_regla_exp_usuario_uq").on(t.idRegla, t.idExpediente, t.idUsuario), index("alertas_usuario_estado_idx").on(t.idUsuario, t.estado)],
);

/* ------------------------------------------------------------------ */
/* Calendario                                                          */
/* ------------------------------------------------------------------ */

/** Notas y eventos del calendario de cada persona; se pueden compartir con el resto del equipo, repetir y llevar recordatorios (que salen como alertas). */
export const calendarioEventos = pgTable(
  "calendario_eventos",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    titulo: varchar("titulo", { length: 120 }).notNull(),
    notas: text("notas").notNull().default(""),
    fecha: date("fecha").notNull(),
    /** «HH:MM»; sin hora = todo el día. */
    hora: varchar("hora", { length: 5 }),
    color: varchar("color", { length: 7 }).notNull().default("#3b82f6"),
    idExpediente: integer("id_expediente").references(() => expedientes.idExpediente, { onDelete: "set null" }),
    /** Visible (solo lectura) para el resto del equipo. */
    compartido: boolean("compartido").notNull().default(false),
    /** ninguna, diaria, semanal, mensual o anual. */
    repeticion: varchar("repeticion", { length: 10 }).notNull().default("ninguna"),
    repetirHasta: date("repetir_hasta"),
    /** Minutos antes del evento a los que avisar (0 = a la hora). */
    recordatorios: jsonb("recordatorios").$type<number[]>().notNull().default(sql`'[]'::jsonb`),
    hecho: boolean("hecho").notNull().default(false),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("calendario_eventos_usuario_fecha_idx").on(t.idUsuario, t.fecha)],
);

/** Recordatorios del calendario ya avisados (por persona): así un aviso que se elimina no vuelve a salir. */
export const calendarioAvisos = pgTable(
  "calendario_avisos",
  {
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    clave: varchar("clave", { length: 60 }).notNull(),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.idUsuario, t.clave] })],
);

/* ------------------------------------------------------------------ */
/* Notas y flujos                                                      */
/* ------------------------------------------------------------------ */

/** Grupos (carpetas, un solo nivel) para ordenar las notas o los flujos de cada persona. */
export const notasGrupos = pgTable(
  "notas_grupos",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    /** notas o flujos. */
    ambito: varchar("ambito", { length: 8 }).notNull(),
    nombre: varchar("nombre", { length: 80 }).notNull(),
    color: varchar("color", { length: 7 }).notNull().default("#3b82f6"),
    orden: integer("orden").notNull().default(0),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notas_grupos_usuario_idx").on(t.idUsuario, t.ambito)],
);

/**
 * Notas y flujos de trabajo (diagramas y tableros). Todo vive en la misma tabla, distinguido por `tipo`: «nota» (texto con formato), «diagrama» (lienzo con formas y flechas)
 * o «tablero» (columnas y tarjetas). El contenido es JSON (el documento del editor, el lienzo o el tablero); `texto` es el texto plano para buscar.
 */
export const notas = pgTable(
  "notas",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    tipo: varchar("tipo", { length: 10 }).notNull(),
    idGrupo: integer("id_grupo").references(() => notasGrupos.id, { onDelete: "set null" }),
    titulo: varchar("titulo", { length: 200 }).notNull().default(""),
    contenido: jsonb("contenido").$type<unknown>().notNull().default(sql`'{}'::jsonb`),
    texto: text("texto").notNull().default(""),
    color: varchar("color", { length: 7 }),
    fijada: boolean("fijada").notNull().default(false),
    etiquetas: jsonb("etiquetas").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true }).notNull().defaultNow(),
    /** En la papelera de notas desde esta fecha (se puede recuperar). */
    eliminadoEn: timestamp("eliminado_en", { withTimezone: true }),
  },
  (t) => [index("notas_usuario_tipo_idx").on(t.idUsuario, t.tipo)],
);

/** Con quién se comparte una nota o un flujo: con una persona o, sin usuario, con todo el equipo; solo para leer o también para editar. */
export const notasCompartidos = pgTable(
  "notas_compartidos",
  {
    id: serial("id").primaryKey(),
    idNota: integer("id_nota")
      .notNull()
      .references(() => notas.id, { onDelete: "cascade" }),
    idUsuario: integer("id_usuario").references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    /** lectura o edicion. */
    permiso: varchar("permiso", { length: 8 }).notNull().default("lectura"),
  },
  (t) => [uniqueIndex("notas_compartidos_uq").on(t.idNota, sql`coalesce(${t.idUsuario}, 0)`), index("notas_compartidos_usuario_idx").on(t.idUsuario)],
);

/** Archivos adjuntos a una nota o flujo (cualquier tipo, hasta 500 MB). El contenido va aparte, cifrado, en `notas_ficheros_datos`. */
export const notasFicheros = pgTable(
  "notas_ficheros",
  {
    id: serial("id").primaryKey(),
    idNota: integer("id_nota")
      .notNull()
      .references(() => notas.id, { onDelete: "cascade" }),
    nombre: text("nombre").notNull(),
    mime: varchar("mime", { length: 120 }).notNull(),
    tamano: integer("tamano").notNull(),
    tieneMiniatura: boolean("tiene_miniatura").notNull().default(false),
    creadoPor: integer("creado_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notas_ficheros_nota_idx").on(t.idNota)],
);

export const notasFicherosDatos = pgTable("notas_ficheros_datos", {
  idFichero: integer("id_fichero")
    .primaryKey()
    .references(() => notasFicheros.id, { onDelete: "cascade" }),
  /** Contenido cifrado con AES-256-GCM (clave derivada de APP_SECRET). */
  datos: bytea("datos").notNull(),
  miniatura: bytea("miniatura"),
});

/** Puntos de restauración del texto de una nota: cada pocos minutos de edición se guarda cómo estaba antes, para poder volver atrás aunque se haya cerrado la pantalla. */
export const notasVersiones = pgTable(
  "notas_versiones",
  {
    id: serial("id").primaryKey(),
    idNota: integer("id_nota")
      .notNull()
      .references(() => notas.id, { onDelete: "cascade" }),
    titulo: varchar("titulo", { length: 200 }).notNull().default(""),
    contenido: jsonb("contenido").$type<unknown>().notNull(),
    texto: text("texto").notNull().default(""),
    creadoPor: integer("creado_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notas_versiones_nota_idx").on(t.idNota, t.creadoEn)],
);

/** Las etiquetas de cada persona con su color y su emoticono (las notas guardan solo el nombre; el aspecto sale de aquí). */
export const notasEtiquetas = pgTable(
  "notas_etiquetas",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    nombre: varchar("nombre", { length: 30 }).notNull(),
    color: varchar("color", { length: 7 }),
    emoji: varchar("emoji", { length: 16 }),
  },
  (t) => [uniqueIndex("notas_etiquetas_uq").on(t.idUsuario, sql`lower(${t.nombre})`)],
);

/** A qué está asignada una nota o un flujo: expedientes, clientes, planes de comisiones, marcas, modelos, tiendas o vendedores (varios a la vez). */
export const notasVinculos = pgTable(
  "notas_vinculos",
  {
    id: serial("id").primaryKey(),
    idNota: integer("id_nota")
      .notNull()
      .references(() => notas.id, { onDelete: "cascade" }),
    /** expediente, cliente, plan, marca, modelo, tienda o vendedor. */
    tipo: varchar("tipo", { length: 12 }).notNull(),
    idDestino: integer("id_destino").notNull(),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("notas_vinculos_uq").on(t.idNota, t.tipo, t.idDestino), index("notas_vinculos_destino_idx").on(t.tipo, t.idDestino)],
);

/* ------------------------------------------------------------------ */
/* Correo (solo envío)                                                  */
/* ------------------------------------------------------------------ */

/** Cuentas desde las que se envía (varias por usuario). La contraseña va cifrada con la clave de la aplicación. */
export const correoCuentas = pgTable("correo_cuentas", {
  id: serial("id").primaryKey(),
  idUsuario: integer("id_usuario")
    .notNull()
    .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
  nombre: varchar("nombre", { length: 80 }).notNull(),
  email: varchar("email", { length: 255 }).notNull(),
  /** gmail, ionos, outlook u otro. */
  proveedor: varchar("proveedor", { length: 12 }).notNull().default("otro"),
  host: varchar("host", { length: 255 }).notNull(),
  puerto: integer("puerto").notNull().default(587),
  /** true: conexión cifrada desde el principio (puerto 465); false: STARTTLS (puerto 587). */
  seguro: boolean("seguro").notNull().default(false),
  usuarioSmtp: varchar("usuario_smtp", { length: 255 }).notNull(),
  passwordCifrada: text("password_cifrada").notNull(),
  firma: text("firma").notNull().default(""),
  /** Máximo de correos al día por esta cuenta (0 = sin límite). */
  limiteDiario: integer("limite_diario").notNull().default(200),
  activa: boolean("activa").notNull().default(true),
  /** Leer en el buzón las respuestas de los clientes potenciales (para detectar quien pide la baja). Solo lee; apagado por defecto. */
  leerRespuestas: boolean("leer_respuestas").notNull().default(false),
  /** Servidor de entrada (IMAP); vacío = el de siempre de Gmail, IONOS u Outlook (o el de salida cambiando «smtp» por «imap»). */
  imapHost: varchar("imap_host", { length: 255 }).notNull().default(""),
  imapPuerto: integer("imap_puerto").notNull().default(993),
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
});

/** Gestor de firmas: cada plantilla puede elegir una (HTML con formato e imágenes). */
export const correoFirmas = pgTable("correo_firmas", {
  id: serial("id").primaryKey(),
  nombre: varchar("nombre", { length: 80 }).notNull(),
  html: text("html").notNull().default(""),
  creadoPor: integer("creado_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
});

/** Plantillas de correo con campos del cliente, el expediente, etc. entre llaves ({cliente}, {fecha_entrega}…). */
export const correoPlantillas = pgTable("correo_plantillas", {
  id: serial("id").primaryKey(),
  nombre: varchar("nombre", { length: 80 }).notNull(),
  asunto: varchar("asunto", { length: 300 }).notNull().default(""),
  /** Destinatarios de la plantilla (opcional; admite campos como {email_cliente}). Vacío = el correo del cliente. */
  para: text("para").notNull().default(""),
  /** Copia (CC) y copia oculta (CCO) de la plantilla; admiten campos como {email_cliente}. */
  cc: text("cc").notNull().default(""),
  cco: text("cco").notNull().default(""),
  /** Cuenta desde la que se envía por defecto (si es del usuario que la usa; si no, su primera cuenta). */
  idCuenta: integer("id_cuenta").references(() => correoCuentas.id, { onDelete: "set null" }),
  /** Añade al final la firma de la cuenta desde la que se envía (si el cuerpo no lleva ya el campo {firma}). */
  conFirma: boolean("con_firma").notNull().default(true),
  /** Firma elegida del gestor de firmas; vacía = se usa la de la cuenta con la que se envía. */
  idFirma: integer("id_firma").references(() => correoFirmas.id, { onDelete: "set null" }),
  /** HTML del cuerpo. */
  cuerpo: text("cuerpo").notNull().default(""),
  creadoPor: integer("creado_por").references(() => usuarios.idUsuario, { onDelete: "set null" }),
  creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
});

/** La cola de correos: borradores por revisar, programados, enviados y con error (el histórico). */
export const correoCola = pgTable(
  "correo_cola",
  {
    id: serial("id").primaryKey(),
    /** A quién pertenece (quien lo ve y lo envía). */
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    idCuenta: integer("id_cuenta").references(() => correoCuentas.id, { onDelete: "set null" }),
    idPlantilla: integer("id_plantilla").references(() => correoPlantillas.id, { onDelete: "set null" }),
    idExpediente: integer("id_expediente").references(() => expedientes.idExpediente, { onDelete: "set null" }),
    idCliente: integer("id_cliente").references(() => clientes.id, { onDelete: "set null" }),
    /** Destinatarios separados por comas; vacío = «sin destinatario». */
    para: text("para").notNull().default(""),
    cc: text("cc").notNull().default(""),
    cco: text("cco").notNull().default(""),
    asunto: varchar("asunto", { length: 300 }).notNull().default(""),
    cuerpo: text("cuerpo").notNull().default(""),
    /** Documentos del expediente que se adjuntan: ids de `adjuntos`. */
    adjuntos: jsonb("adjuntos").$type<number[]>().notNull().default([]),
    /** borrador (a la espera de que lo revises), programado (se enviará solo), enviando, enviado, error o cancelado. */
    estado: varchar("estado", { length: 12 }).notNull().default("borrador"),
    /** Si es un correo a un cliente potencial: a quién y por qué presupuesto (se repasa justo antes de enviar que no haya comprado ni se haya dado de baja). */
    idPotencial: integer("id_potencial").references(() => potenciales.id, { onDelete: "set null" }),
    idPresupuesto: integer("id_presupuesto").references(() => presupuestos.id, { onDelete: "set null" }),
    /** Nombre del lote de envío al que pertenece (campañas a potenciales). */
    lote: varchar("lote", { length: 60 }),
    /** Segundos de espera hasta el siguiente correo del lote (si no, la pausa general de los ajustes). */
    espera: integer("espera"),
    /** Si se indica, la espera es al azar entre `espera` y `espera_max` segundos (para que no salgan a intervalos exactos). */
    esperaMax: integer("espera_max"),
    /** De dónde viene: manual, boton (el botón de las fechas) o regla. */
    origen: varchar("origen", { length: 12 }).notNull().default("manual"),
    /** Con el botón ✉️ de una fecha: cuál (fecha_entrega…), para pintar el sobre en verde cuando se ha enviado. */
    campo: varchar("campo", { length: 24 }),
    idRegla: integer("id_regla").references(() => alertasReglas.id, { onDelete: "set null" }),
    error: text("error"),
    intentos: integer("intentos").notNull().default(0),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
    enviadoEn: timestamp("enviado_en", { withTimezone: true }),
  },
  (t) => [index("correo_cola_usuario_estado_idx").on(t.idUsuario, t.estado), uniqueIndex("correo_cola_regla_exp_uq").on(t.idRegla, t.idExpediente)],
);

/* ------------------------------------------------------------------ */
/* Clientes potenciales (presupuestos sin compra)                       */
/* ------------------------------------------------------------------ */

/** Personas que han pedido un presupuesto. Se cotejan con los expedientes (solo lectura) para saber si ya han comprado. */
export const potenciales = pgTable(
  "potenciales",
  {
    id: serial("id").primaryKey(),
    /** El vendedor que los atiende. */
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    nombre: varchar("nombre", { length: 255 }).notNull(),
    email: varchar("email", { length: 255 }).notNull().default(""),
    telefono: varchar("telefono", { length: 30 }).notNull().default(""),
    poblacion: varchar("poblacion", { length: 120 }).notNull().default(""),
    provincia: varchar("provincia", { length: 80 }).notNull().default(""),
    codigoPostal: varchar("codigo_postal", { length: 10 }).notNull().default(""),
    /** activo, baja (no quiere más correos), compro (tiene expediente: se cotejó por correo o teléfono) o posible (solo coincide el nombre: se revisa a mano). */
    estado: varchar("estado", { length: 10 }).notNull().default("activo"),
    /** El expediente con el que coincide, si compró o es posible. */
    idExpediente: integer("id_expediente").references(() => expedientes.idExpediente, { onDelete: "set null" }),
    /** El usuario ha dicho que la coincidencia por nombre no es la misma persona. */
    ignorarPosible: boolean("ignorar_posible").notNull().default(false),
    bajaEn: timestamp("baja_en", { withTimezone: true }),
    bajaMotivo: varchar("baja_motivo", { length: 200 }),
    notas: text("notas").notNull().default(""),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("potenciales_usuario_estado_idx").on(t.idUsuario, t.estado), index("potenciales_email_idx").on(sql`lower(${t.email})`), index("potenciales_telefono_idx").on(t.telefono)],
);

/** Los presupuestos de cada cliente potencial (una persona puede tener varios). */
export const presupuestos = pgTable(
  "presupuestos",
  {
    id: serial("id").primaryKey(),
    idPotencial: integer("id_potencial")
      .notNull()
      .references(() => potenciales.id, { onDelete: "cascade" }),
    /** Número del presupuesto («7639-00»): no se repite. */
    numero: varchar("numero", { length: 20 }).notNull(),
    referencia: varchar("referencia", { length: 40 }),
    fecha: date("fecha"),
    hora: varchar("hora", { length: 5 }),
    marca: varchar("marca", { length: 80 }).notNull().default(""),
    modelo: varchar("modelo", { length: 120 }).notNull().default(""),
    idModelo: integer("id_modelo").references(() => modelos.idModelo, { onDelete: "set null" }),
    /** El texto tal cual del presupuesto («RENAULT Symbioz evolution ECO-G 90 kw…»). */
    modeloTexto: text("modelo_texto").notNull().default(""),
    color: varchar("color", { length: 80 }).notNull().default(""),
    totalCentimos: integer("total_centimos"),
    vendedor: varchar("vendedor", { length: 120 }).notNull().default(""),
    /** El PDF original (cifrado, como el resto de adjuntos). */
    idAdjunto: integer("id_adjunto").references(() => adjuntos.id, { onDelete: "set null" }),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("presupuestos_numero_uq").on(t.numero), index("presupuestos_potencial_idx").on(t.idPotencial)],
);

/** Respuestas de clientes potenciales leídas del buzón (solo las que contestan a un correo enviado por la app). */
export const correoRespuestas = pgTable(
  "correo_respuestas",
  {
    id: serial("id").primaryKey(),
    idPotencial: integer("id_potencial").references(() => potenciales.id, { onDelete: "cascade" }),
    idCuenta: integer("id_cuenta").references(() => correoCuentas.id, { onDelete: "set null" }),
    /** Identificador del mensaje (para no procesar dos veces el mismo). */
    messageId: varchar("message_id", { length: 400 }).notNull(),
    de: varchar("de", { length: 255 }).notNull().default(""),
    asunto: varchar("asunto", { length: 300 }).notNull().default(""),
    fecha: timestamp("fecha", { withTimezone: true }),
    /** Lo que ha escrito (sin el texto citado), recortado. */
    extracto: text("extracto").notNull().default(""),
    /** baja (pide la baja) u otra (cualquier otra cosa). */
    tipo: varchar("tipo", { length: 8 }).notNull().default("otra"),
    creadoEn: timestamp("creado_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("correo_respuestas_msg_uq").on(t.messageId), index("correo_respuestas_potencial_idx").on(t.idPotencial)],
);

/* ------------------------------------------------------------------ */
/* Rejilla de la empresa en el formato nuevo (desde oct 2026), escaneada */
/* ------------------------------------------------------------------ */

/** Rejilla escaneada del formato nuevo: lo leído por OCR (corregible), el escaneo original y la validación de cada línea. */
export const rejillasEmpresa = pgTable(
  "rejillas_empresa",
  {
    id: serial("id").primaryKey(),
    idUsuario: integer("id_usuario")
      .notNull()
      .references(() => usuarios.idUsuario, { onDelete: "cascade" }),
    mes: varchar("mes", { length: 7 }).notNull(),
    nombreArchivo: text("nombre_archivo").notNull().default(""),
    archivo: bytea("archivo").notNull(),
    /** Lo leído por OCR tal cual (LecturaEmpresa). */
    lecturaOcr: jsonb("lectura_ocr").notNull(),
    /** Lo leído con las correcciones hechas a mano (LecturaEmpresa). */
    lectura: jsonb("lectura").notNull(),
    /** Decisión por línea del cruce: { [clave]: { decision: correcto | aparcado, nota, en } }. */
    validaciones: jsonb("validaciones").$type<Record<string, { decision: "correcto" | "aparcado"; nota: string; en: string }>>().notNull().default({}),
    /** Cuándo la validó el vendedor tras revisarla. Hasta entonces sus coches no cuentan como comisionados en el cotejo. */
    validadaEn: timestamp("validada_en", { withTimezone: true }),
    creadaEn: timestamp("creada_en", { withTimezone: true }).notNull().defaultNow(),
    actualizadaEn: timestamp("actualizada_en", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("rejillas_empresa_usuario_mes_uq").on(t.idUsuario, t.mes)],
);

/** Cada cara de la rejilla escaneada, ya derecha (JPEG), para verla al lado de lo leído. */
export const rejillaEmpresaPaginas = pgTable(
  "rejilla_empresa_paginas",
  {
    id: serial("id").primaryKey(),
    idRejilla: integer("id_rejilla")
      .notNull()
      .references(() => rejillasEmpresa.id, { onDelete: "cascade" }),
    n: integer("n").notNull(),
    imagen: bytea("imagen").notNull(),
  },
  (t) => [uniqueIndex("rejilla_empresa_paginas_uq").on(t.idRejilla, t.n)],
);
