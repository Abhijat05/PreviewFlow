-- Add AnnotationTag enum if missing
DO $$ BEGIN
    CREATE TYPE "AnnotationTag" AS ENUM ('NOTE', 'VERIFIED', 'ISSUE', 'ROLLBACK');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable Project: developer experience build & monorepo overrides
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "rootDirectory" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "buildPreset" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "installCommand" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "buildCommand" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "outputDirectory" TEXT;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "startCommand" TEXT;

-- CreateTable DeploymentAnnotation
CREATE TABLE IF NOT EXISTS "DeploymentAnnotation" (
    "id" TEXT NOT NULL,
    "previewId" TEXT NOT NULL,
    "buildId" TEXT,
    "authorUserId" TEXT NOT NULL,
    "authorName" TEXT,
    "tag" "AnnotationTag" NOT NULL DEFAULT 'NOTE',
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeploymentAnnotation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "DeploymentAnnotation_previewId_createdAt_idx" ON "DeploymentAnnotation"("previewId", "createdAt");
CREATE INDEX IF NOT EXISTS "DeploymentAnnotation_buildId_idx" ON "DeploymentAnnotation"("buildId");

DO $$ BEGIN
    ALTER TABLE "DeploymentAnnotation" ADD CONSTRAINT "DeploymentAnnotation_previewId_fkey"
        FOREIGN KEY ("previewId") REFERENCES "Preview"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "DeploymentAnnotation" ADD CONSTRAINT "DeploymentAnnotation_buildId_fkey"
        FOREIGN KEY ("buildId") REFERENCES "Build"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
