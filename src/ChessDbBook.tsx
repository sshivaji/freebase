import { useEffect, useState } from "react";
import { CandidateMove } from "./EngineMove";
import { chessDbEvaluation, lookupChessDb, type ChessDbAnswer } from "./chessdb-book";

export function ChessDbBook({fen, active, disabled, orientation, onMove}: {
  fen: string; active: boolean; disabled: boolean; orientation: "white" | "black"; onMove: (move: string) => void;
}) {
  const [answer, setAnswer] = useState<{fen: string; value: ChessDbAnswer}>();
  const [error, setError] = useState<{fen: string; text: string}>();
  const [retry, setRetry] = useState<{fen: string; count: number}>();
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void lookupChessDb(fen, {signal: controller.signal, refresh: retry?.fen === fen})
        .then(value => { if (!controller.signal.aborted) { setAnswer({fen, value}); setError(undefined); } })
        .catch(cause => {if (!controller.signal.aborted) setError({fen, text: cause.message});});
    }, 350);
    return () => {clearTimeout(timer); controller.abort();};
  }, [active, fen, retry]);
  const value = answer?.fen === fen ? answer.value : undefined;
  const problem = error?.fen === fen ? error.text : undefined;
  return <section aria-label="ChessDB opening evaluations">
    {problem ? <p role="alert">{problem}</p> : !value && <p role="status">Looking up ChessDB…</p>}
    {value && <table aria-label="ChessDB moves"><thead><tr><th>Move</th><th>Evaluation</th><th>ChessDB choice</th></tr></thead>
      <tbody>{value.result.moves.map(move => {
        const score = chessDbEvaluation(move.scoreWhite);
        return <tr key={move.uci}><td><fieldset disabled={disabled}><CandidateMove fen={fen} uci={move.uci}
          san={move.san} orientation={orientation} onClick={() => onMove(move.uci)}/></fieldset></td>
          <td title={score.detail}>{score.label}</td>
          <td>{move.rank === 2 ? "Top choice" : move.rank === 1 ? "Candidate" : "—"}</td></tr>;
      })}</tbody></table>}
    {value && !value.result.moves.length && <p>
      {value.result.status === "checkmate" ? "Checkmate" : value.result.status === "stalemate" ? "Stalemate" : "ChessDB has no moves here."}
    </p>}
    <button onClick={() => {setAnswer(undefined); setError(undefined); setRetry({fen, count: (retry?.count ?? 0) + 1});}}>Refresh ChessDB</button>
    <p className="fb-muted">Online lookups send the displayed FEN to ChessDB.cn.</p>
  </section>;
}
