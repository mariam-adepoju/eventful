ALTER TABLE "users"
ADD COLUMN IF NOT EXISTS "hashed_refresh_token" text;