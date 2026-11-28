// backend/src/services/analyticsService.js
import { prisma as defaultPrisma } from "../db.js";
import { getTierLimits, normalizeTier } from "../middleware/tierLimits.js";
import { resolveProjectRole, getAccessibleProjectsWhere } from "./projectAccessService.js";

function toDurationSeconds(build) {
  const start = build?.startedAt ? new Date(build.startedAt).getTime() : null;
  const end = build?.completedAt
    ? new Date(build.completedAt).getTime()
    : build?.failedAt
      ? new Date(build.failedAt).getTime()
      : null;
  if (start === null || end === null || end < start) return null;
  return (end - start) / 1000;
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

function percentile95(sortedValues) {
  if (!sortedValues.length) return null;
  const idx = Math.min(sortedValues.length - 1, Math.ceil(sortedValues.length * 0.95) - 1);
  return round1(sortedValues[idx]);
}

function buildDayBuckets(days) {
  const buckets = [];
  const map = new Map();
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const dateKey = d.toISOString().slice(0, 10);
    const label = dateKey.slice(5);
    const bucket = {
      date: dateKey,
      label,
      total: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
      successRate: null,
      avgDurationSec: null,
      p95DurationSec: null,
      _durations: []
    };
    buckets.push(bucket);
    map.set(dateKey, bucket);
  }
  return { buckets, map };
}

/**
 * Computes deployment KPIs, daily duration/success-rate time series,
 * per-project analytics, and tier quota / CPU / memory / network usage.
 */
export function computeDeploymentAnalytics({
  projects = [],
  builds = [],
  metrics = [],
  tier = "FREE",
  verifiedDomains = 0,
  totalAliases = 0,
  days = 14
} = {}) {
  const normalizedTier = normalizeTier(tier);
  const limitsRaw = getTierLimits(normalizedTier);
  const limits = {
    maxProjects: Number.isFinite(limitsRaw.maxProjects) ? limitsRaw.maxProjects : null,
    maxPreviews: Number.isFinite(limitsRaw.maxPreviews) ? limitsRaw.maxPreviews : null,
    maxConcurrentBuilds: Number.isFinite(limitsRaw.maxConcurrentBuilds)
      ? limitsRaw.maxConcurrentBuilds
      : null,
    allowWebhooks: Boolean(limitsRaw.allowWebhooks)
  };

  const { buckets, map: dayMap } = buildDayBuckets(days);
  const projectMap = new Map();

  let activeProjects = 0;
  let totalPreviews = 0;
  let livePreviews = 0;
  let concurrentBuildsActive = 0;
  const livePreviewMetaMap = new Map();

  for (const proj of projects) {
    if (!proj?.id) continue;
    if (!proj.isArchived) activeProjects++;
    const projSlug = `${proj.repoOwner}/${proj.repoName}`;
    projectMap.set(proj.id, {
      projectId: proj.id,
      name: proj.name || proj.repoName,
      repoSlug: projSlug,
      framework: proj.framework || null,
      totalBuilds: 0,
      completedBuilds: 0,
      failedBuilds: 0,
      successRate: null,
      avgDurationSec: null,
      livePreviews: 0,
      _durations: []
    });

    for (const pre of proj.previews || []) {
      const statusLower = String(pre.status || "").toLowerCase();
      if (statusLower !== "deleted") {
        totalPreviews++;
      }
      if (statusLower === "building") {
        concurrentBuildsActive++;
      }
      if (statusLower === "live" || statusLower === "ready") {
        livePreviews++;
        const entry = projectMap.get(proj.id);
        if (entry) entry.livePreviews++;
        livePreviewMetaMap.set(pre.id, {
          previewId: pre.id,
          prNumber: pre.prNumber,
          projectId: proj.id,
          projectName: proj.name || proj.repoName,
          environmentName: pre.environmentName || null,
          cpuSamples: [],
          memSamplesMb: [],
          rxBytes: 0,
          txBytes: 0
        });
      }
    }
  }

  let completedBuilds = 0;
  let failedBuilds = 0;
  let cancelledBuilds = 0;
  const allDurations = [];

  for (const b of builds) {
    const status = String(b?.status || "").toUpperCase();
    const durationSec = toDurationSeconds(b);
    const ts = b?.completedAt || b?.failedAt || b?.startedAt || b?.queuedAt;
    const dateKey = ts ? new Date(ts).toISOString().slice(0, 10) : null;
    const dayBucket = dateKey ? dayMap.get(dateKey) : null;
    const projId = b?.preview?.projectId || b?.projectId || null;
    const projStats = projId ? projectMap.get(projId) : null;

    if (dayBucket) dayBucket.total++;
    if (projStats) projStats.totalBuilds++;

    if (status === "COMPLETED") {
      completedBuilds++;
      if (dayBucket) dayBucket.completed++;
      if (projStats) projStats.completedBuilds++;
    } else if (status === "FAILED") {
      failedBuilds++;
      if (dayBucket) dayBucket.failed++;
      if (projStats) projStats.failedBuilds++;
    } else if (status === "CANCELLED" || status === "SUPERSEDED") {
      cancelledBuilds++;
      if (dayBucket) dayBucket.cancelled++;
    }

    if (durationSec !== null && (status === "COMPLETED" || status === "FAILED")) {
      allDurations.push(durationSec);
      if (dayBucket) dayBucket._durations.push(durationSec);
      if (projStats) projStats._durations.push(durationSec);
    }
  }

  allDurations.sort((a, b) => a - b);
  const finished = completedBuilds + failedBuilds;
  const overallSuccessRate = finished > 0 ? Math.round((completedBuilds / finished) * 100) : null;
  const avgDurationSec =
    allDurations.length > 0
      ? round1(allDurations.reduce((s, x) => s + x, 0) / allDurations.length)
      : null;
  const p95DurationSec = percentile95(allDurations);

  const dailySeries = buckets.map((bucket) => {
    const dayFinished = bucket.completed + bucket.failed;
    const sorted = bucket._durations.slice().sort((a, b) => a - b);
    const dayAvg =
      sorted.length > 0 ? round1(sorted.reduce((s, x) => s + x, 0) / sorted.length) : null;
    return {
      date: bucket.date,
      label: bucket.label,
      total: bucket.total,
      completed: bucket.completed,
      failed: bucket.failed,
      cancelled: bucket.cancelled,
      successRate: dayFinished > 0 ? Math.round((bucket.completed / dayFinished) * 100) : null,
      avgDurationSec: dayAvg,
      p95DurationSec: percentile95(sorted)
    };
  });

  const byProject = Array.from(projectMap.values())
    .map((item) => {
      const f = item.completedBuilds + item.failedBuilds;
      const avg =
        item._durations.length > 0
          ? round1(item._durations.reduce((s, x) => s + x, 0) / item._durations.length)
          : null;
      return {
        projectId: item.projectId,
        name: item.name,
        repoSlug: item.repoSlug,
        framework: item.framework,
        totalBuilds: item.totalBuilds,
        completedBuilds: item.completedBuilds,
        failedBuilds: item.failedBuilds,
        successRate: f > 0 ? Math.round((item.completedBuilds / f) * 100) : null,
        avgDurationSec: avg,
        livePreviews: item.livePreviews
      };
    })
    .sort((a, b) => b.totalBuilds - a.totalBuilds);

  // Aggregate resource consumption from PreviewMetric samples
  let cpuSum = 0;
  let cpuCount = 0;
  let cpuPeakPercent = 0;
  const latestMemByPreview = new Map();
  let memoryPeakMb = 0;
  let networkRxBytes = 0;
  let networkTxBytes = 0;

  for (const m of metrics || []) {
    const cpu = Number(m?.cpu) || 0;
    const memMb = Math.round((Number(m?.memory || 0) / (1024 * 1024)) * 10) / 10;
    const rx = Number(m?.networkRx || 0);
    const tx = Number(m?.networkTx || 0);

    cpuSum += cpu;
    cpuCount++;
    if (cpu > cpuPeakPercent) cpuPeakPercent = cpu;
    if (memMb > memoryPeakMb) memoryPeakMb = memMb;
    latestMemByPreview.set(m.previewId, memMb);
    networkRxBytes += rx;
    networkTxBytes += tx;

    const previewConsumption = livePreviewMetaMap.get(m.previewId);
    if (previewConsumption) {
      previewConsumption.cpuSamples.push(cpu);
      previewConsumption.memSamplesMb.push(memMb);
      previewConsumption.rxBytes = Math.max(previewConsumption.rxBytes, rx);
      previewConsumption.txBytes = Math.max(previewConsumption.txBytes, tx);
    }
  }

  let memoryTotalMb = 0;
  for (const mb of latestMemByPreview.values()) {
    memoryTotalMb += mb;
  }

  const previewConsumption = Array.from(livePreviewMetaMap.values()).map((entry) => {
    const avgCpu =
      entry.cpuSamples.length > 0
        ? round1(entry.cpuSamples.reduce((s, v) => s + v, 0) / entry.cpuSamples.length)
        : 0;
    const latestMemMb = entry.memSamplesMb.length
      ? entry.memSamplesMb[entry.memSamplesMb.length - 1]
      : 0;
    return {
      previewId: entry.previewId,
      prNumber: entry.prNumber,
      projectId: entry.projectId,
      projectName: entry.projectName,
      environmentName: entry.environmentName,
      avgCpuPercent: avgCpu,
      memoryMb: round1(latestMemMb),
      networkRxMb: round1(entry.rxBytes / (1024 * 1024)),
      networkTxMb: round1(entry.txBytes / (1024 * 1024))
    };
  });

  return {
    summary: {
      totalBuilds: builds.length,
      completedBuilds,
      failedBuilds,
      cancelledBuilds,
      successRate: overallSuccessRate,
      avgDurationSec,
      p95DurationSec,
      totalPreviews,
      livePreviews,
      verifiedDomains,
      totalAliases
    },
    dailySeries,
    byProject,
    usage: {
      tier: normalizedTier,
      limits,
      projectsUsed: activeProjects,
      livePreviews,
      concurrentBuildsActive,
      cpuAvgPercent: cpuCount > 0 ? round1(cpuSum / cpuCount) : 0,
      cpuPeakPercent: round1(cpuPeakPercent),
      memoryTotalMb: round1(memoryTotalMb),
      memoryPeakMb: round1(memoryPeakMb),
      networkRxMb: round1(networkRxBytes / (1024 * 1024)),
      networkTxMb: round1(networkTxBytes / (1024 * 1024)),
      previewConsumption
    }
  };
}

/**
 * Queries analytics & usage metrics scoped to user's accessible projects.
 */
export async function loadUserAnalyticsOverview({
  userId,
  userTier = "FREE",
  days = 14,
  projectId = null,
  client = defaultPrisma
}) {
  const safeDays = [7, 14, 30].includes(Number(days)) ? Number(days) : 14;
  const sinceDate = new Date(Date.now() - safeDays * 24 * 3600_000);
  const metricSince = new Date(Date.now() - 24 * 3600_000);

  if (projectId) {
    const role = await resolveProjectRole(userId, projectId, { client });
    if (!role) {
      const err = new Error("Not authorized for requested project");
      err.status = 403;
      throw err;
    }
  }

  const ownedProjects =
    (await client.project
      .findMany({
        where: projectId ? { id: projectId } : { userId },
        include: { previews: true }
      })
      .catch(() => [])) || [];

  const projectMap = new Map(ownedProjects.map((p) => [p.id, p]));

  if (!projectId && typeof client?.projectMember?.findMany === "function") {
    const memberships =
      (await client.projectMember
        .findMany({
          where: { userId, status: "ACTIVE" },
          include: { project: { include: { previews: true } } }
        })
        .catch(() => [])) || [];
    for (const m of memberships) {
      if (m?.project?.id && !projectMap.has(m.project.id)) {
        projectMap.set(m.project.id, m.project);
      }
    }
  }

  const projects = Array.from(projectMap.values());
  const projectIds = projects.map((p) => p.id);
  const accessibleWhere = projectId ? { id: projectId } : getAccessibleProjectsWhere(userId);

  const [builds, metrics, verifiedDomains, totalAliases] = await Promise.all([
    typeof client.build?.findMany === "function"
      ? client.build
          .findMany({
            where: {
              queuedAt: { gte: sinceDate },
              preview: projectId ? { projectId } : { project: accessibleWhere }
            },
            include: { preview: { select: { projectId: true } } },
            orderBy: { queuedAt: "asc" }
          })
          .catch(() => [])
      : Promise.resolve([]),
    typeof client.previewMetric?.findMany === "function" && projectIds.length > 0
      ? client.previewMetric
          .findMany({
            where: {
              createdAt: { gte: metricSince },
              preview: { projectId: { in: projectIds } }
            },
            orderBy: { createdAt: "asc" }
          })
          .catch(() => [])
      : Promise.resolve([]),
    typeof client.customDomain?.count === "function" && projectIds.length > 0
      ? client.customDomain
          .count({ where: { projectId: { in: projectIds }, status: "VERIFIED" } })
          .catch(() => 0)
      : Promise.resolve(0),
    typeof client.deploymentAlias?.count === "function" && projectIds.length > 0
      ? client.deploymentAlias.count({ where: { projectId: { in: projectIds } } }).catch(() => 0)
      : Promise.resolve(0)
  ]);

  return computeDeploymentAnalytics({
    projects,
    builds,
    metrics,
    tier: userTier,
    verifiedDomains,
    totalAliases,
    days: safeDays
  });
}
