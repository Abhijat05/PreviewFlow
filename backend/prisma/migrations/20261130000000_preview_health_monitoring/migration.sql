-- Enum PreviewHealthStatus
DO $$ BEGIN
    CREATE TYPE "PreviewHealthStatus" AS ENUM ('UNKNOWN', 'HEALTHY', 'DEGRADED', 'UNHEALTHY', 'STOPPED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Extend NotificationType enum safely
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PREVIEW_UNHEALTHY';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PREVIEW_RECOVERED';

-- Extend Project with health check configuration
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "healthCheckPath" TEXT NOT NULL DEFAULT '/';
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "autoRestartUnhealthy" BOOLEAN NOT NULL DEFAULT true;

-- Extend Preview with live health snapshot fields
ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "healthStatus" "PreviewHealthStatus" NOT NULL DEFAULT 'UNKNOWN';
ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "lastHealthCheckAt" TIMESTAMP(3);
ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "lastHealthyAt" TIMESTAMP(3);
ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "healthLatencyMs" INTEGER;
ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "healthError" TEXT;
ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "consecutiveHealthFailures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "restartCount" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "Preview_status_healthStatus_idx" ON "Preview"("status", "healthStatus");

-- CreateTable PreviewHealthCheck
CREATE TABLE IF NOT EXISTS "PreviewHealthCheck" (
    "id" TEXT NOT NULL,
    "previewId" TEXT NOT NULL,
    "status" "PreviewHealthStatus" NOT NULL,
    "containerRunning" BOOLEAN NOT NULL,
    "containerState" TEXT,
    "httpStatus" INTEGER,
    "latencyMs" INTEGER,
    "errorMessage" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreviewHealthCheck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PreviewHealthCheck_previewId_checkedAt_idx" ON "PreviewHealthCheck"("previewId", "checkedAt");

DO $$ BEGIN
    ALTER TABLE "PreviewHealthCheck" ADD CONSTRAINT "PreviewHealthCheck_previewId_fkey"
        FOREIGN KEY ("previewId") REFERENCES "Preview"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
