/// <reference lib="dom" />

/**
 * Sets `data-color-mode` on `<html>` from the `entur_color_mode` cookie. Without the
 * cookie, the app's own value stays.
 *
 * It runs in the document head, so the first paint uses the saved colour mode.
 *
 * This function is sent to the browser as source code, so it can only use browser
 * globals.
 */
export default function colorModeHeadHandler() {
  const saved = /(?:^|;\s*)entur_color_mode=(light|dark)(?:;|$)/.exec(document.cookie)?.[1];
  if (saved) document.documentElement.setAttribute("data-color-mode", saved);
}
