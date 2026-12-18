# Repository Guidelines

## Project Structure

This repository is a browser app with no build step. `index.html` defines the interface, `style.css` contains layout and styling, `app.js` implements editing, history, and Canvas 2D composition, and `art.js` creates the example scene, base presets, and surface finishes. `frame-renderer.js` renders the outer frame and base plate with the locally vendored Three.js r180 modules in `vendor/three`. Keep the Three.js license alongside the vendored modules. Built-in paper diorama artwork and its generation prompt live in `assets/paper-diorama/`.

## Run Locally

Serve the repository root over HTTP so the browser can load its scripts and use file inputs:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000/`. For the loopback-only preview on port 8768, run `python3 -m http.server 8768 --bind 127.0.0.1`. No package installation or build step is required. Stop the server with Ctrl+C.

## Code Style

Use plain JavaScript, HTML, and CSS without adding a framework or dependencies for small changes. Follow the existing two-space indentation, semicolon-terminated JavaScript, double-quoted strings, and descriptive camelCase names. Keep interface labels in Chinese to match the current app. Put procedural scene artwork and presets in `art.js`, interaction and editor state in `app.js`, image assets in `assets/`, and presentation rules in `style.css`. Preserve the existing script load order: `art.js` provides scene functions used by `app.js`.

## Interface and Layout

- The app is called 「夹心饼干盒」. Build on the 2.5D paper collage metaphor: flat artwork gains depth through layer offsets and occlusion. The interface uses a warm paper yellow background, olive brown controls, and an irregular white paper shape behind the preview (`assets/workspace-paper.svg`). Keep this decorative paper outside the canvas so it does not become part of PNG exports.
- Keep the title centered with clear space around it. Its SyaoranThenKhung glyph outlines live in `assets/title-glyphs.svg`. The top face sits above and to the left of the rear face. Nearby glyphs rise farther in that direction on hover, creating a wave. Use the same fill on the top and sides and match the side hatching to the edge lines. Respect reduced motion. The browser icon comes from `assets/coin-favicon.svg`.
- As the pointer passes over the title, play one short cork pop for each rising glyph. Put an icon-only sound toggle in the top-right of the site header using the same raised button style as the editor actions. Sound starts enabled and the toggle controls both the title and the paper sounds. Try to play on hover when the browser permits it, with regular page interaction available to unlock audio.
- Use the title's cream fill, brown outlines, and diagonal hatching for the raised buttons. Apply this style to the preview buttons and sidebar action buttons. Sidebar tabs and choice controls stay flat. Raised buttons move down and right until the face meets the rear outline. Disabled actions retain their thickness and use the muted palette.
- On desktop, keep the preview on the left and editing controls on the right. Use a top tab bar for 「样式」「素材」「场景」 and keep layer controls and artwork together under 「素材」. Keep the panel background integrated with the page below the tab bar. Let long tab contents scroll within the desktop sidebar so the tab bar and scene actions stay accessible.
- Use the SyaoranThenKhung SVG glyphs in `assets/editor-tabs.svg` for the editor tabs, mode switch, and smaller 「外框贴纸」 and 「素材库」 titles. Idle tab labels are solid brown. Hovered, pressed, and selected labels have cream interiors and `#E26830` outlines. Hover and press show the corresponding orange hand-drawn artwork. When the pointer moves between tabs, the outgoing artwork fades as the incoming artwork enters. The selected label keeps its outline after the pointer leaves. 「场景」 uses its two hover and press illustrations.
- Use smooth hand-drawn divider lines under the tabs and above 「清空」「载入示例」. These two dividers have different curves and share the standard divider color `--line`. Keep them visually distinct from the straight dividers within other sidebar panels.
- In 「样式」, the selected 「底板」 label has a hand-drawn underline, and the selected 「外框」 label has a hand-drawn outline around it. Use one continuous stroke to slide the underline right and draw the outline, then reverse the same motion when returning to 「底板」. Keep the control width stable when the panel scrolls. Respect reduced motion.
- Put each material or shape selector after its label. Use cream surfaces, rounded brown borders, and a highlighted checked option in supported browser pickers. Keep the native picker fallback. Preserve the chosen base shape when switching material or artwork presets. In 「底板」, place material and shape first and the four equal artwork cards last, ordered 「上传」「草地」「沙洲」「湖蓝」. In 「外框」, show the sticker library expanded by default with 「上传」 as the first card. Its solid brown title uses a hand-drawn triangle to indicate the open or closed state.
- List scene layers from back to front in 「素材」, with the foreground at the bottom. Keep layer rows and inline rename fields borderless. Show olive-brown hover and selection fills across the whole row. Use a compact ＋ and six-dot handle on the left with tooltips. Show artwork directly on each row as partially overlapping cards. Raise the hovered card and show its name.
- Show 「素材库」 expanded by default with the same hand-drawn disclosure triangle as 「外框贴纸」. Leave the area above it free of a straight divider. Keep this library empty. Start with empty scene layers and insert built-in scene artwork only through 「载入示例」. Show the selected artwork’s size slider above the library.
- Keep the top tab named 「场景」 and its lighting section named 「光影」. In frame mode, show a matching 「特效」 heading and a library of transparent, round previews with labels below. Offer 「无特效」「下雪」「泡沫」「下雨」「星尘」 as flat choices.
- Keep 「撤销」「恢复」「下载 PNG」 at the upper right of the preview. Put zoom, 「正视图」, and the projection switch in the preview footer. Align 「清空」 and 「载入示例」 in the desktop sidebar footer with 「正视图」. Let the white work area expand on large displays while reserving enough width for the sidebar. At narrow widths, stack the preview above the editor.

## Editor Behavior

The editor has switchable base and frame modes. Keep shared scene layers editable in both modes; frame mode also supports floating artwork, frame stickers, and artwork extending beyond the opening while remaining within the outside edge. For selected artwork crossing the opening, the red dashed guide marks only the overlap with the inner edge. Editing actions should participate in undo/redo and keyboard shortcuts. Paper base thickness is fixed at 1. The frame supports paper and resin; the base supports paper, acrylic, and resin.

- Start the site on an empty frame scene. On 「清空」, rebuild the empty default layers 前景, 中景, 远景, and 背板. Display the empty 背板 layer only in frame mode. 「载入示例」 places the black cardstock in 背板. Hide that built-in cardstock in base mode and keep user-added artwork available there, including artwork added to 背板. Fit the built-in cardstock to the current opening and underpaint the inner bevel of a closed frame to prevent light seams at steep angles. Preserve the front-opening depth mask and use the same composition for previews and PNG exports.
- Use ＋ to insert a layer below its row, the handle to reorder layers, and a double-click to rename a layer. Limit the scene to five ordinary layers, excluding the default 背板 layer, and limit each layer to five images. Show an in-page notice when an addition exceeds capacity. For batch imports, fill the remaining slots and report excess files.
- Put 「导入图片」 immediately to the left of the shared trash button and show 「支持多选」 in its tooltip. With an ordinary artwork selected, switch the import button to 「替换素材」 and make a trash click delete only that artwork. Otherwise a trash click targets the selected layer. Dropping a layer handle or artwork card onto the trash targets the dragged item, including when another item is selected.
- Hit-test visible artwork across all layers in both scene modes using the projected coordinates and the artwork's alpha. Prioritize the topmost visible artwork where pieces overlap. When ordinary artwork is selected from the preview, open 「素材」, highlight its layer and card, and expose its editing controls.
- When the mouse passes over visible artwork in the preview with no button held, briefly curl the paper and play a short flip sound. Keep the effect transient and out of history and exports. Cancel the curl when an edit starts and respect reduced motion. Keep the preview canvas free of a focus outline while retaining keyboard access and artwork selection handles.
- Apply scene effects only in frame mode, clip them to the projected front opening, and draw frame stickers above them. Include a still frame of the selected effect in PNG exports. Respect reduced motion.
- Use the same rounded range track in the preview and sidebar. Draw the vertical handle against the full inner height and let the rounded track clip it at the ends. Use the range control's paper track and brown handle colors for vertical scrollbars. Keep sidebar number fields synchronized with their sliders. On Enter or blur, clamp and snap to the slider's current bounds and step, and use the slider's editing path so history and rendering update together. Empty input restores the current value.
- Center status notices and confirmation dialogs. Use the site's cream fill and brown outline. Use an in-page dialog for confirmations, focus 「取消」 on open, and let Escape dismiss the dialog without applying the action.
- Parallel projection is the default. The switch label names the projection it will activate. Keep the Canvas artwork, Three.js geometry, editing coordinates, and export on the same projection. When touching frame occlusion, preserve the intact frame beneath the artwork and keep the depth masks clipped to the front opening.
- 「边框粗细」 is independent of external frame width, height, and depth. Its default is 26 and its slider range is 8–80. Use the same value for the opening geometry, clipping, hit testing, sticker placement, and export. Changes to the value must invalidate cached Three.js frame geometry and be undoable.
- Selecting a frame sticker on the preview opens 「样式」 in frame mode. Switching to 「素材」 or 「场景」 clears the sticker selection. Position the compact 「删除所选贴纸」 button at the right of the sticker title and show it only when a sticker is selected. Stickers, including 「波浪装饰框」, resize from the canvas corner handles. The size slider belongs to ordinary layer artwork. Deleting a sticker clears its handles.
- Keep toolbar undo and redo on the same history as `⌘/Ctrl+Z`, `⌘/Ctrl+Shift+Z`, and `Ctrl+Y`. Preserve the current preview angle, zoom, and projection when restoring edit history. Keep 「书页标题条」 out of the built-in example and asset library.

## Verification

There is no automated test or lint setup. For JavaScript edits, run `node --check app.js`, `node --check art.js`, and/or `node --input-type=module --check < frame-renderer.js` as appropriate. For interface or behavior changes, launch the local server and verify the affected controls in a browser. Check both the default oblique view and front view when changing canvas geometry. Verify PNG export when changing export or rendering behavior; routine editor changes do not require repeating an export check.

When editing the responsive layout, check a 2560 × 1440 browser viewport, a standard desktop viewport, and the narrow stacked layout. Confirm that the paper preview and sidebar fit, and that preview controls and long tab contents remain reachable. For projection or occlusion changes, switch projections in both base and frame modes, resize a populated frame, and inspect the opening and bottom edge in preview and export.

## Commits and Pull Requests

Recent commits use short imperative summaries, such as `Build 2.5D scene figurine editor` and `Remove development log from repository`. Continue with concise imperative subjects. Pull requests should explain the user-visible change, list manual checks performed, and include a screenshot for visual changes. Keep generated macOS `._*` metadata files out of commits.

Keep website references, design decisions, and recordings in the local `开发过程日志.md` and `appendix/`. Keep these local reference files out of commits and check the staged file list before committing.

## Scope and Configuration

The app currently runs entirely in the browser and has no server-side secrets or configuration files. Prefer browser-local processing for uploaded images and avoid committing user-provided artwork or exported scenes unless explicitly requested.
