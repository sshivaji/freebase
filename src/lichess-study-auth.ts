const clientId = "freebase-study-import";
const statePrefix = "freebase-study-";
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export interface StudyAccount { username: string; token: string }

export function isStudySignInReturn(query: URLSearchParams) {
  return /^freebase-study-[A-Za-z0-9_-]{32}$/.test(query.get("state") || "") && (query.has("code") || query.has("error"));
}

// Only the authorization code travels between windows. The verifier and access
// token stay in the original tab, including where COOP disconnects the opener.
export function returnStudySignIn(query: URLSearchParams, message: HTMLElement) {
  history.replaceState(null, "", location.pathname);
  const channel = new BroadcastChannel(query.get("state")!);
  message.textContent = "Returning to the Freebase study importer…";
  const timeout = window.setTimeout(() => {
    channel.close();
    message.textContent = "The original import dialog is closed. Return to Freebase and connect again.";
  }, 5000);
  channel.onmessage = ({ data }) => {
    if (data !== "received") return;
    clearTimeout(timeout);
    channel.close();
    message.textContent = "Return to Freebase to continue.";
    window.close();
  };
  channel.postMessage({ code: query.get("code"), error: query.get("error") });
}

export async function connectStudyAccount(signal: AbortSignal): Promise<StudyAccount> {
  if (!crypto.subtle || typeof BroadcastChannel === "undefined")
    throw new Error("Sign-in needs HTTPS or localhost and a browser with cross-tab messaging. You can use a Lichess access token below.");
  const popup = window.open("about:blank", "_blank", "popup,width=620,height=740");
  if (!popup) throw new Error("Allow the Lichess sign-in window or use a Lichess access token below.");
  popup.opener = null;
  popup.document.body.textContent = "Opening Lichess sign-in…";
  const state = statePrefix + base64url(crypto.getRandomValues(new Uint8Array(24)));
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const redirect = new URL(import.meta.env.BASE_URL, location.origin).href;
  const channel = new BroadcastChannel(state);
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    signal.throwIfAborted();
    const url = new URL("https://lichess.org/oauth");
    url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, response_type: "code",
      scope: "study:read", state, code_challenge_method: "S256", code_challenge: base64url(new Uint8Array(digest)) }).toString();
    const code = await new Promise<string>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        finish();
        reject(new Error("Lichess sign-in timed out. Connect again to continue."));
      }, 300000);
      function finish() { clearTimeout(timer); signal.removeEventListener("abort", cancel); }
      function cancel() { finish(); reject(new Error("Sign-in cancelled.")); }
      signal.addEventListener("abort", cancel, { once: true });
      channel.onmessage = ({ data }) => {
        finish();
        channel.postMessage("received");
        if (data?.error || typeof data?.code !== "string" || !data.code)
          reject(new Error("Lichess sign-in was declined. You can connect again."));
        else resolve(data.code);
      };
      try { popup.location.replace(url.href); }
      catch (error) { finish(); reject(error); }
    });
    const options = { credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store", signal } as const;
    const response = await fetch("https://lichess.org/api/token", { ...options, method: "POST", body: new URLSearchParams({
      grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect, client_id: clientId,
    }) });
    if (!response.ok) throw new Error("Lichess could not complete sign-in. Connect again to continue.");
    const result = await response.json();
    if (typeof result.access_token !== "string" || !result.access_token) throw new Error("Lichess did not return an access token.");
    const account = await fetch("https://lichess.org/api/account", { ...options, headers: { Authorization: "Bearer " + result.access_token } });
    if (!account.ok) throw new Error("Could not read the connected Lichess account. Connect again to continue.");
    const { username } = await account.json();
    if (typeof username !== "string" || !username) throw new Error("Lichess did not return a username.");
    return { token: result.access_token, username };
  } finally {
    channel.close();
    popup.close();
  }
}
