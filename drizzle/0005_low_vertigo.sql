ALTER TABLE "game_products" ADD COLUMN "kind" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "games" ADD COLUMN "genre" text;--> statement-breakpoint
CREATE INDEX "games_genre_idx" ON "games" USING btree ("genre","is_active");--> statement-breakpoint
ALTER TABLE "game_products" ADD CONSTRAINT "game_products_kind_values" CHECK ("game_products"."kind" in ('currency', 'subscription', 'pass', 'bundle', 'other'));
--> statement-breakpoint
-- One-shot backfill: existing rows already carry a supplier parent, so their genre
-- is known. Generated from src/catalog/allowed.ts; the code stays the source of truth,
-- and the next sweep re-stamps every synced game anyway.
UPDATE "games" SET "genre" = 'battle-royale' WHERE "genre" IS NULL AND "big_category_id" IN (1, 2, 241, 243, 261, 263, 271, 278, 289, 322);--> statement-breakpoint
UPDATE "games" SET "genre" = 'moba' WHERE "genre" IS NULL AND "big_category_id" IN (240, 242, 264, 269, 286, 296, 300, 305);--> statement-breakpoint
UPDATE "games" SET "genre" = 'tactical-shooter' WHERE "genre" IS NULL AND "big_category_id" IN (260, 267, 290, 315, 320, 323);--> statement-breakpoint
UPDATE "games" SET "genre" = 'sports' WHERE "genre" IS NULL AND "big_category_id" IN (266, 328, 329, 2041);--> statement-breakpoint
UPDATE "games" SET "genre" = 'strategy' WHERE "genre" IS NULL AND "big_category_id" IN (197, 238, 239, 268, 309, 321, 326, 330);--> statement-breakpoint
UPDATE "games" SET "genre" = 'gacha-rpg' WHERE "genre" IS NULL AND "big_category_id" IN (3, 193, 194, 195, 272, 273, 274, 275, 281, 282, 284, 285, 291, 292, 294, 295, 297, 298, 301, 302, 303, 304, 306, 310, 311, 312, 313, 316, 317, 318, 319, 325);--> statement-breakpoint
UPDATE "games" SET "genre" = 'casual-social' WHERE "genre" IS NULL AND "big_category_id" IN (237, 262, 270, 283, 308, 314, 324, 1042);--> statement-breakpoint
-- Best-effort product kinds, mirroring KIND_RULES in src/catalog/kind.ts (same order, so
-- the narrow rules win). The sync reclassifies from the product name on every sweep.
UPDATE "game_products" SET "kind" = 'subscription' WHERE "kind" = 'other' AND ("name" ~* 'subscription|membership|weekly|monthly|abonnement' OR coalesce("description", '') ~* 'subscription|membership|weekly|monthly|abonnement');--> statement-breakpoint
UPDATE "game_products" SET "kind" = 'pass' WHERE "kind" = 'other' AND ("name" ~* 'pass' OR coalesce("description", '') ~* 'pass');--> statement-breakpoint
UPDATE "game_products" SET "kind" = 'currency' WHERE "kind" = 'other' AND ("name" ~* 'diamond|gem|coin|credit|point|crystal|robux|\yuc\y|\ycp\y|\yvp\y|\ygc\y' OR coalesce("description", '') ~* 'diamond|gem|coin|credit|point|crystal|robux|\yuc\y|\ycp\y|\yvp\y|\ygc\y');--> statement-breakpoint
UPDATE "game_products" SET "kind" = 'bundle' WHERE "kind" = 'other' AND ("name" ~* 'bundle|pack|special|limited|offer|chest|box' OR coalesce("description", '') ~* 'bundle|pack|special|limited|offer|chest|box');--> statement-breakpoint
