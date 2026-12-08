import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./style.css";
import { isStudySignInReturn, returnStudySignIn } from "./lichess-study-auth";

const root = document.getElementById("root")!;
const query = new URLSearchParams(location.search);
if (isStudySignInReturn(query)) returnStudySignIn(query, root);
else createRoot(root).render(<App />);
