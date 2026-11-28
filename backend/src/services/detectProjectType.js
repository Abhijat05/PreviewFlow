// backend/src/services/detectProjectType.js
import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import {
  BUILD_PRESETS,
  normalizeBuildCommand,
  normalizeFrameworkPreset,
  normalizeRepoRelativePath
} from "../utils/validation.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKIPPED_SCAN_DIRS = new Set([".git", "node_modules", ".next", "dist", "build"]);
const CLASSIC_TEMPLATE_TYPES = new Set(["dockerfile", "nextjs", "vite", "node-backend", "static"]);
const MONOREPO_PARENTS = ["apps", "packages", "services", "web"];

/**
 * Verifies a relative path exists, is a regular file (never a symlink),
 * and resolves strictly inside basePath.
 */
export function isSafeRegularRepoFile(basePath, relativePath) {
  try {
    const fullPath = path.join(basePath, relativePath);
    const lstat = fs.lstatSync(fullPath);
    if (lstat.isSymbolicLink() || !lstat.isFile()) {
      return false;
    }
    const realRoot = fs.realpathSync(basePath);
    const realTarget = fs.realpathSync(fullPath);
    return realTarget === realRoot || realTarget.startsWith(realRoot + path.sep);
  } catch {
    return false;
  }
}

/**
 * Resolves a monorepo rootDirectory safely inside repoPath.
 */
export function resolveSafeSubdir(repoPath, rootDirectory = null) {
  const pathCheck = normalizeRepoRelativePath(rootDirectory);
  if (!pathCheck.valid) {
    throw new Error(`Invalid rootDirectory: ${pathCheck.error}`);
  }
  if (!pathCheck.value) {
    return { rootDirectory: null, appPath: repoPath };
  }

  const appPath = path.join(repoPath, pathCheck.value);
  let stat;
  try {
    stat = fs.lstatSync(appPath);
  } catch {
    throw new Error(`Configured rootDirectory '${pathCheck.value}' does not exist in repository.`);
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new Error(`Configured rootDirectory '${pathCheck.value}' must be a real directory inside repository.`);
  }

  const realRoot = fs.realpathSync(repoPath);
  const realApp = fs.realpathSync(appPath);
  if (realApp !== realRoot && !realApp.startsWith(realRoot + path.sep)) {
    throw new Error(`Security violation: rootDirectory '${pathCheck.value}' escapes repository boundary.`);
  }

  return { rootDirectory: pathCheck.value, appPath };
}

/**
 * Recursively audits repository workspace to block symlinks pointing outside repoPath.
 * Throws a security error if any symlink escapes the build directory.
 */
export function assertNoUnsafeSymlinks(repoPath) {
  if (!repoPath || !fs.existsSync(repoPath)) return;

  const realRoot = fs.realpathSync(repoPath);
  const stack = [repoPath];

  while (stack.length > 0) {
    const currentDir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (SKIPPED_SCAN_DIRS.has(entry.name)) continue;

      const fullPath = path.join(currentDir, entry.name);
      const lstat = fs.lstatSync(fullPath);

      if (lstat.isSymbolicLink()) {
        let resolvedTarget = null;
        try {
          resolvedTarget = fs.realpathSync(fullPath);
        } catch {
          throw new Error(
            `Security violation: broken or external symlink detected at ${path.relative(repoPath, fullPath)}`
          );
        }

        const isInsideRoot =
          resolvedTarget === realRoot || resolvedTarget.startsWith(realRoot + path.sep);
        if (!isInsideRoot) {
          throw new Error(
            `Security violation: symlink '${path.relative(repoPath, fullPath)}' escapes repository boundary`
          );
        }
      } else if (lstat.isDirectory()) {
        stack.push(fullPath);
      }
    }
  }
}

/**
 * Detects lockfiles in the target app directory or monorepo root.
 */
export function detectPackageManager(appPath, repoPath = appPath) {
  const fApp = (name) => isSafeRegularRepoFile(appPath, name);
  const fRoot = (name) => appPath !== repoPath && isSafeRegularRepoFile(repoPath, name);

  if (fApp("pnpm-lock.yaml") || fRoot("pnpm-lock.yaml")) {
    return {
      manager: "pnpm",
      installCommand: "pnpm install --frozen-lockfile",
      runPrefix: "pnpm",
      hasRootLockfile: fRoot("pnpm-lock.yaml") || (appPath === repoPath && fApp("pnpm-lock.yaml"))
    };
  }
  if (fApp("yarn.lock") || fRoot("yarn.lock")) {
    return {
      manager: "yarn",
      installCommand: "yarn install --frozen-lockfile",
      runPrefix: "yarn",
      hasRootLockfile: fRoot("yarn.lock") || (appPath === repoPath && fApp("yarn.lock"))
    };
  }
  if (fApp("bun.lockb") || fApp("bun.lock") || fRoot("bun.lockb") || fRoot("bun.lock")) {
    return {
      manager: "bun",
      installCommand: "bun install --frozen-lockfile",
      runPrefix: "bun",
      hasRootLockfile:
        fRoot("bun.lockb") ||
        fRoot("bun.lock") ||
        (appPath === repoPath && (fApp("bun.lockb") || fApp("bun.lock")))
    };
  }

  const hasAppNpmLock = fApp("package-lock.json");
  const hasRootNpmLock = fRoot("package-lock.json");
  return {
    manager: "npm",
    installCommand: hasAppNpmLock || hasRootNpmLock ? "npm ci" : "npm install",
    runPrefix: "npm",
    hasRootLockfile: hasRootNpmLock || (appPath === repoPath && hasAppNpmLock)
  };
}

/**
 * Scans a cloned repository for monorepo workspace declarations and app candidates.
 */
export function detectMonorepoInfo(repoPath) {
  let hasWorkspaceConfig = isSafeRegularRepoFile(repoPath, "pnpm-workspace.yaml");
  if (!hasWorkspaceConfig && isSafeRegularRepoFile(repoPath, "package.json")) {
    try {
      const rootPkg = JSON.parse(fs.readFileSync(path.join(repoPath, "package.json"), "utf8"));
      if (
        Array.isArray(rootPkg?.workspaces) ||
        Array.isArray(rootPkg?.workspaces?.packages)
      ) {
        hasWorkspaceConfig = true;
      }
    } catch {
      // ignore invalid JSON
    }
  }

  const candidates = new Set();
  for (const parent of MONOREPO_PARENTS) {
    const parentDir = path.join(repoPath, parent);
    let entries;
    try {
      const stat = fs.lstatSync(parentDir);
      if (stat.isSymbolicLink() || !stat.isDirectory()) continue;
      entries = fs.readdirSync(parentDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") {
        continue;
      }
      const rel = `${parent}/${entry.name}`;
      if (
        isSafeRegularRepoFile(repoPath, `${rel}/package.json`) ||
        isSafeRegularRepoFile(repoPath, `${rel}/index.html`) ||
        isSafeRegularRepoFile(repoPath, `${rel}/Dockerfile`)
      ) {
        candidates.add(rel);
      }
    }
  }

  const workspaceCandidates = Array.from(candidates).sort();
  return {
    isMonorepo: Boolean(hasWorkspaceConfig || workspaceCandidates.length > 0),
    workspaceCandidates
  };
}

/**
 * Detect the framework or runtime type of a repository or monorepo subdirectory safely.
 */
export function detectProjectType(repoPath, { rootDirectory = null, framework = null } = {}) {
  const forcedPreset = normalizeFrameworkPreset(framework);
  if (forcedPreset) return forcedPreset;

  let targetPath = repoPath;
  if (rootDirectory) {
    try {
      targetPath = resolveSafeSubdir(repoPath, rootDirectory).appPath;
    } catch {
      return "unknown";
    }
  }

  const f = (p) => isSafeRegularRepoFile(targetPath, p);

  if (f("Dockerfile")) return "dockerfile";
  if (f("next.config.js") || f("next.config.mjs") || f("next.config.ts")) return "nextjs";
  if (f("astro.config.mjs") || f("astro.config.js") || f("astro.config.ts")) return "astro";
  if (f("nuxt.config.ts") || f("nuxt.config.js") || f("nuxt.config.mjs")) return "nuxt";
  if (f("svelte.config.js") || f("svelte.config.mjs")) return "sveltekit";
  if (f("remix.config.js") || f("remix.config.mjs") || f("remix.config.ts")) return "remix";
  if (f("vite.config.js") || f("vite.config.ts") || f("vite.config.mjs")) return "vite";

  if (f("package.json")) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(targetPath, "package.json"), "utf8"));
      const scripts = pkg.scripts || {};
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };

      if (deps.next) return "nextjs";
      if (deps.astro) return "astro";
      if (deps.nuxt) return "nuxt";
      if (deps["@sveltejs/kit"]) return "sveltekit";
      if (deps["@remix-run/react"] || deps["@remix-run/dev"]) return "remix";
      if (deps.vite) return "vite";
      if (deps["react-scripts"]) return "react-cra";
      if (deps.react && scripts.build) return "vite";
      if (scripts.start || scripts.dev) return "node-backend";
    } catch {
      // ignore json parse error
    }
    return "node-backend";
  }

  if (f("index.html")) return "static";

  return "unknown";
}

function adaptDefaultCommand(defaultCmd, runPrefix) {
  if (!defaultCmd || !runPrefix || runPrefix === "npm") return defaultCmd;
  if (defaultCmd.startsWith("npm run ")) {
    return `${runPrefix} run ${defaultCmd.slice("npm run ".length)}`;
  }
  if (defaultCmd === "npm start") {
    return `${runPrefix} start`;
  }
  return defaultCmd;
}

function synthesizeEphemeralDockerfile(plan) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-dockerfile-"));
  const dockerfilePath = path.join(tempDir, "Dockerfile");

  const lines = [];
  const baseImage = plan.packageManager === "bun" ? "oven/bun:1-alpine" : "node:20-alpine";
  const workDir = plan.buildWorkdir || "/app";

  if (plan.runtime === "static") {
    if (plan.type === "static" && !plan.installCommand && !plan.buildCommand) {
      const staticSource =
        plan.outputDirectory && plan.outputDirectory !== "."
          ? plan.rootDirectory
            ? `${plan.rootDirectory}/${plan.outputDirectory}`
            : plan.outputDirectory
          : plan.rootDirectory || ".";
      lines.push("FROM nginx:alpine");
      lines.push(
        "RUN printf 'server {\\n  listen 80;\\n  location / {\\n    root /usr/share/nginx/html;\\n    index index.html;\\n    try_files $uri $uri/ /index.html;\\n  }\\n}\\n' > /etc/nginx/conf.d/default.conf"
      );
      lines.push(`COPY ${staticSource} /usr/share/nginx/html`);
      lines.push("EXPOSE 80");
      lines.push('CMD ["nginx", "-g", "daemon off;"]');
    } else {
      lines.push(`FROM ${baseImage} AS builder`);
      lines.push("WORKDIR /app");
      if (plan.packageManager === "pnpm" || plan.packageManager === "yarn") {
        lines.push("RUN corepack enable");
      }
      lines.push("COPY . .");
      if (plan.installCommand) {
        lines.push(`RUN ${plan.installCommand}`);
      }
      if (workDir !== "/app") {
        lines.push(`WORKDIR ${workDir}`);
      }
      if (plan.buildCommand) {
        lines.push(`RUN ${plan.buildCommand}`);
      }

      const outSubdir = plan.outputDirectory && plan.outputDirectory !== "."
        ? `${workDir}/${plan.outputDirectory}`
        : workDir;

      lines.push("FROM nginx:alpine");
      lines.push(
        "RUN printf 'server {\\n  listen 80;\\n  location / {\\n    root /usr/share/nginx/html;\\n    index index.html;\\n    try_files $uri $uri/ /index.html;\\n  }\\n}\\n' > /etc/nginx/conf.d/default.conf"
      );
      lines.push(`COPY --from=builder ${outSubdir} /usr/share/nginx/html`);
      lines.push("EXPOSE 80");
      lines.push('CMD ["nginx", "-g", "daemon off;"]');
    }
  } else {
    lines.push(`FROM ${baseImage} AS builder`);
    lines.push("WORKDIR /app");
    if (plan.packageManager === "pnpm" || plan.packageManager === "yarn") {
      lines.push("RUN corepack enable");
    }
    lines.push("COPY . .");
    if (plan.installCommand) {
      lines.push(`RUN ${plan.installCommand}`);
    }
    if (workDir !== "/app") {
      lines.push(`WORKDIR ${workDir}`);
    }
    if (plan.buildCommand) {
      lines.push(`RUN ${plan.buildCommand}`);
    }

    lines.push(`FROM ${baseImage} AS runner`);
    lines.push(`WORKDIR ${workDir}`);
    if (plan.packageManager === "pnpm" || plan.packageManager === "yarn") {
      lines.push("RUN corepack enable");
    }
    lines.push("ENV NODE_ENV=production");
    lines.push(`ENV PORT=${plan.containerPort}`);
    lines.push("COPY --from=builder /app /app");
    lines.push(`EXPOSE ${plan.containerPort}`);
    const cmdStr = plan.startCommand || "npm start";
    lines.push(`CMD ["sh", "-c", ${JSON.stringify(cmdStr)}]`);
  }

  fs.writeFileSync(dockerfilePath, `${lines.join("\n")}\n`, "utf8");
  return { tempDir, dockerfilePath };
}

/**
 * Resolve project build configuration, Dockerfile path, monorepo context, and exposed container port.
 */
export function resolveProjectConfig(repoPath, overrides = {}) {
  const { rootDirectory, appPath } = resolveSafeSubdir(repoPath, overrides?.rootDirectory || null);

  const installCheck = normalizeBuildCommand(overrides?.installCommand);
  if (!installCheck.valid) throw new Error(`Invalid installCommand: ${installCheck.error}`);
  const buildCheck = normalizeBuildCommand(overrides?.buildCommand);
  if (!buildCheck.valid) throw new Error(`Invalid buildCommand: ${buildCheck.error}`);
  const startCheck = normalizeBuildCommand(overrides?.startCommand);
  if (!startCheck.valid) throw new Error(`Invalid startCommand: ${startCheck.error}`);
  const outputCheck = normalizeRepoRelativePath(overrides?.outputDirectory, { allowDot: true });
  if (!outputCheck.valid) throw new Error(`Invalid outputDirectory: ${outputCheck.error}`);

  const presetOverride = normalizeFrameworkPreset(overrides?.buildPreset || overrides?.framework);
  const detected = detectProjectType(repoPath, {
    rootDirectory,
    framework: presetOverride
  });
  const type = detected === "unknown" ? "vite" : detected;
  const preset = BUILD_PRESETS[type] || BUILD_PRESETS.vite;
  const pkgMgr = detectPackageManager(appPath, repoPath);
  const monorepo = detectMonorepoInfo(repoPath);

  const hasCustomOverrides = Boolean(
    rootDirectory ||
      installCheck.value ||
      buildCheck.value ||
      outputCheck.value ||
      startCheck.value ||
      (presetOverride && presetOverride !== "dockerfile")
  );

  // Preserve classic static template fast-path for standard root projects without overrides
  if (
    !hasCustomOverrides &&
    pkgMgr.manager === "npm" &&
    CLASSIC_TEMPLATE_TYPES.has(type)
  ) {
    const templatesDir = path.resolve(__dirname, "../../deploy-templates");
    if (type === "dockerfile") {
      if (!isSafeRegularRepoFile(repoPath, "Dockerfile")) {
        throw new Error("Security violation: Dockerfile must be a regular file inside repository root");
      }
      return {
        type: "dockerfile",
        preset: "dockerfile",
        runtime: "dockerfile",
        dockerfile: path.join(repoPath, "Dockerfile"),
        isEphemeralDockerfile: false,
        tempDir: null,
        buildContextPath: repoPath,
        rootDirectory: null,
        packageManager: pkgMgr.manager,
        isMonorepo: monorepo.isMonorepo,
        hasRootLockfile: pkgMgr.hasRootLockfile,
        installCommand: null,
        buildCommand: null,
        outputDirectory: null,
        startCommand: null,
        containerPort: 80
      };
    }

    return {
      type,
      preset: type,
      runtime: preset.runtime,
      dockerfile: path.join(templatesDir, `${type}.Dockerfile`),
      isEphemeralDockerfile: false,
      tempDir: null,
      buildContextPath: repoPath,
      rootDirectory: null,
      packageManager: pkgMgr.manager,
      isMonorepo: monorepo.isMonorepo,
      hasRootLockfile: pkgMgr.hasRootLockfile,
      installCommand: pkgMgr.installCommand,
      buildCommand: preset.defaultBuildCommand,
      outputDirectory: preset.defaultOutputDirectory,
      startCommand: preset.defaultStartCommand,
      containerPort: preset.containerPort
    };
  }

  if (type === "dockerfile") {
    if (!isSafeRegularRepoFile(appPath, "Dockerfile")) {
      throw new Error("Security violation: Dockerfile must be a regular file inside target directory");
    }
    const hybridContext = rootDirectory && (monorepo.isMonorepo || pkgMgr.hasRootLockfile);
    return {
      type: "dockerfile",
      preset: presetOverride || "dockerfile",
      runtime: "dockerfile",
      dockerfile: path.join(appPath, "Dockerfile"),
      isEphemeralDockerfile: false,
      tempDir: null,
      buildContextPath: hybridContext ? repoPath : appPath,
      rootDirectory,
      packageManager: pkgMgr.manager,
      isMonorepo: monorepo.isMonorepo,
      hasRootLockfile: pkgMgr.hasRootLockfile,
      installCommand: null,
      buildCommand: null,
      outputDirectory: null,
      startCommand: null,
      containerPort: 80
    };
  }

  const effectiveInstall =
    installCheck.value ||
    (preset.runtime === "static" && !preset.defaultBuildCommand ? null : pkgMgr.installCommand);
  const effectiveBuild =
    buildCheck.value || adaptDefaultCommand(preset.defaultBuildCommand, pkgMgr.runPrefix);
  const effectiveOutput = outputCheck.value || preset.defaultOutputDirectory;
  const effectiveStart =
    startCheck.value || adaptDefaultCommand(preset.defaultStartCommand, pkgMgr.runPrefix);

  const isHybridWorkspace = Boolean(rootDirectory && (monorepo.isMonorepo || pkgMgr.hasRootLockfile));
  const buildContextPath = isHybridWorkspace || !rootDirectory ? repoPath : appPath;
  const buildWorkdir = isHybridWorkspace ? `/app/${rootDirectory}` : "/app";

  const plan = {
    type,
    preset: presetOverride || type,
    runtime: preset.runtime,
    buildContextPath,
    buildWorkdir,
    rootDirectory,
    packageManager: pkgMgr.manager,
    isMonorepo: monorepo.isMonorepo,
    hasRootLockfile: pkgMgr.hasRootLockfile,
    installCommand: effectiveInstall,
    buildCommand: effectiveBuild,
    outputDirectory: effectiveOutput,
    startCommand: effectiveStart,
    containerPort: preset.containerPort
  };

  const { tempDir, dockerfilePath } = synthesizeEphemeralDockerfile(plan);
  return {
    ...plan,
    dockerfile: dockerfilePath,
    isEphemeralDockerfile: true,
    tempDir
  };
}
