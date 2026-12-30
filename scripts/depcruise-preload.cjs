// TypeScript 7.1's native sync API reads child process pipe handles, which
// Bun's node:child_process does not expose. Without this shim, dependency-cruiser
// starts its TypeScript compiler facade, fails before cleaning up the child
// process, and hangs. Marking those pipes as unavailable makes the facade fail
// cleanly; dependency-cruiser then uses the SWC parser configured in
// .dependency-cruiser.cjs for TypeScript sources.
const childProcess = require("node:child_process");

const originalSpawn = childProcess.spawn;

if (typeof originalSpawn === "function" && !childProcess.__enquetePatched) {
  childProcess.spawn = function patchedSpawn(...args) {
    const child = originalSpawn.apply(this, args);
    for (const key of ["stdout", "stderr", "stdin"]) {
      const stream = child?.[key];
      if (stream && typeof stream === "object" && !("_handle" in stream)) {
        Object.defineProperty(stream, "_handle", {
          configurable: true,
          value: { fd: -1, setBlocking() {} },
        });
      }
    }
    return child;
  };
  childProcess.__enquetePatched = true;
}
