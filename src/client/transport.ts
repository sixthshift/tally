// The real transport (./sync/port.ts): the two server functions sync uses.
// The only module on the phone's data side that imports them.
import { postEntries } from "../server/fns/entries";
import { getSnapshot } from "../server/fns/snapshot";
import { classifyTransportError, type Transport, TransportError } from "./sync/port";

async function translated<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw new TransportError(classifyTransportError(error), { cause: error });
  }
}

export const serverTransport: Transport = {
  postEntries: (batch, signal) => translated(() => postEntries({ data: batch, signal })),
  getSnapshot: (signal) => translated(() => getSnapshot({ signal })),
};
