ALTER TABLE "Project"
  ADD COLUMN IF NOT EXISTS "defaultPreviewTtlHours" INTEGER;

ALTER TABLE "Preview"
  ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Preview_expiresAt_idx" ON "Preview"("expiresAt");
