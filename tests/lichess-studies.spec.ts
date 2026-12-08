import { expect, test, type Page } from "@playwright/test";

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
  await page.getByRole("button", { name: "Import Lichess study", exact: true }).click();
  return page.getByRole("dialog", { name: "Import a Lichess study" });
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
  await modal.getByRole("button", { name: "Import Plans (" + id + ")", exact: true }).click();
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

test("a chapter link imports the whole restricted study when the reader has access", async ({ page }) => {
  let calls = 0;
  await page.route("https://lichess.org/api/study/**", async route => {
    expect(new URL(route.request().url()).pathname).toBe("/api/study/" + id + ".pgn");
    ++calls;
    if (!route.request().headers().authorization) return route.fulfill({ status: 401 });
    expect(route.request().headers().authorization).toBe("Bearer test-read-only");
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
  await expect(modal.getByRole("alert")).toContainText("Lichess denied access");
  await modal.getByText("Private study access", { exact: true }).click();
  await modal.getByLabel("Lichess access token").fill("test-read-only");
  await modal.getByRole("button", { name: "Import study", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Imported 2 chapters");
  expect(calls).toBe(2);
  await page.getByRole("button", { name: "Import Lichess study", exact: true }).click();
  await modal.getByText("Private study access", { exact: true }).click();
  await expect(modal.getByLabel("Lichess access token")).toHaveValue("");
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
  await expect(page.getByText("No studies yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import Lichess study" })).toBeEnabled();
});
