import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  detectPackageManager,
  detectMonorepoInfo,
  detectProjectType,
  resolveProjectConfig
} from "../../src/services/detectProjectType.js";

function createTempRepo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "pf-monorepo-test-"));
}

test("detectMonorepoInfo and detectPackageManager discover workspaces and lockfiles", () => {
  const repo = createTempRepo();
  try {
    fs.writeFileSync(path.join(repo, "pnpm-workspace.yaml"), "packages:\n  - 'apps/*'\n");
    fs.writeFileSync(path.join(repo, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
    fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "root", private: true }));
    fs.mkdirSync(path.join(repo, "apps", "web"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, "apps", "web", "package.json"),
      JSON.stringify({ dependencies: { vite: "^5.0.0" } })
    );
    fs.mkdirSync(path.join(repo, "apps", "api"), { recursive: true });
    fs.writeFileSync(
      path.join(repo, "apps", "api", "package.json"),
      JSON.stringify({ scripts: { start: "node index.js" } })
    );

    const mono = detectMonorepoInfo(repo);
    assert.equal(mono.isMonorepo, true);
    assert.ok(mono.workspaceCandidates.includes("apps/web"));
    assert.ok(mono.workspaceCandidates.includes("apps/api"));

    const pkgMgr = detectPackageManager(path.join(repo, "apps", "web"), repo);
    assert.equal(pkgMgr.manager, "pnpm");
    assert.equal(pkgMgr.hasRootLockfile, true);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test("detectProjectType recognizes Astro, Remix, Nuxt, SvelteKit, CRA, and subdirs", () => {
  const cases = [
    { file: "astro.config.mjs", content: "export default {};", expected: "astro" },
    { file: "nuxt.config.ts", content: "export default {};", expected: "nuxt" },
    { file: "svelte.config.js", content: "export default {};", expected: "sveltekit" },
    {
      file: "package.json",
      content: JSON.stringify({ dependencies: { "@remix-run/react": "^2.0.0" } }),
      expected: "remix"
    },
    {
      file: "package.json",
      content: JSON.stringify({ dependencies: { "react-scripts": "5.0.1" } }),
      expected: "react-cra"
    }
  ];

  for (const c of cases) {
    const repo = createTempRepo();
    try {
      fs.writeFileSync(path.join(repo, c.file), c.content);
      assert.equal(detectProjectType(repo), c.expected);
    } finally {
      fs.rmSync(repo, { recursive: true, force: true });
    }
  }
});

test("resolveProjectConfig generates hybrid workspace Dockerfile for monorepo/overrides and preserves static templates for default repos", () => {
  const monoRepo = createTempRepo();
  const simpleRepo = createTempRepo();
  let configA = null;
  try {
    fs.writeFileSync(path.join(monoRepo, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
    fs.writeFileSync(
      path.join(monoRepo, "package.json"),
      JSON.stringify({ workspaces: ["apps/*"] })
    );
    fs.mkdirSync(path.join(monoRepo, "apps", "web"), { recursive: true });
    fs.writeFileSync(
      path.join(monoRepo, "apps", "web", "package.json"),
      JSON.stringify({ dependencies: { astro: "^4.0.0" } })
    );

    configA = resolveProjectConfig(monoRepo, {
      rootDirectory: "apps/web",
      buildCommand: "pnpm --filter web build",
      outputDirectory: "custom-dist"
    });
    assert.equal(configA.type, "astro");
    assert.equal(configA.isEphemeralDockerfile, true);
    assert.equal(configA.buildContextPath, monoRepo);
    assert.equal(configA.containerPort, 80);
    const dfContent = fs.readFileSync(configA.dockerfile, "utf8");
    assert.match(dfContent, /corepack enable/);
    assert.match(dfContent, /WORKDIR \/app\/apps\/web/);
    assert.match(dfContent, /RUN pnpm --filter web build/);
    assert.match(dfContent, /COPY --from=builder \/app\/apps\/web\/custom-dist \/usr\/share\/nginx\/html/);

    fs.writeFileSync(
      path.join(simpleRepo, "package.json"),
      JSON.stringify({ dependencies: { vite: "^5.0.0" } })
    );
    const configB = resolveProjectConfig(simpleRepo);
    assert.equal(configB.type, "vite");
    assert.equal(configB.isEphemeralDockerfile, false);
    assert.match(configB.dockerfile, /vite\.Dockerfile$/);
  } finally {
    if (configA?.tempDir) {
      fs.rmSync(configA.tempDir, { recursive: true, force: true });
    }
    fs.rmSync(monoRepo, { recursive: true, force: true });
    fs.rmSync(simpleRepo, { recursive: true, force: true });
  }
});
