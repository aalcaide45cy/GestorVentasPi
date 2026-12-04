ALTER TABLE "commission_finance_rates" ADD COLUMN "condiciones_extra" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "commission_preference_rules" ADD COLUMN "condiciones_extra" jsonb DEFAULT '[]'::jsonb NOT NULL;
