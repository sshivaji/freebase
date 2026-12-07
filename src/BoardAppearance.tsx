import { useRef, useState } from "react";
import { Board } from "./Board";
import {
  BoardThemeContext, boardThemeStyle, checkPieceImages, defaultTheme, maxPieceBytes,
  maxThemeBytes, pieceKeys, validateTheme, type BoardTheme,
} from "./board-theme";
import { download, errorText } from "./helpers";

const colors = [["light", "Light squares"], ["dark", "Dark squares"], ["lastMove", "Last move"]] as const;
const noMove = () => {};
const previewFen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

function pieceAsData(file: File): Promise<string> {
  const type = file.name.toLowerCase().endsWith(".png") ? "image/png" : "image/webp";
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(new Blob([file], { type }));
  });
}

export function BoardAppearance({ theme, onApply }: { theme: BoardTheme; onApply: (theme: BoardTheme) => void }) {
  const [draft, setDraft] = useState(theme);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const themeFile = useRef<HTMLInputElement>(null), pieceFiles = useRef<HTMLInputElement>(null);

  async function load(read: () => Promise<BoardTheme>) {
    setBusy(true);
    setError("");
    try {
      const next = await read();
      await checkPieceImages(next.pieces);
      setDraft(next);
    } catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  return <form className="fb-board-appearance" onSubmit={event => {
    event.preventDefault();
    if (busy) return;
    try { onApply(validateTheme(draft)); }
    catch (cause) { setError(errorText(cause)); }
  }}>
    <h2>2D board appearance</h2>
    <div className="fb-board-appearance-grid">
      <BoardThemeContext.Provider value={{ style: boardThemeStyle(draft), customPieces: !!draft.pieces }}>
        <Board fen={previewFen} orientation="white" lastMove="e2e4" onMove={noMove} disabled/>
      </BoardThemeContext.Provider>
      <div className="fb-board-appearance-fields">
        <label>Theme name
          <input value={draft.name} required maxLength={80} disabled={busy}
            onChange={event => setDraft(theme => ({ ...theme, name: event.target.value }))}/>
        </label>
        <div className="fb-board-color-fields">
          {colors.map(([key, title]) => <label key={key}>{title}
            <input type="color" value={draft[key]} disabled={busy}
              onChange={event => setDraft(theme => ({ ...theme, [key]: event.target.value }))}/>
          </label>)}
        </div>
        <div className="fb-actions">
          <button type="button" disabled={busy} onClick={() => themeFile.current?.click()}>Import theme</button>
          <button type="button" disabled={busy || !draft.name.trim()} onClick={() => {
            const json = JSON.stringify(validateTheme(draft), null, 2);
            download(new Blob([json], { type: "application/json" }), "freebase-board-theme.json");
          }}>Export theme</button>
          <input ref={themeFile} hidden type="file" accept=".json,application/json" aria-label="Board theme file"
            onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void load(async () => {
                if (file.size > maxThemeBytes) throw new Error("This board theme file is too large.");
                let value: unknown;
                try { value = JSON.parse(await file.text()); }
                catch { throw new Error("Choose a Freebase theme JSON file."); }
                return validateTheme(value);
              });
            }}/>
        </div>
        <div className="fb-actions">
          <button type="button" disabled={busy} onClick={() => pieceFiles.current?.click()}>Import pieces</button>
          {draft.pieces && <button type="button" disabled={busy}
            onClick={() => setDraft(({ pieces, ...theme }) => theme)}>Use built-in pieces</button>}
          <input ref={pieceFiles} hidden type="file" multiple accept=".png,.webp" aria-label="Piece image files"
            onChange={event => {
              const files = [...(event.target.files || [])];
              event.target.value = "";
              if (!files.length) return;
              void load(async () => {
                const byKey = new Map(files.map(file => [file.name.replace(/\.(?:png|webp)$/i, ""), file]));
                if (files.length !== pieceKeys.length || !files.every(file => /\.(?:png|webp)$/i.test(file.name)) ||
                    !pieceKeys.every(key => byKey.has(key)))
                  throw new Error("Select all twelve PNG or WebP pieces, named wP through wK and bP through bK.");
                if (files.some(file => file.size > maxPieceBytes))
                  throw new Error("Each piece image must be 96 KB or smaller.");
                const pieces = Object.fromEntries(await Promise.all(pieceKeys.map(async key => [key, await pieceAsData(byKey.get(key)!)])));
                return validateTheme({ ...draft, pieces });
              });
            }}/>
        </div>
        <small>Name the twelve PNG or WebP files wP, wN, wB, wR, wQ, wK and bP, bN, bB, bR, bQ, bK.</small>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="fb-actions">
      <button type="button" disabled={busy} onClick={() => { setDraft(defaultTheme); setError(""); }}>Restore default</button>
      <button type="submit" className="primary" disabled={busy || !draft.name.trim()}>Apply 2D theme</button>
    </div>
  </form>;
}
