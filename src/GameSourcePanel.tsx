import { DatabaseIcon } from "./DatabaseIcon";
import { gameSources, type OnlineProvider } from "./online-import";
import lichessLogo from "./assets/providers/lichess.svg";
import chesscomLogo from "./assets/providers/chesscom.svg";

interface Props {
  provider: OnlineProvider;
  disabled: boolean;
  onGames: () => void;
  onStudies: () => void;
}

export function GameSourcePanel({ provider, disabled, onGames, onStudies }: Props) {
  const lichess = provider === "lichess";
  const name = gameSources[provider].label;
  const heading = "fb-source-" + provider;
  return <section className="fb-provider-panel" data-provider={provider} aria-labelledby={heading}>
    <header>
      <span className="fb-provider-logo"><img src={lichess ? lichessLogo : chesscomLogo} alt=""/></span>
      <h2 id={heading}>{name}</h2>
    </header>
    <div className="fb-provider-actions">
      <button type="button" onClick={onGames} disabled={disabled} aria-label={"Import games from " + name}>
        <DatabaseIcon name="games"/><span><strong>Import games</strong><small>Find a player’s recent games by username.</small></span><DatabaseIcon name="next"/>
      </button>
      <button type="button" onClick={onStudies} disabled={disabled} aria-label={lichess ? "Import Lichess studies" : "Import collection PGN"}>
        <DatabaseIcon name={lichess ? "studies" : "collection"}/>
        <span><strong>{lichess ? "Import Lichess studies" : "Import collection PGN"}</strong>
          <small>{lichess ? "Choose studies by username or paste links." : "Save an exported PGN as a repertoire study."}</small></span>
        <DatabaseIcon name="next"/>
      </button>
    </div>
  </section>;
}
