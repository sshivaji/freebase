import { OfflineControl } from "../board/offline";

export function OfflineSetup() {
  return import.meta.env.PROD ? <OfflineControl saving="Saving Freebase and Stockfish Lite…"/> : null;
}
