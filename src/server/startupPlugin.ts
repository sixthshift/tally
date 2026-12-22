// A Nitro runtime plugin: Nitro runs it as the server process starts, before
// it takes a request. Without it the checks and the setup link would wait for
// the first request, because Nitro only loads Start's handler (src/server.ts)
// when one arrives. Registered in vite.config.ts.
import { definePlugin } from "nitro";
import { startup } from "./core/startup";

export default definePlugin(() => {
  startup();
});
