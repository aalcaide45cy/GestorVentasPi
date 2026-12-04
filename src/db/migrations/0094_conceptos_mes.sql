CREATE TABLE "comision_conceptos_mes" (
	"id" serial PRIMARY KEY NOT NULL,
	"id_usuario" integer NOT NULL,
	"mes" varchar(7) NOT NULL,
	"tipo" varchar(20) NOT NULL,
	"concepto" text DEFAULT '' NOT NULL,
	"importe" integer NOT NULL,
	"notas" text DEFAULT '' NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "comision_conceptos_mes" ADD CONSTRAINT "comision_conceptos_mes_id_usuario_usuarios_id_usuario_fk" FOREIGN KEY ("id_usuario") REFERENCES "public"."usuarios"("id_usuario") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "comision_conceptos_mes_usuario_mes_idx" ON "comision_conceptos_mes" USING btree ("id_usuario","mes");
