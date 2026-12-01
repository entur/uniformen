import colorModeHeadHandler from "../components/colorModeHeadHandler.ts";
import sidebarHandlers from "../components/sidebarHandlers.ts";
import { sha256Source } from "./sha256.ts";

// Only code that must run before the first paint, or before the app's own scripts,
// goes in this head script. The sidebar handlers need both. Other scripts go in
// `uniformenScripts`.
const UNIFORMEN_HEAD_SCRIPT = `(${sidebarHandlers.toString().trim()})();`;

export const uniformenHeadScriptHash = await sha256Source(UNIFORMEN_HEAD_SCRIPT);

/**
 * Renders the head script as one inline `<script>`. It must go in `<head>`. In the
 * body, the sidebar would first paint expanded and then jump, and the script would
 * miss changes to the sidebar attribute that the app makes early.
 */
export const renderUniformenHeadScript = () => {
  return `<script>${UNIFORMEN_HEAD_SCRIPT}</script>` as const;
};

// The colour mode script is separate, because only apps that ask for the theme
// switcher get it. Other apps keep their own colour mode, also when the user saved
// dark mode in another app.
const COLOR_MODE_HEAD_SCRIPT = `(${colorModeHeadHandler.toString().trim()})();`;

export const colorModeHeadScriptHash = await sha256Source(COLOR_MODE_HEAD_SCRIPT);

/** Renders the script that sets the saved colour mode. It must go in `<head>`. */
export const renderColorModeHeadScript = () => {
  return `<script>${COLOR_MODE_HEAD_SCRIPT}</script>` as const;
};
