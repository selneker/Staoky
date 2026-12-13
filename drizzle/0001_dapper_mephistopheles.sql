CREATE TYPE "public"."auth_method" AS ENUM('OTP', 'MAGIC_LINK');--> statement-breakpoint
CREATE TYPE "public"."auth_purpose" AS ENUM('CUSTOMER', 'ADMIN');--> statement-breakpoint
CREATE TABLE "auth_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"purpose" "auth_purpose" NOT NULL,
	"method" "auth_method" NOT NULL,
	"code_hash" text,
	"token_hash" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"requested_ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "auth_tokens" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "auth_tokens" CASCADE;--> statement-breakpoint
DROP INDEX "sessions_refresh_key";--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "phone" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "full_name" DROP NOT NULL;--> statement-breakpoint
-- Sessions are opaque and short-lived: the old refresh tokens are invalidated by
-- the switch to cookie sessions, so existing rows are dropped before the column
-- becomes NOT NULL.
DELETE FROM "sessions";--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "token_hash" text NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_challenges_token_key" ON "auth_challenges" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "auth_challenges_lookup_idx" ON "auth_challenges" USING btree ("email","purpose","method","created_at");--> statement-breakpoint
CREATE INDEX "auth_challenges_expiry_idx" ON "auth_challenges" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions" USING btree ("token_hash");--> statement-breakpoint
ALTER TABLE "admin_users" DROP COLUMN "password_hash";--> statement-breakpoint
ALTER TABLE "admin_users" DROP COLUMN "totp_secret";--> statement-breakpoint
ALTER TABLE "admin_users" DROP COLUMN "totp_confirmed_at";--> statement-breakpoint
ALTER TABLE "customers" DROP COLUMN "password_hash";--> statement-breakpoint
ALTER TABLE "sessions" DROP COLUMN "refresh_hash";--> statement-breakpoint
DROP TYPE "public"."token_kind";