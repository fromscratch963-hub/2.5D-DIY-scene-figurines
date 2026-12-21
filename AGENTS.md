# Repository Guidelines

## Project Structure

The website runs directly from the repository with no build step. `index.html` defines the interface, `style.css` contains layout and styling, `app.js` implements editing, history, and Canvas 2D composition, `gif.js` encodes GIF exports with a scene-derived shared palette, and `art.js` creates the example scene, base presets, and surface finishes. `frame-renderer.js` renders the outer frame and base plate with the locally vendored Three.js r180 modules in `vendor/three`. Keep the Three.js license alongside the vendored modules. Built-in paper diorama artwork and its generation prompt live in `assets/paper-diorama/`.

`minitool/` contains the Xiaohongshu version. Its build stages the shared website sources and artwork, adds the phone layout and container adapters, and transpiles the offline JavaScript for ES2017 and Chrome 61. Keep shared editing, history, drawing, and sound logic in the root source files. The mini tool loads the shared Three.js renderer from an offline classic script when WebGL 2 and the studio environment texture format are available. Keep Canvas 2D as the fallback for unavailable or lost contexts. Save exports to Photos through the Xiaohongshu bridge.

## Run Locally

Serve the repository root over HTTP so the browser can load its scripts and use file inputs:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000/`. For the loopback-only preview on port 8768, run `python3 -m http.server 8768 --bind 127.0.0.1`. No package installation or build step is required. Stop the server with Ctrl+C.

Build the offline mini tool and start the local workbench with Node.js 20+ and the installed `redapp` CLI.

```sh
npm install --prefix minitool
npm run --prefix minitool build
redapp dev --dir ./minitool/dist --agent
```

Open the workbench URL returned by `redapp`. Rebuild after changing shared sources or mini tool files. The build writes `minitool/dist/` and `minitool/cookie-box-minitool.zip`. Keep the package self-contained with `index.html` at its root and use relative paths for all assets.

## Code Style

Use plain JavaScript, HTML, and CSS without adding a framework or dependencies for small changes. Follow the existing two-space indentation, semicolon-terminated JavaScript, double-quoted strings, and descriptive camelCase names. Keep interface labels in Chinese to match the current app. Put procedural scene artwork and presets in `art.js`, interaction and editor state in `app.js`, image assets in `assets/`, and presentation rules in `style.css`. Preserve the existing script load order: `art.js` provides scene functions used by `app.js`.

## Interface and Layout

- The app is called 「夹心饼干盒」. Build on the 2.5D paper collage metaphor: flat artwork gains depth through layer offsets and occlusion. The interface uses a warm paper yellow background, olive brown controls, and an irregular white paper shape behind the preview (`assets/workspace-paper.svg`). Keep this decorative paper outside the canvas so it does not become part of PNG exports.
- Keep the title centered with clear space around it. Its SyaoranThenKhung glyph outlines live in `assets/title-glyphs.svg`. The top face sits above and to the left of the rear face. Nearby glyphs rise farther in that direction on hover, creating a wave. Use the same fill on the top and sides and match the side hatching to the edge lines. Respect reduced motion. The browser icon comes from `assets/coin-favicon.svg`.
- As the pointer passes over the title, play one short cork pop for each rising glyph. Put an icon-only sound toggle in the top-left of the site header using the same raised button style as the editor actions. Sound starts enabled and the toggle controls title, paper, rotation, and button sounds. Play short alternating 「铥」 ticks while the scene view rotates, with a minimum angle change and a minimum interval. Play one short low 「踏」 on activation of an enabled raised button. Try to play on hover when the browser permits it, with regular page interaction available to unlock audio.
- Play a short chime when selecting artwork. Loop only the active scene effect ambience, stopping the previous sound immediately on a switch or mute. Use soft wind and snow rustle for snow, aquarium bubble streams for foam, rain patter for rain, and scattered magical chimes for stardust. Keep paper hover sounds quiet.
- Use the title's cream fill, brown outlines, and diagonal hatching for the raised buttons. Apply this style to the preview buttons and sidebar action buttons. Sidebar tabs and choice controls stay flat. Raised buttons move down and right until the face meets the rear outline. Disabled actions retain their thickness and use the muted palette.
- On desktop, keep the preview on the left and editing controls on the right. Use a top tab bar for 「样式」「素材」「场景」 and keep layer controls and artwork together under 「素材」. Keep the panel background integrated with the page below the tab bar. Let long tab contents scroll within the desktop sidebar so the tab bar and scene actions stay accessible.
- Use the SyaoranThenKhung SVG glyphs in `assets/editor-tabs.svg` for the editor tabs, mode switch, and smaller 「外框贴纸」 and 「素材库」 titles. Idle tab labels are solid brown. Hovered, pressed, and selected labels have cream interiors and `#E26830` outlines. Hover on an unselected tab shows its orange hover illustration. The selected tab matches its pressed label and illustration after the pointer leaves. Fade artwork between states. 「场景」 uses separate hover and press illustrations.
- Use smooth hand-drawn divider lines under the tabs and above 「清空」「载入示例」. These two dividers have different curves and share the standard divider color `--line`. Keep them visually distinct from the straight dividers within other sidebar panels.
- In 「样式」, the selected 「底板」 label has a hand-drawn underline, and the selected 「外框」 label has a hand-drawn outline around it. Use one continuous stroke to slide the underline right and draw the outline, then reverse the same motion when returning to 「底板」. Keep the control width stable when the panel scrolls. Respect reduced motion.
- Put each material or shape selector after its label. Use cream surfaces, rounded brown borders, and a highlighted checked option in supported browser pickers. Keep the native picker fallback. Preserve the chosen base shape when switching material or artwork presets. In 「底板」, place material and shape first and the four equal artwork cards last, ordered 「上传」「草地」「沙洲」「湖蓝」. In 「外框」, show the sticker library expanded by default with 「上传」 as the first card. Its solid brown title uses a hand-drawn triangle to indicate the open or closed state.
- List scene layers from back to front in 「素材」, with the foreground at the bottom. Keep layer rows and inline rename fields borderless. Show olive-brown hover and selection fills across the whole row. Use a compact ＋ and six-dot handle on the left with tooltips. Show artwork directly on each row as partially overlapping cards. Raise the hovered card and show its name.
- Show 「素材库」 expanded by default with the same hand-drawn disclosure triangle as 「外框贴纸」. Leave the area above it free of a straight divider. Keep this library empty. Start with empty scene layers and insert built-in scene artwork only through 「载入示例」. Show the selected artwork’s size slider above the library, with clockwise 90-degree rotation, horizontal flip, and vertical flip to its left.
- Keep the top tab named 「场景」 and its lighting section named 「光影」. In frame mode, show a matching 「特效」 heading and a library of transparent, round previews with labels below. Offer 「无特效」「下雪」「泡沫」「下雨」「星尘」 as flat choices.
- Use arrow icons with accessible names and shortcut tooltips for 「撤销」 and 「恢复」. Center them at the top inside the white preview. Put 「正视图」, projection, and the frame-only ratio switch at the upper right, with the ratio switch rightmost. The ratio switch names the target preset and toggles between 3:4 and 9:16. Place the vertical zoom slider halfway down the right edge inside the white preview, with larger values toward the top.
- Group 「清空」「载入示例」「导出」 at the center of the sidebar footer, with room for the raised button edges. Opening export slides the three actions down and brings in the centered 「下载PNG」「下载GIF」「截屏」「取消」 row. Cancel or resume editing to restore the scene actions. Respect reduced motion. Let the white work area expand on large displays and stack the preview above the editor at narrow widths.

## Xiaohongshu Interface

- At widths above 760 CSS pixels, share the website layout and controls. This covers the workbench iPad and Desktop modes. Keep the preview on the left and the editor on the right, with the vertical zoom slider, native color control, and standard layer dragging. Open material and shape menus beside their controls at every mini tool width. Keep focus feedback free of dark outer rings on sliders and menus. Keep touch sorting available on the six-dot handle. Preserve the scene and history across viewport changes.
- On phones, center the title and align the equally sized sound and undo buttons at the left. Place undo and redo at the upper left of the smooth white paper preview and the view controls at the upper right. Use single-finger artwork manipulation or view rotation on empty canvas. During a pinch, show a temporary right-side vertical zoom meter with the shared paper track, brown handle, and percentage. Fade it out after the gesture.
- With the detail sheet closed, center 「样式」「素材」「场景」 in three equal columns above the scene actions. Use solid brown glyphs and a hand-drawn divider that spans the row. Opening the sheet hides the main tabs and scene actions. Put the secondary switch and the icon-only close button in the sheet header. The sheet is full-width with rounded top corners and a top shadow.
- Open each detail sheet at one-third viewport height. An upward swipe expands it to half height only when the active content overflows at the settled one-third height. Synchronize sheet motion and preview resizing, repainting the model throughout. Keep scrollable content reachable and respect reduced motion.
- Use 「底板／外框」 under 「样式」, 「图层／素材库」 under 「素材」, and 「光影／特效」 under 「场景」. Hide 「特效」 in base mode. Use the same SyaoranThenKhung outline sizing, selected glyph outlines, and hand-drawn underline-to-outline transition for all secondary switches. Keep the lighting direction hint and omit the duplicate phone lighting heading. Open phone dropdowns beside their controls and slide the themed color picker up from the bottom.
- Preserve the raised buttons' website face, hatching, and down-right press motion, with enough touch feedback time for a quick tap. Swipe across the title to use the website glyph wave and sounds. Start with sound enabled. The first eligible rotation or raised-button activation should play without a prior control tap. Use the same sound toggle to mute all sounds. Support both browser input and the workbench's forwarded touch events.

- Use the same SyaoranThenKhung glyph outlines, sizing, selection strokes, and transition for all secondary switches. Keep the sound toggle at the upper left on every layout.
- Verify paper and resin frames in the local workbench against the website when changing rendering. Test WebGL 2 and the Canvas fallback separately.

## Editor Behavior

The editor has switchable base and frame modes. Keep shared scene layers editable in both modes; frame mode also supports floating artwork, frame stickers, and artwork extending beyond the opening while remaining within the outside edge. For selected artwork crossing the opening, the red dashed guide marks only the overlap with the inner edge. Editing actions should participate in undo/redo and keyboard shortcuts. Paper base thickness is fixed at 1. The frame supports paper and resin; the base supports paper, acrylic, and resin.

- Open and reset to an empty 9:16 frame (288 × 512) in front view. On 「清空」, rebuild the empty default layers 前景, 中景, 远景, and 背板. Display the empty 背板 layer only in frame mode. 「载入示例」 places the black cardstock in 背板. Hide that built-in cardstock in base mode and keep user-added artwork available there, including artwork added to 背板. Fit the built-in cardstock to the current opening and underpaint the inner bevel of a closed frame to prevent light seams at steep angles. Preserve the front-opening depth mask and use the same composition for previews and PNG exports.
- Use ＋ to insert a layer below its row, the handle to reorder layers, and a double-click to rename a layer. Limit the scene to five ordinary layers, excluding the default 背板 layer, and limit each layer to five images. Show an in-page notice when an addition exceeds capacity. For batch imports, fill the remaining slots and report excess files.
- Drag artwork cards between layers or reorder them within a layer. Cards read from back to front, left to right. Keep the moved artwork selected and make each move undoable. In the mini tool, select a card before dragging it by touch. Keep the touch drag separate from detail-sheet scrolling and expansion, including in the workbench.
- Put 「导入图片」 immediately to the left of the shared trash button and show 「支持多选」 in its tooltip. With an ordinary artwork selected, switch the import button to 「替换素材」 and make a trash click delete only that artwork. Otherwise a trash click targets the selected layer. Dropping a layer handle or artwork card onto the trash targets the dragged item, including when another item is selected.
- Hit-test visible artwork across all layers in both scene modes using the projected coordinates and the artwork's alpha. Prioritize the topmost visible artwork where pieces overlap. When ordinary artwork is selected from the preview, open 「素材」, highlight its layer and card, and expose its editing controls.
- When the mouse passes over visible artwork in the preview with no button held, briefly curl the paper and play a short flip sound. Keep the effect transient and out of history and exports. Cancel the curl when an edit starts and respect reduced motion. Keep the preview canvas free of a focus outline while retaining keyboard access and artwork selection handles.
- Distribute frame effects throughout the inner volume. Interleave particles with artwork by depth, clip to the projected front opening and interior walls, and draw frame stickers above the effects. Respect reduced motion.
- Give ordinary artwork a rotation handle above its oriented bounds. Rotate the selection outline, resize corners, and rotation handle with the artwork. Use the transformed artwork for alpha hit testing, layer compositing, occlusion, and export. Rotation and flips participate in undo/redo.
- Give regular frame stickers the same canvas rotation handle. Update the alpha mask and keep the sticker attached to the rim as it rotates. Keep the surround decoration aligned with the frame.
- Keep frame width and height independently adjustable. Show geometry sliders under 「样式」 without adjacent number inputs. Keep the three-column label, slider, and number layout for 「光影」.
- Render PNG and GIF at the same resolution and crop to the visible projected bounds, including in oblique views. Keep one crop across GIF frames. Preserve background transparency and include the selected effect in both formats. Animated GIF effects loop seamlessly every three seconds at 10 frames per second. Show the duration in the GIF success notice.
- Use the same rounded range track in the preview and sidebar. Draw the vertical handle against the full inner height and let the rounded track clip it at the ends. Use the range control's paper track and brown handle colors for vertical scrollbars. Keep sidebar number fields synchronized with their sliders. On Enter or blur, clamp and snap to the slider's current bounds and step, and use the slider's editing path so history and rendering update together. Empty input restores the current value.
- Center status notices and confirmation dialogs. Use the site's cream fill and brown outline. Use an in-page dialog for confirmations, focus 「取消」 on open, and let Escape dismiss the dialog without applying the action.
- Parallel projection is the default. The switch label names the projection it will activate. Keep the Canvas artwork, Three.js geometry, editing coordinates, and export on the same projection. When touching frame occlusion, preserve the intact frame beneath the artwork and keep the depth masks clipped to the front opening.
- 「边框粗细」 is independent of external frame width, height, and depth. Its default is 26 and its slider range is 8–80. Use the same value for the opening geometry, clipping, hit testing, sticker placement, and export. Changes to the value must invalidate cached Three.js frame geometry and be undoable.
- Selecting a frame sticker on the preview opens 「样式」 in frame mode. Switching to 「素材」 or 「场景」 clears the sticker selection. Position the compact 「删除所选贴纸」 button at the right of the sticker title and show it only when a sticker is selected. Stickers, including 「波浪装饰框」, resize from the canvas corner handles. The size slider belongs to ordinary layer artwork. Deleting a sticker clears its handles.
- Keep toolbar undo and redo on the same history as `⌘/Ctrl+Z`, `⌘/Ctrl+Shift+Z`, and `Ctrl+Y`. Preserve the current preview angle, zoom, and projection when restoring edit history. Keep 「书页标题条」 out of the built-in example and asset library.

## Verification

Keep `moominExample` in `app.js` as the shared snapshot for 「载入示例」. Preserve artwork order, placement, transforms, frame and lighting settings, and the saved camera. The preset uses 「下雪」 and places 「电精灵三人组」「史丁奇」「手绘双星」 on the outer frame. When updating it, load the preset in the website and the mini tool build and compare the restored state with the captured scene.

There is no automated test or lint setup. For JavaScript edits, run `node --check app.js`, `node --check art.js`, `node --check gif.js`, and/or `node --input-type=module --check < frame-renderer.js` as appropriate. For interface or behavior changes, launch the local server and verify the affected controls in a browser. Check both front and oblique views when changing canvas geometry. Verify PNG and GIF when changing export or rendering behavior. For GIF changes, check decoded dimensions, transparency, duration, and the loop seam. Routine editor changes do not require repeating export checks.

When editing the responsive layout, check a 2560 × 1440 browser viewport, a standard desktop viewport, and the narrow stacked layout. Confirm that the paper preview and sidebar fit, and that preview controls and long tab contents remain reachable. For projection or occlusion changes, switch projections in both base and frame modes, resize a populated frame, and inspect the opening and bottom edge in preview and export.

For mini tool changes, rebuild and verify the offline ZIP and its entry point. Check the local workbench in iPhone, iPad, and Desktop modes. On phones, verify pinch feedback, detail-sheet opening and closing, overflow-dependent expansion, and opening menus while the panel scrolls. Check first-interaction audio in a fresh preview and verify that the sound toggle mutes both rotation and raised-button sounds. Record workbench results separately from Android and iOS device checks.

## Commits and Pull Requests

Recent commits use short imperative summaries, such as `Build 2.5D scene figurine editor` and `Remove development log from repository`. Continue with concise imperative subjects. Pull requests should explain the user-visible change, list manual checks performed, and include a screenshot for visual changes. Keep generated macOS `._*` metadata files out of commits.

Keep website references, design decisions, and recordings in the local `开发过程日志.md` and `appendix/`. Keep these local reference files, unused reference assets, `minitool/node_modules/`, `minitool/dist/`, and the generated mini tool ZIP out of commits. Check the staged file list before committing.

## Scope and Configuration

The app currently runs entirely in the browser and has no server-side secrets or configuration files. Prefer browser-local processing for uploaded images and avoid committing user-provided artwork or exported scenes unless explicitly requested.
