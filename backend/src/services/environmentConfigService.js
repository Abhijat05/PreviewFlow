// backend/src/services/environmentConfigService.js
import { prisma as defaultPrisma } from "../db.js";

function escapeRegex(str) {
  return String(str).replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Safely matches a branch name against a branchPattern glob (`main`, `release/*`, `*`).
 */
export function matchesBranchGlob(branch, pattern) {
  if (typeof branch !== "string" || typeof pattern !== "string") return false;
  const cleanBranch = branch.trim();
  const cleanPattern = pattern.trim();
  if (!cleanBranch || !cleanPattern) return false;
  if (cleanPattern === cleanBranch) return true;
  if (cleanPattern === "*") return true;

  const regexStr = `^${cleanPattern.split("*").map(escapeRegex).join(".*")}$`;
  try {
    return new RegExp(regexStr).test(cleanBranch);
  } catch {
    return false;
  }
}

function patternSpecificityScore(pattern = "") {
  const clean = String(pattern).trim();
  const hasWildcard = clean.includes("*");
  const literalLen = clean.replace(/\*/g, "").length;
  return (hasWildcard ? 0 : 10000) + literalLen;
}

/**
 * Picks the highest-specificity ProjectEnvironment matching `branch`.
 */
export function selectMatchingEnvironment(environments = [], branch = null) {
  if (!Array.isArray(environments) || environments.length === 0 || !branch) {
    return null;
  }

  const matched = environments
    .filter((env) => env && env.name && matchesBranchGlob(branch, env.branchPattern))
    .sort((a, b) => patternSpecificityScore(b.branchPattern) - patternSpecificityScore(a.branchPattern));

  return matched[0] || null;
}

/**
 * Merges matching ProjectEnvironment build/TTL overrides onto a Project copy safely.
 */
export async function resolveEffectiveBuildProject(project, branch = null, client = defaultPrisma) {
  if (!project?.id) {
    return {
      effectiveProject: project,
      matchedEnvName: null,
      effectiveTtlHours: project?.defaultPreviewTtlHours ?? null
    };
  }

  let environments = Array.isArray(project.environments) ? project.environments : null;
  if (!environments && typeof client?.projectEnvironment?.findMany === "function") {
    try {
      environments = (await client.projectEnvironment.findMany({
        where: { projectId: project.id }
      })) || [];
    } catch {
      environments = [];
    }
  }

  const matched = selectMatchingEnvironment(environments || [], branch);
  if (!matched) {
    return {
      effectiveProject: project,
      matchedEnvName: null,
      effectiveTtlHours: project.defaultPreviewTtlHours ?? null
    };
  }

  const effectiveTtlHours =
    typeof matched.defaultTtlHours === "number"
      ? matched.defaultTtlHours
      : project.defaultPreviewTtlHours ?? null;

  const effectiveProject = {
    ...project,
    installCommand: matched.installCommand || project.installCommand || null,
    buildCommand: matched.buildCommand || project.buildCommand || null,
    outputDirectory: matched.outputDirectory || project.outputDirectory || null,
    startCommand: matched.startCommand || project.startCommand || null,
    defaultPreviewTtlHours: effectiveTtlHours
  };

  return {
    effectiveProject,
    matchedEnvName: matched.name,
    effectiveTtlHours
  };
}
