import { useEffect, useRef, useState } from "react";
import type { DatabaseClient } from "./database";

export function LumbrasDownload({ client, library, onInstalled }: {
  client: DatabaseClient;
  library: URL;
  onInstalled: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const pending = useRef<() => void>();
  useEffect(() => () => pending.current?.(), []);

  async function install() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = () => controller.abort();
    setBusy(true);
    setFailed(false);
    setMessage("Checking the Lumbras reference pack…");
    try {
      const response = await fetch(new URL("data/reference/latest.json", library), {
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
      });
      if (!response.ok || !response.headers.get("content-type")?.includes("application/json"))
        throw new Error("The local Lumbras reference pack is unavailable.");
      const manifest: unknown = await response.json();
      controller.signal.throwIfAborted();
      // The existing app's database worker validates the manifest, verifies the
      // downloaded pack, and resumes any partial install.
      const task = client.request<{ cancelled?: boolean; library: { count: number } }>(
        "importReferencePack", { manifest }, progress => setMessage(progress.message),
      );
      pending.current = () => {
        controller.abort();
        task.cancel();
      };
      const result = await task;
      if (result.cancelled) throw new DOMException("Stopped", "AbortError");
      setMessage(`${result.library.count.toLocaleString()} reference games installed.`);
    } catch (error) {
      setFailed(!controller.signal.aborted);
      setMessage(controller.signal.aborted ? "Download stopped. Completed batches are kept."
        : error instanceof Error ? error.message : "Lumbras download failed.");
    } finally {
      pending.current = undefined;
      setBusy(false);
      onInstalled();
    }
  }

  return <div className="fb-lumbras-install">
    {busy ? <button onClick={() => pending.current?.()}>Stop Lumbras download</button>
      : <button className="primary" onClick={() => void install()}>{failed ? "Retry Lumbras download" : "Install Lumbras reference database"}</button>}
    {message && <p role={failed ? "alert" : "status"}>{message}</p>}
  </div>;
}
