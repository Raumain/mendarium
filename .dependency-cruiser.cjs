/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "F1-engine-is-pure",
      comment:
        "engine n'importe aucun autre paquet du dépôt et aucune API Bun, Node ou navigateur.",
      severity: "error",
      from: { path: "^packages/engine/src" },
      to: { pathNot: "^packages/engine/src" },
    },
    {
      name: "F2-content-boundaries",
      comment: "content n'importe ni engine, ni server, ni web.",
      severity: "error",
      from: { path: "^packages/content/src" },
      to: {
        path: "(^packages/(engine|server|web)|^apps/(server|web)|@enquete/(engine|server|web))",
      },
    },
    {
      name: "F3-protocol-boundaries",
      comment: "protocol n'importe ni engine, ni content, ni server.",
      severity: "error",
      from: { path: "^packages/protocol/src" },
      to: {
        path: "(^packages/(engine|content|server)|^apps/(server|web)|@enquete/(engine|content|server))",
      },
    },
    {
      name: "F4-server-boundaries",
      comment: "server peut importer engine, content et protocol ; jamais web.",
      severity: "error",
      from: { path: "^apps/server/src" },
      to: { path: "(^packages/web|^apps/web|@enquete/web)" },
    },
    {
      name: "F5-web-boundaries",
      comment: "web peut importer protocol ; jamais engine, content ou server.",
      severity: "error",
      from: { path: "^apps/web/src" },
      to: {
        path: "(^packages/(engine|content|server)|^apps/server|@enquete/(engine|content|server))",
      },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(node_modules|dist|coverage)" },
    tsConfig: { fileName: "tsconfig.json" },
    parser: "swc",
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
  },
};
