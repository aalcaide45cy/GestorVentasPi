CREATE TABLE "correo_sobres_historial" (
	"id" serial PRIMARY KEY NOT NULL,
	"id_expediente" integer NOT NULL,
	"campo" varchar(24) NOT NULL,
	"verde" boolean NOT NULL,
	"texto" text DEFAULT '' NOT NULL,
	"para" varchar(255) DEFAULT '' NOT NULL,
	"id_usuario" integer,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "correo_sobres_historial" ADD CONSTRAINT "correo_sobres_historial_id_expediente_expedientes_id_expediente_fk" FOREIGN KEY ("id_expediente") REFERENCES "public"."expedientes"("id_expediente") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "correo_sobres_historial" ADD CONSTRAINT "correo_sobres_historial_id_usuario_usuarios_id_usuario_fk" FOREIGN KEY ("id_usuario") REFERENCES "public"."usuarios"("id_usuario") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "correo_sobres_historial_exp_idx" ON "correo_sobres_historial" USING btree ("id_expediente");
