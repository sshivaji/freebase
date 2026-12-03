import { expect, test } from "@playwright/test";

test("repeated chess_db and Scoutfish calls release the WASM argument stack", async ({ page }) => {
  await page.goto("./");
  const result = await page.evaluate(() => new Promise<any>((resolve, reject) => {
    const worker = new Worker("/freebase/tests/wasm-lifetime.worker.ts", { type: "module" });
    worker.onmessage = event => { worker.terminate(); resolve(event.data); };
    worker.onerror = event => { worker.terminate(); reject(new Error(event.message)); };
    worker.postMessage({});
  }));
  expect(result.error).toBeUndefined();
  expect(result.stable).toBe(true); expect(result.hits).toBe(1);
  expect(result.after).toEqual(result.before);
});
