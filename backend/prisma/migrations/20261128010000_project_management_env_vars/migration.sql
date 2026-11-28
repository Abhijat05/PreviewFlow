ALTER TABLE "Project"
  ADD COLUMN IF NOT EXISTS "name" TEXT,
  ADD COLUMN IF NOT EXISTS "defaultBranch" TEXT NOT NULL DEFAULT 'main',
  ADD COLUMN IF NOT EXISTS "allowedBranches" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "isArchived" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Project_userId_isArchived_idx" ON "Project"("userId", "isArchived");

CREATE TABLE IF NOT EXISTS "ProjectEnvVar" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "encryptedValue" TEXT NOT NULL,
  "last4" TEXT NOT NULL DEFAULT '',
  "isSecret" BOOLEAN NOT NULL DEFAULT true,
  "exposeAtBuild" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ProjectEnvVar_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProjectEnvVar_projectId_key_key" ON "ProjectEnvVar"("projectId", "key");
CREATE INDEX IF NOT EXISTS "ProjectEnvVar_projectId_idx" ON "ProjectEnvVar"("projectId");

ALTER TABLE "ProjectEnvVar"
  ADD CONSTRAINT "ProjectEnvVar_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
