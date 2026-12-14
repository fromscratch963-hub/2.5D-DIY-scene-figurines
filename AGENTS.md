# Repository Guidelines

## Project Structure

This repository is a browser app with no build step. `index.html` defines the interface, `style.css` contains layout and styling, `app.js` implements editing, history, and Canvas 2D composition, and `art.js` creates the example scene, base presets, and surface finishes. `frame-renderer.js` renders the outer frame and base plate with the locally vendored Three.js r180 modules in `vendor/three`. Keep the Three.js license alongside the vendored modules. Built-in paper diorama artwork and its generation prompt live in `assets/paper-diorama/`.

## Run Locally

Serve the repository root over HTTP so the browser can load its scripts and use file inputs:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000/`. No package installation or build step is required. Stop the server with Ctrl+C.

## Code Style

Use plain JavaScript, HTML, and CSS without adding a framework or dependencies for small changes. Follow the existing two-space indentation, semicolon-terminated JavaScript, double-quoted strings, and descriptive camelCase names. Keep interface labels in Chinese to match the current app. Put procedural scene artwork and presets in `art.js`, interaction and editor state in `app.js`, image assets in `assets/`, and presentation rules in `style.css`. Preserve the existing script load order: `art.js` provides scene functions used by `app.js`.

## Editor Behavior

The editor has switchable base and frame modes. Keep shared scene layers editable in both modes; frame mode also supports floating artwork, frame stickers, and artwork extending beyond the opening while remaining within the outside edge. For selected artwork crossing the opening, the red dashed guide marks only the overlap with the inner edge. Editing actions should participate in undo/redo and keyboard shortcuts. Paper base thickness is fixed at 1. The frame supports paper and resin; the base supports paper, acrylic, and resin.

## Verification

There is no automated test or lint setup. For JavaScript edits, run `node --check app.js`, `node --check art.js`, and/or `node --input-type=module --check < frame-renderer.js` as appropriate. For interface or behavior changes, launch the local server and verify the affected controls in a browser. Check both the default oblique view and front view when changing canvas geometry. Verify PNG export when changing export or rendering behavior; routine editor changes do not require repeating an export check.

## Commits and Pull Requests

Recent commits use short imperative summaries, such as `Build 2.5D scene figurine editor` and `Remove development log from repository`. Continue with concise imperative subjects. Pull requests should explain the user-visible change, list manual checks performed, and include a screenshot for visual changes. Keep generated macOS `._*` metadata files out of commits.

## Scope and Configuration

The app currently runs entirely in the browser and has no server-side secrets or configuration files. Prefer browser-local processing for uploaded images and avoid committing user-provided artwork or exported scenes unless explicitly requested.
