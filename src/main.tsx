import { createRoot } from "react-dom/client";
import App from "./App";
import "./nunito-cjk-alias.css";
import "./styles.css";

// Excalidraw 0.18's portal store is not compatible with React StrictMode's
// development-only double effect teardown. Production behavior remains strict.
createRoot(document.getElementById("root")!).render(<App />);
