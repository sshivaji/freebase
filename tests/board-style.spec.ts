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
  await page.locator(".fb-toolbar summary", { hasText: /^More$/ }).click();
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

test("a 2D theme can be imported, previewed, exported and retained across reloads", async ({ page }) => {
  await page.goto("./");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 12;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#d42440";
    ctx.fillRect(2, 2, 8, 8);
    return canvas.toDataURL("image/png");
  });
  const theme = {
    format: 1, name: "Ochre and blue", light: "#f3ddaa", dark: "#426b83", lastMove: "#ea6b17",
    pieces: Object.fromEntries(["wP", "wN", "wB", "wR", "wQ", "wK", "bP", "bN", "bB", "bR", "bQ", "bK"].map(key => [key, png])),
  };
  const openAppearance = () => page.getByRole("button", { name: "Appearance", exact: true }).click();
  await openAppearance();
  const appearance = page.getByRole("dialog", { name: "2D board appearance" });
  await appearance.locator("summary", { hasText: "Customize or import" }).click();
  const file = appearance.getByLabel("Board theme file", { exact: true });
  await file.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from('{"format":1}') });
  await expect(appearance.getByRole("alert")).toContainText("Choose a Freebase board theme");
  await file.setInputFiles({ name: "ochre.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(theme)) });
  await expect(appearance.getByRole("textbox", { name: "Theme name" })).toHaveValue(theme.name);
  await expect(appearance.locator("cg-board")).toHaveCSS("background-image", /conic-gradient/);
  await expect(appearance.locator("piece.white.pawn").first()).toHaveCSS("background-image", /data:image\/png/);

  const download = page.waitForEvent("download");
  await appearance.getByRole("button", { name: "Export theme", exact: true }).click();
  const stream = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(chunk);
  expect(JSON.parse(Buffer.concat(chunks).toString())).toEqual(theme);

  await appearance.getByRole("button", { name: "Apply 2D theme", exact: true }).click();
  const board = page.locator("main .fb-board-column");
  await expect(board.locator("piece.white.pawn").first()).toHaveCSS("background-image", /data:image\/png/);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(board.locator("piece.white.pawn").first()).toHaveCSS("background-image", "none");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page.reload();
  await expect(board.locator("piece.white.pawn").first()).toHaveCSS("background-image", /data:image\/png/);
  await openAppearance();
  await appearance.getByRole("button", { name: "Restore default" }).click();
  await appearance.locator("summary", { hasText: "Customize or import" }).click();
  await appearance.getByLabel("Piece image files", { exact: true }).setInputFiles(Object.keys(theme.pieces).map(key => ({
    name: `${key}.png`, mimeType: "image/png", buffer: Buffer.from(png.split(",")[1], "base64"),
  })));
  await expect(appearance.locator("piece.white.pawn").first()).toHaveCSS("background-image", /data:image\/png/);
  await appearance.getByRole("button", { name: "Use built-in pieces", exact: true }).click();
  await appearance.getByRole("button", { name: "Apply 2D theme", exact: true }).click();
  await expect(board.locator("piece.white.pawn").first()).toHaveCSS("background-image", /data:image\/svg\+xml/);
});

test("the designed default and twelve themes are ready to use without customizing", async ({ page }) => {
  await page.goto("./");
  const board = page.locator("main .fb-board-shell").first();
  await expect(board).toHaveCSS("border-top-color", "rgb(74, 50, 38)");
  await expect(board.locator("coords")).toHaveCount(0);
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "2D board appearance" });
  const themes = dialog.getByRole("group", { name: "Board themes" });
  await expect(themes.getByRole("button")).toHaveCount(12);
  await expect(themes.getByRole("button", { name: "Walnut & Ivory" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByRole("textbox", { name: "Theme name" })).toBeHidden();
  await themes.getByRole("button", { name: "Ocean Slate" }).click();
  await expect(dialog.locator(".fb-board-shell")).toHaveCSS("border-top-color", "rgb(44, 69, 85)");
  await expect(board).toHaveCSS("border-top-color", "rgb(74, 50, 38)");
  await dialog.getByRole("button", { name: "Apply 2D theme", exact: true }).click();
  await page.reload();
  await expect(board).toHaveCSS("border-top-color", "rgb(44, 69, 85)");
});

test("coordinates from old preset defaults are hidden and an explicit choice survives reload", async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("freebase.boardTheme2d")) {
      localStorage.setItem("freebase.boardTheme2d", JSON.stringify({
        format: 1, name: "Walnut & Ivory", light: "#ebd9b9", dark: "#885c47",
        lastMove: "#f0bd53", frame: "#4a3226", finish: "wood", coordinates: true,
      }));
    }
  });
  await page.goto("./");
  const board = page.locator("main .fb-board-shell").first();
  await expect(board.locator("coords")).toHaveCount(0);
  const openAppearance = () => page.getByRole("button", { name: "Appearance", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "2D board appearance" });
  const customize = dialog.locator("summary", { hasText: "Customize or import" });
  const checkbox = dialog.getByRole("checkbox", { name: "Show coordinates", exact: true });
  await openAppearance();
  await customize.click();
  await expect(checkbox).not.toBeChecked();
  await checkbox.check();
  await expect(dialog.locator("coords.ranks")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Apply 2D theme", exact: true }).click();
  await page.reload();
  await expect(board.locator("coords.ranks")).toHaveCount(1);
  await expect(board.locator("coords.files")).toHaveCount(1);

  await openAppearance();
  await customize.click();
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  await dialog.getByRole("button", { name: "Apply 2D theme", exact: true }).click();
  await page.reload();
  await expect(board.locator("coords")).toHaveCount(0);
});
