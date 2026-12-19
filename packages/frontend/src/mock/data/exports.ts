import type { ExportHistoryPage, ExportRun } from "@/features/export";

const PLUGINS = { "io.genara.nestjs": "0.7.0", "io.genara.class-validator": "1.2.1", "io.genara.eslint": "0.9.0" };

export const MOCK_EXPORT_RUNS: ExportRun[] = [
  {
    id: "mock-export-001",
    projectId: "0b6f2a3e-4c5d-4e6f-8a7b-000000000001",
    status: "ready",
    filename: "e-commerce-backend.zip",
    byteSize: 184_320,
    startedAt: "2026-11-25T16:20:00Z",
    finishedAt: "2026-11-25T16:20:42Z",
    pluginVersions: PLUGINS,
  },
];

export const MOCK_EXPORT_HISTORY: ExportHistoryPage = {
  runs: [
    {
      id: "mock-export-001",
      status: "succeeded",
      actorUserId: "local",
      filename: "e-commerce-backend.zip",
      byteSize: 184_320,
      archiveExpired: false,
      pluginVersions: PLUGINS,
      fileCount: 86,
      checksum: "sha256:4be1c0d2",
      steps: [
        { phase: "resolve", ms: 820, status: "done" },
        { phase: "render", ms: 31_400, status: "done" },
        { phase: "package", ms: 2_100, status: "done" },
      ],
      log: [
        { kind: "service", name: "User Service" },
        { kind: "plugin", source: "io.genara.nestjs", version: "0.7.0" },
        { kind: "wrote", source: "io.genara.nestjs", files: 42, paths: ["src/main.ts", "src/app.module.ts"] },
        { kind: "packed", files: 86, bytes: 184_320, checksum: "sha256:4be1c0d2" },
      ],
      startedAt: "2026-11-25T16:20:00Z",
      finishedAt: "2026-11-25T16:20:42Z",
    },
    {
      id: "mock-export-002",
      status: "failed",
      actorUserId: "local",
      actorTokenName: "ci-deploy",
      archiveExpired: false,
      errorCode: "ERR_RENDER_PLUGIN_CRASHED",
      pluginVersions: PLUGINS,
      steps: [
        { phase: "resolve", ms: 640, status: "done" },
        { phase: "render", ms: 5_200, status: "failed" },
      ],
      log: [{ kind: "failed", source: "io.genara.eslint", code: "ERR_RENDER_PLUGIN_CRASHED" }],
      startedAt: "2026-11-24T09:02:00Z",
      finishedAt: "2026-11-24T09:02:06Z",
    },
    {
      id: "mock-export-003",
      status: "succeeded",
      actorUserId: "local",
      filename: "e-commerce-backend.zip",
      byteSize: 179_004,
      archiveExpired: true,
      pluginVersions: PLUGINS,
      fileCount: 84,
      startedAt: "2026-10-30T11:00:00Z",
      finishedAt: "2026-10-30T11:00:39Z",
    },
  ],
  counts: { all: 3, queued: 0, running: 0, succeeded: 2, failed: 1, cancelled: 0 },
  actors: [{ userId: "local", runs: 3 }],
  total: 3,
  nextCursor: null,
};
