import "@fontsource-variable/bricolage-grotesque/standard.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import "../../app/globals.css";
import "../../app/workshop/workshop.css";
import "../../itch/src/portal.css";
import "./cg.css";
import { createRoot } from "react-dom/client";
import Workshop from "../../app/workshop/Workshop";
import { LangProvider } from "../../itch/src/portal-lang";

/* CrazyGames entry: English by default, straight into gameplay. */
createRoot(document.getElementById("root")!).render(
  <LangProvider initial="en">
    <Workshop portalMode autoPlay />
  </LangProvider>,
);
