const ctx = self as unknown as {
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage: (data: unknown) => void;
};
ctx.onmessage = async (e) => {
  try {
    const { base } = e.data;
    let files: File[] = e.data.files;
    if (files.filter((f) => /\.(cbh|cbv)$/i.test(f.name)).length > 1)
      throw new Error("Choose one ChessBase archive or one CBH with its companion files per import. Other PGN and EPD files may be included.");
    if (files.some((f) => /\.cbz$/i.test(f.name)))
      throw new Error(
        "Encrypted CBZ archives are not supported. Choose an unencrypted CBV or the CBH and its companion files.",
      );
    if (files.reduce((s, f) => s + f.size, 0) > 256 * 1024 * 1024)
      throw new Error(
        "This experimental ChessBase converter supports up to 256 MB per import. Export larger databases as PGN for streaming import.",
      );
    const load = async (name: string, logs: string[]) => {
      const url = base + "converters/" + name + ".mjs";
      const module = await import(/* @vite-ignore */ url);
      return module.default({
        noInitialRun: true,
        locateFile: (path: string) => base + "converters/" + path,
        print: (s: string) => logs.push(s),
        printErr: (s: string) => {
          logs.push(s);
          ctx.postMessage({ progress: s });
        },
      });
    };
    const archive = files.find((f) => /\.cbv$/i.test(f.name));
    if (archive) {
      ctx.postMessage({ progress: "Unpacking ChessBase archive locally…" });
      const logs: string[] = [];
      const unpack = await load("uncbv", logs);
      unpack.FS.mkdir("/work");
      unpack.FS.chdir("/work");
      unpack.FS.writeFile(
        "/archive.cbv",
        new Uint8Array(await archive.arrayBuffer()),
      );
      const code = unpack.callMain(["/archive.cbv"]);
      if (code) throw new Error("Unable to unpack CBV archive.");
      files = unpack.FS.readdir("/work")
        .filter((s: string) => /\.(cbh|cbg|cbp|cbt|cba)$/i.test(s))
        .map(
          (name: string) =>
            new File([unpack.FS.readFile("/work/" + name)], name),
        );
    }
    const cbh = files.find((f) => /\.cbh$/i.test(f.name));
    if (!cbh)
      throw new Error(
        "Select a .cbh together with the matching .cbg, .cbp and .cbt files, or choose a .cbv archive.",
      );
    const stem = cbh.name.slice(0, -4).toLowerCase();
    const group = files.filter(
      (f) => f.name.slice(0, -4).toLowerCase() === stem,
    );
    for (const extension of ["cbg", "cbp", "cbt"])
      if (!group.some((f) => f.name.toLowerCase().endsWith("." + extension)))
        throw new Error(
          `Missing .${extension} companion for ${cbh.name}. Select all matching database files together.`,
        );
    const log: string[] = [];
    const converter = await load("cbh2pgn", log);
    for (const f of group)
      converter.FS.writeFile(
        "/input" + f.name.slice(-4).toLowerCase(),
        new Uint8Array(await f.arrayBuffer()),
      );
    ctx.postMessage({ progress: "Converting ChessBase games locally…" });
    const code = converter.callMain(["-i", "/input.cbh", "-o", "/output.pgn"]);
    if (code) throw new Error(log.at(-1) || "ChessBase conversion failed");
    const data = converter.FS.readFile("/output.pgn");
    if (!data.length)
      throw new Error("No supported games found in this ChessBase database.");
    ctx.postMessage({
      // Keep bytes in a Blob instead of cloning a database-sized JS string.
      // The streaming importer detects legacy encoding separately per game.
      file: new File([data], cbh.name.replace(/\.cbh$/i, ".pgn"), {
        type: "application/x-chess-pgn",
      }),
      warning: [
        ...log.filter((s) => /Done:|skipped/i.test(s)),
        "Metadata is partial: Annotator and other extra ChessBase metadata are not imported. Use PGN to preserve these fields.",
      ].join(" ").trim(),
    });
  } catch (error) {
    ctx.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
