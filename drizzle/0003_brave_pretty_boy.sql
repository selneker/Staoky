ALTER TABLE "membership_plans" ADD COLUMN "topup_limit" integer;--> statement-breakpoint
ALTER TABLE "membership_plans" ADD COLUMN "topup_period_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
UPDATE "membership_plans" SET "trial_days" = 5;--> statement-breakpoint
INSERT INTO "membership_plans" ("id", "code", "name", "price_mga", "price_usd", "game_limit", "topup_limit", "topup_period_days", "trial_days")
VALUES (gen_random_uuid(), 'FREE', 'Free', 0, '0.00', 1, 4, 7, 5)
ON CONFLICT ("code") DO NOTHING;