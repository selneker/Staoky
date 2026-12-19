ALTER TABLE "customers" ADD COLUMN "google_sub" text;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_google_sub_key" ON "customers" USING btree ("google_sub");