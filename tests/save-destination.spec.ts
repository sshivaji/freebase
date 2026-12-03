import { expect, test, type Page } from "@playwright/test";

async function setup(page: Page) {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toBeVisible();
  const ids = await page.evaluate(async () => {
    const { DatabaseClient } = await import("/freebase/src/database.ts" as string);
    const client = new DatabaseClient();
    try {
      const work = await client.request("create", { name: "Work" });
      const studies = await client.request("create", { name: "Tournament preparation" });
      const reference = await client.request("create", { name: "Protected reference", readOnly: true });
      await client.request("import", { db: reference.id, text: '[White "Reference White"]\n[Black "Reference Black"]\n1.e4 e5 *', bulk: true });
      localStorage.setItem("freebase.active", reference.id);
      return { work: work.id, studies: studies.id, reference: reference.id };
    } finally { client.close(); }
  });
  await page.reload();
  await page.getByRole("row", { name: "Open Reference White – Reference Black", exact: true }).click();
  return ids;
}
async function snapshot(page: Page) {
  return page.evaluate(async () => {
    const { DatabaseClient } = await import("/freebase/src/database.ts" as string), client = new DatabaseClient();
    try {
      return await Promise.all((await client.request("libraries")).map(async (l: any) => ({ ...l, pgn: await (await client.request("export", { db: l.id })).text() })));
    } finally { client.close(); }
  });
}

test("Work is the default and a chosen save database survives reference browsing and reload", async ({ page }) => {
  const ids = await setup(page), picker = page.getByRole("combobox", { name: "Save to database", exact: true });
  const before = (await snapshot(page)).find((l: any) => l.id === ids.reference);
  await expect(picker).toHaveValue(ids.work);
  await expect(picker.locator(`option[value="${ids.reference}"]`)).toHaveCount(0);
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText('Saved a copy in “Work”');
  await expect(page.locator(".fb-db.active")).toContainText("Protected reference");
  await picker.selectOption(ids.studies);
  await page.getByRole("button", { name: "Next move", exact: true }).click();
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await page.getByLabel("Comment", { exact: true }).fill("Prepared for my opponent");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("status")).toContainText('Saved a copy in “Tournament preparation”');
  const libraries = await snapshot(page);
  expect(libraries.find((l: any) => l.id === ids.work).count).toBe(1);
  expect(libraries.find((l: any) => l.id === ids.studies).pgn).toContain("Prepared for my opponent");
  expect(libraries.find((l: any) => l.id === ids.reference)).toEqual(before);
  await page.reload();
  await expect(picker).toHaveValue(ids.studies);
  await page.locator(".fb-db").filter({ hasText: "Work" }).first().click();
  await expect(picker).toHaveValue(ids.studies);
  await page.locator(".fb-db").filter({ hasText: "Protected reference" }).click();
  await expect(picker).toHaveValue(ids.studies);
  await page.getByRole("button", { name: "Paste PGN", exact: true }).click();
  await page.getByLabel("PGN text").fill('[White "Pasted preparation"]\n1.d4 d5 *');
  await page.getByRole("button", { name: "Import into Tournament preparation", exact: true }).click();
  await expect(page.getByRole("status")).toContainText('1 games imported into “Tournament preparation”');
  expect((await snapshot(page)).find((l: any) => l.id === ids.studies).count).toBe(2);
});

test("creating a save destination preserves the displayed game and deleted preferences recover", async ({ page }) => {
  const ids = await setup(page), picker = page.getByRole("combobox", { name: "Save to database", exact: true });
  await picker.selectOption("new");
  await page.getByRole("textbox", { name: "Database name", exact: true }).fill("New study");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.locator(".fb-db.active")).toContainText("Protected reference");
  await expect(page.getByLabel("Game notation")).toContainText("e4");
  await expect(picker.locator("option:checked")).toHaveText("New study");
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText('Saved a copy in “New study”');
  expect((await snapshot(page)).find((l: any) => l.name === "New study").pgn).toContain("Reference White");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete database New study", exact: true }).click();
  await expect(picker).toHaveValue(ids.work);
  await page.reload();
  await expect(picker).toHaveValue(ids.work);
});

test("saving creates Work when only reference databases remain", async ({ page }) => {
  const ids = await setup(page);
  await page.evaluate(async (referenceId) => {
    const { DatabaseClient } = await import("/freebase/src/database.ts" as string), client = new DatabaseClient();
    try {
      for (const library of await client.request("libraries")) {
        if (library.id !== referenceId) await client.request("deleteDatabase", { db: library.id });
      }
    } finally { client.close(); }
  }, ids.reference);
  await page.reload();
  await page.getByRole("row", { name: "Open Reference White – Reference Black", exact: true }).click();
  await page.getByRole("button", { name: /^Save game/ }).click();
  await expect(page.getByRole("status")).toContainText('Saved a copy in “Work”');
  const work = (await snapshot(page)).find((l: any) => l.name === "Work");
  expect(work.count).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("freebase.workingDatabase"))).toBe(work.id);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Save to database", exact: true })).toHaveValue(work.id);
});
