import { createRoot } from "react-dom/client";
import "./nunito-cjk-alias.css";
import "./styles.css";

// Excalidraw 0.18's portal store is not compatible with React StrictMode's
// development-only double effect teardown. Production behavior remains strict.
const mobileMode = window.matchMedia("(max-width: 767px)").matches;
document.documentElement.classList.toggle("mobile-studio-mode", mobileMode);

const appModule = mobileMode ? import("./MobileApp") : import("./App");
void appModule.then(({ default: App }) => {
  createRoot(document.getElementById("root")!).render(<App />);
});
