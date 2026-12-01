ALTER TABLE "expedientes" ADD COLUMN IF NOT EXISTS "retoma_matricula" varchar(50);--> statement-breakpoint
ALTER TABLE "expedientes" ADD COLUMN IF NOT EXISTS "retoma_vin" varchar(100);--> statement-breakpoint
ALTER TABLE "expedientes" ADD COLUMN IF NOT EXISTS "retoma_vehiculo" varchar(200);--> statement-breakpoint
ALTER TABLE "expedientes" ADD COLUMN IF NOT EXISTS "retoma_valor_centimos" integer;
