import { lichessUsername } from "./lichess";

export class StudySignInRequired extends Error {}
export class StudyRateLimit extends Error {}

export interface LichessStudy {
  id: string;
  name: string;
  updatedAt: number;
}

export function studySource(input: string): { id: string } | { username: string } {
  const value = input.trim();
  if (!value.includes("/") && !value.includes(".")) return { username: lichessUsername(value) };
  let url: URL;
  try { url = new URL(value.includes("://") ? value : "https://" + value); }
  catch { throw new Error("Enter a Lichess username or a lichess.org study link."); }
  const match = /^\/study\/(?:embed\/(?:white|black|auto)\/)?([a-zA-Z0-9]{8})(?:\/[a-zA-Z0-9]{8})?\/?$/.exec(url.pathname);
  if (!["lichess.org", "www.lichess.org"].includes(url.hostname) || !["https:", "http:"].includes(url.protocol) ||
      url.username || url.password || url.port || !match)
    throw new Error("Use a Lichess study link such as https://lichess.org/study/abcdefgh.");
  return { id: match[1] };
}

async function studyRequest(path: string, accept: string, token: string, signal: AbortSignal) {
  const headers = new Headers({ Accept: accept });
  if (token.trim()) headers.set("Authorization", "Bearer " + token.trim());
  let response: Response;
  try {
    response = await fetch("https://lichess.org/api/study/" + path, {
      headers, signal, referrerPolicy: "no-referrer", credentials: "omit", redirect: "error", cache: "no-store",
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Could not reach Lichess. Check your connection and try again.");
  }
  if (response.status === 429) throw new StudyRateLimit("Lichess is limiting requests. Wait at least a minute before trying again.");
  if (response.status === 401)
    throw new StudySignInRequired("Connect to Lichess with the account that has access to this study.");
  if (response.status === 403) {
    const detail = await response.json().catch(() => null);
    if (typeof detail?.error === "string" && /missing scope/i.test(detail.error))
      throw new StudySignInRequired("Reconnect to Lichess to allow Freebase to read your studies.");
    throw new Error("Lichess denied this account access. Check study membership and the owner’s export settings.");
  }
  if (response.status === 404) throw new Error("Lichess could not find this username or study, or it is private.");
  if (!response.ok) throw new Error(`Lichess returned HTTP ${response.status}. Try again later.`);
  return response;
}

export async function listLichessStudies(source: { username: string } | { shared: true }, token: string, signal: AbortSignal): Promise<LichessStudy[]> {
  const path = "shared" in source ? "member" : "by/" + encodeURIComponent(lichessUsername(source.username));
  const response = await studyRequest(path, "application/x-ndjson", token, signal);
  const lines = (await response.text()).trim();
  if (!lines) return [];
  return lines.split(/\r?\n/).filter(line => line.trim()).map(line => {
    const entry = JSON.parse(line);
    if (!entry || typeof entry.id !== "string" || !/^[a-zA-Z0-9]{8}$/.test(entry.id) || typeof entry.name !== "string")
      throw new Error("Lichess returned an unreadable study list. Try again later.");
    return { id: entry.id, name: entry.name, updatedAt: entry.updatedAt };
  });
}

export async function downloadLichessStudy(id: string, token: string, signal: AbortSignal, listedName?: string) {
  if (!/^[a-zA-Z0-9]{8}$/.test(id)) throw new Error("Invalid Lichess study ID.");
  const response = await studyRequest(id + ".pgn?comments=true&variations=true&clocks=true&orientation=true", "application/x-chess-pgn", token, signal);
  const file = new File([await response.blob()], id + ".pgn", { type: "application/x-chess-pgn" });
  const header = (await file.slice(0, 65536).text()).trimStart().split(/\r?\n\s*\r?\n/, 1)[0];
  if (!/^\[Event "/m.test(header)) throw new Error("Lichess returned no study chapters in PGN format.");
  const title = /^\[StudyName "((?:\\.|[^"\\])*)"\]/m.exec(header)?.[1].replace(/\\(["\\])/g, "$1");
  return { name: title || listedName || "Lichess study " + id, file };
}
