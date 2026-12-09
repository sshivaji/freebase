import { PatternSearch } from "./PatternSearch";
import { GamePreview } from "./GamePreview";
import { StatisticsPanel } from "./StatisticsPanel";
import { PreparationPanel } from "./PreparationPanel";
import { TrainingDialog } from "./TrainingDialog";
import { PlayDialog } from "./PlayDialog";
import { useDialogFocus } from "./useDialogFocus";
import { HeaderEditDialog, type HeaderEditScope } from "./HeaderEditDialog";
import { TrashDialog } from "./TrashDialog";
import { DuplicateDialog } from "./DuplicateDialog";
import type { HeaderChange, HeaderEditResult } from "./header-edit";
import type { DatabaseStats } from "./statistics";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Board } from "./Board";
import { BoardAppearance } from "./BoardAppearance";
import { BoardThemeContext, boardThemeContext, readBoardTheme, storeBoardTheme } from "./board-theme";
import { hasDiagram, toggleDiagram, withDrawings } from "./annotations";
import { AnnotationSymbols } from "./AnnotationSymbols";
import { replaceAnnotation, type AnnotationKind } from "./nags";
import { PrintDialog, PrintCollectionDialog, type PrintSelection } from "./PrintDialog";
import { SavedSearches } from "./SavedSearches";
import { PositionSetup } from "./PositionSetup";
import { OpeningName } from "./OpeningName";
import { Notation } from "./Notation";
import { rememberEdit, restoreEdit, boundEditHistory, savedEditHistoryLimits, saveEditHistoryLimits, EDIT_HISTORY_COUNTS, EDIT_HISTORY_MEMORY, editTree, lineToPosition, mergeAnalyses, type EditState, type TreeEdit, type EditHistoryLimits } from "./editor";
import { EnginePanel, type EngineOrigin } from "./EnginePanel";
import { CandidateMove } from "./EngineMove";
import { DatabaseClient, type Progress } from "./database";
import { isReferenceDatabase, workingDatabase } from "./database-policy";
import { TwicDownload, disableTwicDownload } from "./TwicDownload";
import { existingLibrary, sharedLibrary } from "./existing-library";
import { LumbrasDownload, disableLumbrasDownload, lumbrasImportLock } from "./LumbrasDownload";
import { BrowserEngine, ENGINES, engineName, type EngineMode } from "./engine";
import { analyzeGame, analysisMoves, type AnalysisOptions } from "./analysis";
import { insertEngineLine, insertEngineMove } from "./engine-line";
import {
  blankGame,
  parseGame,
  splitGames,
  serializeGame,
  playMove,
  positionKey,
  pathTo,
  chessAt,
  positionStatus,
  hasSearchFilters,
  mainline,
  moveLabel,
  materialKey,
  pawnKey,
  DEMO_PGN,
  type GameTree,
  type GameRecord,
  type Library,
  type Search,
} from "./model";
import { listDrafts, saveDraft, removeDraft, type Draft } from "./drafts";
import { download, errorText } from "./helpers";
import { convertChessBase, convertEpd, type EpdConversion } from "./converters";
import { positionEpd } from "./epd";
import { buildBook, type BookBuildOptions } from "./book-builder";
import { BookPanel } from "./BookPanel";
import { boardContext, bridgeEvent, buildPositionLabel, chapterName } from "./repertoire-bridge";
import { OfflineSetup } from "./OfflineSetup";
import { EvaluationChart } from "./EvaluationChart";
import type { NavigationRequest } from "./game-navigation";
import { readGameBookmark, saveGameBookmark, bookmarkPosition, restoreBookmarkPosition, type GameBookmark } from "./resume-game";
import { gameColumns, type GameSort } from "./game-sort";
import { FigurineMove } from "./FigurineMove";
import type { StudyAccount } from "./lichess-study-auth";
import { LichessStudyImport, type SavedStudy } from "./LichessStudyImport";
import { DatabaseIcon } from "./DatabaseIcon";
import twicLogo from "./assets/providers/twic.ico";
import { GameSourcePanel } from "./GameSourcePanel";
import { gameSources, type OnlineProvider } from "./online-import";
import { databaseFileAccept, prepareDatabaseFiles } from "./database-files";

const db = new DatabaseClient();
interface Workspace extends EditState {
  record: GameRecord | null;
  dirty: boolean;
  preferred: Record<number, number>;
}
type Row = Omit<GameRecord, "pgn" | "positions" | "fingerprint">;
const fresh = (): Workspace => ({
  tree: blankGame(),
  current: 0,
  record: null,
  dirty: false,
  preferred: {},
});
const emptySearch: Search = {};
type WorkspaceView = "board" | "library" | "repertoire" | "preparation";
type LibraryView = "games" | "players" | "events" | "openings" | "table" | "collections" | "downloads";
type InspectorPanel = "notation" | "tree" | "book";
type RepertoireSide = "white" | "black";
type CoachExplanation = {fen: string; evaluation: string; line: string; lessons: {title: string; text: string}[]; summary: string};

const workspaceViews = [
  { id: "board", label: "Board", icon: "◫" },
  { id: "library", label: "Library", icon: "▤" },
  { id: "repertoire", label: "Repertoire", icon: "⑂" },
  { id: "preparation", label: "Preparation", icon: "◎" },
] as const;

const libraryViews = [
  { id: "games", label: "Games" },
  { id: "players", label: "Players" },
  { id: "events", label: "Events" },
  { id: "openings", label: "Openings" },
  { id: "table", label: "Crosstable" },
] as const;

function collectionPreferences<T>(key: string, fallback: T): T {
  try { return JSON.parse(workspacePreference(key) || "null") ?? fallback; }
  catch { return fallback; }
}

function workspacePreference(key: string) {
  try { return localStorage.getItem(`freebase.layout.${key}`); } catch { return null; }
}

function saveWorkspacePreference(key: string, value: string) {
  try { localStorage.setItem(`freebase.layout.${key}`, value); } catch { /* Layout remains usable in this tab. */ }
}

export function App() {
  const [view, setView] = useState<WorkspaceView>(() =>
    workspaceViews.find(item => item.id === workspacePreference("view"))?.id || "board");
  const [libraryView, setLibraryView] = useState<LibraryView>("games");
  const [draggingDatabaseFiles, setDraggingDatabaseFiles] = useState(false);
  const inDatabase = libraryView !== "collections" && libraryView !== "downloads";
  const [gameList, setGameList] = useState(() => workspacePreference("gameList") === "true");
  const [engineVisible, setEngineVisible] = useState(() => workspacePreference("engineVisible") !== "false");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => workspacePreference("sidebarCollapsed") === "true");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [pins, setPins] = useState<string[]>(() => collectionPreferences("pins", []));
  const [folders, setFolders] = useState<Record<string, string>>(() => collectionPreferences("folders", {}));
  const [repertoireSides, setRepertoireSides] = useState<Record<string, RepertoireSide>>(() => collectionPreferences("repertoireSides", {}));
  const [repertoireSide, setRepertoireSide] = useState<RepertoireSide | "all">("all");
  const [previewId, setPreviewId] = useState("");
  const [referenceGames, setReferenceGames] = useState<Row[]>([]);
  const exploreSource = useRef<"tree" | "book">("tree");
  const boardCollection = useRef("");
  const mobileNavToggle = useRef<HTMLButtonElement>(null);
  const workspaceNav = useRef<HTMLElement>(null);
  const boardNav = useRef<HTMLButtonElement>(null);
  const [recoverable, setRecoverable] = useState<Draft[]>([]);
  const [recoveryStatus, setRecoveryStatus] = useState("");
  const [editHistoryLimits, setEditHistoryLimits] = useState(savedEditHistoryLimits);
  const editHistoryRef = useRef(editHistoryLimits);
  editHistoryRef.current = editHistoryLimits;
  const changeEditHistoryLimits = (limits: EditHistoryLimits) => {
    saveEditHistoryLimits(limits);
    setEditHistoryLimits(limits);
    setWorkspaces((all) => Object.fromEntries(Object.entries(all).map(([id, workspace]) =>
      [id, { ...workspace, ...boundEditHistory(workspace.undo || [], workspace.redo || [], limits) }])));
  };
  const draftIds = useRef<Record<string, string>>({});
  const draftTrees = useRef<Record<string, GameTree>>({});
  const draftQueue = useRef(Promise.resolve());
  const [libraries, setLibraries] = useState<Library[]>([]),
    [active, setActive] = useState(""),
    [workspaces, setWorkspaces] = useState<Record<string, Workspace>>({});
  const [workingDatabaseId, setWorkingDatabaseId] = useState(() => {
    try { return localStorage.getItem("freebase.workingDatabase") || ""; } catch { return ""; }
  });
  const chooseWorkingDatabase = (id: string) => {
    setWorkingDatabaseId(id);
    try { localStorage.setItem("freebase.workingDatabase", id); } catch { /* Session choice still works. */ }
  };
  const [saving, setSaving] = useState(false), savingRef = useRef(false);
  const ws = workspaces[active] || fresh(),
    wsRef = useRef(ws),
    activeRef = useRef(active);
  wsRef.current = ws;
  activeRef.current = active;
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [progress, setProgress] = useState<Progress | null>(null);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const startupInteraction = useRef(false);
  const requestedCollection = useRef("");
  const cancelStartupResume = () => {
    startupInteraction.current = true;
    if (loadingRef.current) {
      gameRequest.current++;
      setOpeningGame(null);
    }
  };
  const [orientation, setOrientation] = useState<"white" | "black">("white"),
    [panel, setPanel] = useState<InspectorPanel>("notation");
  const inspector = panel === "notation" ? "notation" : "explore";
  useEffect(() => {
    if (panel !== "notation") exploreSource.current = panel;
  }, [panel]);
  useEffect(() => {
    if (mobileMenu) workspaceNav.current?.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus();
  }, [mobileMenu]);
  useEffect(() => saveWorkspacePreference("view", view), [view]);
  useEffect(() => saveWorkspacePreference("gameList", String(gameList)), [gameList]);
  useEffect(() => saveWorkspacePreference("engineVisible", String(engineVisible)), [engineVisible]);
  useEffect(() => saveWorkspacePreference("sidebarCollapsed", String(sidebarCollapsed)), [sidebarCollapsed]);
  useEffect(() => saveWorkspacePreference("pins", JSON.stringify(pins)), [pins]);
  useEffect(() => saveWorkspacePreference("folders", JSON.stringify(folders)), [folders]);
  useEffect(() => saveWorkspacePreference("repertoireSides", JSON.stringify(repertoireSides)), [repertoireSides]);
  const [preparationSeed, setPreparationSeed] = useState<{ name: string; token: number }>();
  const [autoplay, setAutoplay] = useState(false);
  const [wheelReplay, setWheelReplay] = useState(() => {
    try { return localStorage.getItem("freebase.wheelReplay") === "true"; } catch { return false; }
  });
  const boardColumn = useRef<HTMLElement>(null);
  const [jumpGame, setJumpGame] = useState("1");
  const [replaySeconds, setReplaySeconds] = useState(() => {
    try { const n = Number(localStorage.getItem("freebase.replaySeconds")); return [0.5, 1, 2, 3, 5].includes(n) ? n : 2; }
    catch { return 2; }
  });
  const [boardTheme, setBoardTheme] = useState(readBoardTheme);
  const theme = useMemo(() => boardThemeContext(boardTheme), [boardTheme]);
  const [boardStyle, setBoardStyle] = useState<"2d" | "3d">(() => {
    try {
      return localStorage.getItem("freebase.boardStyle") === "3d" ? "3d" : "2d";
    } catch {
      return "2d";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("freebase.boardStyle", boardStyle);
    } catch {
      // The switch still works when browser storage is unavailable.
    }
  }, [boardStyle]);
  const [search, setSearch] = useState<Search>(emptySearch),
    [sort, setSort] = useState<GameSort | undefined>(),
    [advanced, setAdvanced] = useState(false),
    [offset, setOffset] = useState(0),
    [rows, setRows] = useState<Row[]>([]),
    [count, setCount] = useState(0),
    [queryPending, setQueryPending] = useState(true),
    [queryError, setQueryError] = useState(""),
    [queryProgress, setQueryProgress] = useState<Progress | null>(null),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [revision, setRevision] = useState(0);
  const selectedRevisions = useRef<Record<string, number>>({});
  useEffect(() => { for (const key of Object.keys(selectedRevisions.current)) if (!selected.has(key)) delete selectedRevisions.current[key]; }, [selected]);
  const [treeUseFilter, setTreeUseFilter] = useState(false);
  const [treeDetails, setTreeDetails] = useState(false);
  const [treeRating, setTreeRating] = useState(0), [treeFrom, setTreeFrom] = useState(""), [treeTo, setTreeTo] = useState("");
  const treeSearch = useMemo<Search>(() => ({
    ...(treeUseFilter ? search : {}), ...(treeRating ? { rating: treeRating } : {}),
    ...(treeFrom ? { from: treeFrom } : {}), ...(treeTo ? { to: treeTo } : {}),
  }), [treeUseFilter, search, treeRating, treeFrom, treeTo]);
  const [reference, setReference] = useState(""),
    [treeResult, setTreeResult] = useState<any>({ moves: [], total: 0 }),
    [treePending, setTreePending] = useState(false),
    [stats, setStats] = useState<DatabaseStats | null>(null);
  const [dialog, setDialog] = useState<
      | null
      | "paste"
      | "fen"
      | "headers"
      | "batchHeaders"
      | "pattern"
      | "training"
      | "play"
      | "jumpGame"
      | "comment"
      | "before"
      | "merge"
      | "about"
      | "buildBook"
      | "print"
      | "printGames"
      | "analyze"
      | "duplicates"
      | "trash"
      | "lichessStudy"
      | "lichess"
      | "chesscom"
      | "newCollection"
      | "saveChapter"
      | "boardAppearance"
    >(null),
    [text, setText] = useState(""),
    [title, setTitle] = useState("");
  const [newDbForSave, setNewDbForSave] = useState(false);
  const [newStudy, setNewStudy] = useState(false);
  const [chapterSave, setChapterSave] = useState<{ study: Library; copy: boolean }>();
  const [chapterDraft, setChapterDraft] = useState<{name: string; study: string}>();
  const [coachAvailable, setCoachAvailable] = useState(false);
  const [coachCanExplain, setCoachCanExplain] = useState(false);
  const [coachExplanation, setCoachExplanation] = useState<CoachExplanation>();
  const [buildStatus, setBuildStatus] = useState("");
  const buildRequest = useRef<{id: string; library: Library; snapshot: Workspace}>();
  const explainRequest = useRef<{id: string; fen: string}>();
  const chesswizard = location.origin === "https://chesswizard.org" &&
    ["/free/", "/free/index.html"].includes(location.pathname);
  const [headerDraft, setHeaderDraft] = useState<Record<string, string>>({});
  const [printSelection, setPrintSelection] = useState<PrintSelection>();
  const [practiceOptions, setPracticeOptions] = useState<{ mode: EngineMode; skill: number }>({ mode: "lite", skill: 10 });
  useDialogFocus(dialog, () => setDialog(null));
  useEffect(() => {
    if (dialog === "headers") setHeaderDraft({ ...wsRef.current.tree.headers });
  }, [dialog]);
  const [studyAccount, setStudyAccount] = useState<StudyAccount>();
  const [onlineUsers, setOnlineUsers] = useState<Record<OnlineProvider, string>>({ lichess: "", chesscom: "" }),
    [onlineCount, setOnlineCount] = useState("100"),
    [onlineError, setOnlineError] = useState("");
  const onlineSource = dialog === "lichess" || dialog === "chesscom" ? dialog : null;
  const [clipboard, setClipboard] = useState<{
      pgn: string;
      count: number;
    } | null>(null),
    [copying, setCopying] = useState(false),
    [job, setJob] = useState(false),
    [jobOptions, setJobOptions] = useState<{ mode: EngineMode; depth: number }>(
      { mode: "lite", depth: 12 },
    );
  const [bookOptions, setBookOptions] = useState<BookBuildOptions>({ moves: 20, minGames: 1, variations: false });
  const [bookScope, setBookScope] = useState<"current" | "selection" | "filter" | "all">("all");
  const [bookName, setBookName] = useState("My opening book"), [builtBook, setBuiltBook] = useState<File | null>(null);
  const [analysisOptions, setAnalysisOptions] = useState<AnalysisOptions>({ side: "both", fromMove: 1, mistakeCp: 100, alternatives: true });
  const [analysisLimit, setAnalysisLimit] = useState<"depth" | "time">("depth");
  const [analysisSeconds, setAnalysisSeconds] = useState(2);
  const [analysisScope, setAnalysisScope] = useState<
    "current" | "selection" | "filter"
  >("current");
  const [play, setPlay] = useState<{
      mode: EngineMode;
      skill: number;
      side: "w" | "b";
    } | null>(null),
    [thinking, setThinking] = useState(false);
  const filesRef = useRef<HTMLInputElement>(null),
    openingFiles = useRef(false),
    studyFilesRef = useRef<HTMLInputElement>(null),
    collectionPgnRef = useRef<HTMLInputElement>(null),
    cancelRef = useRef<(() => void) | null>(null),
    playEngine = useRef<BrowserEngine | null>(null);
  const [importReport, setImportReport] = useState<any>(null);
  const [recentGames, setRecentGames] = useState<Record<string, { id: string; label: string }[]>>({});
  const [initialBookmark] = useState(readGameBookmark);
  const bookmarkRef = useRef(initialBookmark);
  const [resumeStorageMessage, setResumeStorageMessage] = useState("");
  const writeBookmark = (bookmark: GameBookmark | null) => {
    if (JSON.stringify(bookmark) === JSON.stringify(bookmarkRef.current)) return;
    bookmarkRef.current = bookmark;
    setResumeStorageMessage(saveGameBookmark(bookmark) ? "" : "The last viewed position could not be saved.");
  };
  const savedViews = useRef<Record<string, { search: Search; sort?: GameSort; offset: number }>>({});
  const [openingGame, setOpeningGame] = useState<string | null>(null);
  const navigationRequest = useRef(0);
  const gameRequest = useRef(0),
    gamePanel = useRef<HTMLElement>(null),
    revealGame = useRef<GameTree | null>(null);
  const library = libraries.find((l) => l.id === active),
    node = ws.tree.nodes[ws.current];
  const referenceDatabase = isReferenceDatabase(library);
  const databases = libraries.filter(item => !item.study);
  const sidebarDatabases = [...databases].sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)));
  const installedLumbras = databases.find(item => item.referencePack?.id === "lumbras-masters-history" && item.referencePack.complete);
  const lumbras = databases.filter(item => item.lumbras?.sha256).sort((a, b) => b.lumbras!.year - a.lumbras!.year)[0]
    ?? installedLumbras ?? databases.find(item => item.count > 0 && !item.referencePack && !item.lumbras && /lumbra/i.test(item.name));
  const studies = libraries.filter(item => item.study);
  const reportLibrary = databases.find(item => item.id === active) || databases[0];
  const shownStudies = studies.filter(study => repertoireSide === "all" || repertoireSides[study.id] === repertoireSide);
  const [preparationDatabaseId, setPreparationDatabaseId] = useState("");
  const libraryForPreparation = databases.find(item => item.id === preparationDatabaseId) || reportLibrary;
  const browsedStudy = shownStudies.find(study => study.id === active);
  const foldersByName = new Map<string, Library[]>();
  if (view === "library" && libraryView === "collections") {
    for (const item of databases) {
      const folder = folders[item.id] || "";
      const items = foldersByName.get(folder) || [];
      items.push(item);
      foldersByName.set(folder, items);
    }
  }
  const saveDestination = library?.study ? library : workingDatabase(libraries, workingDatabaseId, active);
  const saveDestinationName = saveDestination?.name || "Work";
  const redirectsSave = saveDestination?.id !== active;
  const positionTitle = library?.study ? chapterName(ws.tree, "Untitled chapter") : chapterName(ws.tree);
  const chapterStatus = !ws.record ? "Unsaved draft" : ws.dirty ? "Unsaved changes" : "Saved in this browser";
  const gameDetails = [ws.tree.headers.Site, ws.tree.headers.Date, ws.tree.headers.ECO]
    .filter(value => value && /[^?.]/.test(value)).join(" · ");
  useEffect(() => {
    if (!loading && workingDatabaseId && !libraries.some((l) => l.id === workingDatabaseId && !isReferenceDatabase(l))) chooseWorkingDatabase("");
  }, [libraries, loading, workingDatabaseId]);
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === "freebase.workingDatabase") setWorkingDatabaseId(event.newValue || ""); };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  const boardPosition = useMemo(() => chessAt(ws.tree, ws.current), [ws.tree, ws.current]);
  const refresh = async () => {
    setLibraries(await db.request("libraries"));
    setRevision((v) => v + 1);
  };
  const handleError = (e: unknown) => {
    setError(errorText(e));
    setNotice("");
  };
  useEffect(() => {
    if (!sharedLibrary) return;
    const reloadLibraries = () => void refresh().catch(handleError);
    const channel = new BroadcastChannel("freebase-reference");
    channel.addEventListener("message", reloadLibraries);
    window.addEventListener("focus", reloadLibraries);
    return () => {
      channel.close();
      window.removeEventListener("focus", reloadLibraries);
    };
  }, []);
  const prepareQuery = () => {
    // Change the page label and its loading state together; never pair a new
    // page number/sort direction with rows from the preceding request.
    setQueryPending(true);
    setRows([]);
  };
  const update = useCallback(
    (fn: (ws: Workspace) => Workspace, remember = true) =>
      setWorkspaces((all) => {
        const before = all[activeRef.current] || fresh();
        const after = fn(before);
        return { ...all, [activeRef.current]: remember ? rememberEdit(before, after, editHistoryRef.current) : after };
      }),
    [],
  );
  useEffect(() => {
    if (!chesswizard) return;
    const read = () => {
      const shown = wsRef.current, source = libraries.find(item => item.id === activeRef.current);
      bridgeEvent("freechess:mcp-position", boardContext(shown.tree, shown.current, source?.study ? source.name : undefined));
    };
    const ready = (event: Event) => {
      setCoachAvailable(true);
      if (!(event instanceof CustomEvent) || typeof event.detail !== "string") return;
      try {
        const capabilities = JSON.parse(event.detail);
        if (capabilities?.explain === true) setCoachCanExplain(true);
      }
      catch { /* Older extensions expose the repertoire builder. */ }
    };
    const progress = async (event: Event) => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== "string" || event.detail.length > 600_000) return;
      const run = buildRequest.current;
      if (!run) return;
      try {
        const result = JSON.parse(event.detail);
        if (result.id !== run.id) return;
        setBuildStatus(String(result.status).slice(0, 240));
        if (!result.done) return;
        if (typeof result.pgn === "string" && result.pgn) {
          const {library, snapshot} = run;
          const branch = parseGame(result.pgn);
          if (chessAt(branch, 0).fen() !== chessAt(snapshot.tree, snapshot.current).fen())
            throw new Error("The returned analysis starts from a different position.");
          const tree = mergeAnalyses(snapshot, [branch]).tree;
          const saved = library.study ? await db.request<GameRecord>("save", {db: library.id, pgn: serializeGame(tree),
            id: snapshot.record?.id, revision: snapshot.record?.revision}) : undefined;
          setWorkspaces(all => {
            const before = all[library.id] ?? snapshot;
            if (before.tree !== snapshot.tree || before.record?.id !== snapshot.record?.id) return all;
            const after = saved ? {...before, tree, record: saved, cleanTree: tree, dirty: false} : {...before, tree, dirty: true};
            return {...all, [library.id]: rememberEdit(before, after, editHistoryRef.current)};
          });
          if (saved) await refresh();
          setBuildStatus((saved ? "Saved annotated lines in this chapter. " : "Added annotated lines to the board. Save game or add to a study to keep them. ") + String(result.status).slice(0, 160));
        }
        buildRequest.current = undefined;
        setJob(false);
      } catch (cause) {
        buildRequest.current = undefined;
        handleError(cause);
        setBuildStatus("Could not save this build.");
        setJob(false);
      }
    };
    const explained = (event: Event) => {
      const run = explainRequest.current;
      if (!run || !(event instanceof CustomEvent) || typeof event.detail !== "string" || event.detail.length > 30_000) return;
      let result;
      try { result = JSON.parse(event.detail); } catch { return; }
      if (result?.id !== run.id) return;
      setBuildStatus(typeof result.status === "string" ? result.status.slice(0, 240) : "");
      if (result.done) {
        explainRequest.current = undefined;
        setJob(false);
      }
      const answer = result.explanation;
      if (!answer || typeof answer.evaluation !== "string" || typeof answer.line !== "string" || typeof answer.summary !== "string" || !Array.isArray(answer.lessons)) return;
      setCoachExplanation({fen: run.fen, evaluation: answer.evaluation, line: answer.line, summary: answer.summary,
        lessons: answer.lessons.filter((lesson: unknown) => lesson && typeof lesson === "object" &&
          "title" in lesson && typeof lesson.title === "string" && "text" in lesson && typeof lesson.text === "string").slice(0, 8)});
    };
    document.addEventListener("freechess:mcp-read-position", read);
    document.addEventListener("freechess:repertoire-ready", ready);
    document.addEventListener("freechess:repertoire-result", progress);
    document.addEventListener("freechess:explain-result", explained);
    bridgeEvent("freechess:repertoire-probe");
    return () => {
      document.removeEventListener("freechess:mcp-read-position", read);
      document.removeEventListener("freechess:repertoire-ready", ready);
      document.removeEventListener("freechess:repertoire-result", progress);
      document.removeEventListener("freechess:explain-result", explained);
    };
  }, [chesswizard, libraries]);

  function buildRepertoire(side: "w" | "b") {
    if (!library || !coachAvailable || job || saving || boardPosition.isGameOver()) return;
    const snapshot = wsRef.current;
    const id = crypto.randomUUID();
    buildRequest.current = {id, library, snapshot};
    setAutoplay(false);
    setPlay(null);
    setError("");
    setJob(true);
    setBuildStatus(`Starting a build ${buildPositionLabel(snapshot.tree, snapshot.current)}…`);
    bridgeEvent("freechess:repertoire-start", {id, side,
      position: boardContext(snapshot.tree, snapshot.current, library.study ? library.name : undefined)});
  }

  function explainPosition() {
    if (!coachCanExplain || job || saving || boardPosition.isGameOver()) return;
    const snapshot = wsRef.current;
    const id = crypto.randomUUID();
    const position = boardContext(snapshot.tree, snapshot.current);
    explainRequest.current = {id, fen: position.fen};
    setCoachExplanation(undefined);
    setAutoplay(false);
    setPlay(null);
    setError("");
    setJob(true);
    setBuildStatus("Starting analysis…");
    bridgeEvent("freechess:explain-start", {id, position});
  }

  async function addChapter() {
    if (!chapterDraft || !chapterDraft.name.trim() || job || saving) return;
    const study = libraries.find(item => item.study && item.id === chapterDraft.study);
    if (!study) return;
    if (study.id !== activeRef.current && workspaces[study.id]?.dirty) {
      handleError(new Error("Save the open chapter in this study before adding another."));
      return;
    }
    const source = wsRef.current;
    const tree = {...source.tree, headers: {...source.tree.headers, ChapterName: chapterDraft.name.trim()}};
    setJob(true);
    setError("");
    try {
      const record = await db.request<GameRecord>("save", {db: study.id, pgn: serializeGame(tree)});
      changeDb(study.id);
      setWorkspaces(all => ({...all, [study.id]: {...source, tree, record, cleanTree: tree, dirty: false, undo: [], redo: []}}));
      setChapterDraft(undefined);
      setBuildStatus("");
      await refresh();
      setNotice(`Added “${tree.headers.ChapterName}” to “${study.name}”.`);
    } catch (cause) { handleError(cause); }
    finally { setJob(false); }
  }

  const undoEdit = (direction: "undo" | "redo") => {
    if (job) return;
    setPlay(null);
    update((w) => restoreEdit(w, direction, editHistoryRef.current), false);
  };
  const annotate = useCallback((kind: AnnotationKind, nag: number, toggle = false) => {
    if (job || wsRef.current.current === 0) return;
    setAutoplay(false);
    setPlay(null);
    update((w) => {
      const tree = structuredClone(w.tree);
      const node = tree.nodes[w.current];
      node.nags = replaceAnnotation(node.nags, kind, toggle && node.nags.includes(nag) ? 0 : nag);
      return { ...w, tree, dirty: true };
    });
  }, [job, update]);
  const changeTree = (action: TreeEdit) => {
    if (job) return;
    setPlay(null);
    update((w) => ({ ...w, ...editTree(w, action), dirty: true }));
  };
  const select = useCallback(
    (id: number, automatic = false) => {
      if (!automatic) { cancelStartupResume(); setAutoplay(false); }
      setPlay(null);
      update((w) => {
        const preferred = { ...w.preferred };
        let cursor = id;
        while (w.tree.nodes[cursor].parent !== null) {
          const parent = w.tree.nodes[cursor].parent!;
          preferred[parent] = cursor;
          cursor = parent;
        }
        return { ...w, current: id, preferred };
      });
    },
    [update],
  );
  const back = useCallback(() => {
    const w = wsRef.current;
    select(w.tree.nodes[w.current].parent ?? 0);
  }, [select]);
  const next = useCallback(() => {
    const w = wsRef.current;
    const n = w.tree.nodes[w.current];
    select(w.preferred[n.id] ?? n.children[0] ?? w.current);
  }, [select]);
  useEffect(() => {
    const host = boardColumn.current;
    if (!host || !wheelReplay) return;
    let distance = 0, last = -Infinity, direction = 0;
    const wheel = (event: WheelEvent) => {
      if (dialog || play || job || openingGame || document.querySelector('[role="dialog"]') ||
          event.ctrlKey || event.metaKey || event.altKey || !event.deltaY ||
          Math.abs(event.deltaX) > Math.abs(event.deltaY) || !(event.target as HTMLElement).closest(".fb-board")) return;
      event.preventDefault();
      const sign = Math.sign(event.deltaY);
      if (direction !== sign || performance.now() - last > 400) distance = 0;
      direction = sign;
      distance += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1);
      if (Math.abs(distance) < 35 || performance.now() - last < 120) return;
      distance = 0; last = performance.now();
      if (sign > 0) next(); else back();
    };
    host.addEventListener("wheel", wheel, { passive: false });
    return () => host.removeEventListener("wheel", wheel);
  }, [wheelReplay, dialog, play, job, openingGame, next, back]);
  // Replay follows the chosen variation. Editing, switching games or starting
  // another workflow cancels it; returning to the tab never resumes it silently.
  useEffect(() => { setAutoplay(false); }, [ws.tree, active, dialog, play, job, openingGame]);
  useEffect(() => {
    const pause = () => { if (document.hidden) setAutoplay(false); };
    document.addEventListener("visibilitychange", pause);
    return () => document.removeEventListener("visibilitychange", pause);
  }, []);
  useEffect(() => {
    if (!autoplay || dialog || play || job || openingGame) return;
    const target = ws.preferred[ws.current] ?? node.children[0];
    if (target === undefined) { setAutoplay(false); return; }
    const timer = setTimeout(() => select(target, true), replaySeconds * 1000);
    return () => clearTimeout(timer);
  }, [autoplay, dialog, play, job, openingGame, ws.current, ws.preferred, node, replaySeconds, select]);
  const end = () => {
    const w = wsRef.current;
    let id = w.current;
    while (w.tree.nodes[id].children.length)
      id = w.preferred[id] ?? w.tree.nodes[id].children[0];
    select(id);
  };
  function switchView(next: WorkspaceView) {
    if (next !== "board") {
      if (view === "board") boardCollection.current = activeRef.current;
      setAutoplay(false);
    }
    if (next === "library") setLibraryView("games");
    setMobileMenu(false);
    if (view !== next) setPreviewId("");
    setView(next);
  }
  function navigateWorkspace(next: WorkspaceView) {
    if (next === "board") {
      if (view !== "board" && libraries.some(item => item.id === boardCollection.current))
        changeDb(boardCollection.current);
    } else if (next === "library" && library?.study && databases.length) changeDb(databases[0].id);
    else if (next === "repertoire" && !library?.study && shownStudies.length) changeDb(shownStudies[0].id);
    if (next === "preparation" && !preparationDatabaseId && reportLibrary) setPreparationDatabaseId(reportLibrary.id);
    if (next === "repertoire" && next !== view) setFilter({});
    switchView(next);
  }
  function openCollection(id: string, next: "library" | "repertoire") {
    if (buildRequest.current) return;
    changeDb(id);
    setPreviewId("");
    if (next === "repertoire") setFilter({});
    switchView(next);
  }
  function openAllDatabases() {
    switchView("library");
    setLibraryView("collections");
  }
  function openDownloads() {
    switchView("library");
    setLibraryView("downloads");
  }
  function filterRepertoire(side: RepertoireSide | "all") {
    setRepertoireSide(side);
    setPreviewId("");
    const available = studies.filter(study => side === "all" || repertoireSides[study.id] === side);
    if (!available.some(study => study.id === active) && available.length) {
      changeDb(available[0].id);
      setFilter({});
    }
  }
  function togglePin(id: string) {
    setPins(all => all.includes(id) ? all.filter(pin => pin !== id) : [...all, id]);
  }
  function createCollection(study: boolean, forSave = false) {
    setNewStudy(study);
    setNewDbForSave(forSave);
    setTitle("");
    setDialog("newCollection");
  }
  function openDatabaseImport(provider: OnlineProvider) {
    setOnlineError("");
    setOnlineCount(String(gameSources[provider].defaultCount));
    setDialog(provider);
  }
  function startGame() {
    cancelStartupResume();
    if (!safeLeave()) return;
    const side = repertoireSides[activeRef.current];
    if (library?.study && side) setOrientation(side);
    update(() => fresh(), false);
    setPlay(null);
    setError("");
    setNotice("");
    setBuildStatus("");
    switchView("board");
  }
  function copyToStudy() {
    const study = library?.study ? library : libraries.find(item => item.study);
    if (!study) return;
    setChapterDraft({name: chapterName(wsRef.current.tree, ""), study: study.id});
  }
  const safeLeave = () =>
    !wsRef.current.dirty ||
    window.confirm(`This ${library?.study ? "chapter" : "game"} has unsaved edits. Discard these edits?`);
  const changeDb = (id: string) => {
    requestedCollection.current = id;
    if (id === activeRef.current) return;
    setPreviewId("");
    if (!buildRequest.current) setBuildStatus("");
    cancelStartupResume();
    savedViews.current[activeRef.current] = { search, sort, offset };
    const view = savedViews.current[id];
    prepareQuery();
    gameRequest.current++;
    setOpeningGame(null);
    setActive(id);
    setSearch(view?.search || {});
    setSort(view?.sort);
    setRows([]);
    setOffset(view?.offset || 0);
    setSelected(new Set());
    setPlay(null);
  };
  async function deleteDatabase(library: Library) {
    if (job || loading) return;
    const unsaved = workspaces[library.id]?.dirty
      ? "\nUnsaved edits in this database will also be discarded."
      : "";
    if (!window.confirm(
      `Delete database “${library.name}” and its ${library.count.toLocaleString()} saved games from this browser?${unsaved}\n\nThis cannot be undone. Your original PGN and ChessBase files will not be deleted.`,
    )) return;
    setJob(true);
    setError("");
    setNotice("");
    setProgress({ message: `Deleting “${library.name}”…` });
    try {
      const remove = () => db.request("deleteDatabase", { db: library.id });
      if (library.lumbras && navigator.locks) {
        disableLumbrasDownload();
        await navigator.locks.request(lumbrasImportLock, remove);
      } else await remove();
      if (library.twic) disableTwicDownload();
      let remaining = await db.request<Library[]>("libraries");
      if (!remaining.length)
        remaining = [await db.request<Library>("create", { name: "My games" })];
      setLibraries(remaining);
      setPins(all => all.filter(id => id !== library.id));
      setFolders(({[library.id]: removed, ...remainingFolders}) => remainingFolders);
      setRepertoireSides(({[library.id]: removed, ...remainingSides}) => remainingSides);
      setWorkspaces((all) => {
        const next = { ...all };
        delete next[library.id];
        return next;
      });
      if (activeRef.current === library.id) {
        changeDb(remaining[0].id);
        setCount(0);
        setStats(null);
        setTreeResult({ moves: [], total: 0 });
        setImportReport(null);
      }
      setReference((id) => id === library.id ? "" : id);
      setRevision((v) => v + 1);
      setNotice(`Deleted “${library.name}” from this browser.`);
    } catch (e) {
      handleError(e);
    } finally {
      setJob(false);
      setProgress(null);
    }
  }
  useEffect(() => {
    let disposed = false;
    (async () => {
      let libs: Library[] = await db.request("libraries");
      if (!libs.length)
        libs = [await db.request("create", { name: "My games" })];
      if (disposed) return;
      setLibraries(libs);
      try { setRecoverable((await listDrafts()).filter((d) => libs.some((l) => l.id === d.db))); } catch { setRecoveryStatus("Recovery storage is unavailable."); }
      const saved = localStorage.getItem("freebase.active");
      const selectedDb = requestedCollection.current || activeRef.current || libs.find(l => l.id === saved)?.id || libs[0].id;
      // A board/book move can be played while the first IndexedDB read is
      // pending. Carry that provisional workspace into the selected database
      // instead of replacing it with a fresh starting board when loading ends.
      setWorkspaces((all) => {
        if (!all[""]) return all;
        const next = { ...all, [selectedDb]: all[selectedDb] || all[""] };
        delete next[""];
        return next;
      });
      setActive(current => requestedCollection.current || current || selectedDb);
      const bookmark = bookmarkRef.current;
      if (bookmark?.db === selectedDb && !startupInteraction.current)
        await resumeGame(bookmark);
      if (disposed) return;
      setLoading(false);
    })().catch((e) => {
      handleError(e);
      setLoading(false);
    });
    return () => {
      disposed = true;
    };
  }, []);
  useEffect(() => {
    if (active) localStorage.setItem("freebase.active", active);
  }, [active]);
  useEffect(() => {
    if (loading || openingGame || !active) return;
    writeBookmark(ws.record?.db === active
      ? { db: active, game: ws.record.id, ...bookmarkPosition(ws.tree, ws.current, ws.preferred) }
      : null);
  }, [active, ws.record, ws.tree, ws.current, ws.preferred, loading, openingGame]);
  useEffect(() => {
    if (revealGame.current !== ws.tree) return;
    revealGame.current = null;
    // Game rows can be far below the board on a short screen. Make the newly
    // opened notation visible instead of silently updating above the viewport.
    gamePanel.current?.scrollIntoView({ block: "nearest" });
  }, [ws.tree]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        dialog || view !== "board" ||
        target.closest(
          'input,textarea,select,[contenteditable="true"],[role="dialog"]',
        )
      )
        return;
      if (e.altKey) {
        const digit = e.code.match(/^Digit([1-6])$/);
        if (digit && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat) {
          e.preventDefault();
          annotate("move", Number(digit[1]), true);
        }
        return;
      }
      if (e.metaKey || e.ctrlKey) {
        const k = e.key.toLowerCase();
        if (k === "z" || k === "y") {
          e.preventDefault();
          undoEdit(k === "y" || e.shiftKey ? "redo" : "undo");
        } else if (k === "s") {
          e.preventDefault();
          if (!job) void save();
        }
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        back();
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      }
      if (e.key === "Home") {
        e.preventDefault();
        select(0);
      }
      if (e.key === "End") {
        e.preventDefault();
        end();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [back, next, select, dialog, job, annotate, workingDatabaseId, libraries, view]);
  useEffect(() => {
    // Each window owns different keys. Restoring an older draft never lets this
    // tab overwrite a recovery copy still being edited in another window.
    if (Object.entries(workspaces).some(([database, w]) => w.dirty && draftTrees.current[database] !== w.tree))
      setRecoveryStatus("Saving recovery copy…");
    const timer = setTimeout(() => {
      for (const [database, w] of Object.entries(workspaces)) {
        const oldId = draftIds.current[database];
        if (!w.dirty) {
          if (oldId) {
            delete draftIds.current[database]; delete draftTrees.current[database];
            draftQueue.current = draftQueue.current.then(() => removeDraft(oldId)).catch(() => {});
          }
          continue;
        }
        if (draftTrees.current[database] === w.tree) continue;
        const id = oldId || (draftIds.current[database] = crypto.randomUUID());
        const draft: Draft = { id, db: database, updated: Date.now(), pgn: serializeGame(w.tree),
          path: pathTo(w.tree, w.current).map((n) => n.uci),
          record: w.record ? { id: w.record.id, revision: w.record.revision } : undefined,
          label: libraries.some(item => item.id === database && item.study)
            ? chapterName(w.tree, "Untitled chapter") : `${w.tree.headers.White} – ${w.tree.headers.Black}` };
        draftTrees.current[database] = w.tree;
        draftQueue.current = draftQueue.current.then(() => saveDraft(draft)).then(() => {
          // An older queued write can complete after another edit. Only the
          // copy of the currently displayed tree may report that it is saved.
          if (activeRef.current === database && wsRef.current.tree === w.tree && wsRef.current.dirty)
            setRecoveryStatus("Recovery copy saved");
        }).catch(() => {
          if (draftTrees.current[database] === w.tree) delete draftTrees.current[database];
          if (activeRef.current === database && wsRef.current.tree === w.tree)
            setRecoveryStatus("Recovery copy could not be saved. Use Save game or export PGN.");
        });
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [workspaces, libraries]);
  async function restoreDraft(draft: Draft) {
    cancelStartupResume();
    if (!safeLeave()) return;
    try {
      const tree = parseGame(draft.pgn);
      let record = draft.record ? await db.request<GameRecord | undefined>("get", { id: draft.record.id }) : undefined;
      const changed = !!draft.record && (!record || record.revision !== draft.record.revision || record.db !== draft.db);
      if (changed) record = undefined;
      let current = 0;
      const preferred: Record<number, number> = {};
      for (const uci of draft.path) {
        const child = tree.nodes[current].children.find((id) => tree.nodes[id].uci === uci);
        if (child === undefined) break;
        preferred[current] = child; current = child;
      }
      // Save our copy before retiring the old one, even if this tab closes immediately.
      const id = crypto.randomUUID();
      const copy = { ...draft, id, updated: Date.now(), record: record ? { id: record.id, revision: record.revision } : undefined };
      await saveDraft(copy);
      await removeDraft(draft.id, draft.updated);
      draftIds.current[draft.db] = id;
      draftTrees.current[draft.db] = tree;
      setWorkspaces((all) => ({ ...all, [draft.db]: { tree, current, preferred, record: record || null, dirty: true, cleanTree: record ? parseGame(record.pgn) : undefined } }));
      setRecoverable((all) => all.filter((d) => d.id !== draft.id));
      setNotice(changed ? "Recovered as a new game because the saved game changed. Your saved version is untouched." : "Unsaved analysis recovered. Save game when ready.");
    } catch (e) { handleError(e); }
  }
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (job || Object.values(workspaces).some((w) => w.dirty)) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", before);
    return () => window.removeEventListener("beforeunload", before);
  }, [job, workspaces]);
  useEffect(() => {
    if (!active) return;
    let live = true;
    let cancelQuery: (() => void) | undefined;
    setQueryPending(true);
    setQueryError("");
    setQueryProgress(null);
    setRows([]);
    const timer = setTimeout(() => {
      const request = db.request<{ rows: Row[]; count: number }>("query", { db: active, search, sort, offset, limit: 50 }, (p) => { if (live) setQueryProgress(p); });
      cancelQuery = request.cancel;
      request
        .then((r) => {
          if (live) {
            setRows(r.rows);
            setCount(r.count);
          }
        })
        .catch((e) => {
          if (live) {
            setQueryError(errorText(e));
            setCount(0);
          }
        })
        .finally(() => {
          if (live) setQueryPending(false);
        });
    }, 120);
    return () => {
      live = false;
      clearTimeout(timer);
      cancelQuery?.();
    };
  }, [active, search, sort, offset, revision]);
  useEffect(() => {
    if (view !== "board" || panel !== "tree" || !active) return;
    let live = true;
    let cancelTree: (() => void) | undefined;
    setTreePending(true);
    setTreeResult({ moves: [], total: 0 });
    const timer = setTimeout(
      () => {
        const task = db.request("tree", { db: reference || active, fen: node.fen, search: treeSearch, details: treeDetails });
        cancelTree = task.cancel;
        task.then((r) => {
            if (live) setTreeResult(r);
          })
          .catch((e) => {
            if (live) handleError(e);
          })
          .finally(() => {
            if (live) setTreePending(false);
          });
      },
      140,
    );
    return () => {
      live = false;
      clearTimeout(timer);
      cancelTree?.();
    };
  }, [view, panel, active, reference, node.fen, revision, treeSearch, treeDetails]);
  useEffect(() => {
    setReferenceGames([]);
    if (view !== "board" || panel !== "tree" || treePending || !treeResult.total || !active) return;
    let live = true;
    const task = db.request<{ rows: Row[] }>("query", {
      db: reference || active, limit: 5, offset: 0,
      search: { ...treeSearch, position: node.fen }, sort: { column: "date", direction: "desc" },
    });
    void task.then(result => { if (live) setReferenceGames(result.rows); })
      .catch(error => { if (live) handleError(error); });
    return () => { live = false; task.cancel(); };
  }, [view, panel, treeResult, treePending, active, reference, node.fen, treeSearch]);
  useEffect(() => {
    if (view !== "library" || libraryView === "games" || !inDatabase || !active) return;
    let live = true;
    setStats(null);
    const task = db.request<DatabaseStats>("stats", { db: active, search });
    void task.then(result => { if (live) setStats(result); })
      .catch(error => { if (live) handleError(error); });
    return () => { live = false; task.cancel(); };
  }, [view, libraryView, inDatabase, active, search, revision]);
  useEffect(() => {
    if (
      !play ||
      boardPosition.turn() === play.side ||
      boardPosition.isGameOver()
    )
      return;
    let live = true;
    const engine = new BrowserEngine(play.mode);
    playEngine.current = engine;
    setThinking(true);
    engine
      .play(ws.tree, ws.current, { time: 800, skill: play.skill })
      .then((move) => {
        if (live) makeMove(move);
      })
      .catch((e) => {
        if (live) handleError(e);
      })
      .finally(() => {
        if (live) setThinking(false);
      });
    return () => {
      live = false;
      engine.close();
      setThinking(false);
    };
  }, [play, node.fen]);
  function makeMove(move: string) {
    cancelStartupResume();
    if (job) return;
    try {
      update((w) => {
        const tree = structuredClone(w.tree);
        const before = tree.nodes.length;
        const current = playMove(tree, w.current, move);
        return {
          ...w,
          tree,
          current,
          dirty: w.dirty || tree.nodes.length !== before,
          preferred: { ...w.preferred, [w.current]: current },
        };
      });
    } catch (e) {
      handleError(e);
    }
  }
  const engineOriginNode = (origin: EngineOrigin, tree: GameTree) => {
    if (tree.nodes[0].fen !== origin.tree.nodes[0].fen) return -1;
    let at = 0;
    for (const n of pathTo(origin.tree, origin.current)) {
      const child = tree.nodes[at].children.find((id) => tree.nodes[id].uci === n.uci && tree.nodes[id].san === n.san);
      if (child === undefined) return -1;
      at = child;
    }
    return at;
  };
  const returnToEnginePosition = (origin: EngineOrigin) => {
    const at = engineOriginNode(origin, wsRef.current.tree);
    if (at < 0) { setError("The locked position is no longer in this game. Choose Follow board to analyze the displayed game."); return; }
    select(at);
  };
  const addLine = (moves: string[], origin?: EngineOrigin) => {
    if (job) return;
    const at = origin ? engineOriginNode(origin, wsRef.current.tree) : wsRef.current.current;
    if (at < 0) { setError("The analyzed position is no longer in this game. Choose Follow board before inserting a continuation."); return; }
    update((w) => {
      const tree = structuredClone(w.tree);
      let current = at;
      for (const move of moves) {
        try {
          current = playMove(tree, current, move);
        } catch {
          break;
        }
      }
      return { ...w, tree, current, dirty: true };
    });
  };
  async function loadGame(id: string, openBoard = false, options?: { source?: string; position?: string; node?: number }) {
    if (buildRequest.current) return;
    setBuildStatus("");
    cancelStartupResume();
    const currentDb = activeRef.current;
    const requestedDb = options?.source || currentDb;
    if (requestedDb === currentDb && !safeLeave()) return;
    if (requestedDb !== currentDb && workspaces[requestedDb]?.dirty) {
      handleError(new Error("Save the open game in the reference database before opening another one."));
      return;
    }
    const request = ++gameRequest.current;
    setOpeningGame(id);
    try {
      const g = await db.request<GameRecord | undefined>("get", { id });
      if (request !== gameRequest.current || currentDb !== activeRef.current)
        return;
      if (!g || g.db !== requestedDb)
        throw new Error("This game is no longer available in this database.");
      const useFilters = !options && search.scout;
      const plies = useFilters ? await db.request<number[]>("scoutMatch", { pgn: g.pgn, query: search.scout }) : [];
      if (request !== gameRequest.current || currentDb !== activeRef.current) return;
      const tree = parseGame(g.pgn);
      let patternTarget = 0;
      for (let ply = 0; ply < (plies.at(-1) || 0); ply++) {
        const next = tree.nodes[patternTarget].children[0];
        if (next === undefined) break;
        patternTarget = next;
      }
      const position = options?.position || (!options && search.position);
      const target = options?.node !== undefined ? tree.nodes[options.node]?.id ?? 0 : useFilters ? patternTarget : position
        ? tree.nodes.find(n => positionKey(n.fen) === positionKey(position))?.id || 0
        : 0;
      if (requestedDb !== currentDb) changeDb(requestedDb);
      setRecentGames((all) => ({ ...all, [requestedDb]: [
        { id: g.id, label: `${g.white} – ${g.black} · ${g.date}` },
        ...(all[requestedDb] || []).filter((old) => old.id !== g.id),
      ].slice(0, 20) }));
      revealGame.current = tree;
      setWorkspaces((all) => ({
        ...all,
        [requestedDb]: {
          tree,
          current: target,
          record: g,
          cleanTree: tree,
          dirty: false,
          preferred: {},
        },
      }));
      setPlay(null);
      if (openBoard) {
        const side = repertoireSides[requestedDb] || (libraries.find(item => item.id === requestedDb)?.study && tree.headers.Orientation);
        if (side === "white" || side === "black") setOrientation(side);
        setPanel("notation");
        if (view !== "board") {
          setNotice("");
          switchView("board");
          boardNav.current?.focus();
        }
      }
      return true;
    } catch (e) {
      if (request === gameRequest.current) handleError(e);
    } finally {
      if (request === gameRequest.current) setOpeningGame(null);
    }
  }
  async function resumeGame(bookmark: GameBookmark) {
    const request = ++gameRequest.current;
    setOpeningGame(bookmark.game);
    try {
      const game = await db.request<GameRecord | undefined>("get", { id: bookmark.game });
      // Any interaction during startup takes priority over this delayed read.
      if (request !== gameRequest.current || startupInteraction.current) return;
      if (!game || game.db !== bookmark.db) { writeBookmark(null); return; }
      const tree = parseGame(game.pgn);
      const position = restoreBookmarkPosition(tree, bookmark);
      setWorkspaces((all) => ({ ...all, [bookmark.db]: {
        tree, cleanTree: tree, record: game, current: position.current,
        preferred: position.preferred, dirty: false,
      } }));
      setRecentGames((all) => ({ ...all, [bookmark.db]: [
        { id: game.id, label: `${game.white} – ${game.black} · ${game.date}` },
      ] }));
      revealGame.current = tree;
      if (position.changed) setNotice("The saved line changed. Opened the nearest remaining position.");
    } catch (error) {
      if (request === gameRequest.current && !startupInteraction.current) handleError(error);
    } finally {
      if (request === gameRequest.current) setOpeningGame(null);
    }
  }
  async function navigateGame(direction: NavigationRequest["direction"], index?: number) {
    const database = activeRef.current, requestedGame = gameRequest.current, request = ++navigationRequest.current;
    try {
      const result = await db.request<{ id: string | null; index: number; count: number }>("navigate", { db: database, search, sort, current: wsRef.current.record?.id, direction, index });
      if (database !== activeRef.current || requestedGame !== gameRequest.current || request !== navigationRequest.current) return;
      if (!result.id) { setNotice("No further game in the current results."); return; }
      if (await loadGame(result.id, true)) {
        const page = Math.floor(result.index / 50) * 50;
        if (page !== offset) { prepareQuery(); setOffset(page); }
      }
    } catch (e) { handleError(e); }
  }
  async function writeDestination(sourceId: string): Promise<Library> {
    const current: Library[] = await db.request("libraries");
    const source = current.find(l => l.id === sourceId);
    if (!source) throw new Error("The source database is no longer available.");
    if (source.study && !isReferenceDatabase(source)) return source;
    if (workingDatabaseId && !current.some(l => l.id === workingDatabaseId && !isReferenceDatabase(l))) {
      setLibraries(current);
      throw new Error("The selected working database is no longer writable. Choose another Save to destination.");
    }
    const destination = workingDatabase(current, workingDatabaseId, sourceId)
      || await db.request<Library>("create", { name: "Work" });
    setLibraries(current.some(l => l.id === destination.id) ? current : [...current, destination]);
    chooseWorkingDatabase(destination.id);
    return destination;
  }
  async function save({ copy = false, replaceReference = false, name, studyId }: {
    copy?: boolean; replaceReference?: boolean; name?: string; studyId?: string;
  } = {}) {
    if (savingRef.current || job || !activeRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    cancelStartupResume();
    setError("");
    try {
      const w = wsRef.current;
      const sourceId = activeRef.current;
      if (replaceReference && !w.record) throw new Error("Open an existing reference game to replace it.");
      const destination = replaceReference ? library! : await writeDestination(sourceId);
      const dbId = destination.id;
      const redirected = dbId !== sourceId;
      if (studyId && dbId !== studyId) throw new Error("The save destination changed. Reopen Save chapter to check the destination.");
      if (destination.study && (copy || redirected || !w.record) && !name) {
        setChapterSave({ study: destination, copy });
        setTitle(chapterName(w.tree, ""));
        setDialog("saveChapter");
        return false;
      }
      const tree = name ? { ...w.tree, headers: { ...w.tree.headers, ChapterName: name } } : w.tree;
      const saved: GameRecord = await db.request("save", {
        db: dbId,
        pgn: serializeGame(tree),
        id: copy || redirected ? undefined : w.record?.id,
        revision: w.record?.revision,
        replaceReference,
      });
      setWorkspaces((all) => {
        if (redirected) return all; // Preserve both open editors, including unsaved work.
        const now = all[dbId] || w;
        if (now.record?.id !== w.record?.id) return all;
        const dirty = now.tree !== w.tree;
        return {
          ...all,
          [dbId]: { ...now, tree: dirty ? now.tree : tree, record: saved, cleanTree: tree, dirty },
        };
      });
      await refresh();
      setNotice(destination.study ? `Saved “${chapterName(tree, "Untitled chapter")}” in “${destination.name}”.`
        : redirected ? `Saved a copy in “${destination.name}”.`
        : replaceReference ? "Reference game replaced." : copy ? "Saved a new copy." : "Game saved in this browser.");
      return true;
    } catch (e) {
      handleError(e);
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }
  async function runImport(
    files?: File[],
    pgn?: string,
    targetDb?: string,
  ) {
    setError("");
    setImportReport(null);
    setProgress({ message: "Opening files locally…" });
    setJob(true);
    let conversionNote = "";
    let epdReport: EpdConversion | undefined;
    try {
      const destination = targetDb ? undefined : await writeDestination(activeRef.current);
      const redirectedName = destination && destination.id !== activeRef.current ? destination.name : undefined;
      targetDb ||= destination!.id;
      if (destination && targetDb !== activeRef.current) changeDb(targetDb);
      if (files?.some((file) => /\.epd$/i.test(file.name))) {
        const conversion = convertEpd(files, setProgress);
        cancelRef.current = conversion.cancel;
        epdReport = await conversion;
        files = epdReport.files;
      }
      if (files?.some((f) => /\.(cbh|cbv|cbz)$/i.test(f.name))) {
        const conversion = convertChessBase(files.filter((file) => /\.(cbh|cbg|cbp|cbt|cba|cbv|cbz)$/i.test(file.name)), setProgress);
        cancelRef.current = conversion.cancel;
        const converted = await conversion;
        // Keep other selected text databases; converting a CBV must not silently
        // discard accompanying PGN/EPD studies from the same file selection.
        files = [converted.file, ...files.filter((file) => !/\.(cbh|cbg|cbp|cbt|cba|cbv|cbz)$/i.test(file.name))];
        pgn = undefined;
        conversionNote = converted.warning;
      }
      let lastRefresh = -Infinity;
      let partialRefresh: Promise<void> | undefined;
      const task = db.request(
        "import",
        { db: targetDb, files, text: pgn, skipDuplicates: true },
        (p) => {
          setProgress(p);
          // The first committed batch is already usable while indexing continues.
          // Refresh the list, preserving the user's open game and replay cursor.
          if (
            p.message.startsWith("Imported ") &&
            performance.now() - lastRefresh > 5000 &&
            !partialRefresh
          ) {
            lastRefresh = performance.now();
            partialRefresh = refresh()
              .catch(handleError)
              .finally(() => {
                partialRefresh = undefined;
              });
          }
        },
      );
      cancelRef.current = task.cancel;
      const result = await task;
      if (epdReport) {
        result.rejectedCount += epdReport.rejectedCount;
        result.rejected = [...epdReport.rejected, ...result.rejected].slice(0, 100);
      }
      await partialRefresh;
      const conversionIssues = /[1-9]\d* (?:errors|unsupported)/.test(
        conversionNote,
      );
      setImportReport({ ...result, conversionNote, conversionIssues });
      await refresh();
      setNotice(
        `${result.imported} games imported${redirectedName ? ` into “${redirectedName}”` : ""}${result.skipped ? `, ${result.skipped} exact duplicates skipped` : ""}${result.rejectedCount ? `, ${result.rejectedCount} games need review` : ""}${result.cancelled ? " · stopped" : ""}.${conversionIssues ? " Some ChessBase records could not be converted. See the import report." : conversionNote ? " ChessBase metadata is partial. See the import report." : ""}`,
      );
    } catch (e) {
      handleError(e);
      await refresh();
    } finally {
      setJob(false);
      setProgress(null);
      cancelRef.current = null;
    }
  }
  async function openSamples() {
    if (job || loading) return;
    switchView("library");
    try {
      const sampleLibrary: Library = await db.request("create", { name: "Sample games" });
      setLibraries(l => [...l, sampleLibrary]);
      changeDb(sampleLibrary.id);
      await runImport(undefined, DEMO_PGN, sampleLibrary.id);
    } catch (error) { handleError(error); }
  }
  async function openFiles(files: File[]) {
    if (!files.length || loading || job || openingFiles.current) return;
    openingFiles.current = true;
    const controller = new AbortController();
    cancelRef.current = () => controller.abort();
    setJob(true);
    setError("");
    setNotice("");
    setImportReport(null);
    setProgress({ message: "Opening files locally…" });
    try {
      const prepared = await prepareDatabaseFiles(files, controller.signal, setProgress);
      controller.signal.throwIfAborted();
      cancelRef.current = null;
      const lib: Library = await db.request("create", {
        name: prepared.name,
        readOnly: prepared.files.reduce((size, file) => size + file.size, 0) > 5 * 1024 * 1024,
      });
      cancelStartupResume();
      switchView("library");
      setLibraries((l) => [...l, lib]);
      changeDb(lib.id);
      await runImport(prepared.files, undefined, lib.id);
    } catch (e) {
      if (controller.signal.aborted) setNotice("File import stopped.");
      else handleError(e);
    } finally {
      openingFiles.current = false;
      setJob(false);
      setProgress(null);
      cancelRef.current = null;
    }
  }
  async function saveImportedStudy(title: string, file: File, signal: AbortSignal): Promise<SavedStudy> {
    setJob(true);
    setError("");
    setNotice("");
    setImportReport(null);
    let pendingStudy: Library | undefined;
    try {
      const current = await db.request<Library[]>("libraries");
      const existing = new Set(current.filter(item => item.study).map(item => item.name));
      let name = title;
      for (let copy = 2; existing.has(name); copy++) name = title + " (" + copy + ")";
      signal.throwIfAborted();
      const study = await db.request<Library>("create", { name, study: true });
      pendingStudy = study;
      signal.throwIfAborted();
      const task = db.request("import", { db: study.id, files: [file], skipDuplicates: false });
      signal.addEventListener("abort", task.cancel, { once: true });
      const result = await task.finally(() => signal.removeEventListener("abort", task.cancel));
      if (result.cancelled || signal.aborted) throw new DOMException("Import stopped.", "AbortError");
      if (!result.imported) throw new Error(result.rejected[0]?.error || "This study contains no importable chapters.");
      await refresh();
      pendingStudy = undefined;
      return { id: study.id, name, chapters: result.imported, report: result.rejectedCount ? result : undefined };
    } catch (error) {
      if (pendingStudy) {
        await db.request("deleteDatabase", { db: pendingStudy.id });
        await refresh();
      }
      throw error;
    } finally {
      setJob(false);
    }
  }
  async function importCollectionPgn(file?: File) {
    if (!file || job || loading || openingFiles.current) return;
    openingFiles.current = true;
    const controller = new AbortController();
    cancelRef.current = () => controller.abort();
    setProgress({ message: "Importing collection chapters…" });
    try {
      const name = file.name.replace(/\.pgn$/i, "").trim() || "Chess.com collection";
      const study = await saveImportedStudy(name, file, controller.signal);
      openImportedStudy(study);
    } catch (error) {
      if (controller.signal.aborted) setNotice("Collection import stopped.");
      else handleError(error);
    } finally {
      openingFiles.current = false;
      cancelRef.current = null;
      setProgress(null);
    }
  }
  function openImportedStudy(study: SavedStudy) {
    setDialog(null);
    setRepertoireSide("all");
    openCollection(study.id, "repertoire");
    setImportReport(study.report || null);
    const skipped = study.report ? ` ${study.report.rejectedCount} could not be imported. See the import report.` : "";
    setNotice(`Imported ${study.chapters} ${study.chapters === 1 ? "chapter" : "chapters"} into “${study.name}”.${skipped}`);
  }
  async function importOnlineGames(provider: OnlineProvider) {
    if (job) return;
    const source = gameSources[provider];
    let username: string;
    const count = Number(onlineCount);
    try {
      username = source.username(onlineUsers[provider], count);
    } catch (e) {
      setOnlineError(errorText(e));
      return;
    }
    const controller = new AbortController();
    cancelRef.current = () => controller.abort();
    setOnlineUsers((users) => ({ ...users, [provider]: username }));
    setDialog(null);
    switchView("library");
    setJob(true);
    setError("");
    setNotice("");
    setImportReport(null);
    setProgress({ message: `Downloading up to ${count} games from ${username} on ${source.label}…` });
    let created: Library | undefined;
    let importing = false;
    try {
      const { pgn } = await source.download(username, count, controller.signal, (message) => {
        setProgress({ message });
      });
      controller.signal.throwIfAborted();
      setProgress({ message: `Creating your ${source.label} database…` });
      const library = await db.request<Library>("create", { name: `${source.label} · ${username}` });
      created = library;
      controller.signal.throwIfAborted();
      setLibraries((all) => [...all, library]);
      changeDb(library.id);
      importing = true;
      await runImport(undefined, pgn, library.id);
    } catch (e) {
      // A failed/cancelled download must not leave an empty database behind.
      if (created && !importing) await db.request("deleteDatabase", { db: created.id }).catch(handleError);
      if (controller.signal.aborted) setNotice(`${source.label} import cancelled.`);
      else handleError(e);
    } finally {
      if (!importing) {
        setJob(false);
        setProgress(null);
        cancelRef.current = null;
      }
    }
  }
  async function rebuildPositionIndex() {
    setError("");
    setJob(true);
    setProgress({ message: "Rebuilding position index…" });
    try {
      const task = db.request(
        "reindex",
        { db: activeRef.current },
        setProgress,
      );
      cancelRef.current = task.cancel;
      const result = await task;
      await refresh();
      setNotice(
        `${result.indexed} games indexed${result.cancelled ? " · stopped; completed batches are saved" : ""}.`,
      );
    } catch (e) {
      handleError(e);
    } finally {
      setJob(false);
      setProgress(null);
      cancelRef.current = null;
    }
  }
  async function exportGames(
    scope: "all" | "filter" | "selection" | "current",
  ) {
    try {
      const blob =
        scope === "current"
          ? new Blob([serializeGame(ws.tree)], {
              type: "application/x-chess-pgn",
            })
          : await db.request<Blob>("export", {
              db: active,
              search: scope === "filter" ? search : {},
              sort,
              ids: scope === "selection" ? [...selected] : undefined,
            });
      download(
        blob,
        (scope === "current" ? "game" : library?.name || "database") + ".pgn",
      );
    } catch (e) {
      handleError(e);
    }
  }
  async function copyGames(scope: "current" | "selection" | "line") {
    if (copying) return;
    setCopying(true);
    try {
      const ids = scope === "selection" ? [...selected] : [];
      const pgn = ids.length
        ? await (await db.request<Blob>("export", { db: active, ids, sort })).text()
        : serializeGame(scope === "line" ? lineToPosition(wsRef.current.tree, wsRef.current.current) : wsRef.current.tree);
      const count = ids.length || 1;
      setClipboard({ pgn, count });
      let systemClipboard = false;
      try {
        await navigator.clipboard.writeText(pgn);
        systemClipboard = true;
      } catch {}
      setError("");
      setNotice(
        `Copied ${scope === "line" ? "moves through the displayed position" : count === 1 ? "game" : `${count} games`} ${systemClipboard ? "as PGN" : "within Freebase"}. Select the destination database, then click Paste ${count} ${count === 1 ? "game" : "games"} above the game list.`,
      );
    } catch (e) {
      handleError(e);
    } finally {
      setCopying(false);
    }
  }
  async function mergeSelected() {
    const snapshot = wsRef.current, database = activeRef.current, ids = [...selected];
    if (!ids.length || copying || job) return;
    if (ids.length > 100) { setError("Merge up to 100 games at a time. Select a smaller group of related games."); return; }
    setCopying(true);
    try {
      const pgn = await (await db.request<Blob>("export", { db: database, ids, sort })).text();
      if (database !== activeRef.current || snapshot.tree !== wsRef.current.tree || snapshot.current !== wsRef.current.current)
        throw new Error("The displayed game changed while the selected games were loading. Try the merge again from your intended position.");
      const merged = mergeAnalyses(snapshot, splitGames(pgn).map(parseGame));
      update((w) => ({ ...w, ...merged, dirty: true }));
      setError("");
      setNotice(`Merged ${ids.length} selected games into the displayed game. Review the variations, then Save game. Undo restores the original.`);
      document.querySelector(".fb-game")?.scrollIntoView({ block: "start", behavior: "smooth" });
    } catch (e) { handleError(e); }
    finally { setCopying(false); }
  }
  async function editSavedHeaders(scope: HeaderEditScope, change: HeaderChange) {
    const database = activeRef.current, snapshot = wsRef.current;
    if (job) return;
    setDialog(null); setJob(true); setError(""); setNotice(""); setProgress({ message: "Finding games to update…" });
    try {
      const task = db.request<HeaderEditResult>("editHeaders", { db: database, change,
        ids: scope === "selection" ? [...selected] : undefined, search: scope === "filter" ? search : {} }, setProgress);
      cancelRef.current = task.cancel;
      const result = await task;
      setNotice(`${result.cancelled ? "Stopped. " : ""}${result.updated.toLocaleString()} game headers updated${result.cancelled ? "; completed batches are saved" : ` (${result.matched.toLocaleString()} games matched)`}.${snapshot.dirty && result.updated ? " Your unsaved game stays unchanged; reopen its saved copy or save your work as a new game." : ""}`);
    } catch (e) { handleError(e); }
    finally {
      // A stopped or failed job may still have committed earlier batches.
      if (snapshot.record && !snapshot.dirty) {
        try {
          const record = await db.request<GameRecord | undefined>("get", { id: snapshot.record.id });
          if (record && record.revision !== snapshot.record.revision) {
            const tree = parseGame(record.pgn);
            setWorkspaces((all) => {
              const current = all[database];
              if (!current || current.record?.id !== snapshot.record!.id || current.tree !== snapshot.tree || current.dirty) return all;
              return { ...all, [database]: { ...current, record, tree, cleanTree: tree, undo: [], redo: [],
                current: Math.max(0, engineOriginNode({ tree: current.tree, current: current.current }, tree)), preferred: {} } };
            });
          }
        } catch (e) { handleError(e); }
      }
      try { await refresh(); } catch (e) { handleError(e); }
      setSelected(new Set()); setJob(false); setProgress(null); cancelRef.current = null;
    }
  }
  async function createOpeningBook() {
    const database = activeRef.current, selection = [...selected], snapshot = wsRef.current;
    setDialog(null); setJob(true); setError(""); setProgress({ message: "Reading source games…" });
    let cancelled = false;
    let stop: (() => void) | undefined;
    cancelRef.current = () => { cancelled = true; stop?.(); };
    try {
      let source: Blob;
      if (bookScope === "current") source = new Blob([serializeGame(snapshot.tree)]);
      else {
        const task = db.request<Blob>("export", { db: database, search: bookScope === "filter" ? search : {}, ids: bookScope === "selection" ? selection : undefined });
        stop = task.cancel; source = await task;
      }
      if (cancelled) return;
      const task = buildBook(source, bookOptions, (p) => setProgress({ message: p.message, current: p.completed, total: p.total }));
      stop = task.cancel;
      const result = await task;
      if (cancelled) return;
      setBuiltBook(new File([result.blob], (bookName.trim() || "Opening book").replace(/\.bin$/i, "") + ".bin", { type: "application/octet-stream" }));
      setPanel("book");
      setNotice(`Book ready: ${result.positions.toLocaleString()} positions, ${result.moves.toLocaleString()} moves from ${result.games.toLocaleString()} games${result.rejected ? `; ${result.rejected} invalid games skipped` : ""}. Download book keeps a portable Polyglot copy.`);
    } catch (e) { if (!cancelled) handleError(e); }
    finally { if (cancelled) setNotice("Opening book build stopped. Your databases are unchanged."); setJob(false); setProgress(null); cancelRef.current = null; }
  }
  async function startAnalysis() {
    setDialog(null);
    setPlay(null);
    setJob(true);
    setError("");
    const controller = new AbortController();
    cancelRef.current = () => controller.abort();
    const dbId = active;
    const currentSnapshot = structuredClone(ws.tree);
    const currentRecord = ws.record;
    try {
      const destination = await writeDestination(dbId);
      const redirected = destination.id !== dbId;
      const ids: (string | null)[] =
        analysisScope === "current"
          ? [null]
          : analysisScope === "selection"
            ? [...selected]
            : await db.request("ids", { db: dbId, search });
      if (!ids.length) throw new Error("No games selected for analysis.");
      for (
        let index = 0;
        index < ids.length && !controller.signal.aborted;
        index++
      ) {
        let record: GameRecord | null = ids[index]
          ? await db.request("get", { id: ids[index] })
          : currentRecord;
        const snapshot = ids[index] ? parseGame(record!.pgn) : currentSnapshot;
        let displayRecordId = record?.id;
        if (redirected) record = null; // Checkpoints update a new analysis copy.
        const planned = analysisMoves(snapshot, analysisOptions);
        if (!planned.length) {
          if (analysisScope === "current")
            throw new Error(
              "No moves match this analysis range and side. Open a game or adjust the analysis options.",
            );
          continue;
        }
        setProgress({
          message: `Starting game ${index + 1} of ${ids.length}…`,
          current: 0,
          total: planned.length,
        });
        let firstCheckpoint = true;
        await analyzeGame(
          snapshot,
          jobOptions.mode,
          jobOptions.depth,
          controller.signal,
          async (tree, finished, total) => {
            record = await db.request("save", {
              db: destination.id,
              id: record?.id,
              revision: record?.revision,
              pgn: serializeGame(tree),
            });
            const expectedId = displayRecordId,
              savedRecord = record,
              savedTree = structuredClone(tree),
              rememberAnalysis = firstCheckpoint;
            firstCheckpoint = false;
            setWorkspaces((all) => {
              const now = all[dbId] || fresh();
              if (now.record?.id !== expectedId) return all;
              return {
                ...all,
                [dbId]: {
                  ...now,
                  tree: savedTree,
                  cleanTree: redirected ? now.cleanTree : savedTree,
                  ...boundEditHistory(rememberAnalysis ? [...(now.undo || []), { tree: now.tree, current: now.current, preferred: now.preferred }] : now.undo || [], [], editHistoryRef.current),
                  record: redirected ? now.record : savedRecord,
                  dirty: redirected,
                },
              };
            });
            if (!redirected) displayRecordId = record?.id;
            setProgress({
              message: `Game ${index + 1}/${ids.length} · analyzed ${finished} of ${total} moves · saved${redirected ? ` in ${destination.name}` : ""}`,
              current: finished,
              total,
            });
          },
          { ...analysisOptions, timeMs: analysisLimit === "time" ? analysisSeconds * 1000 : undefined },
        );
      }
      setNotice(
        controller.signal.aborted
          ? "Analysis stopped. Completed moves are saved."
          : `Analysis saved${redirected ? ` in “${destination.name}”` : ""}, including scores and alternatives.`,
      );
      await refresh();
    } catch (e) {
      handleError(e);
    } finally {
      setJob(false);
      setProgress(null);
      cancelRef.current = null;
    }
  }
  function editDialog(kind: "comment" | "before" | "fen" | "paste" | "merge") {
    if (!activeRef.current) return;
    cancelStartupResume();
    setText(kind === "comment" ? node.comment : kind === "before" ? node.before : kind === "fen" ? node.fen : "");
    setDialog(kind);
  }
  function applyDialog() {
    cancelStartupResume();
    try {
      if (dialog === "paste") {
        const tree = parseGame(text);
        if (!safeLeave()) return;
        update(() => ({
          tree,
          current: 0,
          record: null,
          dirty: true,
          preferred: {},
        }), false);
        switchView("board");
      }
      if (dialog === "fen") {
        const tree = blankGame(text.trim());
        if (!safeLeave()) return;
        update(() => ({
          tree,
          current: 0,
          record: null,
          dirty: true,
          preferred: {},
        }), false);
      }
      if (dialog === "merge") {
        const sources = splitGames(text);
        if (!sources.length) throw new Error("Paste at least one PGN game to merge.");
        if (sources.length > 100) throw new Error("Merge up to 100 games at a time. Select a smaller group of related games.");
        // Validate the entire group before the React updater: a failure leaves the game untouched.
        const merged = mergeAnalyses(wsRef.current, sources.map(parseGame));
        update((w) => ({ ...w, ...merged, dirty: true }));
      }
      if (dialog === "comment" || dialog === "before")
        update((w) => {
          const tree = structuredClone(w.tree);
          tree.nodes[w.current][dialog === "before" ? "before" : "comment"] = text;
          return { ...w, tree, dirty: true };
        });
      setDialog(null);
    } catch (e) {
      handleError(e);
    }
  }
  const setFilter = (q: Search) => {
    cancelStartupResume();
    prepareQuery();
    setSearch(q);
    setOffset(0);
    setSelected(new Set());
  };
  const collectionSelector = (
          <label className="fb-active-collection">
            <span>{view === "board" ? library?.study ? "Study" : "Game collection" : "Database"}</span>
            <select aria-label="Active collection" value={active} title={library?.name}
              disabled={loading || job || saving} onChange={event => { changeDb(event.target.value); if (view === "library") setLibraryView("games"); }}>
              {!active && <option value="">Opening…</option>}
              {(view === "board" ? [false, true] : [false]).map(study => {
                const group = libraries.filter(item => !!item.study === study);
                return group.length > 0 && <optgroup key={String(study)} label={study ? "Studies" : "Databases"}>
                  {group.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </optgroup>;
              })}
            </select>
          </label>
  );
  const chooseFolder = (item: Library) => {
    const name = window.prompt("Folder name. Leave blank to move the database out of its folder.", folders[item.id] || "");
    if (name !== null) setFolders(all => ({ ...all, [item.id]: name.trim() }));
  };
  const collectionMenu = (item: Library) => <details className="fb-menu fb-collection-menu">
    <summary aria-label={`Actions for ${item.name}`}>⋯</summary>
    <div>
      <button onClick={() => togglePin(item.id)}>{pins.includes(item.id) ? "Unpin database" : "Pin database"}</button>
      <button disabled={job} onClick={() => chooseFolder(item)}>Move to folder…</button>
      <button disabled={job} onClick={() => void deleteDatabase(item)}>Delete database</button>
    </div>
  </details>;
  const content = (
    <div className="fb-app" onClick={(e) => {
      if (!(e.target instanceof Element)) return;
      const button = e.target.closest("button");
      for (const menu of e.currentTarget.querySelectorAll<HTMLDetailsElement>("details.fb-menu[open]"))
        if (button && menu.contains(button) || !menu.contains(e.target)) menu.open = false;
    }} onKeyDown={e => {
      if (e.key !== "Escape" || !(e.target instanceof Element) || e.defaultPrevented) return;
      const menu = e.target.closest<HTMLDetailsElement>("details.fb-menu[open]");
      if (menu) {
        e.preventDefault();
        menu.open = false;
        menu.querySelector("summary")?.focus();
      } else if (mobileMenu) {
        setMobileMenu(false);
        mobileNavToggle.current?.focus();
      }
    }}>
      <div className="fb-mobile-bar">
        <button ref={mobileNavToggle} type="button" aria-expanded={mobileMenu} aria-controls="fb-sidebar" onClick={() => setMobileMenu(!mobileMenu)}>☰ <span>Menu</span></button>
        <strong>Freebase</strong>
      </div>
      <div className="fb-shell" data-view={view} data-collapsed={sidebarCollapsed} data-menu={mobileMenu}>
        {mobileMenu && <button className="fb-menu-shade" aria-label="Close navigation" onClick={() => setMobileMenu(false)}/>}
        <aside id="fb-sidebar" className="fb-sidebar" aria-label="Freebase navigation">
          <div className="fb-brand-row">
            <div className="fb-brand"><span className="fb-brand-mark" aria-hidden="true">♞</span><span>Freebase<small>by ChessWizard</small></span></div>
            <button className="fb-sidebar-toggle" aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed(!sidebarCollapsed)}>{sidebarCollapsed ? "»" : "«"}</button>
          </div>
          <nav ref={workspaceNav} className="fb-workspace-nav" aria-label="Workspace views">
            {workspaceViews.map(item => <button key={item.id} ref={item.id === "board" ? boardNav : undefined}
              aria-current={view === item.id ? "page" : undefined} aria-label={item.label} title={item.label} onClick={() => navigateWorkspace(item.id)}>
              <span className="fb-nav-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span>
            </button>)}
          </nav>
          <div className="fb-sidebar-libraries">
            <div className="fb-sidebar-label">Databases</div>
            <button className="fb-sidebar-link" onClick={openAllDatabases} aria-current={view === "library" && libraryView === "collections" ? "page" : undefined}>All databases</button>
            <button className="fb-sidebar-link" onClick={openDownloads}
              aria-current={view === "library" && libraryView === "downloads" ? "page" : undefined}>Get databases</button>
            {sidebarDatabases.map(item => <button className="fb-sidebar-link fb-saved-db" key={item.id}
              aria-current={view === "library" && inDatabase && active === item.id ? "page" : undefined}
              disabled={!!buildRequest.current} title={item.name} onClick={() => openCollection(item.id, "library")}>
              <span>{item.name}</span><small>{item.count.toLocaleString()}</small>
            </button>)}
          </div>
          <div className="fb-sidebar-footer">
            <OfflineSetup/>
            <a className="fb-sidebar-link" href="https://github.com/sshivaji/freebase" target="_blank" rel="noreferrer">GitHub</a>
            <button className="fb-sidebar-link" onClick={() => { setMobileMenu(false); setDialog("about"); }}>About & help</button>
          </div>
        </aside>
        <main className="fb-workspace">
          <input ref={filesRef} type="file" multiple accept={databaseFileAccept} aria-label="Database files"
            hidden onChange={event => {
              void openFiles([...(event.target.files || [])]);
              event.target.value = "";
            }}/>
          <header className="fb-toolbar">
            <div className="fb-workspace-heading">
              {view === "board" && library?.study && <div className="fb-study-location" aria-label="Current study">
                <span>Study</span>
                <button className="fb-link" disabled={job || saving} title="Browse saved chapters" onClick={() => {
                  if (repertoireSide !== "all" && repertoireSide !== repertoireSides[library.id]) setRepertoireSide("all");
                  openCollection(library.id, "repertoire");
                }}>{library.name}<span aria-hidden="true"> ›</span></button>
              </div>}
              <h1>{view === "board" ? positionTitle : view === "repertoire" ? "Repertoire" : view === "preparation" ? "Preparation" : libraryView === "collections" ? "All databases" : libraryView === "downloads" ? "Get databases" : library?.name || "Library"}</h1>
              {view === "board" && <span className="fb-muted">
                {library?.study ? chapterStatus : <>{saveDestination && `Save to ${saveDestination.name}`}{ws.dirty ? " · Unsaved edits" : ""}</>}
              </span>}
              {view === "library" && inDatabase && library && <span className="fb-muted">
                {library.count.toLocaleString()} {library.study ? "chapters" : "games"}{referenceDatabase ? " · Reference database" : ""}
              </span>}
            </div>
            {view === "board" && <div className="fb-actions">
              <button disabled={!active || job} onClick={startGame}>{library?.study ? "New chapter" : "New game"}</button>
              {!library?.study && studies.length > 0 && <button disabled={job || saving} onClick={copyToStudy}>Add to study…</button>}
              <details className="fb-menu fb-workspace-menu">
                <summary>More</summary>
                <div>
                  {collectionSelector}
                  <button onClick={openDownloads}>Get databases</button>
                  <button disabled={!active || job} onClick={() => editDialog("paste")}>Paste PGN</button>
                  <button disabled={job || loading} onClick={openSamples}>Try sample games</button>
                  <hr />
                  <button disabled={!active || job} onClick={() => editDialog("fen")}>Set position</button>
                  <button disabled={!active || job} onClick={() => { cancelStartupResume(); setDialog("headers"); }}>{library?.study ? "Edit chapter information" : "Edit game information"}</button>
                  <button disabled={!active || job || !!play || !node.children.length} onClick={() => setDialog("training")}>Practice game</button>
                  <hr />
                  <button disabled={!active || job || copying} onClick={() => copyGames("current")}>Copy game</button>
                  <button disabled={copying || !ws.current} onClick={() => copyGames("line")}>Copy previous moves</button>
                  <button onClick={() => {
                    void navigator.clipboard.writeText(node.fen).then(() => setNotice("Position copied as FEN.")).catch(handleError);
                  }}>Copy FEN</button>
                  <button onClick={() => download(new Blob([positionEpd(ws.tree, ws.current)], { type: "text/plain" }), "position.epd")}>Export position as EPD</button>
                  <button onClick={() => setDialog("print")}>Print game / Export diagram…</button>
                  <hr />
                  {!library?.study && <label className="fb-menu-setting">Save to
                    <select aria-label="Save to database" value={saveDestination?.id || ""} disabled={job || saving || !active} onChange={event => {
                  if (event.target.value === "new") {
                    event.target.closest("details")?.removeAttribute("open");
                    createCollection(false, true);
                  } else chooseWorkingDatabase(event.target.value);
                    }}>
                  {!saveDestination && <option value="">Work</option>}
                  {libraries.filter(item => !isReferenceDatabase(item)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                  <option value="new">New database…</option>
                    </select>
                  </label>}
                  <button disabled={job || saving || !active} onClick={() => save({ copy: true })}>
                    {redirectsSave ? `Save a copy to ${saveDestinationName}` : library?.study ? "Save as new chapter…" : "Save as new game"}
                  </button>
                  <button disabled={!active} onClick={() => exportGames("current")}>Export current PGN</button>
                  <button disabled={!active} onClick={() => {
                    setFilter({ ...search, position: node.fen });
                    switchView("library");
                  }}>Find games with this position</button>
                  <hr />
                  <button aria-controls="workspace-games" aria-pressed={gameList}
                    onClick={() => setGameList(!gameList)}>{gameList ? "Hide game list on Board" : "Show game list on Board"}</button>
                  <hr />
                  <label className="fb-menu-setting">Replay interval
                    <select aria-label="Replay interval" value={replaySeconds} onChange={(event) => {
                  const value = Number(event.target.value);
                  setReplaySeconds(value);
                  try { localStorage.setItem("freebase.replaySeconds", String(value)); } catch { /* Optional preference. */ }
                    }}>
                  {[0.5, 1, 2, 3, 5].map((n) => <option key={n} value={n}>{n} s</option>)}
                    </select>
                  </label>
                  <label className="fb-menu-setting"><input type="checkbox" checked={wheelReplay} onChange={(event) => {
                    setWheelReplay(event.target.checked);
                    try { localStorage.setItem("freebase.wheelReplay", String(event.target.checked)); } catch { /* Optional preference. */ }
                  }} />Mouse wheel replays moves</label>
                </div>
              </details>
              <button className="primary" disabled={job || saving || !active} onClick={() => save()}>
                {saving ? "Saving…" : saveDestination?.study
                  ? ws.record?.db === saveDestination.id ? "Save changes" : "Save chapter…"
                  : "Save game"}
              </button>
            </div>}
            {view === "library" && <div className="fb-actions">
              {inDatabase && collectionSelector}
              {libraryView === "downloads" ? <button className="fb-db-action" onClick={openAllDatabases}><DatabaseIcon name="database"/>All databases</button> : <button className="primary" onClick={openDownloads}>Get databases</button>}
              {libraryView !== "downloads" && <button disabled={job || loading} onClick={() => createCollection(false)}>New database</button>}
              {libraryView !== "downloads" && <button disabled={job || loading} onClick={() => filesRef.current?.click()}>Import files</button>}
              {libraryView !== "downloads" && <details className="fb-menu fb-workspace-menu">
                <summary>More</summary>
                <div>
                  <button disabled={!active || job} onClick={() => editDialog("paste")}>Paste PGN</button>
                  {(["lichess", "chesscom"] as const).map(provider => <button key={provider} disabled={job || loading}
                    onClick={() => openDatabaseImport(provider)}>Import from {gameSources[provider].label}</button>)}
                  <button disabled={job || loading} onClick={openSamples}>Try sample games</button>
                </div>
              </details>}
            </div>}
            {view === "repertoire" && <div className="fb-actions">
              <button disabled={job || loading} onClick={() => setDialog("lichessStudy")}>Import Lichess studies</button>
              <button className="primary" disabled={job || loading} onClick={() => createCollection(true)}>New study</button>
            </div>}
            {view === "preparation" && <label className="fb-preparation-database">Game database
              <select value={libraryForPreparation?.id || ""} disabled={loading || job} onChange={event => setPreparationDatabaseId(event.target.value)}>
                {!libraryForPreparation && <option value="">No game database</option>}
                {databases.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>}
          </header>
          {recoverable.filter((d) => d.db === active).map((draft) => <div className="fb-recovery" key={draft.id}>
            <span>Unsaved analysis · {draft.label} · {new Date(draft.updated).toLocaleString()}</span>
            <button disabled={job} onClick={() => void restoreDraft(draft)}>Restore analysis</button>
            <button disabled={job} onClick={() => {
              void removeDraft(draft.id, draft.updated).then(() => setRecoverable((all) => all.filter((d) => d.id !== draft.id))).catch(handleError);
            }}>Discard recovery copy</button>
          </div>)}
          {(notice || error || progress) && (
            <div
              className={`fb-status ${error ? "error" : ""}`}
              role={error ? "alert" : "status"}
            >
              {error || progress?.message || notice}
              {progress?.total ? (
                <progress value={progress.current || 0} max={progress.total} />
              ) : null}
              {job ? (
                <button onClick={() => cancelRef.current?.()}>Stop</button>
              ) : (
                <button
                  aria-label="Dismiss message"
                  onClick={() => {
                    setError("");
                    setNotice("");
                  }}
                >
                  ×
                </button>
              )}
              {(importReport?.rejectedCount > 0 ||
                importReport?.conversionNote) && (
                <button
                  onClick={() =>
                    download(
                      new Blob([JSON.stringify(importReport, null, 2)], {
                        type: "application/json",
                      }),
                      "import-report.json",
                    )
                  }
                >
                  Download import report
                </button>
              )}
            </div>
          )}
          <div className="fb-study" hidden={view !== "board"}>
            <section ref={boardColumn} className="fb-board-column" onPointerDownCapture={(event) => {
              if ((event.target as HTMLElement).closest('.fb-board')) setAutoplay(false);
            }}>
              <div className="fb-player">
                <span className="fb-avatar dark">♚</span>
                <div>
                  {ws.tree.headers[orientation === "white" ? "Black" : "White"]}
                  <small>
                    {ws.tree.headers[
                      orientation === "white" ? "BlackElo" : "WhiteElo"
                    ] || "Black / White"}
                  </small>
                </div>
                <span className="fb-result-pill">{ws.tree.headers.Result}</span>
              </div>
              <Board
                comment={node.comment}
                onDraw={(shapes) => {
                  if (job) return;
                  update((w) => {
                    const tree = structuredClone(w.tree);
                    tree.nodes[w.current].comment = withDrawings(tree.nodes[w.current].comment, shapes);
                    return { ...w, tree, dirty: true };
                  });
                }}
                fen={node.fen}
                orientation={orientation}
                boardStyle={boardStyle}
                lastMove={node.uci}
                onMove={makeMove}
                disabled={
                  job ||
                  thinking ||
                  (!!play && (boardPosition.turn() !== play.side || boardPosition.isGameOver()))
                }
              />
              <div className="fb-player fb-player-bottom">
                <span className="fb-avatar light">♔</span>
                <div>
                  {ws.tree.headers[orientation === "white" ? "White" : "Black"]}
                  <small>
                    {positionStatus(boardPosition)}
                    {thinking ? " · thinking…" : ""}
                  </small>
                </div>
                <div className="fb-board-controls">
                  <div className="fb-board-styles" role="group" aria-label="Board style">
                    {(["2d", "3d"] as const).map((style) => (
                      <button
                        key={style}
                        aria-pressed={boardStyle === style}
                        onClick={() => setBoardStyle(style)}
                        title={style === "2d" ? "Flat pieces" : "3D Staunton pieces"}
                      >
                        {style.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() =>
                      setOrientation((o) => (o === "white" ? "black" : "white"))
                    }
                  >
                    Flip board
                  </button>
                  <button onClick={() => setDialog("boardAppearance")}>Appearance</button>
                </div>
              </div>
              <div className="fb-navigation">
                <button aria-label="First move" disabled={!!openingGame || !ws.current} onClick={() => select(0)}>
                  ⇤
                </button>
                <button aria-label="Previous move" disabled={!!openingGame || node.parent === null} onClick={back}>
                  ←
                </button>
                <span>
                  {ws.current ? <FigurineMove san={moveLabel(ws.tree, ws.current)} /> : "Starting position"}
                </span>
                <button aria-label={autoplay ? "Pause replay" : "Auto replay"} aria-pressed={autoplay}
                  title={autoplay ? "Pause replay" : `Auto replay · ${replaySeconds} seconds per move (change in More)`}
                  disabled={!autoplay && (!node.children.length || !!play || job || !!openingGame)}
                  onClick={() => setAutoplay((playing) => !playing)}>{autoplay ? "Ⅱ" : "▷"}</button>
                <button aria-label="Next move" disabled={!!openingGame || !node.children.length} onClick={next}>
                  →
                </button>
                <button aria-label="Last move" disabled={!!openingGame || !node.children.length} onClick={end}>
                  ⇥
                </button>
              </div>
              {node.children.length > 1 && (
                <div className="fb-branches">
                  <span>Continue with</span>
                  {node.children.map((id) => (
                    <button
                      className={
                        (ws.preferred[ws.current] ?? node.children[0]) === id
                          ? "chosen"
                          : ""
                      }
                      key={id}
                      aria-label={ws.tree.nodes[id].san}
                      onClick={() => select(id)}
                    >
                      <FigurineMove san={ws.tree.nodes[id].san} />
                    </button>
                  ))}
                </div>
              )}
              {play && (
                <div className="fb-play-state">
                  {boardPosition.isGameOver() ? `Practice ended · ${positionStatus(boardPosition).replace("Draw available", "Draw")}` : <>
                    Playing as {play.side === "w" ? "White" : "Black"} against {engineName(play.mode)}
                    {ENGINES[play.mode].skill ? ` · skill ${play.skill}` : " · full strength"}
                  </>}
                  <button
                    onClick={() => {
                      setPlay(null);
                      playEngine.current?.close();
                    }}
                  >
                    End practice
                  </button>
                </div>
              )}
              <p className="fb-board-hint">
                ← → to replay{wheelReplay ? " · scroll over board to replay" : ""} · click a move to explore · right-drag to draw
              </p>
              <section className="fb-engine-dock" aria-label="Engines">
                <button className="fb-dock-toggle" aria-expanded={engineVisible}
                  onClick={() => setEngineVisible(!engineVisible)}>Engine analysis <span aria-hidden="true">{engineVisible ? "⌄" : "›"}</span></button>
                <div hidden={!engineVisible}>
                  <EnginePanel
                    tree={ws.tree}
                    current={ws.current}
                    orientation={orientation}
                    locked={job || !!play || dialog === "training" || dialog === "play"}
                    onLine={addLine}
                    onInsertBestMove={(move, origin) => {
                      if (job) return;
                      const at = origin ? engineOriginNode(origin, wsRef.current.tree) : wsRef.current.current;
                      if (at < 0) { setError("The analyzed position is no longer in this game. Choose Follow board before inserting a move."); return; }
                      try {
                        const tree = insertEngineMove(wsRef.current.tree, at, move);
                        setAutoplay(false);
                        update((w) => ({ ...w, tree, dirty: true }));
                        setNotice("Best move added. Save game to keep the edit.");
                      } catch (error) { handleError(error); }
                    }}
                    onSaveLine={(line, engine, origin) => {
                      if (job) return;
                      const at = origin ? engineOriginNode(origin, wsRef.current.tree) : wsRef.current.current;
                      if (at < 0) { setError("The analyzed position is no longer in this game. Choose Follow board before saving this line."); return; }
                      try {
                        const tree = insertEngineLine(wsRef.current.tree, at, line, engine);
                        update((w) => ({ ...w, tree, dirty: true }));
                        setNotice("Engine line and evaluation added. Save game to keep the analysis.");
                      } catch (error) { handleError(error); }
                    }}
                    onPosition={returnToEnginePosition}
                    onAnalyze={(mode, depth) => {
                      setJobOptions({ mode, depth });
                      setDialog("analyze");
                    }}
                    onPlay={(mode, skill) => {
                      if (boardPosition.isGameOver()) { setNotice(`This practice position is finished: ${positionStatus(boardPosition)}. Choose an earlier move or another position.`); return; }
                      const side = boardPosition.turn();
                      setOrientation(side === "w" ? "white" : "black");
                      setPlay({ mode, skill, side });
                    }}
                    onPractice={(mode, skill) => { setPracticeOptions({ mode, skill }); setDialog("play"); }}
                  />
                </div>
              </section>
            </section>
            <div className="fb-analysis-column">
              {chapterDraft && <form className="fb-chapter-form fb-actions" onSubmit={event => {event.preventDefault(); void addChapter();}}>
                <label>Study <select value={chapterDraft.study} onChange={event => setChapterDraft({...chapterDraft, study: event.target.value})}>
                  {libraries.filter(item => item.study).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></label>
                <label>Chapter name <input required maxLength={140} value={chapterDraft.name}
                  onChange={event => setChapterDraft({...chapterDraft, name: event.target.value})}/></label>
                <button type="submit" disabled={job || saving}>Add chapter</button>
                <button type="button" onClick={() => setChapterDraft(undefined)}>Cancel</button>
              </form>}
              {chesswizard && coachAvailable && <section className="fb-chapter-form fb-coach" aria-label="Position coach">
                <div className="fb-actions">
                  {buildRequest.current || explainRequest.current ? <button onClick={() => bridgeEvent("freechess:repertoire-stop", {id: (buildRequest.current ?? explainRequest.current)?.id})}>{buildRequest.current ? "Stop build" : "Stop explanation"}</button>
                    : <>
                      {coachCanExplain && <button disabled={job || saving || boardPosition.isGameOver()} onClick={explainPosition}>Explain position</button>}
                      <details className="fb-menu">
                        <summary>Build repertoire</summary>
                        <div>
                          <button disabled={job || saving || boardPosition.isGameOver()} onClick={() => buildRepertoire("w")}>Build for White</button>
                          <button disabled={job || saving || boardPosition.isGameOver()} onClick={() => buildRepertoire("b")}>Build for Black</button>
                        </div>
                      </details>
                      <button disabled={job} onClick={() => void navigator.clipboard.writeText(boardPosition.fen())
                        .then(() => setNotice("Position copied as FEN.")).catch(handleError)}>Copy FEN</button>
                    </>}
                  <span id="freechess-board-extension"/>
                </div>
                {buildStatus && <p className="fb-coach-status" role="status">{buildStatus}</p>}
                {coachExplanation?.fen === boardPosition.fen() && <div className="fb-coach-explanation" aria-label="Position explanation">
                  <strong>{coachExplanation.evaluation}</strong>
                  {coachExplanation.line && <p className="fb-coach-line">{coachExplanation.line}</p>}
                  {coachExplanation.lessons.map(({title, text}, index) => <p key={index}><strong>{title}</strong><br/>{text}</p>)}
                  {coachExplanation.summary && <p>{coachExplanation.summary}</p>}
                </div>}
              </section>}
              <nav className="fb-tabs fb-board-tools" aria-label="Board tools">
                <button className={inspector === "notation" ? "active" : ""} aria-pressed={inspector === "notation"}
                  onClick={() => setPanel("notation")}>Notation</button>
                <button className={inspector === "explore" ? "active" : ""} aria-pressed={inspector === "explore"}
                  onClick={() => setPanel(exploreSource.current)}>Explore</button>
              </nav>
              <section className="fb-game" ref={gamePanel} hidden={inspector !== "notation"}>
                <div className="fb-section-head">
                  <div>
                    <h2>Moves</h2>
                    {gameDetails && <span className="fb-muted">{gameDetails}</span>}
                  </div>
                  <div className="fb-game-controls">
                    <button disabled={!count || !!openingGame} title="Previous game in current results" aria-label="Previous game" onClick={() => void navigateGame("previous")}>↑</button>
                    <button disabled={!count || !!openingGame} title="Next game in current results" aria-label="Next game" onClick={() => void navigateGame("next")}>↓</button>
                  </div>
                </div>
                {resumeStorageMessage && <small aria-live="polite">{resumeStorageMessage}</small>}
                <OpeningName tree={ws.tree} current={ws.current} disabled={job} onApply={(opening) => update((w) => ({ ...w,
                  tree: { ...w.tree, headers: { ...w.tree.headers, ECO: opening.eco, Opening: opening.name } }, dirty: true,
                }))} />
                <Notation
                  orientation={orientation}
                  tree={ws.tree}
                  current={ws.current}
                  onSelect={select}
                />
                {ws.dirty && recoveryStatus && <small className="fb-recovery-status" aria-live="polite">{recoveryStatus}</small>}
                <EvaluationChart
                  tree={ws.tree}
                  current={ws.current}
                  onSelect={select}
                />
                <div className="fb-annotation-tools">
                  <button disabled={job} onClick={() => editDialog("comment")}>
                    {node.comment ? "Edit comment" : "Add comment"}
                  </button>
                  <AnnotationSymbols nags={node.nags} disabled={job || ws.current === 0} onChange={annotate} />
                  <button disabled={job || !ws.undo?.length} onClick={() => undoEdit("undo")} title="Undo edit (⌘/Ctrl Z)">Undo</button>
                  <button disabled={job || !ws.redo?.length} onClick={() => undoEdit("redo")} title="Redo edit (⌘/Ctrl Shift Z)">Redo</button>
                  <details className="fb-menu">
                    <summary>Edit moves ▾</summary>
                    <div>
                      <button disabled={job || !ws.current} onClick={() => editDialog("before")}>Comment before move</button>
                      <button disabled={job} onClick={() => update((w) => {
                        const tree = structuredClone(w.tree); tree.nodes[w.current].comment = toggleDiagram(tree.nodes[w.current].comment);
                        return { ...w, tree, dirty: true };
                      })}>{hasDiagram(node.comment) ? "Remove diagram" : "Insert diagram"}</button>
                      <button disabled={job} onClick={() => editDialog("merge")}>Merge PGN analysis…</button>
                      <button disabled={job || !ws.current} onClick={() => changeTree("promote")}>Make main line</button>
                      <button disabled={job || !ws.current} onClick={() => changeTree("variationUp")}>Move variation up</button>
                      <button disabled={job || !ws.current} onClick={() => changeTree("variationDown")}>Move variation down</button>
                      <button disabled={job || !ws.current} onClick={() => changeTree("deleteMove")}>Delete this move and following</button>
                      <button disabled={job || !node.children.length} onClick={() => changeTree("truncate")}>Delete following moves</button>
                      <button disabled={job || !ws.current} onClick={() => changeTree("removePrevious")}>Start game from this position</button>
                      <button disabled={job} onClick={() => changeTree("removeVariations")}>Remove all variations</button>
                      <button disabled={job} onClick={() => changeTree("removeComments")}>Remove all comments</button>
                      <button disabled={job} onClick={() => changeTree("removeSymbols")}>Remove all move symbols</button>
                      <button disabled={job || boardPosition.isCheck()} onClick={() => makeMove("--")}>Insert null move (analysis only)</button>
                      <label className="fb-menu-setting">Undo history
                        <select aria-label="Undo history limit" value={editHistoryLimits.edits} onChange={(e) => changeEditHistoryLimits({ ...editHistoryLimits, edits: Number(e.target.value) })}>
                          {EDIT_HISTORY_COUNTS.map((count) => <option key={count} value={count}>{count.toLocaleString()} edits</option>)}
                        </select>
                      </label>
                      <label className="fb-menu-setting">Undo memory budget
                        <select aria-label="Undo memory budget" value={editHistoryLimits.bytes / 1024 / 1024} onChange={(e) => changeEditHistoryLimits({ ...editHistoryLimits, bytes: Number(e.target.value) * 1024 * 1024 })}>
                          {EDIT_HISTORY_MEMORY.map((mb) => <option key={mb} value={mb}>{mb} MB</option>)}
                        </select>
                      </label>
                      <small>Large games may retain fewer edits. History resets when opening another game.</small>
                    </div>
                  </details>
                </div>
              </section>
              <section className="fb-inspector" hidden={inspector !== "explore"}>
                {inspector === "explore" && <div className="fb-inspector-source">
                  <label>Source <select value={panel} onChange={event => setPanel(event.target.value === "book" ? "book" : "tree")}>
                    <option value="tree">Database tree</option>
                    <option value="book">Opening book</option>
                  </select></label>
                </div>}
                {panel === "tree" && (
                  <div className="fb-tree">
                    <div className="fb-section-head">
                      <label>
                        Reference database
                        <select
                          value={reference || active}
                          onChange={(e) => setReference(e.target.value)}
                        >
                          {libraries.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <span className="fb-muted">
                        {treePending
                          ? "Searching positions…"
                          : `${treeResult.total} matching games`}
                      </span>
                    </div>
                    <details className="fb-reference-filters">
                      <summary>Reference filters{treeUseFilter || treeRating || treeFrom || treeTo ? " · active" : ""}</summary>
                      <div className="fb-filters">
                        <label className="fb-check"><input type="checkbox" checked={treeUseFilter} onChange={(e) => setTreeUseFilter(e.target.checked)} />Use game-list filters</label>
                        <label>Reference minimum average Elo<input type="number" min={0} max={4000} value={treeRating || ""} onChange={(e) => setTreeRating(Math.max(0, Math.min(4000, Number(e.target.value))))} /></label>
                        <label>Reference from<input type="date" value={treeFrom} onChange={(e) => setTreeFrom(e.target.value)} /></label>
                        <label>Reference to<input type="date" value={treeTo} onChange={(e) => setTreeTo(e.target.value)} /></label>
                        <button onClick={() => { setTreeUseFilter(false); setTreeRating(0); setTreeFrom(""); setTreeTo(""); }}>Clear reference filters</button>
                      </div>
                    </details>
                    <label className="fb-check fb-reference-details"><input type="checkbox" checked={treeDetails} onChange={(e) => setTreeDetails(e.target.checked)} />Player ratings and dates</label>
                    <table>
                      <thead>
                        <tr>
                          <th>Move</th>
                          <th>Games</th>
                          <th>% games</th>
                          <th title="White wins plus half the draws, among completed games">White score</th>
                          <th>White / Draw / Black</th>
                          {treeDetails && <><th title="Average rating of the player who made this move, excluding unknown ratings">Avg Elo</th><th>Latest year</th></>}
                        </tr>
                      </thead>
                      <tbody>
                        {treeResult.moves.map((m: any) => (
                          <tr key={m.uci}>
                            <td>
                              <CandidateMove fen={node.fen} uci={m.uci} san={m.san} orientation={orientation} onClick={() => makeMove(m.uci)} />
                            </td>
                            <td>{m.games}</td>
                            <td>{treeResult.total ? (100 * m.games / treeResult.total).toFixed(1) + "%" : "—"}</td>
                            <td>{m.white + m.draws + m.black ? (100 * (m.white + m.draws / 2) / (m.white + m.draws + m.black)).toFixed(1) + "%" : "—"}</td>
                            <td>
                              <div className="fb-wdl">
                                <span style={{ flex: m.white || 0.01 }}>
                                  {m.white || ""}
                                </span>
                                <span style={{ flex: m.draws || 0.01 }}>
                                  {m.draws || ""}
                                </span>
                                <span style={{ flex: m.black || 0.01 }}>
                                  {m.black || ""}
                                </span>
                              </div>
                            </td>
                            {treeDetails && <>
                              <td title={m.details?.ratedGames ? `Based on ${m.details.ratedGames} rated games` : "No known rating for the player making this move"}>{m.details?.ratedGames ? Math.round(m.details.eloSum / m.details.ratedGames) : "—"}</td>
                              <td>{m.details?.latestYear || "—"}</td>
                            </>}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {treeDetails && <p className="fb-muted">Avg Elo is the rating of the player making each move; unknown ratings are omitted. Latest year comes from the game dates.</p>}
                    {!treePending && !treeResult.moves.length && (
                      <p className="fb-empty">
                        No continuations in this database. Play back a move or
                        choose another database.
                      </p>
                    )}
                    {treeResult.index && (
                      <p className="fb-muted">
                        {treeResult.index}
                        {treeResult.legacy
                          ? " · Rebuild the position index to upgrade older games."
                          : ""}
                      </p>
                    )}
                    <div className="fb-reference-games">
                      {referenceGames.length > 0 && <>
                        <h3>Recent reference games</h3>
                        <ul>{referenceGames.map(game => <li key={game.id}>
                          <button onClick={() => void loadGame(game.id, true, { source: reference || active, position: node.fen })}>
                            <span>{game.white} – {game.black}</span><small>{game.date} · {game.result}</small>
                          </button>
                        </li>)}</ul>
                      </>}
                      <button onClick={() => {
                        if (reference && reference !== active) changeDb(reference);
                        setFilter({ ...treeSearch, position: node.fen });
                        switchView("library");
                      }}>Show games with this position</button>
                    </div>
                  </div>
                )}
                <div hidden={panel !== "book"}>
                  <BookPanel orientation={orientation} onManage={() => setAutoplay(false)} fen={node.fen} onMove={makeMove} active={panel === "book"} incoming={builtBook} disabled={job} onBuild={() => { setBookName((library?.name || "My") + " opening book"); setBookScope(selected.size ? "selection" : "all"); setDialog("buildBook"); }} />
                </div>
              </section>
            </div>
          </div>
          {view === "library" && libraryView === "collections" && <div className="fb-source-overview">
            {[...foldersByName.keys()].sort((a, b) => a.localeCompare(b)).map(folder => <section key={folder}>
              <h2>{folder || "Databases"}</h2>
              <div className="fb-collection-cards">
                {foldersByName.get(folder)?.map(item => <article className="fb-collection-card" key={item.id}>
                  <button className="fb-card-open" onClick={() => openCollection(item.id, "library")}>
                    <span className="fb-card-symbol" aria-hidden="true">▤</span>
                    <strong>{item.name}</strong>
                    <small>{item.count.toLocaleString()} games{isReferenceDatabase(item) ? " · Reference" : ""}</small>
                  </button>
                  {collectionMenu(item)}
                </article>)}
              </div>
            </section>)}
          </div>}
          <div className="fb-database-sources" hidden={view !== "library" || libraryView !== "downloads"}>
            {existingLibrary && !sharedLibrary && <div className="fb-existing-library">
              <strong>Previously saved databases</strong>
              <p>This preview address has its own storage. Open the original Freebase address in the browser profile you used to save your databases.</p>
              <a href={existingLibrary.href} target="_blank" rel="noreferrer">Open existing Freebase library</a>
            </div>}
            <GameSourcePanel provider="lichess" disabled={job || loading} onGames={() => openDatabaseImport("lichess")}
              onStudies={() => setDialog("lichessStudy")} />
            <GameSourcePanel provider="chesscom" disabled={job || loading} onGames={() => openDatabaseImport("chesscom")}
              onStudies={() => collectionPgnRef.current?.click()} />
            <input ref={collectionPgnRef} type="file" hidden accept=".pgn,application/x-chess-pgn" aria-label="Chess.com collection PGN"
              onChange={event => { void importCollectionPgn(event.target.files?.[0]); event.target.value = ""; }}/>
            <div className="fb-local-sources">
              <section className="fb-database-source fb-database-file-source" aria-labelledby="fb-database-file-title">
                <h2 id="fb-database-file-title"><DatabaseIcon name="files"/>From your device</h2>
                <button type="button" className="fb-database-drop" aria-label="Import files" disabled={job || loading}
                  data-dragging={draggingDatabaseFiles}
                  onClick={() => filesRef.current?.click()}
                  onDragOver={event => {
                    if (!event.dataTransfer.types.includes("Files")) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                    setDraggingDatabaseFiles(true);
                  }}
                  onDragLeave={event => {
                    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget))
                      setDraggingDatabaseFiles(false);
                  }}
                  onDrop={event => {
                    event.preventDefault();
                    setDraggingDatabaseFiles(false);
                    void openFiles([...event.dataTransfer.files]);
                  }}>
                  <DatabaseIcon name="upload"/><span><strong>Choose files</strong> or drag them here</span>
                </button>
                <p>PGN, EPD, ChessBase CBV or CBH, ZIP and PGN.GZ.</p>
                <details><summary>Importing ChessBase CBH files?</summary><p>Select the CBH and its matching CBG, CBP and CBT files together.</p></details>
              </section>
              <section className="fb-database-source" aria-label="The Week in Chess">
                <h2><span className="fb-twic-mark" aria-hidden="true"><img src={twicLogo} alt="" width="16" height="16"/><b>TWIC</b></span>The Week in Chess</h2>
                <p>Weekly collections of recent tournament games.</p>
                <TwicDownload ready={!loading} libraries={libraries} onChange={() => void refresh().catch(handleError)}
                  onOpen={id => openCollection(id, "library")} onReady={async (twic) => {
                    const current: Library[] = await db.request("libraries");
                    setLibraries(current); setRevision(v => v + 1);
                    // A fresh laptop opens the downloaded games. Existing games,
                    // replay positions and edits keep their current workspace.
                    if ((view === "board" || view === "library" && libraryView === "games") &&
                        !job && !wsRef.current.dirty && !wsRef.current.record && wsRef.current.tree.nodes.length === 1 &&
                        current.find(l => l.id === activeRef.current)?.name === "My games" &&
                        current.filter(l => l.id !== twic.id).every(l => l.count === 0)) openCollection(twic.id, "library");
                  }} />
              </section>
              <section className="fb-database-source" aria-label="Lumbra’s Gigabase">
                <h2><DatabaseIcon name="database"/>Lumbra’s Gigabase</h2>
                <LumbrasDownload ready={!loading} library={lumbras} onChange={() => void refresh().catch(handleError)}
                  onOpen={id => openCollection(id, "library")} />
              </section>
            </div>
          </div>
          {view === "library" && inDatabase && <nav className="fb-library-tabs" aria-label="Library views">
            {libraryViews.map(item => <button key={item.id} aria-pressed={libraryView === item.id}
              onClick={() => { setLibraryView(item.id); setPreviewId(""); }}>{item.label}</button>)}
          </nav>}
          {view === "library" && libraryView !== "games" && libraryView !== "collections" && libraryView !== "downloads" &&
            <StatisticsPanel key={`${active}/${libraryView}`} mode={libraryView} stats={stats}
              onSearch={query => {
                setFilter({ ...search, playerNames: undefined, playerColor: undefined, ...query });
                setLibraryView("games");
              }} onGame={id => void loadGame(id, true)}
              onEventTable={event => {
                setFilter({ ...search, event, eventExact: true });
                setLibraryView("table");
              }} onPrepare={name => {
                setPreparationDatabaseId(active);
                setPreparationSeed({ name, token: Date.now() });
                switchView("preparation");
              }}/>}
          {libraryForPreparation && <div className="fb-preparation-workspace" hidden={view !== "preparation"}>
            <PreparationPanel key={libraryForPreparation.id} client={db} library={libraryForPreparation} libraries={databases}
              fen={node.fen} revision={revision} seed={preparationSeed}
              onSearch={query => {
                changeDb(libraryForPreparation.id);
                setFilter(query); setSort({ column: "date", direction: "desc" }); switchView("library");
              }}
              onGame={id => void loadGame(id, true, { source: libraryForPreparation.id })}
              onExplore={query => {
                if (libraries.some(item => item.id === boardCollection.current)) changeDb(boardCollection.current);
                setFilter(query); setReference(libraryForPreparation.id); setTreeUseFilter(true);
                setTreeRating(0); setTreeFrom(""); setTreeTo(""); setPanel("tree"); switchView("board");
              }} />
          </div>}
          {view === "repertoire" && <div className="fb-repertoire">
            <nav className="fb-library-tabs" aria-label="Repertoire color">
              {(["all", "white", "black"] as const).map(side => <button key={side} aria-pressed={repertoireSide === side}
                onClick={() => filterRepertoire(side)}>{side === "all" ? "All studies" : side === "white" ? "White" : "Black"}</button>)}
            </nav>
            {shownStudies.length ? <>
              <div className="fb-collection-cards">
                {shownStudies.map(study => <article className={`fb-collection-card ${study.id === active ? "active" : ""}`} key={study.id}>
                  <button className="fb-card-open" aria-pressed={study.id === active} onClick={() => openCollection(study.id, "repertoire")}>
                    <span className="fb-card-symbol" aria-hidden="true">{repertoireSides[study.id] === "black" ? "♟" : "♙"}</span>
                    <strong>{study.name}</strong>
                    <small>{study.count.toLocaleString()} {study.count === 1 ? "chapter" : "chapters"}</small>
                  </button>
                </article>)}
              </div>
              {browsedStudy && <section aria-label="Repertoire chapters" className="fb-repertoire-chapters">
                <div className="fb-section-head">
                  <h2>{browsedStudy.name}</h2>
                  <div className="fb-actions">
                    <label>Side <select aria-label="Study side" value={repertoireSides[browsedStudy.id] || ""} onChange={event => {
                      const side = event.target.value;
                      setRepertoireSides(({ [browsedStudy.id]: previous, ...all }) => side === "white" || side === "black" ? { ...all, [browsedStudy.id]: side } : all);
                      setRepertoireSide("all");
                    }}><option value="">Unassigned</option><option value="white">White</option><option value="black">Black</option></select></label>
                    <button disabled={job} onClick={startGame}>New chapter</button>
                    <input ref={studyFilesRef} type="file" multiple accept=".pgn" aria-label="Import PGN chapters" hidden
                      onChange={event => {
                        const files = [...(event.target.files || [])];
                        event.target.value = "";
                        if (files.length) void runImport(files, undefined, browsedStudy.id);
                      }}/>
                    <button disabled={job} onClick={() => studyFilesRef.current?.click()}>Import chapters</button>
                    <details className="fb-menu fb-workspace-menu"><summary>Study actions</summary><div>
                      <button onClick={() => exportGames("all")}>Export study as PGN</button>
                      <button disabled={job} onClick={() => {
                        const name = window.prompt("Study name", browsedStudy.name);
                        if (name?.trim()) void db.request("rename", { db: browsedStudy.id, name: name.trim() }).then(refresh).catch(handleError);
                      }}>Rename study</button>
                      <button disabled={job} onClick={() => void deleteDatabase(browsedStudy)}>Delete study</button>
                    </div></details>
                  </div>
                </div>
                <div className={`fb-preview-layout${previewId ? " has-preview" : ""}`}>
                  <div>
                    <ul className="fb-chapter-list">{rows.map(row => <li key={row.id}>
                      <button className="fb-chapter-name" onClick={() => void loadGame(row.id, true)}>{chapterName(row, "Untitled chapter")}</button>
                      <button onClick={() => setPreviewId(row.id)} aria-label={`Preview ${chapterName(row, "Untitled chapter")}`}>Preview</button>
                    </li>)}</ul>
                    {queryPending ? <p className="fb-empty">Loading chapters…</p> : queryError ? <p className="fb-empty">{queryError}</p>
                      : !rows.length && <p className="fb-empty">Add a chapter from the board, or start with a new chapter.</p>}
                    {count > 50 && <div className="fb-pagination"><span>{offset + 1}–{Math.min(offset + 50, count)} of {count}</span>
                      <button disabled={queryPending || !offset} onClick={() => { prepareQuery(); setOffset(Math.max(0, offset - 50)); }}>← Previous</button>
                      <button disabled={queryPending || offset + 50 >= count} onClick={() => { prepareQuery(); setOffset(offset + 50); }}>Next →</button>
                    </div>}
                  </div>
                  {previewId && <GamePreview key={previewId} client={db} id={previewId} boardStyle={boardStyle} titleFallback="Untitled chapter"
                    onClose={() => setPreviewId("")} onOpen={node => void loadGame(previewId, true, { node })}/>}
                </div>
              </section>}
            </> : <div className="fb-empty-database"><strong>{studies.length ? `No ${repertoireSide} studies` : "No studies yet"}</strong>
              <p>{studies.length ? "Choose All studies to assign a side to a study." : "Create a study, then add a chapter from the board."}</p>
            </div>}
          </div>}
          <section id="workspace-games" className="fb-games" aria-label={library?.study ? "Chapter list" : "Game list"}
            hidden={!(view === "board" && gameList || view === "library" && libraryView === "games")}>
            <div className="fb-games-head">
              <div>
                <strong>{library?.study ? "Chapters" : "Games"}</strong>
                <span className="fb-muted">
                  {queryPending ? "Searching…" : queryError ? "Search failed" : `${count.toLocaleString()} of ${library?.count.toLocaleString() || 0}`}
                  {selected.size ? ` · ${selected.size} selected` : ""}
                </span>
                {openingGame && (
                  <span className="fb-muted" role="status">Opening game…</span>
                )}
              </div>
              <input
                className="fb-search"
                placeholder="Search players or events…"
                aria-label="Search games"
                value={search.headerText || ""}
                onChange={(e) => setFilter({ ...search, headerText: e.target.value })}
              />
              <button
                className={advanced ? "selected" : ""}
                onClick={() => setAdvanced(!advanced)}
              >
                Filters
              </button>
              <button
                onClick={() => setFilter({ ...search, position: node.fen })}
              >
                This position
              </button>
              <button className={search.scout ? "selected" : ""} onClick={() => setDialog("pattern")}>Find pattern…</button>
              <details className="fb-menu fb-workspace-menu">
                <summary>Database actions</summary>
                <div>
                  {!!recentGames[active]?.length && <label className="fb-menu-setting">Recent games
                    <select aria-label="Recent games" value="" onChange={event => {
                  if (!event.target.value) return;
                  event.target.closest("details")?.removeAttribute("open");
                  void loadGame(event.target.value, true);
                    }}>
                  <option value="">Choose a game</option>
                  {recentGames[active].map(game => <option key={game.id} value={game.id}>{game.label}</option>)}
                    </select>
                  </label>}
                  <button disabled={!count} onClick={() => void navigateGame("first")}>First game in results</button>
                  <button disabled={!count} onClick={() => void navigateGame("last")}>Last game in results</button>
                  <button disabled={!count} onClick={() => void navigateGame("random")}>Random game in results</button>
                  <button disabled={!count || !!openingGame} onClick={() => { setJumpGame("1"); setDialog("jumpGame"); }}>Go to game number…</button>
                  <button disabled={!active || job} onClick={() => openDatabaseImport("lichess")}>Import from Lichess</button>
                  <button disabled={!active || job} onClick={() => openDatabaseImport("chesscom")}>Import from Chess.com</button>
                  <button disabled={job || !library} onClick={() => {
                    if (!library) return;
                    const name = window.prompt(library.study ? "Study name" : "Database name", library.name);
                    if (name?.trim()) void db.request("rename", {db: library.id, name: name.trim()}).then(refresh).catch(handleError);
                  }}>{library?.study ? "Rename study" : "Rename database"}</button>
                  {referenceDatabase && ws.record && <button disabled={job || saving} onClick={() => save({ replaceReference: true })}>
                    Replace game in reference database
                  </button>}
                  <button disabled={job || !library} onClick={() => setDialog("duplicates")}>Review duplicates…</button>
                  <button disabled={job || !library} onClick={() => setDialog("trash")}>Trash…</button>
                  {library && !library.study && <button onClick={() => togglePin(library.id)}>{pins.includes(library.id) ? "Unpin database" : "Pin database"}</button>}
                  {library && <button disabled={job} onClick={() => void deleteDatabase(library)}>{library.study ? "Delete study" : "Delete database"}</button>}
                  <hr />
                  <button disabled={job || copying} onClick={() => copyGames(selected.size ? "selection" : "current")}>
                    Copy {selected.size ? "selected games" : "current game"}
                  </button>
                  <button
                    disabled={job || copying || !clipboard}
                    onClick={() => runImport(undefined, clipboard?.pgn)}
                  >
                    Paste games{clipboard ? ` (${clipboard.count})` : ""}
                  </button>
                  <button disabled={job || copying || !selected.size} onClick={mergeSelected}>
                    Merge selected into this game
                  </button>
                  <button
                    onClick={() => {
                      setText("");
                      setDialog("paste");
                    }}
                  >
                    Paste PGN text…
                  </button>
                  <button onClick={() => exportGames("all")}>
                    Export entire database
                  </button>
                  <button disabled={job} onClick={rebuildPositionIndex}>
                    Rebuild position index
                  </button>
                  <button disabled={job || referenceDatabase || !library?.count} title={referenceDatabase ? "Reference databases allow individual game replacement only" : undefined} onClick={() => setDialog("batchHeaders")}>
                    Edit game headers…
                  </button>
                  <button onClick={() => exportGames("filter")}>
                    Export filtered games
                  </button>
                  <button disabled={job || queryPending || !count} onClick={() => { setPrintSelection({ db: active, search: { ...search }, sort: sort && { ...sort }, title: library?.name || "Games" }); setDialog("printGames"); }}>
                    Print filtered games…
                  </button>
                  <button disabled={job || !selected.size} onClick={() => { setPrintSelection({ db: active, ids: [...selected], sort: sort && { ...sort }, title: library?.name || "Games" }); setDialog("printGames"); }}>
                    Print selected games…
                  </button>
                  <button
                    disabled={!selected.size}
                    onClick={() => exportGames("selection")}
                  >
                    Export selected games
                  </button>
                  <button
                    disabled={job || referenceDatabase || !selected.size}
                    onClick={async () => {
                      if (
                        window.confirm(
                          `Move ${selected.size} selected games to Trash? You can restore them later.`,
                        )
                      ) {
                        setJob(true); setError("");
                        try {
                          const task = db.request("deleteGames", { db: active, ids: [...selected], revisions: selectedRevisions.current }, setProgress);
                          cancelRef.current = task.cancel;
                          const removed = await task;
                          setSelected(new Set()); await refresh(); setNotice(`${removed} games moved to Trash.`);
                        } catch (error) { handleError(error); await refresh(); }
                        finally { setJob(false); setProgress(null); cancelRef.current = null; }
                      }
                    }}
                  >
                    Move selected games to Trash…
                  </button>
                </div>
              </details>
            </div>
            {advanced && (
              <div className="fb-filters">
                {(["white", "black", "event", "eco"] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <input
                      value={search[k] || ""}
                      onChange={(e) =>
                        setFilter({ ...search, [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
                <label className="fb-check"><input type="checkbox" checked={!!search.eventExact} onChange={(e) => setFilter({ ...search, eventExact: e.target.checked })}/>Exact event name</label>
                <label className="fb-check"><input type="checkbox" checked={!!search.ignoreColors} onChange={(e) => setFilter({ ...search, ignoreColors: e.target.checked })}/>Players in either color</label>
                <label className="fb-check"><input type="checkbox" checked={!!search.exactPlayers} onChange={(e) => setFilter({ ...search, exactPlayers: e.target.checked })}/>Exact player names</label>
                <label>
                  Result
                  <select
                    value={search.result || ""}
                    onChange={(e) =>
                      setFilter({ ...search, result: e.target.value })
                    }
                  >
                    <option value="">Any result</option>
                    {["1-0", "0-1", "1/2-1/2", "*"].map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </select>
                </label>
                <label>
                  From
                  <input
                    type="date"
                    value={search.from || ""}
                    onChange={(e) =>
                      setFilter({ ...search, from: e.target.value })
                    }
                  />
                </label>
                <label>
                  To
                  <input
                    type="date"
                    value={search.to || ""}
                    onChange={(e) =>
                      setFilter({ ...search, to: e.target.value })
                    }
                  />
                </label>
                <label>
                  Min. average Elo
                  <input
                    type="number"
                    value={search.rating || ""}
                    onChange={(e) =>
                      setFilter({ ...search, rating: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="fb-check">
                  <input
                    type="checkbox"
                    checked={!!search.annotated}
                    onChange={(e) =>
                      setFilter({ ...search, annotated: e.target.checked })
                    }
                  />{" "}
                  Annotated
                </label>
                <button
                  onClick={() =>
                    setFilter({ ...search, material: materialKey(node.fen) })
                  }
                >
                  Same material
                </button>
                <button
                  onClick={() =>
                    setFilter({ ...search, pawns: pawnKey(node.fen) })
                  }
                >
                  Same pawn structure
                </button>
                <details className="fb-extra-filters">
                  <summary>More header filters</summary>
                  <div className="fb-filters">
                    {([['site', 'Site'], ['round', 'Round'], ['annotator', 'Annotator'], ['source', 'Source']] as const).map(([key, label]) => <label key={key}>{label}<input value={search[key] || ""} onChange={(e) => setFilter({ ...search, [key]: e.target.value })} /></label>)}
                    {([['whiteMin', 'White Elo minimum'], ['whiteMax', 'White Elo maximum'], ['blackMin', 'Black Elo minimum'], ['blackMax', 'Black Elo maximum']] as const).map(([key, label]) => <label key={key}>{label}<input type="number" min={0} max={10000} value={search[key] ?? ""} onChange={(e) => setFilter({ ...search, [key]: e.target.value === "" ? undefined : Math.max(0, Math.min(10000, Number(e.target.value))) })} /></label>)}
                    {([['minMoves', 'Minimum moves'], ['maxMoves', 'Maximum moves']] as const).map(([key, label]) => <label key={key}>{label}<input type="number" min={0} max={10000} step={1} value={search[key] ?? ""} onChange={(e) => setFilter({ ...search, [key]: e.target.value === "" ? undefined : Math.max(0, Math.min(10000, Math.floor(Number(e.target.value)))) })} /></label>)}
                  </div>
                  <small className="fb-muted">Rating ranges refer to the actual White and Black pieces, even with either-color player matching. Games with unknown ratings are excluded when a range is set.</small>
                  <p className="fb-muted">Length counts played moves in the main line, rounded up to White/Black move pairs. It excludes variations and ignores the starting move number of a position study.</p>
                </details>
                <SavedSearches search={search} sort={sort} onLoad={(q, order) => { setFilter(q); setSort(order); }} />
              </div>
            )}
            {hasSearchFilters(search) && (
              <div className="fb-active-filter">
                {search.scout ? "Scoutfish pattern · main lines" : search.position
                  ? "Exact position · transpositions included"
                  : search.material
                    ? "Material filter"
                    : search.pawns
                      ? "Pawn structure filter"
                      : "Search active"}
                {search.scout && <><button onClick={() => setDialog("pattern")}>Edit pattern</button><button onClick={() => setFilter({ ...search, scout: undefined })}>Remove pattern</button></>}
                <button onClick={() => setFilter({})}>Clear filters ×</button>
                {(search.playerNames?.length || search.ecoGroup || search.openingCodes || search.yearFrom !== undefined || search.yearTo !== undefined) && <span className="fb-prep-filter-summary">
                  {search.playerNames?.join(" / ")}{search.playerNames?.length ? ` · ${search.playerColor === "white" ? "White" : search.playerColor === "black" ? "Black" : "either color"}` : ""}
                  {search.openingCodes || search.ecoGroup ? ` · ${search.openingCodes?.join(", ") || search.ecoGroup}` : ""}
                  {search.yearFrom !== undefined || search.yearTo !== undefined ? ` · ${search.yearFrom ?? "earliest"}–${search.yearTo ?? "latest"}` : ""}
                </span>}
              </div>
            )}
            {(selected.size > 0 || clipboard) && (
              <div className="fb-game-transfers" role="group" aria-label="Copy and paste games">
                {selected.size > 0 && (
                  <div>
                    <button
                      className="primary"
                      disabled={job || copying}
                      onClick={() => copyGames("selection")}
                    >
                      {copying ? "Copying…" : `Copy ${selected.size} ${selected.size === 1 ? "game" : "games"}`}
                    </button>
                    <button className="fb-link" onClick={() => setSelected(new Set())}>
                      Clear selection
                    </button>
                  </div>
                )}
                {clipboard && (
                  <div>
                    <button
                      disabled={job || copying || !active}
                      onClick={() => runImport(undefined, clipboard.pgn)}
                    >
                      Paste {clipboard.count} {clipboard.count === 1 ? "game" : "games"}
                    </button>
                    <span>into <strong>{saveDestinationName}</strong></span>
                  </div>
                )}
              </div>
            )}
            <div className={`fb-preview-layout${view === "library" && previewId ? " has-preview" : ""}`}>
            <div className="fb-game-table" aria-busy={queryPending}>
              <table>
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select visible games"
                        checked={
                          !!rows.length && rows.every((r) => selected.has(r.id))
                        }
                        onChange={(e) =>
                          setSelected((s) => {
                            const n = new Set(s);
                            rows.forEach((r) => {
                              if (e.target.checked) { if (!n.has(r.id)) selectedRevisions.current[r.id] = r.revision; n.add(r.id); }
                              else { n.delete(r.id); delete selectedRevisions.current[r.id]; }
                            });
                            return n;
                          })
                        }
                      />
                    </th>
                    {gameColumns.map((column) => (
                      <th
                        key={column.key}
                        className="fb-sort-header"
                        scope="col"
                        aria-sort={sort?.column === column.key ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
                      >
                        <button
                          className="fb-sort-column"
                          aria-label={`Sort by ${column.label}`}
                          title={column.key === "date" ? "Sort by date; newest first on first click" : `Sort by ${column.label}`}
                          onClick={() => {
                            prepareQuery();
                            cancelStartupResume();
                            setSort({
                              column: column.key,
                              direction: sort?.column === column.key ? (sort.direction === "asc" ? "desc" : "asc") : column.first,
                            });
                            setOffset(0);
                          }}
                        >
                          {column.key.endsWith("Elo") ? "Elo" : column.label}
                          <span aria-hidden="true">{sort?.column === column.key ? (sort.direction === "asc" ? " ↑" : " ↓") : " ↕"}</span>
                        </button>
                      </th>
                    ))}
                    {view === "library" && <th scope="col"><span className="fb-sr-only">Preview</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.id}
                      className={ws.record?.id === r.id ? "current" : ""}
                      tabIndex={0}
                      aria-label={`Open ${r.headers.White} – ${r.headers.Black}`}
                      aria-current={ws.record?.id === r.id ? true : undefined}
                      aria-busy={openingGame === r.id || undefined}
                      onClick={() => void loadGame(r.id, true)}
                      onKeyDown={(e) => {
                        if (
                          e.target === e.currentTarget &&
                          (e.key === "Enter" || e.key === " ")
                        ) {
                          e.preventDefault();
                          void loadGame(r.id, true);
                        }
                      }}
                    >
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${r.headers.White} – ${r.headers.Black}`}
                          checked={selected.has(r.id)}
                          onChange={(e) =>
                            setSelected((s) => {
                              const n = new Set(s);
                              if (e.target.checked) { selectedRevisions.current[r.id] = r.revision; n.add(r.id); }
                              else { n.delete(r.id); delete selectedRevisions.current[r.id]; }
                              return n;
                            })
                          }
                        />
                      </td>
                      <td>
                        <button>{r.headers.White}</button>
                      </td>
                      <td>{r.whiteElo || "—"}</td>
                      <td>
                        <button>{r.headers.Black}</button>
                      </td>
                      <td>{r.blackElo || "—"}</td>
                      <td>{r.result}</td>
                      <td>{r.headers.Event}</td>
                      <td>{r.date}</td>
                      <td>{r.eco || "—"}</td>
                      {view === "library" && <td onClick={event => event.stopPropagation()}>
                        <button className="fb-preview-button" aria-label={`Preview ${r.white} – ${r.black}`}
                          aria-pressed={previewId === r.id} onClick={() => setPreviewId(r.id)}>Preview</button>
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              {(queryPending || queryError) && (
                <div className="fb-empty-database" aria-live="polite">
                  <strong>{queryPending ? "Searching games…" : "Search could not finish"}</strong>
                  <p>{queryPending ? queryProgress?.message || "You can keep typing or change the filters." : queryError}</p>
                  {queryPending && queryProgress?.total ? <progress value={queryProgress.current || 0} max={queryProgress.total} /> : null}
                  {queryPending && search.scout && <button onClick={() => setFilter({ ...search, scout: undefined })}>Cancel pattern search</button>}
                </div>
              )}
              {!queryPending && !queryError && !rows.length && (
                <div className="fb-empty-database">
                  <span>▤</span>
                  <strong>
                    {search.position
                      ? "No games reach this position"
                      : library?.count
                        ? "No games match your filters"
                        : "Your chess library starts here"}
                  </strong>
                  <p>
                    {library?.count
                      ? "Try a broader search or choose another database."
                      : "Open a PGN or ChessBase database. Games are indexed and saved locally."}
                  </p>
                  {!library?.count && <div className="fb-actions">
                    <button disabled={job} onClick={() => filesRef.current?.click()}>Open a database</button>
                    <button disabled={job || loading} onClick={openSamples}>Try sample games</button>
                  </div>}
                </div>
              )}
            </div>
            {view === "library" && previewId && <GamePreview key={previewId} client={db} id={previewId} boardStyle={boardStyle}
              onClose={() => setPreviewId("")} onOpen={node => void loadGame(previewId, true, { node })}/>}
            </div>
            <div className="fb-pagination">
              <span>
                {queryPending ? "Searching…" : count
                  ? `${offset + 1}–${Math.min(offset + 50, count)} of ${count.toLocaleString()}`
                  : "0 games"}
              </span>
              <button
                disabled={queryPending || !offset}
                onClick={() => { prepareQuery(); setOffset(Math.max(0, offset - 50)); }}
              >
                ← Previous
              </button>
              <button
                disabled={queryPending || offset + 50 >= count}
                onClick={() => { prepareQuery(); setOffset(offset + 50); }}
              >
                Next →
              </button>
            </div>
          </section>
        </main>
      </div>
      {dialog && (
        <div
          className="fb-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDialog(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={dialog === "lichessStudy" ? "Import Lichess studies" : dialog === "newCollection" ? newStudy ? "New study" : "New database" : dialog === "saveChapter" ? "Save chapter" : dialog === "boardAppearance" ? "2D board appearance" : dialog}
            className={`fb-dialog${dialog === "boardAppearance" ? " fb-theme-dialog" : ""}`}
          >
            <button
              className="fb-dialog-close"
              aria-label="Close dialog"
              onClick={() => setDialog(null)}
            >
              ×
            </button>
            {dialog === "boardAppearance" && <BoardAppearance theme={boardTheme} onApply={next => {
              setBoardTheme(next);
              setBoardStyle("2d");
              setDialog(null);
              try { storeBoardTheme(next); }
              catch { setNotice("2D theme applied for this tab. Export it to keep a copy."); }
            }} />}
            {dialog === "saveChapter" && chapterSave && <form className="fb-save-chapter" onSubmit={async event => {
              event.preventDefault();
              const name = title.trim();
              if (!name) return;
              if (await save({ copy: chapterSave.copy, name, studyId: chapterSave.study.id })) setDialog(null);
            }}>
              <h2>{chapterSave.copy ? "Save as new chapter" : "Save chapter"}</h2>
              <p>This chapter will be stored in the <strong>{chapterSave.study.name}</strong> study in this browser.</p>
              <label>Chapter name
                <input autoFocus required maxLength={140} value={title} disabled={saving} onChange={event => setTitle(event.target.value)}/>
              </label>
              {error && <p role="alert">{error}</p>}
              <div className="fb-actions">
                <button type="button" disabled={saving} onClick={() => setDialog(null)}>Cancel</button>
                <button className="primary" type="submit" disabled={saving || !title.trim()}>{saving ? "Saving…" : "Save chapter"}</button>
              </div>
            </form>}
            {dialog === "newCollection" && <form className="fb-create-collection" onSubmit={async event => {
              event.preventDefault();
              if (job || !title.trim()) return;
              setJob(true);
              try {
                const lib = await db.request<Library>("create", {name: title, study: newStudy});
                await refresh();
                if (!newStudy) chooseWorkingDatabase(lib.id);
                if (!newDbForSave) {
                  changeDb(lib.id);
                  if (newStudy) {
                    if (repertoireSide !== "all") setRepertoireSides(all => ({ ...all, [lib.id]: repertoireSide }));
                    switchView("repertoire");
                  } else switchView("library");
                }
                setDialog(null);
              } catch (error) { handleError(error); }
              finally { setJob(false); }
            }}>
              <h2>{newStudy ? "New study" : "New database"}</h2>
              <label>{newStudy ? "Study name" : "Database name"}
                <input autoFocus value={title} onChange={event => setTitle(event.target.value)} required/>
              </label>
              <button className="primary" type="submit" disabled={job || !title.trim()}>Create</button>
            </form>}
            {dialog === "lichessStudy" && <LichessStudyImport onImport={saveImportedStudy} onOpen={openImportedStudy} account={studyAccount} setAccount={setStudyAccount} />}
            {dialog === "pattern" && <PatternSearch fen={node.fen} value={search.scout} onCancel={() => setDialog(null)} onApply={(scout) => { setDialog(null); setFilter({ ...search, scout }); }} />}
            {dialog === "jumpGame" && <form onSubmit={(event) => {
              event.preventDefault(); const index = Number(jumpGame) - 1;
              if (!Number.isInteger(index) || index < 0 || index >= count) return;
              setDialog(null); void navigateGame("first", index);
            }}><h2>Go to game number</h2><p>Choose 1–{count.toLocaleString()} in the current filtered and sorted results.</p>
              <label>Game number<input autoFocus required type="number" min="1" max={count} step="1" value={jumpGame} onChange={(event) => setJumpGame(event.target.value)} /></label>
              <div className="fb-actions"><button className="primary">Open game</button><button type="button" onClick={() => setDialog(null)}>Cancel</button></div>
            </form>}
            {onlineSource && (
              <form onSubmit={(e) => { e.preventDefault(); void importOnlineGames(onlineSource); }}>
                <h2>Import from {gameSources[onlineSource].label}</h2>
                <p>Create a new database from a player’s most recent completed standard games. Games are downloaded directly from {gameSources[onlineSource].label} and saved in this browser.</p>
                <div className="fb-header-fields">
                  <label>
                    {gameSources[onlineSource].label} username
                    <input
                      autoFocus required autoCapitalize="none" spellCheck={false}
                      placeholder="Your username"
                      value={onlineUsers[onlineSource]}
                      onChange={(e) => { setOnlineUsers((users) => ({ ...users, [onlineSource]: e.target.value })); setOnlineError(""); }}
                    />
                  </label>
                  <label>
                    Number of games
                    <input
                      type="number" min="1" max={gameSources[onlineSource].maxCount} step="1" required
                      value={onlineCount}
                      onChange={(e) => { setOnlineCount(e.target.value); setOnlineError(""); }}
                    />
                  </label>
                </div>
                <p>Both colors and all standard time controls. No sign-in needed. If fewer games are available, those will be imported.</p>
                {onlineSource === "chesscom" && <p>Chess.com’s public archives may take time to include newly finished games.</p>}
                {onlineError && <p role="alert">{onlineError}</p>}
                <div className="fb-actions">
                  <button type="button" onClick={() => setDialog(null)}>Cancel</button>
                  <button className="primary" type="submit" disabled={job || !onlineUsers[onlineSource].trim()}>Create database and import</button>
                </div>
              </form>
            )}
            {dialog === "fen" && <PositionSetup fen={node.fen} onCancel={() => setDialog(null)} onApply={(fen) => {
              if (!safeLeave()) return;
              update(() => ({ tree: blankGame(fen), current: 0, record: null, dirty: true, preferred: {} }), false);
              setPlay(null);
              setDialog(null);
              switchView("board");
            }} />}
            {["paste", "comment", "before", "merge"].includes(dialog) && (
              <>
                <h2>
                  {dialog === "merge" ? "Merge analysis into this game" : dialog === "before" ? "Comment before move" : dialog === "paste"
                    ? "Paste a game"
                    : dialog === "fen"
                      ? "Set a position"
                      : "Position comment"}
                </h2>
                <p>
                  {dialog === "merge" ? "Paste one or several games (up to 100), starting at this game’s root or the displayed position. Your main line, game information and existing notes are kept. The merge can be undone." : dialog === "paste"
                    ? `Paste one PGN to edit, or import games into “${saveDestinationName}”. Open as game lets you edit before saving.`
                    : dialog === "fen"
                      ? "Paste a FEN, including side to move and castling rights."
                      : "Comments stay with this move when you save or export the game."}
                </p>
                {(dialog === "paste" || dialog === "merge") && clipboard && (
                  <button className="fb-paste-copy" onClick={() => setText(clipboard.pgn)}>
                    Use copied {clipboard.count === 1 ? "game" : `games (${clipboard.count})`}
                  </button>
                )}
                <textarea
                  autoFocus
                  aria-label={
                    dialog === "paste" || dialog === "merge"
                      ? "PGN text"
                      : dialog === "fen"
                        ? "FEN"
                        : "Comment"
                  }
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <div className="fb-actions">
                  {dialog === "paste" && (
                    <button
                      disabled={!text.trim()}
                      onClick={() => {
                        setDialog(null);
                        runImport(undefined, text);
                      }}
                    >
                      {redirectsSave ? `Import into ${saveDestinationName}` : "Import into database"}
                    </button>
                  )}
                  <button className="primary" disabled={(dialog === "paste" || dialog === "merge") && !text.trim()} onClick={applyDialog}>
                    {dialog === "paste" ? "Open as game" : dialog === "merge" ? "Merge analysis" : "Apply"}
                  </button>
                </div>
              </>
            )}
            {dialog === "headers" && (
              <>
                <h2>{library?.study ? "Chapter information" : "Game information"}</h2>
                <div className="fb-header-fields">
                  {[
                    ...(library?.study ? ["ChapterName"] : []),
                    "White",
                    "WhiteElo",
                    "Black",
                    "BlackElo",
                    "Event",
                    "Site",
                    "Date",
                    "Round",
                    "Result",
                    "ECO",
                  ].map((k) => (
                    <label key={k}>
                      {k === "ChapterName" ? "Chapter name" : k}
                      <input
                        disabled={job}
                        value={headerDraft[k] || ""}
                        onChange={(e) => setHeaderDraft((h) => ({ ...h, [k]: e.target.value }))}
                      />
                    </label>
                  ))}
                </div>
                <button className="primary" disabled={job} onClick={() => {
                  update((w) => ({ ...w, tree: { ...w.tree, headers: headerDraft }, dirty: true }));
                  setDialog(null);
                }}>
                  Done
                </button>
              </>
            )}
            {dialog === "analyze" && (
              <>
                <h2>Analyze games</h2>
                <p>
                  {engineName(jobOptions.mode)} checks the selected moves, records evaluations, and can add
                  alternatives at mistakes. Existing comments and variations are
                  kept. Each completed move is saved locally.
                </p>
                <label>
                  Engine
                  <select aria-label="Analysis engine" value={jobOptions.mode}
                    onChange={(e) => setJobOptions((o) => ({ ...o, mode: e.target.value as EngineMode }))}>
                    {Object.entries(ENGINES).map(([id, engine]) => (
                      <option key={id} value={id}>{engine.name} · {engine.size}</option>
                    ))}
                  </select>
                </label>
                <br />
                <div className="fb-analysis-options">
                  <label>Analyze side<select value={analysisOptions.side} onChange={(e) => setAnalysisOptions((o) => ({ ...o, side: e.target.value as AnalysisOptions["side"] }))}>
                    <option value="both">Both sides</option><option value="white">White</option><option value="black">Black</option>
                  </select></label>
                  <label>From move<input type="number" min="1" value={analysisOptions.fromMove || 1} onChange={(e) => setAnalysisOptions((o) => ({ ...o, fromMove: Math.max(1, Number(e.target.value)) }))} /></label>
                  <label>Through move<input type="number" min={analysisOptions.fromMove || 1} placeholder="End of game" value={analysisOptions.toMove || ""} onChange={(e) => setAnalysisOptions((o) => ({ ...o, toMove: Number(e.target.value) || undefined }))} /></label>
                  <label>Search limit<select value={analysisLimit} onChange={(e) => setAnalysisLimit(e.target.value as "depth" | "time")}><option value="depth">Depth</option><option value="time">Time per position</option></select></label>
                  {analysisLimit === "time" && <label>Seconds per position<input type="number" min="0.1" max="300" step="0.1" value={analysisSeconds} onChange={(e) => setAnalysisSeconds(Math.max(0.1, Math.min(300, Number(e.target.value))))} /></label>}
                  <label>Mistake threshold (pawns)<input type="number" min="0.1" max="10" step="0.1" value={(analysisOptions.mistakeCp || 100) / 100} onChange={(e) => setAnalysisOptions((o) => ({ ...o, mistakeCp: Math.max(10, Math.min(1000, Number(e.target.value) * 100)) }))} /></label>
                  <label><input type="checkbox" checked={analysisOptions.alternatives !== false} onChange={(e) => setAnalysisOptions((o) => ({ ...o, alternatives: e.target.checked }))} />Add better continuations</label>
                </div>
                <label>
                  Games
                  <select
                    aria-label="Games"
                    value={analysisScope}
                    onChange={(e) =>
                      setAnalysisScope(e.target.value as typeof analysisScope)
                    }
                  >
                    <option value="current">
                      Current game ({mainline(ws.tree).length} moves)
                    </option>
                    <option value="selection" disabled={!selected.size}>
                      Selected games ({selected.size})
                    </option>
                    <option value="filter">All filtered games ({count})</option>
                  </select>
                </label>
                <br />
                <label>
                  Depth per position
                  <input
                    type="number"
                    min={4}
                    max={24}
                    value={jobOptions.depth}
                    onChange={(e) =>
                      setJobOptions((o) => ({
                        ...o,
                        depth: Math.max(
                          4,
                          Math.min(24, Number(e.target.value)),
                        ),
                      }))
                    }
                  />
                </label>
                <p className="fb-muted">
                  {redirectsSave && `Analysis copies will be saved in ${saveDestinationName}. `}You can stop at any time. Evaluations always use White’s
                  perspective.
                </p>
                <button className="primary" onClick={startAnalysis}>
                  Analyze and save
                </button>
              </>
            )}
            {dialog === "training" && <TrainingDialog tree={ws.tree} current={ws.current} preferred={ws.preferred} orientation={orientation} boardStyle={boardStyle} />}
            {dialog === "play" && <PlayDialog tree={ws.tree} current={ws.current} {...practiceOptions} boardStyle={boardStyle} databaseName={saveDestinationName} onSave={async (tree) => {
              const destination = await writeDestination(active);
              await db.request("save", { db: destination.id, pgn: serializeGame(tree) });
              await refresh();
            }} />}
            {dialog === "batchHeaders" && <HeaderEditDialog selected={selected.size} filtered={count} total={library?.count || 0} onApply={editSavedHeaders} />}
            {dialog === "buildBook" && <>
              <h2>Create an opening book</h2>
              <p>Use your games to create a standard Polyglot book. Weights count how often each move occurs; this does not add engine advice.</p>
              <div className="fb-filters">
                <label>Book name<input value={bookName} onChange={(e) => setBookName(e.target.value)} /></label>
                <label>Source games<select value={bookScope} onChange={(e) => setBookScope(e.target.value as typeof bookScope)}>
                  <option value="all">All games in {library?.name}</option><option value="filter">Current filtered results</option>
                  <option value="selection" disabled={!selected.size}>{selected.size} selected games</option><option value="current">Displayed game, including unsaved analysis</option>
                </select></label>
                <label>Moves from each starting position<input type="number" min={1} max={400} value={bookOptions.moves} onChange={(e) => setBookOptions((o) => ({ ...o, moves: Number(e.target.value) }))} /></label>
                <label>Minimum games per move<input type="number" min={1} value={bookOptions.minGames} onChange={(e) => setBookOptions((o) => ({ ...o, minGames: Number(e.target.value) }))} /></label>
                <label className="fb-check"><input type="checkbox" checked={bookOptions.variations} onChange={(e) => setBookOptions((o) => ({ ...o, variations: e.target.checked }))} />Include analysis variations</label>
              </div>
              <p className="fb-muted">When variations are included, weights describe the supplied analysis, not just moves played in games. A move counts once per game at each position. Source games remain unchanged.</p>
              <button className="primary" disabled={job || !bookName.trim() || !Number.isInteger(bookOptions.moves) || bookOptions.moves < 1 || bookOptions.moves > 400 || !Number.isInteger(bookOptions.minGames) || bookOptions.minGames < 1} onClick={createOpeningBook}>Build opening book</button>
            </>}
            {dialog === "print" && <PrintDialog tree={ws.tree} current={ws.current} orientation={orientation} />}
            {dialog === "printGames" && printSelection && <PrintCollectionDialog database={db} selection={printSelection} orientation={orientation} />}
            {dialog === "trash" && library && <TrashDialog database={db} library={library} onChange={refresh} onBusy={setJob} />}
            {dialog === "duplicates" && library && <DuplicateDialog database={db} library={library} search={search} onChange={refresh} onBusy={setJob} />}
            {dialog === "about" && (
              <>
                <h2>A chess workbench of your own.</h2>
                <p><a href={import.meta.env.BASE_URL + "start/index.html"} target="_blank" rel="noreferrer">Getting started and screenshots</a>
                  {" · "}<a href="https://github.com/sshivaji/freebase" target="_blank" rel="noreferrer">GitHub</a></p>
                {chesswizard && <p>
                  <a href="/free/source/index.html">Source for this release</a>
                  {" · "}<a href="/free/legacy.html">Previous workspace</a>
                </p>}
                <p>
                  Freebase is a standalone, open-source browser app. Your
                  databases and analysis are stored on this device. Files are
                  read locally, with no chess server or account.
                </p>
                <p>
                  Use arrow keys to replay. A variation picker appears at forks;
                  Right follows the selected branch. Drag pieces to add moves.
                  Engine continuations are clickable.
                </p>
                <p>
                  Download PGN backups regularly. Browser storage can be cleared
                  by you or your browser; it does not modify your original files
                  or sync between devices.
                </p>
                <p>
                  Stockfish, Berserk, Stormphrax and Reckless run locally as WebAssembly. Desktop UCI executables and
                  HIARCS’s proprietary database format cannot run here.
                  ChessBase import uses an experimental local converter; review
                  the import report for skipped games.
                </p>
                <p>
                  <a
                    href="https://github.com/lichess-org/chessground"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Chessground
                  </a>{" "}
                  ·{" "}
                  <a
                    href="https://github.com/jhlywa/chess.js"
                    target="_blank"
                    rel="noreferrer"
                  >
                    chess.js
                  </a>{" "}
                  ·{" "}
                  <a
                    href="https://github.com/nmrugg/stockfish.js"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Stockfish.js
                  </a>{" "}
                  · <a href={import.meta.env.BASE_URL + "licenses/index.html"} target="_blank" rel="noreferrer">Licenses and source notices</a>
                </p>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
  return <BoardThemeContext.Provider value={theme}>{content}</BoardThemeContext.Provider>;
}
