ALTER TABLE "games" ADD COLUMN "big_category_id" integer;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "big_category_name" text;--> statement-breakpoint
CREATE INDEX "games_big_category_idx" ON "games" USING btree ("big_category_id");