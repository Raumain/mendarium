const vite = Bun.spawn(
  ["./node_modules/.bin/vite", "build", "--watch", "--config", "apps/web/vite.config.ts"],
  { stdio: ["inherit", "inherit", "inherit"] },
);

const server = Bun.spawn(["bun", "--watch", "apps/server/src/index.ts"], {
  stdio: ["inherit", "inherit", "inherit"],
});

let stopping = false;

function stop(): void {
  if (stopping) {
    return;
  }
  stopping = true;
  vite.kill();
  server.kill();
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

await Promise.all([vite.exited, server.exited]);
