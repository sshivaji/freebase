import { expect, it } from "vitest";
import { callWasmMain } from "./wasm-main";
it("restores a reused WASM stack after success and failure without mutating arguments", () => {
  let stack = 100; const args = ["key", "fen"];
  const module = { stackSave: () => stack, stackRestore: (value: number) => { stack = value; }, callMain: (values: string[]) => { values.unshift("cli"); stack -= 20; return 0; } };
  expect(callWasmMain(module, args)).toBe(0); expect(stack).toBe(100); expect(args).toEqual(["key", "fen"]);
  module.callMain = () => { stack -= 30; throw new Error("failed"); };
  expect(() => callWasmMain(module, args)).toThrow("failed"); expect(stack).toBe(100);
});
