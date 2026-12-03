import { test, expect } from "@playwright/test";

async function seed(page: import("@playwright/test").Page) {
  await page.goto("./");
  await expect(page.locator(".fb-db.active")).toBeVisible();
  await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { saveBook } = await import(base + "books.ts"), { encodeBookMove } = await import(base + "book-edit.ts"), { polyglotKey } = await import(base + "polyglot.ts"), { START } = await import(base + "model.ts");
    for (const [name, weights] of [["Original.bin", [["e2e4", 10], ["d2d4", 5]]], ["Extra.bin", [["e2e4", 2], ["g1f3", 1]]]] as [string, [string, number][]][]) {
      const data = new Uint8Array(weights.length * 16), view = new DataView(data.buffer);
      weights.forEach(([uci, weight], i) => { view.setBigUint64(i * 16, polyglotKey(START)); view.setUint16(i * 16 + 8, encodeBookMove(START, uci)); view.setUint16(i * 16 + 10, weight); });
      const book = await saveBook(new File([data], name));
      if (name === "Original.bin") localStorage.setItem("freebase.book", book.id);
    }
  });
  await page.reload(); await page.getByRole("button", { name: "Opening book", exact: true }).click();
  const book = page.locator(".fb-book");
  await expect(book.getByLabel("Opening book source").locator("option:checked")).toHaveText("Original.bin");
  await expect(book.getByRole("button", { name: "e4", exact: true })).toBeVisible();
  return book;
}
test("edit book moves as a saved copy, retain the original and replay/reopen/download the result", async ({ page }) => {
  const book = await seed(page);
  await book.locator("summary", { hasText: "Book actions" }).click();
  await book.getByRole("button", { name: "Edit moves here…" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit book moves here" });
  await expect(dialog.getByLabel("Weight for e4")).toHaveValue("10");
  await dialog.getByLabel("New book name").fill("My choices");
  await dialog.getByLabel("Weight for e4").fill("0");
  await dialog.getByRole("button", { name: "Remove d4" }).click();
  await dialog.getByLabel("Move to add to book").selectOption("g1f3");
  await dialog.getByRole("button", { name: "Add move" }).click();
  await dialog.getByLabel("Weight for Nf3").fill("20");
  await page.screenshot({ path: "../var/freebase-tools/book-editor.png" });
  await dialog.getByRole("button", { name: "Save new book" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(book.getByLabel("Opening book source").locator("option:checked")).toHaveText("My choices.bin");
  await expect(book.getByRole("button", { name: "d4", exact: true })).toHaveCount(0);
  await expect(book.locator("tbody tr").filter({ has: page.getByRole("button", { name: "Nf3", exact: true }) })).toContainText("100.0%");
  const download = page.waitForEvent("download"); await book.getByRole("button", { name: "Download book" }).click();
  expect((await download).suggestedFilename()).toBe("My choices.bin");
  await page.reload(); await page.getByRole("button", { name: "Opening book", exact: true }).click();
  await expect(book.getByLabel("Opening book source").locator("option:checked")).toHaveText("My choices.bin");
  await book.getByRole("button", { name: "Nf3", exact: true }).click();
  await expect(page.locator(".fb-notation")).toContainText("1.");
  await page.getByRole("button", { name: "First move", exact: true }).click();
  await book.getByLabel("Opening book source").selectOption({ label: "Original.bin" });
  await expect(book.locator("tbody tr").filter({ has: page.getByRole("button", { name: "e4", exact: true }) }).locator("td").nth(1)).toHaveText("10");
  await expect(book.getByRole("button", { name: "d4", exact: true })).toBeVisible();
});

test("combine saved books, add their weights and preserve both sources", async ({ page }) => {
  const book = await seed(page);
  await book.locator("summary", { hasText: "Book actions" }).click();
  await book.getByRole("button", { name: "Combine with another book…" }).click();
  const dialog = page.getByRole("dialog", { name: "Combine opening books" });
  await dialog.getByLabel("Extra.bin", { exact: true }).check();
  await dialog.getByRole("button", { name: "Save new book" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(book.getByLabel("Opening book source").locator("option:checked")).toHaveText("Original combined.bin");
  await expect(book.locator("tbody tr").filter({ has: page.getByRole("button", { name: "e4", exact: true }) }).locator("td").nth(1)).toHaveText("12");
  await expect(book.getByRole("button", { name: "Nf3", exact: true })).toBeVisible();
  await expect(book.getByLabel("Opening book source").locator("option")).toHaveCount(4);
});

test("malformed merge and cancelled worker do not create a book; modal focus stays contained", async ({ page }) => {
  const book = await seed(page);
  await book.locator("summary", { hasText: "Book actions" }).click();
  await book.getByRole("button", { name: "Combine with another book…" }).click();
  const dialog = page.getByRole("dialog", { name: "Combine opening books" });
  await dialog.getByLabel("Additional Polyglot files").setInputFiles({ name: "bad.bin", mimeType: "application/octet-stream", buffer: Buffer.from("bad") });
  await dialog.getByRole("button", { name: "Save new book" }).click();
  await expect(dialog.getByRole("alert")).toContainText("16 bytes");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).focus();
  await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Close book editor" })).toBeFocused();
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0);
  await expect(page.locator(".fb-shell")).not.toHaveAttribute("inert");
  expect(await page.evaluate(async () => {
    const base = "/freebase/src/";
    const { listBooks } = await import(base + "books.ts"), { editBook } = await import(base + "book-edit-client.ts");
    const before = await listBooks(), task = editBook({ mode: "merge", files: before.map((b: any) => b.file) }, () => {});
    task.cancel(); let error = ""; try { await task; } catch (e) { error = String(e); }
    return { error, count: (await listBooks()).length };
  })).toEqual({ error: "Error: Stopped. No copy was saved.", count: 2 });
});
