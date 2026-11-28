-- Enum DomainStatus
DO $$ BEGIN
    CREATE TYPE "DomainStatus" AS ENUM ('PENDING', 'VERIFIED', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Alter ProjectEnvVar for environment scoping
ALTER TABLE "ProjectEnvVar" ADD COLUMN IF NOT EXISTS "environment" TEXT NOT NULL DEFAULT 'ALL';
DROP INDEX IF EXISTS "ProjectEnvVar_projectId_key_key";
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectEnvVar_projectId_key_environment_key" ON "ProjectEnvVar"("projectId", "key", "environment");
CREATE INDEX IF NOT EXISTS "ProjectEnvVar_projectId_environment_idx" ON "ProjectEnvVar"("projectId", "environment");

-- Alter Preview & Build for matched environmentName tracking
ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "environmentName" TEXT;
ALTER TABLE "Build" ADD COLUMN IF NOT EXISTS "environmentName" TEXT;

-- CreateTable CustomDomain
CREATE TABLE IF NOT EXISTS "CustomDomain" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "targetPreviewId" TEXT,
    "domain" TEXT NOT NULL,
    "verificationToken" TEXT NOT NULL,
    "status" "DomainStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomDomain_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomDomain_domain_key" ON "CustomDomain"("domain");
CREATE INDEX IF NOT EXISTS "CustomDomain_projectId_idx" ON "CustomDomain"("projectId");
CREATE INDEX IF NOT EXISTS "CustomDomain_status_idx" ON "CustomDomain"("status");

DO $$ BEGIN
    ALTER TABLE "CustomDomain" ADD CONSTRAINT "CustomDomain_projectId_fkey"
        FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "CustomDomain" ADD CONSTRAINT "CustomDomain_targetPreviewId_fkey"
        FOREIGN KEY ("targetPreviewId") REFERENCES "Preview"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable DeploymentAlias
CREATE TABLE IF NOT EXISTS "DeploymentAlias" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "targetPreviewId" TEXT,
    "slug" TEXT NOT NULL,
    "branch" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeploymentAlias_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DeploymentAlias_slug_key" ON "DeploymentAlias"("slug");
CREATE INDEX IF NOT EXISTS "DeploymentAlias_projectId_idx" ON "DeploymentAlias"("projectId");

DO $$ BEGIN
    ALTER TABLE "DeploymentAlias" ADD CONSTRAINT "DeploymentAlias_projectId_fkey"
        FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "DeploymentAlias" ADD CONSTRAINT "DeploymentAlias_targetPreviewId_fkey"
        FOREIGN KEY ("targetPreviewId") REFERENCES "Preview"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable ProjectEnvironment
CREATE TABLE IF NOT EXISTS "ProjectEnvironment" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "branchPattern" TEXT NOT NULL,
    "installCommand" TEXT,
    "buildCommand" TEXT,
    "outputDirectory" TEXT,
    "startCommand" TEXT,
    "defaultTtlHours" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectEnvironment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProjectEnvironment_projectId_name_key" ON "ProjectEnvironment"("projectId", "name");
CREATE INDEX IF NOT EXISTS "ProjectEnvironment_projectId_idx" ON "ProjectEnvironment"("projectId");

DO $$ BEGIN
    ALTER TABLE "ProjectEnvironment" ADD CONSTRAINT "ProjectEnvironment_projectId_fkey"
        FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
