import { useEffect, useState } from "react";

export function OfflineControl({saving = "Saving board and Stockfish…"}: {saving?: string}) {
  const [state, setState] = useState<"idle" | "saving" | "ready" | "failed">("idle");
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.getRegistration().then(registration => {
      if (registration?.active) setState("ready");
    }).catch(() => {});
  }, []);

  async function save() {
    setState("saving");
    try {
      const registration = await navigator.serviceWorker.register("offline-worker.js", {updateViaCache: "none"});
      const worker = registration.installing ?? registration.waiting;
      if (!registration.active && worker) {
        await new Promise<void>((resolve, reject) => {
          function check() {
            if (worker!.state === "activated" || worker!.state === "redundant") {
              worker!.removeEventListener("statechange", check);
              if (worker!.state === "activated") resolve();
              else reject(new Error("Offline download failed"));
            }
          }
          worker.addEventListener("statechange", check);
          check();
        });
      }
      if (!registration.active) throw new Error("Offline worker unavailable");
      setState("ready");
    } catch { setState("failed"); }
  }

  if (!("serviceWorker" in navigator)) return null;
  if (state === "ready") return <span role="status">Available offline</span>;
  return <button onClick={() => void save()} disabled={state === "saving"}>
    {state === "saving" ? saving : state === "failed" ? "Retry offline download" : "Save for offline use"}
  </button>;
}
