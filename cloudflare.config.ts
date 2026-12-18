import { defineConfig } from "cf/config";

export default defineConfig({
  accountId: "60277a15228d76b33bef97538ad03e8b",
  worker: {
    name: "liga-minis",
    compatibilityDate: "2026-11-01",
    workersDev: true,
    observability: { enabled: true },
  },
});
