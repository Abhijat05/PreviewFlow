// backend/tests/unit/dockerService.test.js
import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import net from "net";
import http from "http";
import {
  generateContainerName,
  generateImageTag,
  resolveContainerResourceLimits,
  buildContainerLabels,
  buildRunArgs,
  buildPreview,
  removeContainer,
  removeImage,
  isValidImageReference,
  pruneStalePreviewImages,
  waitForContainerReady,
  isPortFree,
  portReservedInDB,
  findAvailablePort,
  reservePortInMemory,
  releasePortInMemory,
  getPendingAllocatedPorts,
  runCommand
} from "../../src/services/dockerService.js";
import { prisma } from "../../src/db.js";
import { withMockPrisma } from "../helpers/prismaMock.js";

describe("4.2 Docker Service Unit Tests", () => {
  let originalPreviewFindFirst;
  let originalPreviewFindUnique;
  let originalPreviewUpdate;
  let originalPortAllocFindUnique;

  beforeEach(() => {
    originalPreviewFindFirst = prisma.preview.findFirst;
    originalPreviewFindUnique = prisma.preview.findUnique;
    originalPreviewUpdate = prisma.preview.update;
    originalPortAllocFindUnique = prisma.portAllocation.findUnique;
    prisma.portAllocation.findUnique = async () => null;
  });

  afterEach(() => {
    prisma.preview.findFirst = originalPreviewFindFirst;
    prisma.preview.findUnique = originalPreviewFindUnique;
    prisma.preview.update = originalPreviewUpdate;
    prisma.portAllocation.findUnique = originalPortAllocFindUnique;
  });

  test("generateContainerName sanitizes project id, pr number, and build number", () => {
    const project = { id: "clx1234567890abcdef" };
    const name = generateContainerName(project, 42, 3);
    assert.equal(name, "preview-pclx12345-pr42-b3");

    // Test with malicious / irregular characters
    const maliciousProj = { id: "p-123;rm -rf /;$(whoami)" };
    const safeName = generateContainerName(maliciousProj, "99;reboot", "7&&exit");
    assert.match(safeName, /^[a-z0-9-]+$/);
    assert.doesNotMatch(safeName, /[;$&|`"']/);
  });

  test("generateContainerName handles missing or non-numeric pr/build numbers safely", () => {
    const fallbackName = generateContainerName(null, "invalid-pr", "invalid-build");
    assert.equal(fallbackName, "preview-p-pr1-b1");
  });

  test("isPortFree accurately returns true for available port and false for bound port", async () => {
    // 1. Check an ephemeral port bound by net.createServer
    const server = net.createServer();
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const boundPort = server.address().port;

    try {
      const freeStatusBound = await isPortFree(boundPort);
      assert.equal(freeStatusBound, false, "Bound port must report false");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }

    // Now after server is closed, the port should become free
    const freeStatusAfterClose = await isPortFree(boundPort);
    assert.equal(freeStatusAfterClose, true, "Closed port must report true");
  });

  test("portReservedInDB returns true when preview is found with active status", async () => {
    prisma.preview.findFirst = async ({ where }) => {
      if (where.port === 5050 && where.status?.not === "deleted") {
        return { id: "prev_active", port: 5050, status: "live" };
      }
      return null;
    };

    const reserved = await portReservedInDB(5050);
    assert.equal(reserved, true);

    const notReserved = await portReservedInDB(5051);
    assert.equal(notReserved, false);
  });

  test("findAvailablePort skips ports reserved in database and finds next free port", async () => {
    prisma.preview.findFirst = async ({ where }) => {
      // Simulate port 5200 is already reserved in DB
      if (where.port === 5200) return { id: "prev_1", port: 5200 };
      return null;
    };

    const port = await findAvailablePort(5200, 5210);
    assert.ok(port > 5200, `Allocated port ${port} must be greater than reserved 5200`);
    assert.ok(port <= 5210);

    // Cleanup in-memory reservation left by findAvailablePort
    releasePortInMemory(port);
  });

  test("findAvailablePort throws error when no ports in range are free", async () => {
    prisma.preview.findFirst = async () => ({ id: "prev_all_reserved" });

    await assert.rejects(
      async () => findAvailablePort(5900, 5902),
      (err) => {
        assert.match(err.message, /No free ports available in configured range/i);
        return true;
      }
    );
  });

  test("in-memory port reservation prevents concurrent allocation collision", async () => {
    prisma.preview.findFirst = async () => null;

    reservePortInMemory(5300);
    assert.ok(getPendingAllocatedPorts().includes(5300));

    const allocated = await findAvailablePort(5300, 5305);
    assert.notEqual(allocated, 5300);
    assert.ok(allocated >= 5301 && allocated <= 5305);

    releasePortInMemory(5300);
    releasePortInMemory(allocated);
    assert.equal(getPendingAllocatedPorts().includes(5300), false);
  });

  test("removeContainer rejects dangerous container names with command injection characters", async () => {
    const maliciousNames = [
      "test; reboot",
      "test && rm -rf /",
      "test | cat /etc/shadow",
      "`rm -rf /`",
      "$(id)",
      "preview\nrm -rf /",
      "../evil"
    ];

    for (const name of maliciousNames) {
      const result = await removeContainer(name);
      assert.equal(result, false, `Must reject command injection attempt: ${name}`);
    }
  });

  test("runCommand streams output chunks and resolves on exit code 0", async () => {
    const chunks = [];
    await runCommand(
      process.execPath,
      ["-e", "process.stdout.write('chunk-1'); process.stdout.write('chunk-2');"],
      (chunk) => chunks.push(chunk)
    );

    assert.equal(chunks.join(""), "chunk-1chunk-2");
  });

  test("runCommand rejects with error when process returns non-zero exit code", async () => {
    const logs = [];
    await assert.rejects(
      async () => {
        await runCommand(
          process.execPath,
          ["-e", "process.stderr.write('fatal error'); process.exit(1);"],
          (chunk) => logs.push(chunk)
        );
      },
      (err) => {
        assert.match(err.message, /failed with exit code 1/i);
        return true;
      }
    );

    assert.ok(logs.some((l) => l.includes("fatal error") || l.includes("Process Error")));
  });

  test("runCommand uses redacted displayArgs in error message and stack on non-zero exit", async () => {
    const logs = [];
    await assert.rejects(
      async () => {
        await runCommand(
          process.execPath,
          ["-e", "process.exit(1);", "--build-arg", "SECRET=real_secret_value_123"],
          (chunk) => logs.push(chunk),
          { displayArgs: ["-e", "[script]", "--build-arg", "SECRET=***"] }
        );
      },
      (err) => {
        assert.match(err.message, /--build-arg SECRET=\*\*\*/);
        assert.equal(err.message.includes("real_secret_value_123"), false);
        assert.equal((err.stack || "").includes("real_secret_value_123"), false);
        return true;
      }
    );

    const logText = logs.join("");
    assert.ok(logText.includes("--build-arg SECRET=***"));
    assert.equal(logText.includes("real_secret_value_123"), false);
  });

  test("runCommand terminates child process on timeoutMs and throws TimeoutError", async () => {
    const start = Date.now();
    await assert.rejects(
      async () => {
        await runCommand(
          process.execPath,
          ["-e", "setTimeout(() => {}, 10000);"],
          () => {},
          { timeoutMs: 80 }
        );
      },
      (err) => {
        assert.equal(err.isTimeout, true);
        assert.equal(err.name, "TimeoutError");
        assert.match(err.message, /timed out/i);
        return true;
      }
    );

    assert.ok(Date.now() - start < 3000);
  });

  test("generateImageTag formats standardized lowercase tag with short SHA", () => {
    const tag = generateImageTag(
      { repoOwner: "Acme-Org", repoName: "My_Web.App" },
      42,
      3,
      "a1b2c3d4e5f67890"
    );
    assert.equal(tag, "previewflow/acme-org-my_web.app:pr-42-b3-a1b2c3d");

    const tagNoSha = generateImageTag({ repoOwner: "Org", repoName: "App" }, 7, 1, "pr-head");
    assert.equal(tagNoSha, "previewflow/org-app:pr-7-b1");
  });

  test("resolveContainerResourceLimits scales safely by user tier", () => {
    assert.deepEqual(resolveContainerResourceLimits("FREE"), {
      memory: "512m",
      memorySwap: "512m",
      cpus: "1.0",
      pidsLimit: "100"
    });
    assert.deepEqual(resolveContainerResourceLimits("PRO"), {
      memory: "1024m",
      memorySwap: "1024m",
      cpus: "1.5",
      pidsLimit: "150"
    });
    assert.deepEqual(resolveContainerResourceLimits("ENTERPRISE"), {
      memory: "2048m",
      memorySwap: "2048m",
      cpus: "2.0",
      pidsLimit: "250"
    });
  });

  test("buildContainerLabels and buildRunArgs include required tracing labels, caps, and security options", () => {
    const labels = buildContainerLabels({
      previewId: "prev_1",
      buildId: "build_99",
      projectId: "proj_2",
      prNumber: 12,
      buildNumber: 4,
      commitSha: "deadbeef1234",
      port: 5055
    });

    const args = buildRunArgs({
      containerName: "preview-pproj_2-pr12-b4",
      assignedPort: 5055,
      containerPort: 80,
      imageName: "previewflow/acme-app:pr-12-b4-deadbee",
      tier: "PRO",
      labels
    });

    assert.ok(args.includes("previewflow.managed=true"));
    assert.ok(args.includes("previewflow.previewId=prev_1"));
    assert.ok(args.includes("previewflow.buildId=build_99"));
    assert.ok(args.includes("previewflow.commitSha=deadbeef1234"));
    assert.ok(args.includes("--memory"));
    assert.ok(args.includes("1024m"));
    assert.ok(args.includes("--cap-add"));
    assert.ok(args.includes("NET_BIND_SERVICE"));
    assert.ok(args.includes("127.0.0.1:5055:80"));
  });

  test("buildRunArgs injects --env-file when envFilePath is provided and never passes -e flags", () => {
    const withEnv = buildRunArgs({
      containerName: "preview-env-test",
      assignedPort: 5056,
      containerPort: 3000,
      imageName: "previewflow/acme-app:pr-1-b1",
      tier: "FREE",
      labels: [],
      envFilePath: "/tmp/pf-env-xyz/.env"
    });

    const envFlagIdx = withEnv.indexOf("--env-file");
    assert.ok(envFlagIdx !== -1, "Expected --env-file flag in docker run args");
    assert.equal(withEnv[envFlagIdx + 1], "/tmp/pf-env-xyz/.env");
    assert.ok(envFlagIdx < withEnv.indexOf("previewflow/acme-app:pr-1-b1"));
    assert.equal(withEnv.includes("-e"), false);
    assert.equal(withEnv.includes("--env"), false);

    const withoutEnv = buildRunArgs({
      containerName: "preview-noenv-test",
      assignedPort: 5057,
      containerPort: 3000,
      imageName: "previewflow/acme-app:pr-2-b1",
      tier: "FREE",
      labels: []
    });
    assert.equal(withoutEnv.includes("--env-file"), false);
  });

  test("buildPreview injects redacted --build-arg, ephemeral --env-file outside repoPath, scrubs logs, and cleans up", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-docker-unit-repo-"));
    fs.writeFileSync(path.join(repoDir, "index.html"), "<html><body>ok</body></html>");

    const captured = { buildArgs: null, runArgs: null, envContent: null, envFilePath: null, envDirPath: null };
    let allocatedPort = null;

    await withMockPrisma(
      {
        preview: {
          findUnique: async () => ({
            id: "prev_env_1",
            projectId: "proj_env_1",
            prNumber: 7,
            buildNumber: 1,
            status: "building",
            port: null
          })
        }
      },
      async () => {
        try {
          const result = await buildPreview({
            project: {
              id: "proj_env_1",
              repoOwner: "acme",
              repoName: "app",
              user: { tier: "FREE" }
            },
            previewId: "prev_env_1",
            repoPath: repoDir,
            prNumber: 7,
            buildNumber: 1,
            skipHealthCheck: true,
            managedByOrchestrator: true,
            networkEnsurer: async () => null,
            envConfig: {
              runtimeEnv: {
                SECRET_API_KEY: "sk_live_super_secret_987",
                PUBLIC_FLAG: "enabled"
              },
              buildArgs: {
                VITE_PUBLIC: "https://preview.local",
                BUILD_TOKEN: "tok_build_secret_1234"
              },
              secretValues: ["sk_live_super_secret_987", "tok_build_secret_1234"]
            },
            commandRunner: async (_bin, args, onData) => {
              if (args[0] === "build") {
                captured.buildArgs = args;
                onData("Step 1: using tok_build_secret_1234\n");
              } else if (args[0] === "run") {
                captured.runArgs = args;
                const idx = args.indexOf("--env-file");
                captured.envFilePath = idx !== -1 ? args[idx + 1] : null;
                if (captured.envFilePath) {
                  captured.envDirPath = path.dirname(captured.envFilePath);
                  assert.ok(fs.existsSync(captured.envFilePath), "Temp env file must exist during docker run");
                  assert.equal(captured.envFilePath.startsWith(repoDir), false);
                  if (process.platform !== "win32") {
                    assert.equal(fs.statSync(captured.envFilePath).mode & 0o777, 0o600);
                  }
                  captured.envContent = fs.readFileSync(captured.envFilePath, "utf8");
                }
                onData("Started container with sk_live_super_secret_987\n");
              }
            }
          });

          allocatedPort = result.port;

          // Verify build args passed before -t
          const tIdx = captured.buildArgs.indexOf("-t");
          const argIdx = captured.buildArgs.indexOf("--build-arg");
          assert.ok(argIdx !== -1 && argIdx < tIdx);
          assert.ok(captured.buildArgs.includes("VITE_PUBLIC=https://preview.local"));
          assert.ok(captured.buildArgs.includes("BUILD_TOKEN=tok_build_secret_1234"));

          // Verify runtime uses --env-file and no -e flag
          assert.ok(captured.envFilePath);
          assert.equal(captured.runArgs.includes("-e"), false);
          assert.match(captured.envContent, /SECRET_API_KEY=sk_live_super_secret_987/);
          assert.match(captured.envContent, /PUBLIC_FLAG=enabled/);

          // Verify temp env file and directory are cleaned up after docker run
          assert.equal(fs.existsSync(captured.envFilePath), false);
          assert.equal(fs.existsSync(captured.envDirPath), false);

          // Verify logs redact build-arg values and scrub secretValues
          assert.ok(result.logs.includes("--build-arg VITE_PUBLIC=***"));
          assert.ok(result.logs.includes("--build-arg BUILD_TOKEN=***"));
          assert.ok(result.logs.includes("[REDACTED]"));
          assert.equal(result.logs.includes("tok_build_secret_1234"), false);
          assert.equal(result.logs.includes("sk_live_super_secret_987"), false);
        } finally {
          if (allocatedPort) releasePortInMemory(allocatedPort);
          fs.rmSync(repoDir, { recursive: true, force: true });
        }
      }
    );
  });

  test("buildPreview cleans up temp env file and scrubs error message when docker run fails", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-docker-unit-fail-"));
    fs.writeFileSync(path.join(repoDir, "index.html"), "<html><body>ok</body></html>");

    let envFilePath = null;
    let envDirPath = null;

    await withMockPrisma(
      {
        preview: {
          findUnique: async () => ({
            id: "prev_env_fail",
            projectId: "proj_env_fail",
            prNumber: 8,
            buildNumber: 1,
            status: "building",
            port: null
          })
        }
      },
      async () => {
        try {
          await assert.rejects(
            () =>
              buildPreview({
                project: {
                  id: "proj_env_fail",
                  repoOwner: "acme",
                  repoName: "app",
                  user: { tier: "FREE" }
                },
                previewId: "prev_env_fail",
                repoPath: repoDir,
                prNumber: 8,
                buildNumber: 1,
                skipHealthCheck: true,
                managedByOrchestrator: true,
                networkEnsurer: async () => null,
                envConfig: {
                  runtimeEnv: { API_SECRET: "super_fail_secret_value" },
                  buildArgs: { BUILD_SECRET: "build_fail_secret_value" },
                  secretValues: ["super_fail_secret_value", "build_fail_secret_value"]
                },
                commandRunner: async (_bin, args) => {
                  if (args[0] === "run") {
                    const idx = args.indexOf("--env-file");
                    envFilePath = idx !== -1 ? args[idx + 1] : null;
                    envDirPath = envFilePath ? path.dirname(envFilePath) : null;
                    throw new Error(
                      "Command failed with super_fail_secret_value and --build-arg BUILD_SECRET=build_fail_secret_value"
                    );
                  }
                }
              }),
            (err) => {
              assert.equal(err.message.includes("super_fail_secret_value"), false);
              assert.equal(err.message.includes("build_fail_secret_value"), false);
              assert.equal(err.buildLogs.includes("super_fail_secret_value"), false);
              assert.equal(err.buildLogs.includes("build_fail_secret_value"), false);
              return true;
            }
          );

          assert.ok(envFilePath);
          assert.equal(fs.existsSync(envFilePath), false);
          assert.equal(fs.existsSync(envDirPath), false);
        } finally {
          fs.rmSync(repoDir, { recursive: true, force: true });
        }
      }
    );
  });

  test("buildPreview scrubs err.stack, err.message, and err.buildLogs when docker build fails", async () => {
    const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "pf-docker-build-fail-"));
    fs.writeFileSync(path.join(repoDir, "index.html"), "<html><body>ok</body></html>");

    let capturedDisplayArgs = null;

    await withMockPrisma(
      {
        preview: {
          findUnique: async () => ({
            id: "prev_build_fail",
            projectId: "proj_build_fail",
            prNumber: 9,
            buildNumber: 1,
            status: "building",
            port: null
          })
        }
      },
      async () => {
        try {
          await assert.rejects(
            () =>
              buildPreview({
                project: {
                  id: "proj_build_fail",
                  repoOwner: "acme",
                  repoName: "app",
                  user: { tier: "FREE" }
                },
                previewId: "prev_build_fail",
                repoPath: repoDir,
                prNumber: 9,
                buildNumber: 1,
                skipHealthCheck: true,
                managedByOrchestrator: true,
                networkEnsurer: async () => null,
                envConfig: {
                  runtimeEnv: {},
                  buildArgs: {
                    BUILD_TOKEN: "tok_build_fail_999",
                    PUBLIC_ARG: "public_build_val"
                  },
                  secretValues: ["tok_build_fail_999"]
                },
                commandRunner: async (_bin, args, _onData, opts) => {
                  if (args[0] === "build") {
                    capturedDisplayArgs = opts?.displayArgs || null;
                    const buildErr = new Error(
                      "Command 'docker build --build-arg BUILD_TOKEN=tok_build_fail_999 --build-arg PUBLIC_ARG=public_build_val -t img .' failed with exit code 1"
                    );
                    void buildErr.stack;
                    throw buildErr;
                  }
                }
              }),
            (err) => {
              assert.equal(err.message.includes("tok_build_fail_999"), false);
              assert.equal(err.message.includes("PUBLIC_ARG=public_build_val"), false);
              assert.ok(err.message.includes("--build-arg BUILD_TOKEN=***"));
              assert.ok(err.message.includes("--build-arg PUBLIC_ARG=***"));

              assert.equal((err.stack || "").includes("tok_build_fail_999"), false);
              assert.equal((err.stack || "").includes("PUBLIC_ARG=public_build_val"), false);
              assert.ok((err.stack || "").includes("--build-arg BUILD_TOKEN=***"));
              assert.ok((err.stack || "").includes("--build-arg PUBLIC_ARG=***"));

              assert.equal(err.buildLogs.includes("tok_build_fail_999"), false);
              assert.equal(err.buildLogs.includes("PUBLIC_ARG=public_build_val"), false);
              return true;
            }
          );

          assert.ok(Array.isArray(capturedDisplayArgs));
          assert.ok(capturedDisplayArgs.includes("BUILD_TOKEN=***"));
          assert.ok(capturedDisplayArgs.includes("PUBLIC_ARG=***"));
          assert.equal(capturedDisplayArgs.join(" ").includes("tok_build_fail_999"), false);
        } finally {
          fs.rmSync(repoDir, { recursive: true, force: true });
        }
      }
    );
  });

  test("waitForContainerReady resolves once HTTP endpoint starts responding", async () => {
    let probeReady = false;
    const server = http.createServer((req, res) => {
      if (!probeReady) {
        res.destroy();
        return;
      }
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("ok");
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    setTimeout(() => {
      probeReady = true;
    }, 60);

    try {
      const res = await waitForContainerReady({
        port,
        containerName: "preview-ready-test",
        timeoutMs: 2000,
        intervalMs: 30,
        inspectFn: async () => ({ status: "running", running: true, exitCode: 0 })
      });

      assert.equal(res.ready, true);
      assert.equal(res.status, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test("waitForContainerReady fails fast if container exits prematurely", async () => {
    await assert.rejects(
      async () => {
        await waitForContainerReady({
          port: 5999,
          containerName: "preview-crashed-test",
          timeoutMs: 5000,
          intervalMs: 50,
          inspectFn: async () => ({ status: "exited", running: false, exitCode: 137 }),
          probeFn: async () => ({ ok: false })
        });
      },
      (err) => {
        assert.match(err.message, /exited unexpectedly.*exit code 137/i);
        return true;
      }
    );
  });

  test("waitForContainerReady throws TimeoutError when container never responds", async () => {
    await assert.rejects(
      async () => {
        await waitForContainerReady({
          port: 5998,
          containerName: "preview-timeout-test",
          timeoutMs: 80,
          intervalMs: 20,
          inspectFn: async () => ({ status: "running", running: true, exitCode: 0 }),
          probeFn: async () => ({ ok: false, error: "ECONNREFUSED" })
        });
      },
      (err) => {
        assert.equal(err.isTimeout, true);
        assert.equal(err.name, "TimeoutError");
        assert.match(err.message, /timed out/i);
        return true;
      }
    );
  });

  test("removeImage validates references and pruneStalePreviewImages skips active or recent images", async () => {
    assert.equal(isValidImageReference("previewflow/org-app:pr-1-b1"), true);
    assert.equal(isValidImageReference("img; rm -rf /"), false);
    assert.equal(await removeImage("img && whoami"), false);

    const oldDate = new Date(Date.now() - 200 * 60 * 60 * 1000).toISOString();
    const recentDate = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const removedCalls = [];

    const result = await pruneStalePreviewImages({
      maxAgeHours: 168,
      activeImageTags: new Set(["previewflow/org-app:pr-1-b1-active"]),
      execFn: async (bin, args) => {
        if (args[0] === "images") {
          return {
            err: null,
            stdout: [
              `previewflow/org-app:pr-1-b1-active|${oldDate}`,
              `previewflow/org-app:pr-2-b1-stale|${oldDate}`,
              `previewflow/org-app:pr-3-b1-fresh|${recentDate}`
            ].join("\n")
          };
        }
        if (args[0] === "rmi") {
          removedCalls.push(args[2]);
          return { err: null, stdout: "" };
        }
        return { err: null, stdout: "" };
      }
    });

    assert.deepEqual(result.removedImages, ["previewflow/org-app:pr-2-b1-stale"]);
    assert.deepEqual(removedCalls, ["previewflow/org-app:pr-2-b1-stale"]);
    assert.equal(result.skippedCount, 2);
  });
});
