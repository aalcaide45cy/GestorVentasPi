CREATE TABLE "rejillas_empresa" (
	"id" serial PRIMARY KEY NOT NULL,
	"id_usuario" integer NOT NULL,
	"mes" varchar(7) NOT NULL,
	"nombre_archivo" text DEFAULT '' NOT NULL,
	"archivo" bytea NOT NULL,
	"lectura_ocr" jsonb NOT NULL,
	"lectura" jsonb NOT NULL,
	"validaciones" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"creada_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizada_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rejilla_empresa_paginas" (
	"id" serial PRIMARY KEY NOT NULL,
	"id_rejilla" integer NOT NULL,
	"n" integer NOT NULL,
	"imagen" bytea NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rejillas_empresa" ADD CONSTRAINT "rejillas_empresa_id_usuario_usuarios_id_usuario_fk" FOREIGN KEY ("id_usuario") REFERENCES "public"."usuarios"("id_usuario") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "rejilla_empresa_paginas" ADD CONSTRAINT "rejilla_empresa_paginas_id_rejilla_rejillas_empresa_id_fk" FOREIGN KEY ("id_rejilla") REFERENCES "public"."rejillas_empresa"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "rejillas_empresa_usuario_mes_uq" ON "rejillas_empresa" USING btree ("id_usuario","mes");
--> statement-breakpoint
CREATE UNIQUE INDEX "rejilla_empresa_paginas_uq" ON "rejilla_empresa_paginas" USING btree ("id_rejilla","n");
