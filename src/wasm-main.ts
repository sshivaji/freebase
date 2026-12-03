/** Emscripten callMain allocates argv on its stack and assumes a one-shot CLI.
 * Reused database workers must release that allocation after every invocation. */
export function callWasmMain(module: { stackSave: () => number; stackRestore: (value: number) => void; callMain: (args: string[]) => number }, args: string[]): number {
  const stack = module.stackSave();
  try { return module.callMain([...args]); }
  finally { module.stackRestore(stack); }
}
