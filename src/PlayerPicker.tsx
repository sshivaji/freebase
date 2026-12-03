import { useEffect, useId, useState } from "react";
import type { DatabaseClient } from "./database";
import type { PlayerChoices } from "./player-lookup";

export function PlayerPicker({ client, database, revision, value, onChange }: {
  client: DatabaseClient; database: string; revision: number; value: string; onChange: (name: string) => void;
}) {
  const id = useId(), query = value.trim();
  const [open, setOpen] = useState(false), [selected, setSelected] = useState(0);
  const [answer, setAnswer] = useState<{ query: string; result?: PlayerChoices; error?: string }>();
  const current = answer?.query === query ? answer : undefined;
  const choices = current?.result?.players || [];
  useEffect(() => {
    if (!open || query.length < 2) return;
    let live = true, cancel: (() => void) | undefined;
    setAnswer(undefined); setSelected(0);
    const timer = setTimeout(() => {
      const task = client.request<PlayerChoices>("players", { db: database, text: query });
      cancel = task.cancel;
      task.then((result) => { if (live) setAnswer({ query, result }); })
        .catch((error) => { if (live) setAnswer({ query, error: String(error.message || error) }); });
    }, 180);
    return () => { live = false; clearTimeout(timer); cancel?.(); };
  }, [client, database, revision, query, open]);
  function choose(name: string) { onChange(name); setOpen(false); }
  return <div className="fb-prep-player fb-player-picker">
    <label htmlFor={id}>Player name</label>
    <input id={id} value={value} placeholder="Search by name, e.g. Shulman" autoComplete="off"
      role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-choices`}
      aria-activedescendant={open && choices[selected] ? `${id}-choice-${selected}` : undefined}
      onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
      onChange={(event) => { onChange(event.target.value); setOpen(true); setSelected(0); }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
        else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); setOpen(true);
          if (open && choices.length) setSelected((at) => (at + (event.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length);
        } else if (event.key === "Enter" && open && query.length >= 2) {
          event.preventDefault();
          if (choices[selected]) choose(choices[selected].name);
        }
      }}/>
    {open && <div className="fb-player-suggestions">
      <div id={`${id}-choices`} role="listbox" aria-label="Matching players">
        {choices.map((player, index) => <button type="button" role="option" key={player.name}
          id={`${id}-choice-${index}`} aria-selected={index === selected} tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()} onClick={() => choose(player.name)}>
          <span>{player.name}</span><small>{(player.white + player.black).toLocaleString()} {player.white + player.black === 1 ? "game" : "games"} · {player.white.toLocaleString()} White / {player.black.toLocaleString()} Black</small>
        </button>)}
      </div>
      <small role="status">{query.length < 2 ? "Type at least 2 characters to find a player in this database."
        : current?.error ? `Player search failed: ${current.error}`
        : !current?.result ? "Finding players…"
        : !choices.length ? "No matching players in this database. Try a surname or another spelling."
        : current.result.total > choices.length ? `Showing ${choices.length} of ${current.result.total.toLocaleString()} names. Keep typing to narrow the list.`
        : "Choose a player, then build preparation."}</small>
    </div>}
  </div>;
}
