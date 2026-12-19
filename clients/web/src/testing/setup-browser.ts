import { afterAll, afterEach, beforeAll, beforeEach } from "vitest";
import { resetLedger } from "./mocks/ledger";
import { worker } from "./mocks/worker";

// MSW answers unhandled requests with a 500. Fail the test instead, so a
// missing handler can never pass unnoticed.
const unhandled: string[] = [];

beforeAll(async () => {
  await worker.start({
    quiet: true,
    onUnhandledFrame({ frame, defaults }) {
      const { request } = frame.data as { request: Request };
      unhandled.push(`${request.method} ${request.url}`);
      defaults.error();
    },
  });
});
beforeEach(() => {
  resetLedger();
  localStorage.clear();
});
afterEach(() => {
  worker.resetHandlers();
  const requests = unhandled.splice(0);
  if (requests.length > 0) {
    throw new Error(`Unhandled API requests: ${requests.join(", ")}`);
  }
});
afterAll(() => {
  void worker.stop();
});
