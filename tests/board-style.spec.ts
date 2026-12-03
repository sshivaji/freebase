import { test, expect, type Page } from "@playwright/test";

async function square(page: Page, key: string, flipped = false) {
  await page.locator(".fb-board").scrollIntoViewIfNeeded();
  const b = (await page.locator(".fb-board").boundingBox())!;
  const file = key.charCodeAt(0) - 97, rank = Number(key[1]) - 1;
  return {
    x: b.x + (flipped ? 7.5 - file : file + 0.5) * b.width / 8,
    y: b.y + (flipped ? rank + 0.5 : 7.5 - rank) * b.height / 8,
  };
}

test("board styles preserve play, drawings and replay in both orientations", async ({ page }) => {
  await page.goto("./");
  const styles = page.getByRole("group", { name: "Board style" });
  await expect(styles.getByRole("button", { name: "2D" })).toHaveAttribute("aria-pressed", "true");
  await styles.getByRole("button", { name: "3D" }).click();
  // Verify the actual bundled art decodes, including all twelve piece images.
  const art = await page.locator(".fb-board").evaluate(async (board) => {
    const urls = new Set([
      getComputedStyle(board.querySelector("cg-board")!).backgroundImage,
      ...Array.from(board.querySelectorAll("cg-board piece"), (p) => getComputedStyle(p, "::before").backgroundImage),
    ]);
    return Promise.all([...urls].map(async (url) => {
      const img = new Image();
      img.src = url.slice(5, -2);
      await img.decode();
      return img.naturalWidth;
    }));
  });
  expect(art).toHaveLength(13);
  expect(art.every((w) => w > 0)).toBe(true);
  expect(await page.locator(".fb-board piece").first().evaluate((p) => getComputedStyle(p).backgroundImage)).toBe("none");

  for (const key of ["e2", "e4"]) {
    const p = await square(page, key);
    await page.mouse.click(p.x, p.y);
  }
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
  // Right-drag annotations should also survive a style change.
  const a = await square(page, "g1"), b = await square(page, "f3");
  await page.mouse.move(a.x, a.y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(b.x, b.y, { steps: 6 });
  // Chessground resolves the destination on animation frames. Wait for the
  // visible arrow, rather than releasing before WebKit's next frame.
  await expect(page.locator(".cg-shapes line")).toHaveCount(1);
  await page.mouse.up({ button: "right" });
  await expect(page.locator(".cg-shapes line")).toHaveCount(1);
  await styles.getByRole("button", { name: "2D" }).click();
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
  await expect(page.locator(".cg-shapes line")).toHaveCount(1);
  expect(await page.locator(".fb-board piece").first().evaluate((p) => getComputedStyle(p).backgroundImage)).toContain("data:image/svg+xml");
  await styles.getByRole("button", { name: "3D" }).click();
  await page.getByRole("button", { name: "Flip board" }).click();
  // Dragging uses the square under the piece, even with the tall sprites.
  const from = await square(page, "d7", true), to = await square(page, "d5", true);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  // Let the library consume the pointer movement before ending the gesture.
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.mouse.up();
  await expect(page.locator(".fb-navigation")).toContainText("d5");
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".fb-navigation")).toContainText("1. e4");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".fb-navigation")).toContainText("d5");
  await expect(page.locator(".fb-board coords")).toHaveCount(0);
});

test("3D preference persists and promotion works on a small screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "3D", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Set position", exact: true }).click();
  await page.locator("summary", { hasText: "Paste FEN" }).click();
  await page.getByRole("textbox", { name: "FEN", exact: true }).fill("7k/P7/8/8/8/8/8/7K w - - 0 1");
  await page.getByRole("button", { name: "Load FEN", exact: true }).click();
  await page.getByRole("button", { name: "Apply position", exact: true }).click();
  for (const key of ["a7", "a8"]) {
    const p = await square(page, key);
    await page.mouse.click(p.x, p.y);
  }
  await page.getByRole("button", { name: "Queen", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("a8=♕");
  await expect(page.locator(".fb-board piece.white.queen")).toHaveCount(1);
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.locator(".fb-navigation")).toContainText("a8=♕");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
