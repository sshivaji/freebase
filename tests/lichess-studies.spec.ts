import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const id = "tEst1234";
const chapters = `[Event "Plans: Advance"]
[StudyName "Plans"]
[ChapterName "Advance"]
[Result "*"]

1. e4 e6 2. d4 d5 3. e5 {Gain space.} (3. Nc3 Bb4 $1) *

[Event "Plans: Pawn ending"]
[StudyName "Plans"]
[ChapterName "Pawn ending"]
[Variant "From Position"]
[Orientation "black"]
[SetUp "1"]
[FEN "8/6k1/4p3/8/4P3/5K2/8/8 b - - 0 37"]
[Result "*"]

37... Kf6 *
`;
async function openImporter(page: Page, via: "Get databases" | "Repertoire") {
  await page.goto("./");
  await page.getByRole("button", { name: via, exact: true }).first().click();
  await page.getByRole("button", { name: "Import Lichess studies", exact: true }).click();
  return page.getByRole("dialog", { name: "Import Lichess studies" });
}

async function grantFreebaseAccess(page: Page, context: BrowserContext) {
  const redirect = new URL(page.url());
  let challenge = "";
  await context.route("https://lichess.org/oauth?**", async route => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("client_id")).toBe("freebase-study-import");
    expect(params.get("scope")).toBe("study:read");
    expect(params.get("redirect_uri")).toBe(redirect.href);
    expect(params.get("code_challenge_method")).toBe("S256");
    challenge = params.get("code_challenge")!;
    const callback = new URL(redirect);
    callback.search = new URLSearchParams({ code: "authorized-code", state: params.get("state")! }).toString();
    await route.fulfill({ status: 302, headers: { location: callback.href } });
  });
  await context.route("https://lichess.org/api/token", async route => {
    const params = new URLSearchParams(route.request().postData()!);
    const { createHash } = await import("node:crypto");
    expect(createHash("sha256").update(params.get("code_verifier")!).digest("base64url")).toBe(challenge);
    expect(params.get("client_id")).toBe("freebase-study-import");
    expect(params.get("code")).toBe("authorized-code");
    expect(params.get("redirect_uri")).toBe(redirect.href);
    await route.fulfill({ json: { access_token: "fixture-private-token" } });
  });
  await page.route("https://lichess.org/api/account", async route => {
    expect(route.request().headers().authorization).toBe("Bearer fixture-private-token");
    await route.fulfill({ json: { username: "Learner" } });
  });
}

test("browse by owner, choose between matching titles, reopen annotated variations and a setup chapter offline", async ({ page, context }) => {
  await page.route("https://lichess.org/api/study/by/Learner", route => {
    expect(route.request().headers().authorization).toBeUndefined();
    return route.fulfill({ contentType: "application/x-ndjson", body: ["other123", id].map(id =>
      JSON.stringify({ name: "Plans", id, updatedAt: 1700000000000 })).join("\n") });
  });
  await page.route("https://lichess.org/api/study/" + id + ".pgn?**", route => route.fulfill({ contentType: "application/x-chess-pgn", body: chapters }));
  const modal = await openImporter(page, "Get databases");
  await modal.getByLabel("Username or study link").fill("@Learner");
  await modal.getByRole("button", { name: "Find studies" }).click();
  await expect(modal.getByRole("heading", { name: "2 studies by @Learner" })).toBeVisible();
  await modal.getByLabel("Filter studies").fill(id);
  await modal.getByRole("checkbox", { name: "Plans (" + id + ")", exact: true }).check();
  await modal.getByRole("button", { name: "Import 1 study", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Imported 2 chapters into “Plans”");
  await page.reload();
  const saved = page.getByRole("region", { name: "Repertoire chapters" });
  await expect(saved.locator(".fb-chapter-name")).toHaveText(["Advance", "Pawn ending"]);
  await context.setOffline(true);
  await saved.getByRole("button", { name: "Advance", exact: true }).click();
  await expect(page.locator(".fb-notation")).toContainText("Gain space.");
  await page.locator(".fb-notation").getByRole("button", { name: "3. Nc3", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("c3");
  await page.getByRole("navigation", { name: "Workspace views" }).getByRole("button", { name: "Repertoire" }).click();
  await saved.getByRole("button", { name: "Pawn ending", exact: true }).click();
  await expect(page.locator(".fb-notation").getByRole("button", { name: /37.*Kf6/ })).toBeVisible();
  await expect(page.locator(".fb-board.orientation-black cg-board piece:not(.ghost)")).toHaveCount(4);
});

test("a chapter link imports the whole restricted study after Freebase receives read access", async ({ page, context }) => {
  let calls = 0;
  await page.route("https://lichess.org/api/study/**", async route => {
    expect(new URL(route.request().url()).pathname).toBe("/api/study/" + id + ".pgn");
    ++calls;
    if (!route.request().headers().authorization) return route.fulfill({ status: 401 });
    expect(route.request().headers().authorization).toBe("Bearer fixture-private-token");
    await route.fulfill({ contentType: "application/x-chess-pgn", body: chapters });
  });
  const modal = await openImporter(page, "Repertoire");
  const source = modal.getByLabel("Username or study link");
  await source.fill("https://example.com/study/" + id);
  await modal.getByRole("button", { name: "Import study", exact: true }).click();
  await expect(modal.getByRole("alert")).toContainText("Use a Lichess study link");
  expect(calls).toBe(0);
  await source.fill("https://lichess.org/study/" + id + "/chap0001#12");
  await modal.getByRole("button", { name: "Import study", exact: true }).click();
  await expect(modal.getByRole("alert")).toContainText("Connect to Lichess");
  await expect(modal.locator('input[type="password"]')).toHaveCount(0);
  await expect(modal.getByText(/access token/i)).toHaveCount(0);
  await grantFreebaseAccess(page, context);
  await modal.getByRole("button", { name: "Connect to Lichess", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Imported 2 chapters");
  expect(calls).toBe(2);
});

test("empty directories and unsupported chapters leave the repertoire ready for another import", async ({ page }) => {
  await page.route("https://lichess.org/api/study/by/Nobody", route => route.fulfill({ body: "" }));
  await page.route("https://lichess.org/api/study/" + id + ".pgn?**", route => route.fulfill({
    body: '[Event "Variant study"]\n[Variant "Atomic"]\n\n1. e4 *',
  }));
  const modal = await openImporter(page, "Repertoire");
  const source = modal.getByLabel("Username or study link");
  await source.fill("Nobody");
  await modal.getByRole("button", { name: "Find studies" }).click();
  await expect(modal.getByText(/No studies are visible/)).toBeVisible();
  await source.fill("lichess.org/study/" + id);
  await modal.getByRole("button", { name: "Import study", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Unsupported variant: Atomic");
  await modal.getByRole("button", { name: "Close dialog", exact: true }).click();
  await expect(page.getByText("No studies yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import Lichess studies" })).toBeEnabled();
});

test("Lichess sign-in lists owned and shared private studies and grants read-only access to the import", async ({ page, context }) => {
  const modal = await openImporter(page, "Repertoire");
  await grantFreebaseAccess(page, context);
  await page.route("https://lichess.org/api/study/**", async route => {
    expect(route.request().headers().authorization).toBe("Bearer fixture-private-token");
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith(".pgn")) return route.fulfill({ contentType: "application/x-chess-pgn", body: chapters });
    expect(["/api/study/by/Learner", "/api/study/member"]).toContain(path);
    const shared = path.endsWith("/member");
    await route.fulfill({ contentType: "application/x-ndjson", body: JSON.stringify({
      name: shared ? "Shared preparation" : "My private preparation", id: shared ? id : "pRiv1234", updatedAt: 1700000000000,
    }) });
  });
  await modal.getByRole("button", { name: "Connect to Lichess" }).click();
  await expect(modal.getByRole("checkbox", { name: /My private preparation/ })).toBeVisible();
  await modal.getByRole("button", { name: "Shared with me" }).click();
  await modal.getByRole("checkbox", { name: /Shared preparation/ }).check();
  await modal.getByRole("button", { name: "Import 1 study" }).click();
  await expect(page.getByRole("status")).toContainText("Imported 2 chapters");
  await page.getByRole("button", { name: "Import Lichess studies", exact: true }).click();
  await expect(modal.getByText("Connected as @Learner")).toBeVisible();
  await modal.getByRole("button", { name: "Disconnect" }).click();
  await expect(modal.getByRole("button", { name: "Connect to Lichess" })).toBeVisible();
});

test("declining Lichess consent keeps the private link ready to retry", async ({ page, context }) => {
  const modal = await openImporter(page, "Get databases");
  const link = "https://lichess.org/study/" + id;
  await modal.getByLabel("Username or study link").fill(link);
  await context.route("https://lichess.org/oauth?**", async route => {
    const params = new URL(route.request().url()).searchParams;
    const callback = new URL(params.get("redirect_uri")!);
    callback.search = new URLSearchParams({ error: "access_denied", state: params.get("state")! }).toString();
    await route.fulfill({ status: 302, headers: { location: callback.href } });
  });
  await modal.getByRole("button", { name: "Connect to Lichess" }).click();
  await expect(modal.getByRole("alert")).toContainText("sign-in was declined");
  await expect(modal.getByLabel("Username or study link")).toHaveValue(link);
  await expect(modal.getByRole("button", { name: "Connect to Lichess" })).toBeEnabled();
});

test("reconnecting retries the selected private study after the previous authorization expires", async ({ page, context }) => {
  const modal = await openImporter(page, "Get databases");
  await grantFreebaseAccess(page, context);
  await page.route("https://lichess.org/api/study/by/Learner", route => route.fulfill({
    contentType: "application/x-ndjson", body: JSON.stringify({ id, name: "Private study", updatedAt: 1700000000000 }),
  }));
  let exports = 0;
  await page.route("https://lichess.org/api/study/" + id + ".pgn?**", route => ++exports === 1
    ? route.fulfill({ status: 401 })
    : route.fulfill({ contentType: "application/x-chess-pgn", body: chapters }));
  const connect = modal.getByRole("button", { name: "Connect to Lichess", exact: true });
  await connect.click();
  await modal.getByRole("checkbox", { name: /Private study/ }).check();
  await modal.getByRole("button", { name: "Import 1 study" }).click();
  await expect(modal.getByRole("alert")).toContainText("Connect to Lichess");
  await connect.click();
  await expect(page.getByRole("status")).toContainText("Imported 2 chapters");
  expect(exports).toBe(2);
});

test("select studies across filters and import identical titles as separate offline repertoires", async ({ page, context }) => {
  const ids = ["plans001", "plans002", "third003"];
  const exported: string[] = [];
  await page.route("https://lichess.org/api/study/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/by/Learner")) return route.fulfill({ body: ids.map(id => JSON.stringify({ name: "Plans", id })).join("\n") });
    const exportedId = path.split("/").pop()!.split(".")[0];
    exported.push(exportedId);
    return route.fulfill({ body: chapters.replace('ChapterName "Advance"', 'ChapterName "' + exportedId + '"') });
  });
  const modal = await openImporter(page, "Get databases");
  await modal.getByLabel("Username or study links").fill("Learner");
  await modal.getByRole("button", { name: "Find studies" }).click();
  await modal.getByRole("checkbox", { name: /plans002/ }).check();
  await modal.getByLabel("Filter studies").fill("plans001");
  await modal.getByRole("button", { name: "Select matches" }).click();
  await modal.getByRole("button", { name: "Import 2 studies" }).click();
  await expect(modal.getByRole("heading", { name: "2 of 2 studies imported" })).toBeVisible();
  expect(exported).toEqual(ids.slice(0, 2));
  await expect(modal.getByRole("button", { name: "Open Plans", exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Open Plans (2)", exact: true }).click();
  await page.reload();
  const saved = page.getByRole("region", { name: "Repertoire chapters" });
  await expect(saved.locator(".fb-chapter-name")).toHaveText(["plans002", "Pawn ending"]);
  await context.setOffline(true);
  await page.locator(".fb-card-open").filter({ has: page.getByText("Plans", { exact: true }) }).click();
  await expect(saved.locator(".fb-chapter-name")).toHaveText(["plans001", "Pawn ending"]);
});

test("pasted links deduplicate chapters, keep successes and retry the remaining study", async ({ page }) => {
  const calls: string[] = [];
  await page.route("https://lichess.org/api/study/**", route => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    if (path.endsWith("retry002.pgn") && calls.length === 2) return route.fulfill({ status: 404 });
    return route.fulfill({ body: chapters });
  });
  const modal = await openImporter(page, "Get databases");
  await modal.getByLabel("Username or study links").fill(
    "https://lichess.org/study/first001\nhttps://lichess.org/study/first001/chapter1 https://lichess.org/study/retry002");
  await modal.getByRole("button", { name: "Import linked studies" }).click();
  await expect(modal.getByRole("alert")).toContainText("could not find");
  await expect(modal.getByRole("heading", { name: "1 of 2 studies imported" })).toBeVisible();
  await modal.getByRole("button", { name: "Retry remaining" }).click();
  await expect(modal.getByRole("heading", { name: "2 of 2 studies imported" })).toBeVisible();
  expect(calls).toEqual(["/api/study/first001.pgn", "/api/study/retry002.pgn", "/api/study/retry002.pgn"]);
});

test("a batch resumes after consent without downloading its public study twice", async ({ page, context }) => {
  const modal = await openImporter(page, "Get databases");
  await grantFreebaseAccess(page, context);
  const calls: string[] = [];
  await page.route("https://lichess.org/api/study/**", route => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    if (path.endsWith("secret02.pgn") && !route.request().headers().authorization) return route.fulfill({ status: 401 });
    return route.fulfill({ body: chapters });
  });
  await modal.getByLabel("Username or study links").fill("lichess.org/study/public01 lichess.org/study/secret02");
  await modal.getByRole("button", { name: "Import linked studies" }).click();
  await modal.getByRole("button", { name: "Connect to Lichess" }).click();
  await expect(modal.getByRole("heading", { name: "2 of 2 studies imported" })).toBeVisible();
  expect(calls).toEqual(["/api/study/public01.pgn", "/api/study/secret02.pgn", "/api/study/secret02.pgn"]);
});

test("cancelling a download keeps the first study and leaves the rest available to retry", async ({ page }) => {
  const calls: string[] = [];
  let release: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("https://lichess.org/api/study/**", async route => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    if (calls.length === 2) await held;
    await route.fulfill({ body: chapters }).catch(() => {});
  });
  const modal = await openImporter(page, "Repertoire");
  await modal.getByLabel("Username or study links").fill("lichess.org/study/first001 lichess.org/study/second02");
  await modal.getByRole("button", { name: "Import linked studies" }).click();
  await expect.poll(() => calls.length).toBe(2);
  try {
    await modal.getByRole("button", { name: "Cancel" }).click();
    await expect(modal.getByRole("button", { name: "Retry remaining" })).toBeEnabled();
  } finally { release!(); }
  await modal.getByRole("button", { name: "Retry remaining" }).click();
  await expect(modal.getByRole("heading", { name: "2 of 2 studies imported" })).toBeVisible();
  expect(calls).toEqual(["/api/study/first001.pgn", "/api/study/second02.pgn", "/api/study/second02.pgn"]);
});
