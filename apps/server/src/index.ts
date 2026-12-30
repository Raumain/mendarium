export * from "./machine/convocation";
export * from "./machine/round-resolution";
export * from "./machine/secret-discovery";
export * from "./machine/state-machine";
export * from "./machine/turn-budget";
export * from "./privacy/filter";
export * from "./rooms/manager";
export * from "./rooms/messages";
export * from "./rooms/session";
export { createApp, parseRawMessage } from "./ws";

import { createApp } from "./ws";

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  createApp().listen(port);
  console.log(`Mendarium : http://localhost:${port}`);
}
