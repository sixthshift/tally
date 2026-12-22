// First, for its side effect: Start reads it as its handler module loads.
import "./server/shellMode";
import type { Register } from "@tanstack/react-router";
import type { RequestHandler } from "@tanstack/react-start/server";
import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";

// The configuration checks, the migrations and the setup link run as the
// process starts, before this module is first loaded: src/server/startupPlugin.ts.

const fetch: RequestHandler<Register> = createStartHandler(defaultStreamHandler);

export default { fetch };
