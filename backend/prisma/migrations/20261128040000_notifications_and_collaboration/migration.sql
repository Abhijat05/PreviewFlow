-- Add Enums for RBAC & Notifications
DO $$ BEGIN
    CREATE TYPE "ProjectRole" AS ENUM ('OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "MemberStatus" AS ENUM ('ACTIVE', 'PENDING');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "NotificationType" AS ENUM ('BUILD_SUCCEEDED', 'BUILD_FAILED', 'MEMBER_INVITED', 'MEMBER_JOINED', 'PREVIEW_EXPIRED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable User, Project, Preview
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "githubUsername" TEXT;
CREATE INDEX IF NOT EXISTS "User_githubUsername_idx" ON "User"("githubUsername");

ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "enableGithubStatusSync" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Project" ADD COLUMN IF NOT EXISTS "enableGithubPrComments" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "githubDeploymentId" TEXT;
ALTER TABLE "Preview" ADD COLUMN IF NOT EXISTS "githubCommentId" TEXT;

-- CreateTable ProjectMember
CREATE TABLE IF NOT EXISTS "ProjectMember" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT,
    "invitedHandle" TEXT,
    "invitedEmail" TEXT,
    "invitedByUserId" TEXT,
    "role" "ProjectRole" NOT NULL DEFAULT 'DEVELOPER',
    "status" "MemberStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),

    CONSTRAINT "ProjectMember_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProjectMember_projectId_userId_key" ON "ProjectMember"("projectId", "userId");
CREATE INDEX IF NOT EXISTS "ProjectMember_projectId_status_idx" ON "ProjectMember"("projectId", "status");
CREATE INDEX IF NOT EXISTS "ProjectMember_invitedHandle_idx" ON "ProjectMember"("invitedHandle");
CREATE INDEX IF NOT EXISTS "ProjectMember_invitedEmail_idx" ON "ProjectMember"("invitedEmail");

DO $$ BEGIN
    ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_projectId_fkey"
        FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable Notification
CREATE TABLE IF NOT EXISTS "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT,
    "previewId" TEXT,
    "buildId" TEXT,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "link" TEXT,
    "metadata" JSONB,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Notification_userId_isRead_createdAt_idx" ON "Notification"("userId", "isRead", "createdAt");
CREATE INDEX IF NOT EXISTS "Notification_projectId_idx" ON "Notification"("projectId");

DO $$ BEGIN
    ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
