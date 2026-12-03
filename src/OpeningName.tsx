import { useEffect, useMemo, useState } from "react";
import { type GameTree, mainline } from "./model";
import { classifyOpening, loadOpenings, type Opening, type OpeningIndex } from "./openings";

export function OpeningName({ tree, current, disabled, onApply }: {
  tree: GameTree; current: number; disabled: boolean; onApply: (opening: Opening) => void;
}) {
  const [index, setIndex] = useState<OpeningIndex>(), [failed, setFailed] = useState(false), [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    loadOpenings().then((index) => { if (live) { setIndex(index); setFailed(false); } }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [retry]);
  // At the starting board, show the game's classification. During replay, follow the selected branch.
  const opening = useMemo(() => index && classifyOpening(tree, current || mainline(tree).at(-1)?.id || 0, index), [tree, current, index]);
  if (failed) return <div className="fb-opening-name"><button onClick={() => setRetry((v) => v + 1)}>Retry opening names</button></div>;
  if (!opening) return null;
  return <div className="fb-opening-name">
    <span title={current ? "Nearest named position on the displayed line" : "Opening reached in the game's main line"}>{opening.eco} · {opening.name}</span>
    {(tree.headers.ECO !== opening.eco || tree.headers.Opening !== opening.name) && <button disabled={disabled} onClick={() => onApply(opening)} title="Update ECO and Opening in this game's information. Undo is available.">Use in game info</button>}
  </div>;
}
