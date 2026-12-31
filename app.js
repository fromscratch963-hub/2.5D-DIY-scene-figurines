"use strict";

const $ = id => document.getElementById(id);
const isMiniTool = typeof MINI_TOOL !== "undefined";
const miniCompactViewport = isMiniTool && matchMedia("(max-width: 760px)");

function useCompactMiniEditor() {
  return Boolean(miniCompactViewport && miniCompactViewport.matches);
}
const canvas = $("scene");
const ctx = canvas.getContext("2d");
const presets = basePresets();
const paperBaseThickness = 1;
const defaultBase = { ...presets[0], shape: "oval", width: 500, depth: 320, thickness: 12, material: "acrylic" };
const paperTile = paperTexture();
let base = { ...defaultBase };
const views = {
  base: { angled: { yaw: .10, pitch: .48 }, front: { yaw: 0, pitch: .19 }, min: .12, max: .78 },
  frame: { angled: { yaw: .18, pitch: .10 }, front: { yaw: 0, pitch: 0 }, min: -.5, max: .5 }
};
const frameColors = { paper: "#caac83", resin: "#ef6069" };
const defaultFrame = { width: 288, height: 512, depth: 144, rim: 26, openSides: false, openTop: false, material: "paper", color: frameColors.paper };
let customFrameColors = { ...frameColors };
let sceneRenderer;
let sceneRendererLoad;
let frame = { ...defaultFrame };
let mode = "frame";
const modeViews = {};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

let layers = [];
let active = layers[0];
let lastSceneLayer = active;
let draggedLayer = null;
let draggedPiece = null;
const maxSceneLayers = 5;
const maxLayerImages = 6;
const stickerLayer = { name: "外框", pieces: [] };
let selected = null;
let view = { ...views.frame.front };
let gesture;
let pendingRotationSound;
let hoveredArtwork = null;
let paperFlip = null;
const paperFlipDuration = 360;
let sceneTitle = "纸盒剧场 · 姆明";
let exampleLoad;
let statusTimer;
let sceneVersion = 0;
let renderFrame = 0;
let effectFrame = 0;
let lastEffectDraw = 0;
let sceneEffect = "none";
let interactionAudio;
let interactionOutput;
let soundEnabled = true;
let playingAmbience;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const effectParticles = Array.from({ length: 76 }, () => ({
  depth: Math.random(), x: Math.random(), y: Math.random(), size: Math.random(), speed: Math.random(), phase: Math.random() * Math.PI * 2
}));
const particlesByDepth = [...effectParticles].sort((a, b) => b.depth - a.depth);
const foamByDepth = effectParticles.slice(0, 42).sort((a, b) => b.depth - a.depth);
const snowLoopParticles = particlesByDepth.filter((_, index) => index % 3 === 0);
const foamLoopParticles = foamByDepth.filter((_, index) => index % 3 === 0);
const undoStack = [];
const redoStack = [];
let rangeEdit;
const defaultLight = { direction: 315, tilt: 32, strength: 44 };
let light = { ...defaultLight };
const layerBuffer = document.createElement("canvas");
const shadowBuffer = document.createElement("canvas");

function copyPiece(piece) {
  return piece.frame ? { ...piece, frame: { ...piece.frame } } : { ...piece };
}

function snapshot() {
  return {
    layers: layers.map(layer => ({ ...layer, pieces: layer.pieces.map(copyPiece) })),
    stickers: stickerLayer.pieces.map(copyPiece),
    activeIndex: layers.indexOf(active), lastLayerIndex: layers.indexOf(lastSceneLayer),
    selectedIndex: active?.pieces.indexOf(selected) ?? -1,
    base: { ...base }, frame: { ...frame }, colors: { ...customFrameColors },
    light: { ...light }, sceneEffect, mode, sceneTitle
  };
}

function updateHistoryButtons() {
  $("undo").disabled = $("workspace").inert || !undoStack.length;
  $("redo").disabled = $("workspace").inert || !redoStack.length;
}

function remember(before = snapshot()) {
  closeExportForEdit();
  undoStack.push(before);
  if (undoStack.length > 60) undoStack.shift();
  redoStack.length = 0;
  updateHistoryButtons();
}

function rememberInput(event) {
  if (rangeEdit === event.target) return;
  remember();
  rangeEdit = event.target;
}

function restoreHistory(from, to) {
  closeExportForEdit();
  const state = from.pop();
  if (!state) return;
  to.push(snapshot());
  sceneVersion++;
  exampleLoad = null;
  rangeEdit = null;
  gesture = null;
  layers = state.layers;
  stickerLayer.pieces = state.stickers;
  lastSceneLayer = layers[state.lastLayerIndex] ?? layers[0];
  active = state.activeIndex < 0 ? stickerLayer : layers[state.activeIndex];
  selected = active.pieces[state.selectedIndex] ?? null;
  base = state.base;
  frame = state.frame;
  customFrameColors = state.colors;
  light = state.light;
  sceneEffect = state.sceneEffect ?? "none";
  if (mode !== state.mode) modeViews[mode] = { ...view };
  mode = state.mode;
  sceneTitle = state.sceneTitle;
  refreshBase();
  refreshFrame();
  refreshLight();
  updateHistoryButtons();
  refreshMode();
  if (selected?.sticker && $("layer-tools").hidden) revealSelectedMaterial();
}

$("undo").onclick = () => restoreHistory(undoStack, redoStack);
$("redo").onclick = () => restoreHistory(redoStack, undoStack);
for (const event of ["change", "focusout"]) {
  document.addEventListener(event, ({ target }) => {
    if (rangeEdit === target) rangeEdit = null;
  });
}
document.addEventListener("keydown", event => {
  if (event.defaultPrevented || event.isComposing || $("workspace").inert || $("crop-dialog").open || $("confirm-dialog").open || $("example-dialog").open ||
      event.target.closest?.('textarea, [contenteditable], input:not([type="range"]):not([type="color"]):not([type="file"])')) return;
  const key = event.key.toLowerCase();
  if ((event.metaKey || event.ctrlKey) && !event.altKey && (key === "z" || key === "y")) {
    event.preventDefault();
    const redo = key === "y" || event.shiftKey;
    $(redo ? "redo" : "undo").click();
  } else if (!event.metaKey && !event.ctrlKey && !event.altKey &&
      (key === "backspace" || key === "delete")) {
    if (event.target.closest?.("#layers .row[aria-pressed=true]") && !$("delete-layer").disabled) {
      event.preventDefault();
      $("delete-layer").click();
    } else if (selected) {
      event.preventDefault();
      removeSelected();
    }
  }
});

function notify(message, duration = 2700) {
  $("status").textContent = message;
  clearTimeout(statusTimer);
  if (duration) statusTimer = setTimeout(() => { $("status").textContent = ""; }, duration);
}

function confirmAction(message, label) {
  const dialog = $("confirm-dialog");
  if (dialog.open) return Promise.resolve(false);
  $("confirm-message").textContent = message;
  $("confirm-action").textContent = label;
  dialog.returnValue = "cancel";
  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "confirm"), { once: true });
    dialog.showModal();
  });
}

function visiblePieces(layer) {
  return mode === "base" ? layer.pieces.filter(piece => !piece.frameOnly) : layer.pieces;
}

function visibleLayers() {
  return mode === "base" ? layers.filter(layer => !layer.defaultBacking || visiblePieces(layer).length) : layers;
}

// The frame has its own renderer. Include it only in the editor list.
function editorLayers() {
  const rows = visibleLayers().slice().reverse();
  if (mode === "frame") rows.push(stickerLayer);
  return rows;
}

function fixedLayer(layer) {
  return layer === stickerLayer || layer.defaultBacking;
}

function ordinaryLayerCount() {
  return layers.filter(layer => !fixedLayer(layer)).length;
}

let previewZoom = 1;
let perspective = false;

function projection(width, height, exporting = false) {
  if (!exporting && gesture?.camera) return gesture.camera;
  const cosYaw = Math.cos(view.yaw);
  const sinYaw = Math.sin(view.yaw);
  const cosPitch = Math.cos(view.pitch);
  const sinPitch = Math.sin(view.pitch);
  // Keep artwork planes parallel to the image plane, with depth converging
  // to a single vanishing point. Each layer can still use a Canvas transform.
  const perspectiveStrength = perspective ? 1 / Math.max(600, (mode === "base" ? base.depth : frame.depth) * 2.2) : 0;
  const depthFactor = z => 1 / (1 + z * perspectiveStrength);
  const project = (x, y, z) => {
    const factor = depthFactor(z);
    return [
      (cosYaw * x + sinYaw * z) * factor,
      (sinYaw * sinPitch * x + cosPitch * y - cosYaw * sinPitch * z) * factor
    ];
  };
  const bounds = [];
  if (mode === "frame") {
    for (const z of [0, frame.depth]) {
      for (const x of [-frame.width / 2, frame.width / 2]) {
        for (const y of [-frame.height / 2, frame.height / 2]) bounds.push(project(x, y, z));
      }
    }
    for (const sticker of stickerLayer.pieces) {
      const { x, y } = stickerPlacement(sticker);
      const [w, h] = dimensions(sticker);
      for (const [dx, dy] of cornerSigns) bounds.push(project(x + w * dx / 2, y + h * dy / 2, 0));
    }
  } else {
    bounds.push(...[-1, 1].flatMap(x => [-1, 1].flatMap(z =>
      [0, baseThickness()].map(y => project(x * base.width / 2, y, z * base.depth / 2)))));
    for (const layer of visibleLayers()) {
      for (const piece of visiblePieces(layer)) {
        const [w, h] = dimensions(piece);
        const y = pieceY(piece);
        for (const dx of [-1, 1]) {
          for (const dy of [-1, 1]) bounds.push(project(piece.x + w * dx / 2, y + h * dy / 2, layerDepth(layer)));
        }
      }
    }
  }
  const xs = bounds.map(([x]) => x);
  const ys = bounds.map(([, y]) => y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const scale = Math.min(width / (right - left + 82), height / (bottom - top + 80)) * (exporting ? 1 : previewZoom);
  const centerX = width / 2 - (left + right) * scale / 2;
  const centerY = height / 2 - (top + bottom) * scale / 2;
  const matrix = z => {
    const layerScale = scale * depthFactor(z);
    return [
      layerScale * cosYaw, layerScale * sinYaw * sinPitch, 0, layerScale * cosPitch,
      centerX + layerScale * sinYaw * z, centerY - layerScale * cosYaw * sinPitch * z
    ];
  };
  return {
    scale, matrix, centerX, centerY, cosYaw, sinYaw, cosPitch, sinPitch, perspectiveStrength,
    ground(y = 0, x = 0, z = 0) {
      const factor = depthFactor(z);
      const [px, py] = project(x, y, z);
      const groundScale = scale * factor;
      const a = groundScale * cosYaw;
      const b = groundScale * sinYaw * sinPitch;
      const c = groundScale * (sinYaw - px * perspectiveStrength);
      const d = groundScale * (-cosYaw * sinPitch - py * perspectiveStrength);
      return [a, b, c, d, centerX + px * scale - a * x - c * z, centerY + py * scale - b * x - d * z];
    },
    point(x, y, z) {
      const [px, py] = project(x, y, z);
      return [centerX + px * scale, centerY + py * scale];
    },
    local(x, y, z) {
      const [a, b, , d, e, f] = matrix(z);
      const localX = (x - e) / a;
      return { x: localX, y: (y - f - b * localX) / d };
    }
  };
}

function polygon(target, points, color) {
  target.beginPath();
  points.forEach(([x, y], index) => index ? target.lineTo(x, y) : target.moveTo(x, y));
  target.closePath();
  if (color) {
    target.fillStyle = color;
    target.fill();
  }
}

function layerDepth(layer) {
  if (layer === stickerLayer) return 0;
  if (mode === "frame") return frame.depth * layer.position;
  const reach = base.depth * .34;
  return reach * (2 * layer.position - 1);
}

function framePlacement(piece) {
  if (!piece.frame) {
    piece.frame = { x: piece.x, y: 0, scale: piece.scale };
    constrainFramePiece(piece, piece.frame.x, 0);
  }
  return piece.frame;
}

function placement(piece) {
  if (piece.sticker) return stickerPlacement(piece);
  return mode === "frame" ? framePlacement(piece) : piece;
}

function canTransformArtwork(piece) {
  return Boolean(piece && !piece.surround && !piece.fitOpening);
}

function rotatedArtworkSize(piece) {
  const angle = piece.rotation || 0;
  const cosine = Math.abs(Math.cos(angle));
  const sine = Math.abs(Math.sin(angle));
  return [piece.width * cosine + piece.height * sine, piece.width * sine + piece.height * cosine];
}

const artworkTransforms = new WeakMap();

function artworkImage(piece) {
  const { art, rotation = 0, flipX = false, flipY = false } = piece;
  if (!rotation && !flipX && !flipY) return art;
  const cached = artworkTransforms.get(piece);
  if (cached?.art === art && cached.rotation === rotation && cached.flipX === flipX && cached.flipY === flipY) {
    return cached.canvas;
  }

  const [width, height] = rotatedArtworkSize(piece);
  const image = document.createElement("canvas");
  const density = Math.max(art.width / piece.width, art.height / piece.height);
  image.width = Math.max(1, Math.ceil(width * density - 1e-8));
  image.height = Math.max(1, Math.ceil(height * density - 1e-8));
  const context = image.getContext("2d");
  context.translate(image.width / 2, image.height / 2);
  context.scale(image.width / width, image.height / height);
  context.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  context.rotate(rotation);
  context.drawImage(art, -piece.width / 2, -piece.height / 2, piece.width, piece.height);
  artworkTransforms.set(piece, { art, rotation, flipX, flipY, canvas: image });
  return image;
}

function frameArtworkSize(piece) {
  if (piece.fitOpening) {
    return [frame.width - frame.rim * 2, frame.height - frame.rim * 2];
  }
  return rotatedArtworkSize(piece);
}

function dimensions(piece) {
  if (piece.surround) {
    const scale = piece.scale ?? 1;
    return [(frame.width + 24) * scale, (frame.height + 24) * scale];
  }
  const scale = piece.sticker ? piece.scale : placement(piece).scale;
  const [width, height] = mode === "frame" && !piece.sticker ? frameArtworkSize(piece) : rotatedArtworkSize(piece);
  return [width * scale, height * scale];
}

function pieceY(piece) {
  if (piece.sticker) return stickerPlacement(piece).y;
  if (mode === "frame") return framePlacement(piece).y;
  if (piece.foot === undefined) {
    const mask = imageMask(piece);
    let foot = 0;
    for (let i = 3; i < mask.length; i += 4) {
      if (mask[i] > 40) foot = Math.floor(i / (96 * 4)) + 1;
    }
    piece.foot = (foot || 96) / 96 - .5;
  }
  return -dimensions(piece)[1] * piece.foot;
}

function boardOutline(target) {
  const { shape, width, depth } = base;
  if (shape === "oval") {
    target.moveTo(width / 2, 0);
    target.ellipse(0, 0, width / 2, depth / 2, 0, 0, Math.PI * 2);
    target.closePath();
  }
  else target.roundRect(-width / 2, -depth / 2, width, depth, Math.min(width, depth) * .16);
}

function projectedBoardOutline(target, camera, height) {
  if (!camera.perspectiveStrength) {
    target.save();
    target.transform(...camera.ground(height));
    boardOutline(target);
    target.restore();
    return;
  }
  const halfWidth = base.width / 2;
  const halfDepth = base.depth / 2;
  const oval = base.shape === "oval";
  const radius = Math.min(base.width, base.depth) * .16;
  for (let quadrant = 0; quadrant < cornerSigns.length; quadrant++) {
    const [sx, sz] = cornerSigns[quadrant];
    for (let step = 0; step <= 12; step++) {
      const angle = Math.PI / 2 * (quadrant + 2 + step / 12);
      const x = oval ? halfWidth * Math.cos(angle) : sx * (halfWidth - radius) + radius * Math.cos(angle);
      const z = oval ? halfDepth * Math.sin(angle) : sz * (halfDepth - radius) + radius * Math.sin(angle);
      const point = camera.point(x, height, z);
      if (quadrant || step) target.lineTo(...point);
      else target.moveTo(...point);
    }
  }
  target.closePath();
}

function baseThickness() {
  return base.material === "paper" ? paperBaseThickness : base.thickness;
}

function drawBase(target, pixelWidth, pixelHeight, camera, ray, exporting) {
  const { width, depth, art, material } = base;
  const thickness = baseThickness();
  const finish = surfaceMaterials[material];
  if (!exporting) {
    target.save();
    target.transform(...camera.ground(thickness));
    target.translate(7, -8);
    target.scale(width / 2, depth / 2);
    const shadow = target.createRadialGradient(0, 0, .48, 0, 0, 1.16);
    shadow.addColorStop(0, "#34493269");
    shadow.addColorStop(1, "#34493200");
    target.fillStyle = shadow;
    target.fillRect(-1.17, -1.17, 2.34, 2.34);
    target.restore();
  }

  const image = sceneRenderer?.drawBase(pixelWidth, pixelHeight, camera, { ...base, thickness }, ray);
  if (image) {
    target.drawImage(image, 0, 0);
    return;
  }

  // Fill the stacked outlines once so translucent sides have even opacity.
  target.beginPath();
  for (let y = thickness; y >= 0; y--) {
    projectedBoardOutline(target, camera, y);
  }
  target.save();
  target.globalAlpha = finish.sideOpacity;
  target.fillStyle = base.edge;
  target.fill();
  target.restore();

  target.save();
  target.beginPath();
  projectedBoardOutline(target, camera, 0);
  target.transform(...camera.ground());
  target.save();
  target.globalAlpha = finish.opacity;
  target.fillStyle = base.color;
  target.fill();
  target.restore();
  target.save();
  target.clip();
  const texture = art || base.texture;
  if (texture) {
    const fit = Math.max(width / texture.width, depth / texture.height);
    const w = texture.width * fit;
    const h = texture.height * fit;
    target.save();
    target.scale(1, -1);
    if (material === "acrylic") target.globalAlpha = .88;
    target.drawImage(texture, -w / 2, -h / 2, w, h);
    target.restore();
  }
  if (material === "paper") {
    target.fillStyle = target.createPattern(paperTile, "repeat");
  } else {
    const center = clamp(.46 + view.yaw * .36 - view.pitch * .12, .20, .76);
    const spread = material === "acrylic" ? .10 : .24;
    const gloss = target.createLinearGradient(-width / 2, depth / 2, width / 2, -depth / 2);
    gloss.addColorStop(0, "transparent");
    gloss.addColorStop(Math.max(0, center - spread), "transparent");
    gloss.addColorStop(center, `rgba(255,255,255,${finish.reflection * .36})`);
    gloss.addColorStop(Math.min(1, center + spread), "transparent");
    target.fillStyle = gloss;
  }
  target.fillRect(-width / 2, -depth / 2, width, depth);
  target.restore();
  target.lineWidth = finish.edgeWidth;
  target.strokeStyle = finish.edgeColor;
  target.stroke();
  target.restore();
}

function rectangle(x, y, z, point) {
  return [[-x,-y],[x,-y],[x,y],[-x,y]].map(([x,y]) => point(x,y,z));
}

function face(target, points, start, end) {
  const [a,b,c,d] = points;
  const x = (a[0] + b[0]) / 2;
  const y = (a[1] + b[1]) / 2;
  const dx = (c[0] + d[0]) / 2;
  const dy = (c[1] + d[1]) / 2;
  if (Math.hypot(dx - x, dy - y) < .01) return;
  const shade = target.createLinearGradient(x, y, dx, dy);
  shade.addColorStop(0, start);
  shade.addColorStop(1, end);
  polygon(target, points, shade);
}

// The two thin end rims hold the remaining walls together. Coordinates use
// editor axes (y down, z toward the back), in back-to-front drawing order.
function frameBars() {
  if (!frame.openSides && !frame.openTop) return null;
  const { width, height, rim, depth } = frame;
  const x = width / 2;
  const y = height / 2;
  const lip = Math.min(6, rim / 2, depth / 6);
  const bars = [];
  function section(front, back, end) {
    if (end || !frame.openTop) bars.push([-x, -y, x, -y + rim, front, back]);
    bars.push([-x, y - rim, x, y, front, back]);
    if (end || !frame.openSides) {
      const top = !end && frame.openTop ? -y : -y + rim;
      bars.push([-x, top, -x + rim, y - rim, front, back]);
      bars.push([x - rim, top, x, y - rim, front, back]);
    }
  }
  section(depth - lip, depth, true);
  section(lip, depth - lip, false);
  section(0, lip, true);
  return bars;
}

function projectedBar(camera, [left, top, right, bottom, front, back], z = back) {
  const corners = [[left, top], [right, top], [right, bottom], [left, bottom]];
  return [front, Math.min(back, z)].map(depth => corners.map(([x, y]) => camera.point(x, y, depth)));
}

function signedArea2(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

// Only the portion of each solid bar in front of this layer can hide it.
// Use its projected silhouette for both painting and pointer hit testing.
function barSilhouette(camera, bar, z) {
  const [near, far] = projectedBar(camera, bar, z);
  const points = near.concat(far).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function chain(vertices) {
    const result = [];
    for (const point of vertices) {
      while (result.length > 1 && signedArea2(result[result.length - 2], result[result.length - 1], point) <= 0) result.pop();
      result.push(point);
    }
    result.pop();
    return result;
  }
  const hull = chain(points).concat(chain(points.reverse()));
  const path = new Path2D();
  hull.forEach(([x, y], i) => i ? path.lineTo(x, y) : path.moveTo(x, y));
  path.closePath();
  return path;
}

function clipFrameBars(target, camera, bars, z) {
  for (const bar of bars) {
    if (bar[4] >= z) continue;
    const path = barSilhouette(camera, bar, z);
    path.rect(0, 0, target.canvas.width, target.canvas.height);
    target.clip(path, "evenodd");
  }
}

function drawFrame(target, width, height, camera, ray, flip, exporting, effectTime) {
  const { scale, point, matrix } = camera;
  const edgeX = frame.width / 2;
  const edgeY = frame.height / 2;
  const openingX = edgeX - frame.rim;
  const openingY = edgeY - frame.rim;
  const { depth } = frame;
  const outside = rectangle(edgeX, edgeY, 0, point);
  const back = rectangle(edgeX, edgeY, depth, point);
  const mouth = rectangle(openingX, openingY, 0, point);
  const rear = rectangle(openingX, openingY, depth, point);

  if (!exporting) {
    target.save();
    target.translate(width / 2 + scale * 11, height / 2 + scale * (edgeY + 12));
    target.scale(scale * edgeX / 210, scale * .18);
    const shadow = target.createRadialGradient(0, 0, 20, 0, 0, 239);
    shadow.addColorStop(0, "#24392c59");
    shadow.addColorStop(.72, "#24392c40");
    shadow.addColorStop(1, "#24392c00");
    target.fillStyle = shadow;
    target.fillRect(-240, -240, 480, 480);
    target.restore();
  }

  const bars = frameBars();
  const frameLayers = projectedLayers();
  const backing = frameLayers.find(layer => layer.key.defaultBacking && layer.z === depth)?.pieces.find(piece =>
    piece.piece.fitOpening && piece.x <= -openingX && piece.y <= -openingY &&
    piece.x + piece.width >= openingX && piece.y + piece.height >= openingY);
  if (backing && !bars) {
    // Cover the closed opening under both the frame and the artwork. At steep
    // angles a rear-plane overlap alone cannot cover the front bevel's edge.
    const resin = frame.material === "resin";
    const bevel = Math.min(frame.rim / 2, resin ? 8 : 1.1);
    const overlap = Math.min(frame.rim, resin ? 10 : 3);
    const lipX = openingX + bevel;
    const lipY = openingY + bevel;
    target.save();
    target.save();
    target.transform(...matrix(0));
    target.beginPath();
    target.roundRect(-lipX, -lipY, lipX * 2, lipY * 2, (resin ? 12 : 2.1) + bevel);
    target.restore();
    target.clip();
    target.fillStyle = frame.color;
    target.fillRect(0, 0, width, height);
    target.transform(...matrix(depth));
    target.drawImage(backing.art, backing.x - overlap, backing.y - overlap,
      backing.width + overlap * 2, backing.height + overlap * 2);
    target.restore();
  }
  const image = sceneRenderer?.drawFrame(width, height, camera, frame, frame.rim, bars ? [] : frameLayers, ray,
    backing => target.drawImage(backing, 0, 0), bars);
  if (image && bars) {
    target.drawImage(image, 0, 0);
    drawFrameLayers(target, camera, frameLayers, mouth, ray, flip, effectTime, bars);
    return;
  }
  if (image) {
    if (frameLayers.some(layer => layer.pieces.length)) {
      drawFrameLayers(target, camera, frameLayers, mouth, ray, flip, effectTime);
      target.save();
      polygon(target, mouth);
      target.clip();
      target.drawImage(image, 0, 0);
      target.restore();
    } else {
      target.drawImage(image, 0, 0);
      drawFrameLayers(target, camera, [], mouth, ray, flip, effectTime);
    }
    return;
  }

  const material = frame.material;
  const finish = surfaceMaterials[material];
  const base = frame.color;
  const texture = material === "paper" ? target.createPattern(paperTile, "repeat") : null;
  if (texture?.setTransform && typeof DOMMatrix === "function") texture.setTransform(new DOMMatrix().scale(scale));
  const tint = amount => {
    const color = Number.parseInt(base.slice(1), 16);
    const toward = amount < 0 ? 0 : 255;
    const channels = [16, 8, 0].map(shift => {
      const channel = (color >> shift) & 255;
      return Math.round(channel + (toward - channel) * Math.abs(amount));
    });
    return `rgba(${channels.join(",")},${finish.opacity})`;
  };
  const paintFrame = (points, light, shade, index, surface) => {
    face(target, points, tint(light), tint(shade));
    if (texture) polygon(target, points, texture);
    if (finish.reflection) {
      const [a, b, c, d] = points;
      const start = a.map((value, axis) => (value + b[axis]) / 2);
      const end = c.map((value, axis) => (value + d[axis]) / 2);
      if (Math.hypot(end[0] - start[0], end[1] - start[1]) < .01) return;
      const angle = index % 2 === 0 ? view.pitch : view.yaw;
      const center = clamp(.42 + angle * (index < 2 ? .45 : -.45), .18, .75);
      const spread = material === "acrylic" ? .10 : .30;
      const reflection = target.createLinearGradient(...start, ...end);
      reflection.addColorStop(Math.max(0, center - spread), "transparent");
      reflection.addColorStop(center, `rgba(255,255,255,${finish.reflection * (surface === "inside" ? .45 : .85)})`);
      reflection.addColorStop(Math.min(1, center + spread), "transparent");
      polygon(target, points, reflection);
    }
  };

  if (bars) {
    for (const bar of bars) {
      const [front, far] = projectedBar(camera, bar);
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4;
        if (signedArea2(front[i], front[next], far[next]) >= 0) continue;
        paintFrame([front[i], front[next], far[next], far[i]],
          i === 0 ? finish.light : -finish.shadow, -.14, i, "outside");
      }
      paintFrame(front, finish.light * .35, -.08, 0, "front");
    }
    drawFrameLayers(target, camera, frameLayers, mouth, ray, flip, effectTime, bars);
    return;
  }

  const outerFace = (index, light, shade) => {
    const next = (index + 1) % 4;
    paintFrame([outside[index], outside[next], back[next], back[index]], light, shade, index, "outside");
  };
  if (Math.abs(view.yaw) > .001) outerFace(view.yaw > 0 ? 1 : 3, -finish.shadow, -.12);
  if (Math.abs(view.pitch) > .001) outerFace(view.pitch > 0 ? 0 : 2, finish.light, -.14);

  target.save();
  polygon(target, mouth);
  target.clip();
  const innerFace = index => {
    const next = (index + 1) % 4;
    paintFrame([mouth[index], mouth[next], rear[next], rear[index]], -.20, -finish.shadow, index, "inside");
  };
  if (camera.perspectiveStrength) {
    for (let index = 0; index < 4; index++) innerFace(index);
  } else {
    if (Math.abs(view.yaw) > .001) innerFace(view.yaw > 0 ? 3 : 1);
    if (Math.abs(view.pitch) > .001) innerFace(view.pitch > 0 ? 2 : 0);
  }

  target.restore();
  drawFrameLayers(target, camera, frameLayers, mouth, ray, flip, effectTime);

  for (let index = 0; index < 4; index++) {
    const next = (index + 1) % 4;
    paintFrame([outside[index], outside[next], mouth[next], mouth[index]],
      [finish.light, -.19, -.13, .04][index], -finish.shadow * .35, index, "front");
  }
  polygon(target, rectangle(edgeX - 3, edgeY - 3, 0, point));
  target.lineWidth = Math.max(1, scale * finish.edgeWidth / 2);
  target.strokeStyle = material === "paper" ? tint(finish.light * .85) : finish.edgeColor;
  target.stroke();
  polygon(target, mouth);
  target.strokeStyle = tint(-finish.shadow);
  target.stroke();

}

function projectedLayers() {
  return visibleLayers().map(layer => ({
    key: layer,
    z: layerDepth(layer),
    pieces: visiblePieces(layer).map(piece => {
      const { x } = placement(piece);
      const y = pieceY(piece);
      const [width, height] = dimensions(piece);
      return { piece, art: artworkImage(piece), x: x - width / 2, y: y - height / 2, width, height };
    })
  }));
}

function lightRay() {
  const direction = light.direction * Math.PI / 180;
  const spread = Math.tan(light.tilt * Math.PI / 180);
  return { x: -Math.sin(direction) * spread, y: Math.cos(direction) * spread };
}

function drawPieces(target, pieces, flip) {
  for (const item of pieces) {
    const { piece, art, x, y, width, height } = item;
    if (piece !== flip?.piece) {
      target.drawImage(art, x, y, width, height);
      continue;
    }
    // Scale successive strips toward the foot of the artwork to bend one
    // corner, while keeping the original alpha, layer order, and hit geometry.
    const sourceWidth = art.naturalWidth || art.width;
    const sourceHeight = art.naturalHeight || art.height;
    const stripCount = 24;
    const stripWidth = width / stripCount;
    const sourceStrip = sourceWidth / stripCount;
    target.save();
    for (let i = 0; i < stripCount; i++) {
      const fraction = (i + .5) / stripCount;
      const edge = flip.side < 0 ? 1 - fraction : fraction;
      const curve = edge ** 2.5 * flip.amount;
      const lift = Math.min(height * .14, 19) * curve;
      const overlap = i === stripCount - 1 ? 0 : .10;
      target.filter = `brightness(${1 + curve * .2})`;
      target.drawImage(art, i * sourceStrip, 0, sourceStrip * (1 + overlap), sourceHeight,
        x + i * stripWidth, y + lift, stripWidth * (1 + overlap), height - lift);
    }
    target.restore();
  }
}

function clearBuffer(buffer, width, height) {
  if (buffer.width !== width) buffer.width = width;
  if (buffer.height !== height) buffer.height = height;
  const context = buffer.getContext("2d");
  context.clearRect(0, 0, width, height);
  return context;
}

function drawLitLayer(target, allLayers, index, scale, ray, flip) {
  const { pieces, z } = allLayers[index];
  if (!pieces.length) return;
  if (!light.strength || index === 0) {
    drawPieces(target, pieces, flip);
    return;
  }

  const left = Math.floor(Math.min(...pieces.map(piece => piece.x)));
  const top = Math.floor(Math.min(...pieces.map(piece => piece.y)));
  const width = Math.ceil(Math.max(...pieces.map(piece => piece.x + piece.width))) - left;
  const height = Math.ceil(Math.max(...pieces.map(piece => piece.y + piece.height))) - top;
  const pixelScale = Math.min(Math.max(1, scale), 2048 / Math.max(width, height));
  const pixelWidth = Math.ceil(width * pixelScale);
  const pixelHeight = Math.ceil(height * pixelScale);
  let shadows;
  for (let i = 0; i < index; i++) {
    const caster = allLayers[i];
    const distance = z - caster.z;
    if (distance <= 0) continue;
    const blur = 1 + distance * .036;
    const margin = blur * 3;
    for (const piece of caster.pieces) {
      const x = piece.x + distance * ray.x - left;
      const y = piece.y + distance * ray.y - top;
      if (x - margin >= width || y - margin >= height ||
          x + piece.width + margin <= 0 || y + piece.height + margin <= 0) continue;
      if (!shadows) {
        shadows = clearBuffer(shadowBuffer, pixelWidth, pixelHeight);
        shadows.save();
        shadows.shadowColor = "#29231f";
      }
      shadows.shadowBlur = blur * 2 * pixelScale;
      // Move the source off the buffer while its shadow stays at the projected position.
      const offset = pixelWidth + (Math.abs(x) + piece.width) * pixelScale;
      shadows.shadowOffsetX = offset;
      shadows.drawImage(piece.art, x * pixelScale - offset, y * pixelScale,
        piece.width * pixelScale, piece.height * pixelScale);
    }
  }
  if (!shadows) {
    drawPieces(target, pieces, flip);
    return;
  }
  shadows.restore();
  const receiver = clearBuffer(layerBuffer, pixelWidth, pixelHeight);
  receiver.save();
  receiver.setTransform(pixelScale, 0, 0, pixelScale, -left * pixelScale, -top * pixelScale);
  drawPieces(receiver, pieces, flip);
  receiver.restore();
  receiver.save();
  receiver.globalCompositeOperation = "source-atop";
  receiver.globalAlpha = light.strength / 100;
  receiver.drawImage(shadowBuffer, 0, 0);
  receiver.restore();
  target.drawImage(layerBuffer, left, top, pixelWidth / pixelScale, pixelHeight / pixelScale);
}

function drawFrameLayers(target, camera, frameLayers, mouth, ray, flip,
  time = reducedMotion.matches ? 0 : performance.now() / 1000, bars = null) {
  const openingW = frame.width - frame.rim * 2;
  const openingH = frame.height - frame.rim * 2;
  const loop = typeof time === "object" ? time : null;
  const copies = loop && (sceneEffect === "snow" || sceneEffect === "foam" || sceneEffect === "sakura") ? 3 : 1;
  const particles = sceneEffect === "none" ? []
    : sceneEffect === "snow" && loop ? snowLoopParticles
    : (sceneEffect === "foam" || sceneEffect === "sakura") ? (loop ? foamLoopParticles : foamByDepth) : particlesByDepth;
  let nextParticle = 0;
  function drawParticlesBehind(depth) {
    while (nextParticle < particles.length && particles[nextParticle].depth * frame.depth >= depth) {
      const particle = particles[nextParticle++];
      target.save();
      if (bars) clipFrameBars(target, camera, bars, particle.depth * frame.depth);
      target.transform(...camera.matrix(particle.depth * frame.depth));
      target.beginPath();
      target.rect(-openingW / 2, -openingH / 2, openingW, openingH);
      target.clip();
      if (loop) {
        // Slow particles trade places each loop. Rain wraps three times per loop.
        const cycle = sceneEffect === "rain" ? loop.duration / 3 : loop.duration * copies;
        for (let copy = 0; copy < copies; copy++) {
          const seconds = loop.seconds + copy * loop.duration;
          paintEffectParticle(target, sceneEffect, openingW, openingH, seconds, particle, false, cycle);
        }
      } else {
        paintEffectParticle(target, sceneEffect, openingW, openingH, time, particle, false);
      }
      target.restore();
    }
  }
  target.save();
  if (!bars) {
    polygon(target, mouth);
    target.clip();
  }
  for (let index = frameLayers.length - 1; index >= 0; index--) {
    drawParticlesBehind(frameLayers[index].z);
    target.save();
    if (bars) clipFrameBars(target, camera, bars, frameLayers[index].z);
    target.transform(...camera.matrix(frameLayers[index].z));
    target.beginPath();
    target.rect(-openingW / 2, -openingH / 2, openingW, openingH);
    target.clip();
    drawLitLayer(target, frameLayers, index, camera.scale, ray, flip);
    target.restore();
  }
  drawParticlesBehind(0);
  target.restore();
}

function loadSceneRenderer() {
  if (typeof MINI_TOOL !== "undefined") {
    if (!sceneRendererLoad) {
      sceneRendererLoad = loadMiniToolRenderer(() => {
        sceneRenderer = null;
        render();
      }).then(renderer => {
        sceneRenderer = renderer;
      }).catch(error => {
        console.warn("Three.js renderer unavailable", error);
      }).finally(render);
    }
    return sceneRendererLoad;
  }
  if (!sceneRendererLoad) {
    sceneRendererLoad = import("./frame-renderer.js?v=open-frame-1").then(({ createSceneRenderer }) => {
      sceneRenderer = createSceneRenderer();
    }).catch(error => {
      notify("WebGL 不可用，正在使用兼容预览");
      console.warn("Three.js renderer unavailable", error);
    }).finally(render);
  }
  return sceneRendererLoad;
}

function draw(target, width, height, exporting = false, effectTime) {
  const camera = projection(width, height, exporting);
  const ray = lightRay();
  let flip = null;
  if (!exporting && paperFlip && !reducedMotion.matches) {
    const progress = clamp((performance.now() - paperFlip.startedAt) / paperFlipDuration, 0, 1);
    if (progress < 1) flip = { ...paperFlip, amount: Math.sin(Math.PI * progress ** .64) };
    else paperFlip = null;
  }
  if (mode === "frame") {
    drawFrame(target, width, height, camera, ray, flip, exporting, effectTime);
    drawStickers(target, camera, flip);
  } else drawGroundedScene(target, width, height, camera, ray, flip, exporting);
  if (selected && !exporting) return drawSelection(target, camera);
}

function paintEffectParticles(target, effect, width, height, time, count = effectParticles.length, thumbnail = false) {
  const limit = effect === "foam" ? Math.min(count, 42) : count;
  for (let index = 0; index < limit; index++) {
    paintEffectParticle(target, effect, width, height, time, effectParticles[index], thumbnail);
  }
}

function paintEffectParticle(target, effect, width, height, time, particle, thumbnail, cycle) {
  const wrap = value => value - Math.floor(value);
  target.lineCap = "round";
  const snowColor = thumbnail ? "99, 86, 59" : "255, 253, 237";
  const rainColor = thumbnail ? "58, 96, 119" : "172, 219, 251";
  const starColor = thumbnail ? "132, 91, 24" : "255, 223, 135";

  const { x, y, size, speed, phase } = particle;
  const periodicAngle = cycle ? time * 2 * Math.PI / cycle : time;
  const wobble = Math.sin((cycle ? periodicAngle * 2 : time * (1 + speed)) + phase);
  const px = (x - .5) * width;
  const py = (y - .5) * height;
  target.beginPath();

  switch (effect) {
    case "sakura": {
      const fall = wrap(y + time * (cycle ? 1 / cycle : .075 + speed * .08));
      const angle = periodicAngle * 3 + phase;
      const radius = thumbnail ? 4 + size * 3 : 3 + size * 5;
      target.save();
      target.translate(px + wobble * (thumbnail ? 7 : 12 + speed * 18), (fall - .5) * (height + 24));
      target.rotate(angle + wobble * .6);
      target.scale(radius * (.25 + .75 * Math.abs(Math.cos(angle))), radius);
      target.moveTo(0, 1);
      target.bezierCurveTo(-.72, .48, -.8, -.55, -.23, -1);
      target.lineTo(0, -.68);
      target.lineTo(.23, -1);
      target.bezierCurveTo(.8, -.55, .72, .48, 0, 1);
      target.fillStyle = speed < .38 ? "#ed69a1" : speed < .72 ? "#ffaccb" : "#ffe2ec";
      target.fill();
      target.restore();
      break;
    }
    case "snow": {
      const fall = wrap(y + time * (cycle ? 1 / cycle : .055 + speed * .09));
      const drift = px + wobble * (3 + size * 9);
      target.fillStyle = `rgba(${snowColor}, ${.46 + speed * .5})`;
      target.arc(drift, (fall - .5) * (height + 12), 1.1 + size * 2.3, 0, Math.PI * 2);
      target.fill();
      break;
    }
    case "foam": {
      const rise = wrap(y - time * (cycle ? 1 / cycle : .075 + speed * .08));
      const cx = px + wobble * 5;
      const cy = (rise - .5) * (height + 24);
      const radius = 2.5 + size * 8;
      target.arc(cx, cy, radius, 0, Math.PI * 2);
      target.fillStyle = thumbnail ? "rgba(78, 119, 123, .13)" : "rgba(178, 231, 240, .19)";
      target.fill();
      target.lineWidth = .8 + size * .5;
      target.strokeStyle = thumbnail ? "#4e777b" : "rgba(225, 253, 255, .83)";
      target.stroke();
      target.beginPath();
      target.arc(cx - radius * .28, cy - radius * .32, radius * .17, 0, Math.PI * 2);
      target.fillStyle = "#fff9";
      target.fill();
      break;
    }
    case "rain": {
      const fall = wrap(y + time * (cycle ? 1 / cycle : .71 + speed * .65));
      const cx = (wrap(x - fall * .09) - .5) * width;
      const cy = (fall - .5) * (height + (cycle ? 64 : 40));
      target.moveTo(cx + 3 + size * 4, cy - 9 - size * 19);
      target.lineTo(cx, cy);
      target.lineWidth = .75 + size;
      target.strokeStyle = `rgba(${rainColor}, ${.32 + speed * .55})`;
      target.stroke();
      break;
    }
    case "stardust": {
      const glow = (wobble + 1) / 2;
      const cx = px + wobble * 4;
      const cy = py + Math.cos(periodicAngle + phase) * 6;
      const radius = .7 + size * (1 + glow * 2.8);
      target.fillStyle = `rgba(${starColor}, ${.35 + glow * .65})`;
      if (size < .72) {
        target.arc(cx, cy, radius * .65, 0, Math.PI * 2);
      } else {
        target.moveTo(cx, cy - radius * 1.7);
        target.quadraticCurveTo(cx + radius * .28, cy - radius * .25, cx + radius, cy);
        target.quadraticCurveTo(cx + radius * .28, cy + radius * .25, cx, cy + radius * 1.7);
        target.quadraticCurveTo(cx - radius * .28, cy + radius * .25, cx - radius, cy);
        target.quadraticCurveTo(cx - radius * .28, cy - radius * .25, cx, cy - radius * 1.7);
      }
      target.fill();
      break;
    }
  }
}

function drawStickers(target, camera, flip) {
  target.save();
  target.transform(...camera.matrix(0));
  for (const piece of stickerLayer.pieces) {
    const { x, y } = stickerPlacement(piece);
    const [w, h] = dimensions(piece);
    drawPieces(target, [{ piece, art: artworkImage(piece), x: x - w / 2, y: y - h / 2, width: w, height: h }], flip);
  }
  target.restore();
}

function drawGroundedScene(target, width, height, camera, ray, flip, exporting) {
  drawBase(target, width, height, camera, ray, exporting);
  for (const layer of visibleLayers()) {
    const z = layerDepth(layer);
    for (const piece of visiblePieces(layer)) {
      const [w] = dimensions(piece);
      const contact = target.createRadialGradient(0, 0, .18, 0, 0, 1);
      contact.addColorStop(0, "#25382d70");
      contact.addColorStop(1, "#25382d00");
      target.save();
      target.transform(...camera.ground(0, piece.x, z));
      target.translate(piece.x, z);
      target.scale(Math.min(w * .5, 95), 12);
      target.fillStyle = contact;
      target.fillRect(-1, -1, 2, 2);
      target.restore();
    }
  }
  const renderLayers = projectedLayers();
  for (let index = renderLayers.length - 1; index >= 0; index--) {
    target.save();
    target.transform(...camera.matrix(renderLayers[index].z));
    drawLitLayer(target, renderLayers, index, camera.scale, ray, flip);
    target.restore();
  }
}

const cornerSigns = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

function selectionOffsets(piece) {
  const angle = (piece.rotation || 0) * artworkRotationDirection(piece);
  const [width, height] = angle ? [piece.width * placement(piece).scale, piece.height * placement(piece).scale]
    : dimensions(piece);
  const cosine = Math.cos(angle);
  const sine = Math.sin(angle);
  return cornerSigns.map(([dx, dy]) => {
    const x = dx * width / 2;
    const y = dy * height / 2;
    return [x * cosine - y * sine, x * sine + y * cosine];
  });
}

function selectionCorners(camera) {
  const x = placement(selected).x;
  const y = pieceY(selected);
  const z = layerDepth(active);
  return selectionOffsets(selected).map(([dx, dy]) => camera.point(x + dx, y + dy, z));
}

function drawFrameOverflow(target, camera, pixel) {
  const { x, y } = framePlacement(selected);
  const [w, h] = dimensions(selected);
  const openingX = frame.width / 2 - frame.rim;
  const openingY = frame.height / 2 - frame.rim;
  const z = layerDepth(active);

  if (Math.abs(x) + w / 2 > openingX || Math.abs(y) + h / 2 > openingY) {
    target.save();
    target.transform(...camera.matrix(z));
    target.beginPath();
    target.roundRect(-frame.width / 2, -frame.height / 2, frame.width, frame.height, frameRadius());
    target.rect(-openingX, -openingY, openingX * 2, openingY * 2);
    target.clip("evenodd");
    target.globalAlpha = .38;
    target.drawImage(artworkImage(selected), x - w / 2, y - h / 2, w, h);
    target.restore();
  }

  const opening = rectangle(openingX, openingY, 0, camera.point);
  target.save();
  target.beginPath();
  for (let edge = 0; edge < opening.length; edge++) {
    const [sx, sy] = opening[edge];
    const [ex, ey] = opening[(edge + 1) % opening.length];
    const start = camera.local(sx, sy, z);
    const end = camera.local(ex, ey, z);
    const steps = Math.max(1, Math.ceil(Math.hypot(ex - sx, ey - sy) / pixel));
    let run = null;
    for (let step = 0; step <= steps; step++) {
      const fraction = (step + .5) / steps;
      // Test the artwork alpha where each segment meets the selected layer.
      const hit = step < steps && imageHit(selected,
        start.x + (end.x - start.x) * fraction, start.y + (end.y - start.y) * fraction);
      if (hit && run === null) run = step;
      if (!hit && run !== null) {
        target.moveTo(sx + (ex - sx) * run / steps, sy + (ey - sy) * run / steps);
        target.lineTo(sx + (ex - sx) * step / steps, sy + (ey - sy) * step / steps);
        run = null;
      }
    }
  }
  target.setLineDash([6 * pixel, 4 * pixel]);
  target.lineWidth = 2 * pixel;
  target.strokeStyle = "#ff4249";
  target.stroke();
  target.restore();
}

function rotationHandle(corners) {
  const [left, right, bottomRight, bottomLeft] = corners;
  const x = (left[0] + right[0]) / 2;
  const y = (left[1] + right[1]) / 2;
  const dx = x - (bottomRight[0] + bottomLeft[0]) / 2;
  const dy = y - (bottomRight[1] + bottomLeft[1]) / 2;
  const distance = (useCompactMiniEditor() ? 32 : 24) * canvas.width / canvas.clientWidth / Math.hypot(dx, dy);
  return { x, y, handleX: x + dx * distance, handleY: y + dy * distance,
    angle: Math.atan2(dx, -dy) };
}

const selectionActions = $("selection-actions");

function positionSelectionActions(corners) {
  const xs = corners.map(([x]) => x * canvas.clientWidth / canvas.width);
  const ys = corners.map(([, y]) => y * canvas.clientHeight / canvas.height);
  const width = selectionActions.offsetWidth;
  const height = selectionActions.offsetHeight;
  const center = (Math.min(...xs) + Math.max(...xs)) / 2;
  const left = clamp(center - width / 2, 0, canvas.clientWidth - width);
  const below = Math.max(...ys) + 22;
  const bottom = canvas.parentElement.clientHeight - canvas.offsetTop - height - 12;
  const above = Math.min(...ys) - height - 22;
  let top = below;
  if (below > bottom && above >= 0) top = above;
  if (canTransformArtwork(selected)) {
    const handle = rotationHandle(corners);
    const y = handle.handleY * canvas.clientHeight / canvas.height;
    if (Math.abs(y - (top + height / 2)) < height / 2 + 22) {
      top = top === above ? y - height - 22 : y + 22;
    }
  }
  selectionActions.style.left = Math.round(canvas.offsetLeft + left) + "px";
  selectionActions.style.top = Math.round(canvas.offsetTop + clamp(top, 0, bottom)) + "px";
}

function drawSelection(target, camera) {
  const pixel = canvas.width / canvas.clientWidth;
  if (mode === "frame" && !selected.sticker) drawFrameOverflow(target, camera, pixel);
  const corners = selectionCorners(camera);
  polygon(target, corners);
  target.save();
  target.setLineDash([5 * pixel, 4 * pixel]);
  target.lineWidth = 1.5 * pixel;
  target.strokeStyle = "#f1f8df";
  target.stroke();
  target.restore();
  if (canTransformArtwork(selected)) {
    const { x, y, handleX, handleY, angle } = rotationHandle(corners);
    target.beginPath();
    target.moveTo(x, y);
    target.lineTo(handleX, handleY);
    target.strokeStyle = "#274337";
    target.lineWidth = pixel;
    target.stroke();
    target.beginPath();
    target.arc(handleX, handleY, (useCompactMiniEditor() ? 10 : 8) * pixel, 0, 2 * Math.PI);
    target.fillStyle = "#f1f8df";
    target.fill();
    target.stroke();
    target.save();
    target.translate(handleX, handleY);
    target.rotate(angle);
    target.beginPath();
    target.arc(0, 0, 4 * pixel, -.7, 4.3);
    target.lineTo(-4 * pixel, -5 * pixel);
    target.stroke();
    target.restore();
  }
  for (const [cx, cy] of corners) {
    target.beginPath();
    target.arc(cx, cy, (useCompactMiniEditor() ? 7 : 5) * pixel, 0, Math.PI * 2);
    target.fillStyle = "#f1f8df";
    target.fill();
    target.lineWidth = pixel;
    target.strokeStyle = "#274337";
    target.stroke();
  }
  return corners;
}

function animateSceneEffect(now) {
  effectFrame = 0;
  if (document.hidden || mode !== "frame" || sceneEffect === "none" || reducedMotion.matches) return;
  if (now - lastEffectDraw >= 32 && !renderFrame && canvas.width && canvas.height) {
    lastEffectDraw = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    draw(ctx, canvas.width, canvas.height);
  }
  effectFrame = requestAnimationFrame(animateSceneEffect);
}

if (isMiniTool) document.addEventListener("visibilitychange", render);

function paintPreview() {
  renderFrame = 0;
  if (!canvas.width || !canvas.height) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const corners = draw(ctx, canvas.width, canvas.height);
  selectionActions.hidden = !corners;
  if (corners) positionSelectionActions(corners);
  if (paperFlip && !reducedMotion.matches) render();
  if (!effectFrame && mode === "frame" && sceneEffect !== "none" && !reducedMotion.matches) {
    effectFrame = requestAnimationFrame(animateSceneEffect);
  }
}

function render() {
  if (!renderFrame) renderFrame = requestAnimationFrame(paintPreview);
}

function refreshView() {
  for (const button of document.querySelectorAll("[data-view]")) {
    const preset = views[mode][button.dataset.view];
    button.setAttribute("aria-pressed", String(view.yaw === preset.yaw && view.pitch === preset.pitch));
  }
}

function row(title, pressed, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "row";
  button.setAttribute("aria-pressed", String(pressed));
  button.title = title;
  button.addEventListener("click", action);
  return button;
}

function label(className, content) {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = content;
  return span;
}

function choose(layer, piece = null, rebuildLayerRows = true) {
  const newlySelected = piece && (piece !== selected || layer !== active);
  if (active !== layer) gesture = null;
  active = layer;
  if (layer !== stickerLayer) lastSceneLayer = layer;
  selected = piece;
  refresh(rebuildLayerRows);
  if (newlySelected) void playSelectionChime(piece);
}

function refresh(rebuildLayerRows = true) {
  const available = editorLayers();
  if (mode === "base") {
    if (!available.includes(lastSceneLayer)) lastSceneLayer = available[0];
    if (!available.includes(active)) {
      active = lastSceneLayer;
      selected = null;
    } else if (selected?.frameOnly) selected = null;
  }
  const editingStickers = active === stickerLayer;
  const replacing = selected && !selected.surround;
  const upload = $("upload");
  const uploadTip = replacing ? "选择一张图片替换当前素材" : "支持多选";
  $("upload-label").textContent = replacing ? "替换素材" : "导入图片";
  upload.closest(".layer-tip").dataset.layerTip = uploadTip;
  upload.setAttribute("aria-description", uploadTip);
  upload.querySelector("b").textContent = replacing ? "↻" : "＋";
  $("stage-hint").textContent = editingStickers ? "拖动贴纸，保留与外框重叠 · 拖角点缩放" : mode === "base" ?
    "拖素材左右移动 · 拖角点缩放 · 拖空白旋转" : "拖素材自由摆放 · 拖角点缩放 · 拖空白旋转";
  syncLayerTrash();
  if (rebuildLayerRows) $("layers").replaceChildren(...available.map(layerRow));
  else available.forEach((layer, i) => syncLayerRow($("layers").children[i], layer));
  if (isMiniTool) syncMiniOrder();
  $("settings").hidden = !selected || selected.surround;
  $("piece-scale").classList.toggle("sticker-controls", editingStickers);
  $("artwork-transform").hidden = !canTransformArtwork(selected);
  if (selected) {
    syncScale();
  }
  refreshView();
  render();
}

function thumbnail(piece) {
  if (!piece.thumbnail) {
    const thumb = document.createElement("canvas");
    thumb.width = thumb.height = 42;
    const [artWidth, artHeight] = rotatedArtworkSize(piece);
    const ratio = 42 / Math.max(artWidth, artHeight);
    const width = artWidth * ratio;
    const height = artHeight * ratio;
    thumb.getContext("2d").drawImage(artworkImage(piece), (42 - width) / 2, (42 - height) / 2, width, height);
    piece.thumbnail = thumb.toDataURL();
  }
  return piece.thumbnail;
}

function syncLayerRow(entry, layer) {
  const isActive = layer === active;
  if (isMiniTool) entry.classList.toggle("is-active", isActive);
  entry.querySelector(".row").setAttribute("aria-pressed", String(isActive));
  const dock = entry.querySelector(".layer-dock");
  visiblePieces(layer).forEach((piece, index) => {
    const card = dock.children[index];
    card.setAttribute("aria-pressed", String(isActive && piece === selected));
    const image = card.querySelector("img");
    const source = thumbnail(piece);
    if (image.getAttribute("src") !== source) image.src = source;
  });
}

function layerRow(layer, index) {
  const entry = document.createElement("div");
  entry.className = "layer-entry";
  const header = document.createElement("div");
  header.className = "layer-header";
  const add = document.createElement("button");
  add.type = "button";
  add.className = "layer-add";
  add.textContent = "＋";
  add.setAttribute("aria-label", `在${layer.name}下方新增图层`);
  add.onclick = () => addLayer(layer);

  const locked = fixedLayer(layer);
  if (layer === stickerLayer) add.setAttribute("aria-label", "在外框上方新增图层");
  const handle = label(locked ? "layer-lock" : "layer-handle", locked ? "" : "⠿");
  handle.setAttribute("aria-hidden", "true");
  if (locked) {
    handle.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5 7V5a3 3 0 0 1 6 0v2M8 10v1"/></svg>';
  } else {
    handle.draggable = !useCompactMiniEditor();
    handle.ondragstart = event => {
      draggedLayer = layer;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", layer.name);
      event.dataTransfer.setDragImage(header, 30, header.offsetHeight / 2);
      entry.classList.add("is-dragging");
      syncLayerTrash();
    };
    handle.ondragend = endLayerDrag;
  }

  const button = row(layer.name, layer === active, () => {
    if (layer !== active || selected) choose(layer, null, false);
  });
  const title = label("row-title", layer.name);
  if (locked) button.setAttribute("aria-description", "固定图层，可编辑其中的素材");
  title.title = locked ? "固定图层" : "双击修改图层名称";
  button.append(title);
  if (!locked) title.ondblclick = () => renameLayer(layer, button, title, add);
  button.onkeydown = event => {
    if (locked || event.key !== "F2") return;
    event.preventDefault();
    renameLayer(layer, button, title, add);
  };
  const dock = document.createElement("div");
  dock.className = "layer-dock";
  dock.setAttribute("role", "group");
  title.id = `layer-name-${index}`;
  dock.setAttribute("aria-labelledby", title.id);
  const pieces = visiblePieces(layer);
  for (const piece of pieces) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "dock-piece layer-tip";
    item.dataset.layerTip = piece.name;
    item.setAttribute("aria-label", piece.name);
    item.onclick = event => {
      if (!event.defaultPrevented) choose(layer, piece === selected ? null : piece, false);
    };
    item.draggable = !useCompactMiniEditor();
    item.ondragstart = event => {
      draggedPiece = { layer, piece };
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", piece.name);
      syncLayerTrash();
    };
    item.ondragend = endLayerDrag;
    bindPiecePointerDrag(item, layer, piece);
    const thumb = document.createElement("img");
    thumb.src = thumbnail(piece);
    thumb.alt = "";
    thumb.draggable = false;
    const card = label("dock-card", "");
    card.append(thumb);
    item.append(card);
    dock.append(item);
  }
  const surface = document.createElement("div");
  surface.className = "layer-surface";
  surface.append(button, dock);
  const addTip = label("layer-tip", "");
  addTip.dataset.layerTip = layer === stickerLayer ? "在上方新增图层" : "在下方新增图层";
  addTip.append(add);
  const handleTip = label("layer-tip layer-handle-tip", "");
  handleTip.dataset.layerTip = locked ? "固定图层，可编辑其中的素材" : "拖动排序，或拖到垃圾桶删除";
  handleTip.append(handle);
  header.append(addTip, handleTip, surface);
  entry.append(header);
  if (isMiniTool && !locked) bindTouchLayerSort(handle, entry, layer);
  syncLayerRow(entry, layer);
  return entry;
}

function renameLayer(layer, button, title, add) {
  const input = document.createElement("input");
  input.className = "layer-name-input";
  input.setAttribute("aria-label", "图层名称");
  input.value = layer.name;
  button.hidden = true;
  button.before(input);
  function finish(save, restoreFocus) {
    const name = input.value.trim();
    if (save && name && name !== layer.name) {
      remember();
      layer.name = name;
      title.textContent = button.title = name;
      add.setAttribute("aria-label", `在${name}下方新增图层`);
    }
    input.removeEventListener("blur", onBlur);
    input.remove();
    button.hidden = false;
    if (restoreFocus) button.focus();
  }
  const onBlur = () => finish(true, false);
  input.addEventListener("blur", onBlur);
  input.onkeydown = event => {
    if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    finish(event.key === "Enter", true);
  };
  input.focus();
  input.select();
}

function addLayer(anchor) {
  if (ordinaryLayerCount() >= maxSceneLayers) {
    notify(`最多可添加 ${maxSceneLayers} 个普通图层，背板和外框不计入`);
    return;
  }
  remember();
  const index = anchor === stickerLayer ? 0 : layers.indexOf(anchor);
  const before = layers[index - 1]?.position ?? 0;
  const after = anchor === stickerLayer ? layers[0].position : anchor.position;
  const layer = { name: "新图层", pieces: [], position: (before + after) / 2 };
  layers.splice(index, 0, layer);
  choose(layer);
  $("layers").querySelector('.row[aria-pressed="true"]').focus();
}

function syncLayerTrash() {
  const trash = $("delete-layer");
  const targetsPiece = Boolean(selected || draggedPiece);
  const label = targetsPiece ? "删除所选素材" : "删除所选图层";
  trash.disabled = !targetsPiece && (fixedLayer(draggedLayer || active) || visibleLayers().length <= 2);
  trash.setAttribute("aria-label", label);
  trash.title = targetsPiece ? "点击删除所选素材，或将素材卡片拖到这里" :
    "点击删除所选图层，或将图层或素材卡片拖到这里";
}

function endLayerDrag() {
  draggedLayer = null;
  draggedPiece = null;
  syncLayerTrash();
  $("delete-layer").classList.remove("is-drop-target");
  for (const entry of $("layers").children) {
    entry.classList.remove("is-dragging", "drop-before", "drop-after", "piece-drop-target");
  }
}

function layerDropIndex(y) {
  const entries = Array.from($("layers").children);
  const index = entries.findIndex(entry => {
    const bounds = entry.firstElementChild.getBoundingClientRect();
    return y < bounds.top + bounds.height / 2;
  });
  const rows = editorLayers();
  return clamp(index < 0 ? entries.length : index, rows[0].defaultBacking ? 1 : 0, visibleLayers().length);
}

function markLayerDrop(index) {
  const entries = $("layers").children;
  for (const [i, entry] of Array.from(entries).entries()) {
    entry.classList.toggle("drop-before", i === index);
    entry.classList.toggle("drop-after", i === index - 1 && index === entries.length);
  }
}

function pieceDropTarget(target, x) {
  const entry = target?.closest(".layer-entry");
  const rowIndex = Array.prototype.indexOf.call($("layers").children, entry);
  const layer = editorLayers()[rowIndex];
  if (!layer || !draggedPiece) return null;
  entry.classList.add("piece-drop-target");
  const cards = Array.from(entry.querySelector(".layer-dock").children);
  const index = cards.findIndex(card => {
    const bounds = card.getBoundingClientRect();
    return x < bounds.left + bounds.width / 2;
  });
  const before = visiblePieces(layer)[index];
  return { layer, before };
}

function clearPieceDropMarkers() {
  for (const entry of $("layers").children) entry.classList.remove("piece-drop-target");
}

// Keep locked and hidden artwork in its slot during both drag preview and commit.
function artworkOrder(pieces, piece, target) {
  const movable = item => !item.orderLocked && !(mode === "base" && item.frameOnly);
  const ordered = pieces.filter(movable);
  const from = ordered.indexOf(piece);
  const to = ordered.indexOf(target);
  if (from < 0 || to < 0 || from === to) return pieces;
  ordered.splice(from, 1);
  ordered.splice(to, 0, piece);
  let index = 0;
  return pieces.map(item => movable(item) ? ordered[index++] : item);
}

function reorderArtwork(layer, piece, target) {
  const ordered = artworkOrder(layer.pieces, piece, target);
  if (ordered === layer.pieces) return;
  remember();
  layer.pieces = ordered;
  choose(layer, piece);
}

function finishPieceDrop(destination) {
  const { layer: source, piece } = draggedPiece;
  endLayerDrag();
  if (!destination) return;
  const { layer, before } = destination;
  if (source !== layer && !remainingLayerImages(layer)) {
    notifyLayerImageLimit();
    return;
  }
  const from = source.pieces.indexOf(piece);
  const insertion = before ? layer.pieces.indexOf(before) : layer.pieces.length;
  const to = source === layer && insertion > from ? insertion - 1 : insertion;
  if (from < 0 || (source === layer && from === to)) return;
  if (piece.orderLocked) return notify("请先在编辑中解锁素材排序");
  if (source === layer) {
    const target = source.pieces[to];
    if (target.orderLocked) return notify("该排序位置已锁定");
    return reorderArtwork(layer, piece, target);
  }
  const converting = (layer === stickerLayer) !== (source === stickerLayer);
  if (converting && piece.fitOpening) return notify("专用背板不能转换到外框");
  if (converting && layer === stickerLayer && !piece.wrapsFrame && !stickerAnchor(piece)) {
    return notify("图片没有可见内容");
  }
  remember();
  if (converting) {
    const { x, y, scale } = placement(piece);
    if (layer === stickerLayer) {
      piece.sticker = true;
      if (piece.wrapsFrame) {
        piece.surround = true;
        piece.scale = 1;
      } else {
        piece.scale = scale;
        storeStickerPosition(piece, x, y);
        keepStickerAttached(piece);
      }
    } else {
      delete piece.sticker;
      if (piece.surround) {
        delete piece.surround;
        piece.scale = .35 * scale;
      }
      piece.frame = { x, y, scale: piece.scale };
      constrainBasePiece(piece, x, layer);
      constrainFramePiece(piece, x, y);
    }
  }
  source.pieces.splice(from, 1);
  layer.pieces.splice(to, 0, piece);
  if (mode === "base") constrainBasePiece(piece, piece.x, layer);
  choose(layer, piece);
}

function bindPiecePointerDrag(item, layer, piece) {
  let start;
  let suppressClick = false;
  item.addEventListener("click", event => {
    if (suppressClick && event.detail) event.preventDefault();
  }, true);
  item.addEventListener("pointerdown", event => {
    suppressClick = false;
    if (event.button !== 0 || piece !== selected || draggedPiece || draggedLayer ||
        (event.pointerType === "mouse" && !useCompactMiniEditor())) return;
    start = { id: event.pointerId, x: event.clientX, y: event.clientY };
    // The workbench forwards synthetic pointer events to the initial touch target.
    if (event.isTrusted) item.setPointerCapture(event.pointerId);
  });
  if (isMiniTool) {
    const preventWorkbenchScroll = event => {
      if (event.isTrusted || !start) return;
      const finger = event.changedTouches[0];
      if (suppressClick || (finger && Math.hypot(finger.clientX - start.x, finger.clientY - start.y) >= 6)) {
        event.preventDefault();
      }
    };
    item.addEventListener("touchmove", preventWorkbenchScroll, { passive: false });
    item.addEventListener("touchend", preventWorkbenchScroll, { passive: false });
  }
  item.addEventListener("pointermove", event => {
    if (start?.id !== event.pointerId) return;
    if (!suppressClick && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
    suppressClick = true;
    draggedPiece = { layer, piece };
    syncLayerTrash();
    clearPieceDropMarkers();
    const target = document.elementFromPoint(event.clientX, event.clientY);
    $("delete-layer").classList.toggle("is-drop-target", Boolean(target?.closest("#delete-layer")));
    pieceDropTarget(target, event.clientX);
  });
  function finish(event) {
    if (start?.id !== event.pointerId) return;
    start = null;
    if (!suppressClick) return;
    const target = event.type === "pointerup" ? document.elementFromPoint(event.clientX, event.clientY) : null;
    if (target?.closest("#delete-layer")) {
      endLayerDrag();
      removeLayerPiece(layer, piece);
    } else {
      finishPieceDrop(pieceDropTarget(target, event.clientX));
    }
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) item.addEventListener(type, finish);
}

$("layers").ondragover = event => {
  if (draggedPiece) {
    clearPieceDropMarkers();
    if (!pieceDropTarget(event.target, event.clientX)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    return;
  }
  if (!draggedLayer) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  markLayerDrop(layerDropIndex(event.clientY));
};
$("layers").ondragleave = event => {
  if ($("layers").contains(event.relatedTarget)) return;
  clearPieceDropMarkers();
  for (const entry of $("layers").children) entry.classList.remove("drop-before", "drop-after");
};
$("layers").ondrop = event => {
  if (draggedPiece) {
    event.preventDefault();
    finishPieceDrop(pieceDropTarget(event.target, event.clientX));
    return;
  }
  if (!draggedLayer) return;
  event.preventDefault();
  const from = visibleLayers().slice().reverse().indexOf(draggedLayer);
  const target = layerDropIndex(event.clientY);
  const to = target > from ? target - 1 : target;
  endLayerDrag();
  moveLayer(from, to);
};

function moveLayer(from, to) {
  const available = visibleLayers();
  const ordered = available.slice().reverse();
  if (!ordered[from] || fixedLayer(ordered[from])) return;
  to = clamp(to, ordered[0].defaultBacking ? 1 : 0, ordered.length - 1);
  if (from === to) return;
  remember();
  const [layer] = ordered.splice(from, 1);
  ordered.splice(to, 0, layer);
  const positions = available.map(item => item.position);
  const slots = available.map(item => layers.indexOf(item));
  for (const [i, slot] of slots.entries()) {
    const next = ordered.pop();
    layers[slot] = next;
    next.position = positions[i];
  }
  constrainBaseLayers();
  refresh();
}

async function reset(confirmChanges = true) {
  if ($("workspace").inert) return;
  const hasContent = base.art || stickerLayer.pieces.length || layers.some(layer => layer.pieces.length);
  if (confirmChanges && hasContent && !await confirmAction("清空当前场景？可先下载当前作品。", "清空")) return;
  if ($("workspace").inert) return;
  if (confirmChanges) remember();
  sceneVersion++;
  exampleLoad = null;
  stickerLayer.pieces = [];
  base = { ...defaultBase };
  frame = { ...defaultFrame };
  customFrameColors = { ...frameColors };
  light = { ...defaultLight };
  sceneEffect = "none";
  delete modeViews.base;
  delete modeViews.frame;
  const backingLayer = { name: "背板", pieces: [], position: 1, defaultBacking: true };
  layers = [
    { name: "前景", pieces: [], position: .07 },
    { name: "中景", pieces: [], position: .50 },
    { name: "远景", pieces: [], position: .85 },
    backingLayer
  ];
  sceneTitle = "我的场景";
  mode = "frame";
  view = { ...views.frame.front };
  gesture = null;
  active = lastSceneLayer = layers[0];
  selected = null;
  refreshBase();
  refreshFrame();
  refreshLight();
  refreshMode();
}

function decodeImage(file) {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const fit = 200 / Math.max(img.naturalWidth, img.naturalHeight);
        const reduction = Math.min(1, (useCompactMiniEditor() ? 1024 : 2048) / Math.max(img.naturalWidth, img.naturalHeight));
        const art = document.createElement("canvas");
        art.width = Math.max(1, Math.round(img.naturalWidth * reduction));
        art.height = Math.max(1, Math.round(img.naturalHeight * reduction));
        art.getContext("2d").drawImage(img, 0, 0, art.width, art.height);
        resolve({ art, name: file.name, width: img.naturalWidth * fit, height: img.naturalHeight * fit, scale: 1 });
      } catch (error) {
        reject(error);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("无法读取图片")); };
    img.src = url;
  });
}

function cropImage(piece, position = "") {
  const dialog = $("crop-dialog");
  const view = $("crop-view");
  const source = piece.art;
  const w = source.width;
  const h = source.height;
  const options = Array.from($("crop-options").children);
  const apply = $("crop-apply");
  const ctx = view.getContext("2d");
  const clampTo = (value, max) => Math.max(0, Math.min(value, max));
  let shape, box, points, drag, path, result = null;
  $("crop-name").textContent = position + piece.name;
  $("crop-cancel").textContent = position ? "跳过" : "取消";
  dialog.showModal();

  // Flood only connected background pixels so enclosed matching colors survive.
  function removeBackground(seed) {
    if (!seed) ctx.drawImage(source, 0, 0);
    const frame = ctx.getImageData(0, 0, w, h);
    const data = frame.data;
    const queue = new Int32Array(w * h);
    let end = 0;
    const colors = [];
    function sample(x, y) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < 16) return;
      const match = colors.find(c => Math.abs(c.r - data[i]) + Math.abs(c.g - data[i + 1]) + Math.abs(c.b - data[i + 2]) < 65);
      if (match) match.count++;
      else colors.push({ r: data[i], g: data[i + 1], b: data[i + 2], count: 1 });
    }
    if (seed) {
      sample(Math.min(w - 1, Math.floor(seed.x)), Math.min(h - 1, Math.floor(seed.y)));
    } else {
      for (let n = 0; n < 64; n++) {
        const x = Math.floor(w * n / 64);
        const y = Math.floor(h * n / 64);
        sample(x, 0);
        sample(x, h - 1);
        sample(0, y);
        sample(w - 1, y);
      }
      colors.sort((a, b) => b.count - a.count);
    }
    const background = colors.slice(0, 5).filter(c => seed || c.count >= 12);
    function visit(pixel) {
      const i = pixel * 4;
      if (!data[i + 3]) return;
      for (const color of background) {
        const dr = data[i] - color.r;
        const dg = data[i + 1] - color.g;
        const db = data[i + 2] - color.b;
        if (dr * dr + dg * dg + db * db > 52 * 52) continue;
        data[i + 3] = 0;
        queue[end++] = pixel;
        break;
      }
    }
    if (seed) {
      visit(Math.min(h - 1, Math.floor(seed.y)) * w + Math.min(w - 1, Math.floor(seed.x)));
    } else {
      for (let x = 0; x < w; x++) {
        visit(x);
        visit((h - 1) * w + x);
      }
      for (let y = 0; y < h; y++) {
        visit(y * w);
        visit(y * w + w - 1);
      }
    }
    for (let n = 0; n < end; n++) {
      const pixel = queue[n];
      if (pixel % w) visit(pixel - 1);
      if (pixel % w < w - 1) visit(pixel + 1);
      if (pixel >= w) visit(pixel - w);
      if (pixel < w * (h - 1)) visit(pixel + w);
    }
    let left = w, top = h, right = -1, bottom = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!data[(y * w + x) * 4 + 3]) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
    }
    if (right < 0 || !end) {
      $("crop-hint").textContent = right < 0 ? "未能分离主体，请点按其他背景或改用自由圈选" : "未找到可移除的背景，请点按背景或改用自由圈选";
      return;
    }
    box = { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
    ctx.putImageData(frame, 0, 0);
    apply.disabled = false;
    $("crop-hint").textContent = "点按残留背景继续移除，重置可恢复原图";
  }

  function outline() {
    const p = new Path2D();
    for (const point of points) p.lineTo(point.x, point.y);
    p.closePath();
    return p;
  }

  function paint() {
    if (shape === "智能选区") return;
    path = outline();
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0);
    apply.disabled = !!drag || !box.width || !box.height || (shape === "自由圈选" && points.length < 3);
    if (shape === "原图" || !box.width || !box.height || (shape === "自由圈选" && !points.length)) return;
    ctx.save();
    ctx.fillStyle = "rgba(25,18,8,.55)";
    const shade = new Path2D(path);
    shade.rect(0, 0, w, h);
    ctx.fill(shade, "evenodd");
    const unit = w / view.getBoundingClientRect().width;
    ctx.lineWidth = 3 * unit;
    ctx.strokeStyle = "#fff";
    ctx.stroke(path);
    ctx.lineWidth = unit;
    ctx.strokeStyle = "#503819";
    ctx.stroke(path);
    ctx.restore();
  }

  function selectShape(name) {
    shape = name;
    drag = null;
    points = [];
    for (const button of options) button.setAttribute("aria-pressed", button.textContent === name);
    box = { x: 0, y: 0, width: w, height: h };
    if (shape === "智能选区") {
      ctx.clearRect(0, 0, w, h);
      apply.disabled = true;
      removeBackground();
      return;
    }
    $("crop-hint").textContent = shape === "原图" ? "直接导入原图，或选择上方工具制作素材" : "沿轮廓画一圈，松开自动闭合。重新绘制可替换选区";
    paint();
  }

  function layout() {
    const stage = view.parentElement;
    const scale = Math.min(stage.clientWidth / w, stage.clientHeight / h);
    view.style.width = w * scale + "px";
    view.style.height = h * scale + "px";
    paint();
  }

  function locationInImage(event) {
    const rect = view.getBoundingClientRect();
    return { x: clampTo((event.clientX - rect.left) * w / rect.width, w),
      y: clampTo((event.clientY - rect.top) * h / rect.height, h) };
  }

  view.width = w;
  view.height = h;
  selectShape("原图");
  layout();
  window.addEventListener("resize", layout);
  for (const button of options) button.onclick = () => selectShape(button.textContent);
  view.onpointerdown = event => {
    if (drag || event.button !== 0 || shape === "原图") return;
    if (shape === "智能选区") {
      removeBackground(locationInImage(event));
      return;
    }
    if (event.isTrusted) view.setPointerCapture(event.pointerId);
    drag = event.pointerId;
    points = [];
    view.onpointermove(event);
  };
  view.onpointermove = event => {
    if (event.pointerId !== drag) return;
    const { x, y } = locationInImage(event);
    const previous = points.length ? box : { x, y, width: 0, height: 0 };
    const left = Math.min(previous.x, x);
    const top = Math.min(previous.y, y);
    box = { x: left, y: top, width: Math.max(previous.x + previous.width, x) - left,
      height: Math.max(previous.y + previous.height, y) - top };
    points.push({ x, y });
    paint();
  };
  view.onpointerup = view.onpointercancel = view.onlostpointercapture = event => {
    if (drag === event.pointerId) {
      drag = null;
      paint();
    }
  };
  $("crop-reset").onclick = () => selectShape("原图");
  $("crop-cancel").onclick = () => dialog.close();
  apply.onclick = () => {
    result = piece;
    if (shape !== "原图") {
      const art = document.createElement("canvas");
      const left = Math.floor(box.x);
      const top = Math.floor(box.y);
      art.width = Math.ceil(box.x + box.width) - left;
      art.height = Math.ceil(box.y + box.height) - top;
      const output = art.getContext("2d");
      output.translate(-left, -top);
      if (shape === "自由圈选") output.clip(path, "evenodd");
      output.drawImage(shape === "智能选区" ? view : source, 0, 0);
      const fit = 200 / Math.max(art.width, art.height);
      result = { ...piece, art, width: art.width * fit, height: art.height * fit };
    }
    dialog.close();
  };
  return new Promise(resolve => {
    dialog.addEventListener("close", () => {
      window.removeEventListener("resize", layout);
      view.onpointerdown = view.onpointermove = view.onpointerup = view.onpointercancel = view.onlostpointercapture = null;
      for (const button of options) button.onclick = null;
      apply.onclick = $("crop-reset").onclick = $("crop-cancel").onclick = null;
      view.width = view.height = 1;
      resolve(result);
    }, { once: true });
  });
}

function remainingLayerImages(layer) {
  return Math.max(0, maxLayerImages - layer.pieces.length);
}

function notifyLayerImageLimit() {
  notify(`图层已满，每层最多添加 ${maxLayerImages} 张素材`);
}

async function importFiles(files, layer) {
  if (!files.length) return;
  if (!remainingLayerImages(layer)) {
    notifyLayerImageLimit();
    return;
  }
  const version = sceneVersion;
  const useFrame = mode === "frame";
  const capacity = remainingLayerImages(layer);
  const pieces = [];
  let overflow = 0;
  let failed = 0;
  for (const [index, file] of files.entries()) {
    if (pieces.length >= capacity) {
      overflow++;
      continue;
    }
    let decoded;
    try {
      decoded = await decodeImage(file);
    } catch {
      failed++;
      continue;
    }
    if (version !== sceneVersion) return;
    const piece = await cropImage(decoded, files.length > 1 ? `${index + 1}/${files.length} · ` : "");
    if (version !== sceneVersion || (layer !== stickerLayer && !layers.includes(layer))) return;
    if (!piece) continue;
    const offset = pieces.length * 12;
    if (layer === stickerLayer) {
      piece.sticker = true;
      piece.width *= .30;
      piece.height *= .30;
      if (!stickerAnchor(piece)) {
        failed++;
        continue;
      }
      placeNewSticker(piece, -.55 + offset / frame.width * 2);
    } else {
      constrainBasePiece(piece, offset, layer);
      if (useFrame) constrainFramePiece(piece, offset, offset);
    }
    pieces.push(piece);
  }
  if (pieces.length) {
    remember();
    layer.pieces.push(...pieces);
    if (active === layer) choose(layer, pieces[pieces.length - 1]);
    else refresh();
  }
  if (!pieces.length && !failed && !overflow) return;
  const message = [`已导入 ${pieces.length} 张图片`];
  if (overflow) message.push(`每层最多 ${maxLayerImages} 张，${overflow} 张超出上限`);
  if (failed) message.push(`${failed} 张无法使用`);
  notify(message.join("，"));
}

function constrainBasePiece(piece, x, layer) {
  const reach = base.shape === "oval"
    ? Math.sqrt(1 - (.68 * (2 * layer.position - 1)) ** 2) : .88;
  const halfWidth = base.width * reach / 2 - 8;
  const [width] = rotatedArtworkSize(piece);
  piece.scale = clamp(piece.scale, .15, Math.min(2.5, halfWidth * 2 / width));
  const bound = Math.max(0, halfWidth - width * piece.scale / 2);
  piece.x = clamp(x, -bound, bound);
}

function constrainFramePiece(piece, x, y) {
  const position = piece.frame ??= { scale: piece.scale };
  const { width, height } = frame;
  const [artWidth, artHeight] = frameArtworkSize(piece);
  position.scale = clamp(position.scale, .15, Math.min(2.5, width / artWidth, height / artHeight));
  const radius = frameRadius();
  const withinCorner = (edgeX, edgeY) => Math.hypot(
    Math.max(0, edgeX - width / 2 + radius), Math.max(0, edgeY - height / 2 + radius)) <= radius;
  const limit = fits => {
    let inside = 0;
    let outside = 1;
    for (let i = 0; i < 15; i++) {
      const center = (inside + outside) / 2;
      if (fits(center)) inside = center;
      else outside = center;
    }
    return inside;
  };
  if (!withinCorner(artWidth * position.scale / 2, artHeight * position.scale / 2)) {
    position.scale *= limit(fraction =>
      withinCorner(artWidth * position.scale * fraction / 2, artHeight * position.scale * fraction / 2));
  }
  const halfW = artWidth * position.scale / 2;
  const halfH = artHeight * position.scale / 2;
  const boundedX = clamp(x, halfW - width / 2, width / 2 - halfW);
  const boundedY = clamp(y, halfH - height / 2, height / 2 - halfH);
  const fits = fraction => withinCorner(Math.abs(boundedX) * fraction + halfW, Math.abs(boundedY) * fraction + halfH);
  const fraction = fits(1) ? 1 : limit(fits);
  position.x = boundedX * fraction;
  position.y = boundedY * fraction;
}

function frameRadius() {
  return frame.material === "resin" ? 20 : 3.4;
}

function stickerAnchor(piece) {
  if (piece.anchor !== undefined) return piece.anchor;
  const mask = imageMask(piece);
  let nearest = Infinity;
  piece.anchor = null;
  for (let y = 0; y < 96; y++) {
    for (let x = 0; x < 96; x++) {
      if (mask[(y * 96 + x) * 4 + 3] <= 32) continue;
      const u = (x + .5) / 96 - .5;
      const v = (y + .5) / 96 - .5;
      const distance = u * u + v * v;
      if (distance < nearest) {
        nearest = distance;
        piece.anchor = [u, v];
      }
    }
  }
  return piece.anchor;
}

function stickerPlacement(piece) {
  if (piece.surround) return { x: 0, y: 0, scale: piece.scale ?? 1 };
  return { x: piece.x * frame.width, y: piece.y * frame.height, scale: piece.scale };
}

function storeStickerPosition(piece, x, y) {
  piece.x = x / frame.width;
  piece.y = y / frame.height;
}

function placeNewSticker(piece, along) {
  const [u, v] = stickerAnchor(piece);
  const [w, h] = dimensions(piece);
  storeStickerPosition(piece, along * (frame.width - frame.rim) / 2 - u * w,
    (frame.height - frame.rim) / 2 - v * h);
}

function stickerOverlapsFrame(piece, x, y) {
  const [w, h] = dimensions(piece);
  const outerX = frame.width / 2;
  const outerY = frame.height / 2;
  if (Math.abs(x) >= outerX + w / 2 || Math.abs(y) >= outerY + h / 2) return false;

  const innerX = outerX - frame.rim;
  const innerY = outerY - frame.rim;
  const outerRadius = frameRadius();
  const innerRadius = frame.material === "resin" ? 12 : 2.1;
  const mask = imageMask(piece);
  const halfCellW = w / 192;
  const halfCellH = h / 192;
  // A visible mask cell must touch the rounded exterior and reach outside the opening.
  for (let row = 0; row < 96; row++) {
    const cy = Math.abs(y + (row - 47.5) * 2 * halfCellH);
    if (cy - halfCellH >= outerY) continue;
    const outerDy = Math.max(0, cy - halfCellH - outerY + outerRadius);
    const innerDy = Math.max(0, cy + halfCellH - innerY + innerRadius);
    for (let col = 0; col < 96; col++) {
      if (mask[(row * 96 + col) * 4 + 3] <= 32) continue;
      const cx = Math.abs(x + (col - 47.5) * 2 * halfCellW);
      const outerDx = Math.max(0, cx - halfCellW - outerX + outerRadius);
      const innerDx = Math.max(0, cx + halfCellW - innerX + innerRadius);
      if (outerDx * outerDx + outerDy * outerDy < outerRadius ** 2 &&
          innerDx * innerDx + innerDy * innerDy > innerRadius ** 2) return true;
    }
  }
  return false;
}

function positionSticker(piece, x, y) {
  if (stickerOverlapsFrame(piece, x, y)) {
    storeStickerPosition(piece, x, y);
    return;
  }
  const start = stickerPlacement(piece);
  const dx = x - start.x;
  const dy = y - start.y;
  let inside = 0;
  let outside = 1;
  for (let i = 0; i < 14; i++) {
    const midpoint = (inside + outside) / 2;
    if (stickerOverlapsFrame(piece, start.x + dx * midpoint, start.y + dy * midpoint)) inside = midpoint;
    else outside = midpoint;
  }
  // Leave a small visible overlap when a drag tries to detach the sticker.
  const fraction = Math.max(0, inside - .8 / Math.hypot(dx, dy));
  storeStickerPosition(piece, start.x + dx * fraction, start.y + dy * fraction);
}

function keepStickerAttached(piece) {
  if (piece.surround) return;
  const { x, y } = stickerPlacement(piece);
  if (stickerOverlapsFrame(piece, x, y)) return;
  const [u, v] = stickerAnchor(piece);
  const [w, h] = dimensions(piece);
  const ax = x + u * w;
  const ay = y + v * h;
  const rimX = (frame.width - frame.rim) / 2;
  const rimY = (frame.height - frame.rim) / 2;
  const horizontal = Math.abs(Math.abs(ay) - rimY) <= Math.abs(Math.abs(ax) - rimX);
  const snappedX = horizontal ? clamp(ax, -rimX, rimX) : (ax < 0 ? -rimX : rimX);
  const snappedY = horizontal ? (ay < 0 ? -rimY : rimY) : clamp(ay, -rimY, rimY);
  storeStickerPosition(piece, snappedX - u * w, snappedY - v * h);
  positionSticker(piece, x, y);
}

function movePiece(piece, x, y) {
  if (piece.sticker) {
    if (!piece.surround) positionSticker(piece, x, y);
  } else if (mode === "frame") constrainFramePiece(piece, x, y);
  else constrainBasePiece(piece, x, active);
}

function syncScale() {
  $("scale").value = Math.round(placement(selected).scale * 100);
  syncRangeControl($("scale"));
}

function coordinates(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * canvas.width / rect.width,
    y: (event.clientY - rect.top) * canvas.height / rect.height
  };
}

function imageHit(piece, x, y) {
  const [w,h] = dimensions(piece);
  const u = (x - placement(piece).x) / w + .5;
  const v = (y - pieceY(piece)) / h + .5;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
  return imageMask(piece)[(Math.floor(v * 96) * 96 + Math.floor(u * 96)) * 4 + 3] > 32;
}

function imageMask(piece) {
  if (!piece.mask) {
    const mask = document.createElement("canvas");
    mask.width = mask.height = 96;
    const context = mask.getContext("2d", { willReadFrequently: true });
    context.drawImage(artworkImage(piece), 0, 0, 96, 96);
    piece.mask = context.getImageData(0, 0, 96, 96).data;
  }
  return piece.mask;
}

function insideFrameOpening({ x, y }) {
  return Math.abs(x) <= frame.width / 2 - frame.rim && Math.abs(y) <= frame.height / 2 - frame.rim;
}

function findPiece(position, camera) {
  const framed = mode === "frame";
  const bars = framed && frameBars();
  if (framed) {
    const local = camera.local(position.x, position.y, 0);
    const sticker = stickerLayer.pieces.findLast(piece => imageHit(piece, local.x, local.y));
    if (sticker) return { piece: sticker, local, z: 0, layer: stickerLayer };
    if (!bars && !insideFrameOpening(local)) return null;
  }
  // Both scene modes paint the nearest layers last, and later pieces on top.
  for (const layer of visibleLayers()) {
    const z = layerDepth(layer);
    const local = camera.local(position.x, position.y, z);
    if (framed && !insideFrameOpening(local)) continue;
    if (bars && bars.some(bar => bar[4] < z &&
        ctx.isPointInPath(barSilhouette(camera, bar, z), position.x, position.y))) continue;
    const piece = visiblePieces(layer).findLast(item => imageHit(item, local.x, local.y));
    if (piece) return { piece, local, z, layer };
  }
  return null;
}

function revealSelectedMaterial() {
  selectEditorTab($("layers-tab"));
  const panel = $("layer-tools");
  const card = panel.querySelector('.dock-piece[aria-pressed="true"]');
  if (!card || panel.scrollHeight <= panel.clientHeight) return;
  const viewport = panel.getBoundingClientRect();
  const bounds = card.closest(".layer-entry").getBoundingClientRect();
  if (bounds.top < viewport.top) panel.scrollTop += bounds.top - viewport.top;
  else if (bounds.bottom > viewport.bottom) panel.scrollTop += bounds.bottom - viewport.bottom;
}

function editPlacement(piece, action, drag = null) {
  const before = drag?.recorded ? null : snapshot();
  const start = { ...placement(piece) };
  action();
  const end = placement(piece);
  if (before && (start.x !== end.x || start.y !== end.y || start.scale !== end.scale)) {
    remember(before);
    if (drag) drag.recorded = true;
  }
}

function startPaperHover(event) {
  if (event.pointerType !== "mouse" || event.buttons || reducedMotion.matches) return;
  const hit = findPiece(coordinates(event), projection(canvas.width, canvas.height));
  const piece = hit?.piece;
  if (!piece || piece.surround || piece.fitOpening) {
    hoveredArtwork = null;
    return;
  }
  if (hoveredArtwork === piece) return;
  hoveredArtwork = piece;
  const side = hit.local.x < placement(piece).x ? -1 : 1;
  paperFlip = { piece, side, startedAt: performance.now() };
  playPaperFlipSound(paperFlip);
  render();
}

function stopPaperHover() {
  hoveredArtwork = null;
  if (!paperFlip) return;
  paperFlip = null;
  render();
}

canvas.addEventListener("pointerleave", () => { hoveredArtwork = null; });
canvas.addEventListener("pointercancel", stopPaperHover);

canvas.addEventListener("pointerdown", event => {
  if (event.button !== 0 || gesture) return;
  stopPaperHover();
  pendingRotationSound = null;
  canvas.focus({ preventScroll: true });
  if (event.isTrusted) canvas.setPointerCapture(event.pointerId);
  const position = coordinates(event);
  const camera = projection(canvas.width, canvas.height);
  const handleRadius = useCompactMiniEditor() ? 22 : 12;
  const touchStart = isMiniTool && event.pointerType === "touch"
    ? { x: event.clientX, y: event.clientY } : null;
  if (selected) {
    const corners = selectionCorners(camera);
    if (canTransformArtwork(selected)) {
      const handle = rotationHandle(corners);
      if (Math.hypot(position.x - handle.handleX, position.y - handle.handleY) <= handleRadius * canvas.width / canvas.clientWidth) {
        const z = layerDepth(active);
        const center = { x: placement(selected).x, y: pieceY(selected) };
        const local = camera.local(position.x, position.y, z);
        gesture = { id: event.pointerId, piece: selected, z, camera, touchStart, rotation: {
          center, start: Math.atan2(local.y - center.y, local.x - center.x),
          angle: selected.rotation || 0, placement: { ...placement(selected) }
        } };
        return;
      }
    }
    const distances = corners.map(([x, y]) => Math.hypot(position.x - x, position.y - y));
    const closest = Math.min(...distances);
    if (closest <= handleRadius * canvas.width / canvas.clientWidth) {
      const z = layerDepth(active);
      const local = camera.local(position.x, position.y, z);
      const [dx, dy] = selectionOffsets(selected)[distances.indexOf(closest)];
      const corner = [dx, dy + (mode === "base" && !selected.sticker ? pieceY(selected) : 0)];
      gesture = { id: event.pointerId, piece: selected, z, camera, touchStart, resize: { local, corner, scale: placement(selected).scale } };
      return;
    }
  }
  const hit = findPiece(position, camera);
  if (hit) {
    choose(hit.layer, hit.piece);
    revealSelectedMaterial();
    if (hit.piece.surround) return;
    gesture = {
      id: event.pointerId, piece: hit.piece, z: hit.z, camera, touchStart,
      offsetX: hit.local.x - placement(hit.piece).x,
      offsetY: hit.local.y - pieceY(hit.piece)
    };
  } else {
    gesture = { id: event.pointerId, position, view: { ...view }, soundView: { ...view } };
    void activateInteractionAudio();
    choose(active);
  }
});

canvas.addEventListener("pointermove", event => {
  if (!gesture) {
    startPaperHover(event);
    return;
  }
  if (gesture.id !== event.pointerId) return;
  if (gesture.touchStart) {
    if (Math.hypot(event.clientX - gesture.touchStart.x, event.clientY - gesture.touchStart.y) < 6) return;
    gesture.touchStart = null;
  }
  const position = coordinates(event);
  const camera = projection(canvas.width, canvas.height);
  if (gesture.rotation) {
    const { piece, rotation, z } = gesture;
    const local = camera.local(position.x, position.y, z);
    const { center, start } = rotation;
    const angle = Math.atan2(local.y - center.y, local.x - center.x) - start;
    const next = normalizedArtworkAngle(rotation.angle + artworkRotationDirection(piece) * angle);
    if (next !== (piece.rotation || 0)) {
      if (!gesture.recorded) {
        remember();
        gesture.recorded = true;
      }
      updateArtworkTransform(piece, { rotation: next }, rotation.placement);
      syncScale();
    }
  } else if (gesture.resize) {
    const { local, corner, scale } = gesture.resize;
    const current = camera.local(position.x, position.y, gesture.z);
    const [dx, dy] = corner;
    const growth = ((current.x - local.x) * dx + (current.y - local.y) * dy) / (dx * dx + dy * dy);
    editPlacement(gesture.piece, () => resizePiece(gesture.piece, clamp(scale * (1 + growth), .15, 2.5)), gesture);
    if (selected === gesture.piece) {
      syncScale();
    }
  } else if (gesture.piece) {
    const { x, y } = camera.local(position.x, position.y, gesture.z);
    editPlacement(gesture.piece, () => movePiece(gesture.piece, x - gesture.offsetX, y - gesture.offsetY), gesture);
  } else {
    view.yaw = clamp(gesture.view.yaw + (position.x - gesture.position.x) / camera.scale / 290, -.65, .65);
    view.pitch = clamp(gesture.view.pitch - (position.y - gesture.position.y) / camera.scale / 290, views[mode].min, views[mode].max);
    if (playRotationTick(gesture.soundView)) {
      gesture.soundView = { ...view };
      pendingRotationSound = null;
    } else if (isMiniTool && event.pointerType === "touch" && soundEnabled && interactionAudio?.state !== "running") {
      pendingRotationSound = gesture.soundView;
    }
    refreshView();
  }
  render();
});

function finishCanvasGesture(event) {
  if (!gesture || gesture.id !== event.pointerId) return;
  if (event.type === "pointerup" && gesture.touchStart && (gesture.resize || gesture.rotation)) {
    const hit = findPiece(coordinates(event), gesture.camera);
    if (hit && hit.piece !== selected) {
      choose(hit.layer, hit.piece);
      revealSelectedMaterial();
    }
  }
  if (gesture?.rotation && gesture.recorded) choose(active, selected, false);
  gesture = null;
  render();
}
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  canvas.addEventListener(type, finishCanvasGesture);
}

canvas.addEventListener("keydown", event => {
  const offsets = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] };
  const direction = offsets[event.key];
  if (!direction) return;
  stopPaperHover();
  event.preventDefault();
  const [x,y] = direction;
  if (selected) {
    const step = event.shiftKey ? 10 : 2;
    editPlacement(selected, () => movePiece(selected, placement(selected).x + x * step, pieceY(selected) + y * step));
  } else {
    const previous = { ...view };
    view.yaw = clamp(view.yaw + x * .055, -.65, .65);
    view.pitch = clamp(view.pitch - y * .055, views[mode].min, views[mode].max);
    playRotationTick(previous);
    refreshView();
  }
  render();
});

async function deleteLayer(layer) {
  const available = visibleLayers();
  const index = available.indexOf(layer);
  if (fixedLayer(layer) || index < 0 || available.length <= 2) return;
  if (layer.pieces.length && !await confirmAction("删除这一层及其中的图片？", "删除")) return;
  if (!layers.includes(layer)) return;
  remember();
  if (lastSceneLayer === layer) lastSceneLayer = available[index + 1] ?? available[index - 1];
  layers.splice(layers.indexOf(layer), 1);
  if (active === layer) choose(lastSceneLayer);
  else refresh();
}

const layerTrash = $("delete-layer");
layerTrash.onclick = () => {
  if (selected) removeSelected();
  else void deleteLayer(active);
};
function canDropInLayerTrash() {
  return Boolean(draggedPiece || (draggedLayer && visibleLayers().length > 2));
}
layerTrash.ondragover = event => {
  if (layerTrash.disabled || !canDropInLayerTrash()) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  layerTrash.classList.add("is-drop-target");
};
layerTrash.ondragleave = event => {
  if (!layerTrash.contains(event.relatedTarget)) layerTrash.classList.remove("is-drop-target");
};
layerTrash.ondrop = event => {
  if (layerTrash.disabled || !canDropInLayerTrash()) return;
  event.preventDefault();
  const layer = draggedLayer;
  const material = draggedPiece;
  endLayerDrag();
  if (material) removeLayerPiece(material.layer, material.piece);
  else void deleteLayer(layer);
};
$("blank").onclick = () => reset();
const exampleDialog = $("example-dialog");
$("example").onclick = () => {
  exampleDialog.returnValue = "cancel";
  exampleDialog.showModal();
};
exampleDialog.addEventListener("close", () => {
  const example = sceneExamples[exampleDialog.returnValue];
  if (example) void chooseExample(example);
});
function openImageImport() {
  if (!remainingLayerImages(active)) return notifyLayerImageLimit();
  $("files").click();
}

$("upload-asset").onclick = openImageImport;
$("upload").onclick = () => {
  if (selected && !selected.surround) $("replacement").click();
  else openImageImport();
};
$("files").onchange = event => {
  const files = Array.from(event.target.files);
  event.target.value = "";
  void importFiles(files, active);
};
for (const control of ["base-material", "frame-material"].map($)) {
  for (const [value, finish] of Object.entries(surfaceMaterials)) {
    if (control.id !== "frame-material" || value !== "acrylic") control.add(new Option(finish.name, value));
  }
}
$("base-material").onchange = event => {
  remember();
  base.material = event.target.value;
  refreshBase();
  render();
};

const baseInputs = ["width", "depth", "thickness"];
const baseButtons = presets.map(preset => {
  const button = document.createElement("button");
  const preview = document.createElement("img");
  preview.alt = "";
  preview.src = preset.texture.toDataURL();
  button.append(preview, preset.name);
  button.onclick = () => {
    remember();
    Object.assign(base, preset, { art: null, fileName: "" });
    updateBase();
  };
  $("base-library").append(button);
  return button;
});
let baseUpload = 0;

function refreshBase() {
  $("base-shape").value = base.shape;
  $("base-material").value = base.material;
  $("remove-base-art").hidden = !base.art;
  baseInputs.forEach(key => {
    const input = $(`base-${key}`);
    if (key === "thickness") {
      const locked = base.material === "paper";
      input.disabled = locked;
      input.min = locked ? paperBaseThickness : 4;
      input.max = locked ? paperBaseThickness : 40;
      input.value = baseThickness();
      input.title = locked ? `纸质底板厚度固定为 ${paperBaseThickness}` : "";
    } else {
      input.value = base[key];
    }
    syncRangeControl(input);
  });
  baseButtons.forEach((button, index) => {
    button.setAttribute("aria-pressed", String(!base.art && base.name === presets[index].name));
  });
  if (isMiniTool) {
    syncMiniSelect($("base-material"));
    syncMiniSelect($("base-shape"));
  }
}

function constrainBaseLayers() {
  for (const layer of layers) {
    for (const piece of layer.pieces) constrainBasePiece(piece, piece.x, layer);
  }
}

function updateBase() {
  baseUpload++;
  constrainBaseLayers();
  if (selected) syncScale();
  refreshBase();
  render();
}

for (const key of baseInputs) {
  $(`base-${key}`).oninput = event => {
    if (event.target.disabled) return;
    rememberInput(event);
    base[key] = Number(event.target.value);
    updateBase();
  };
}
$("base-shape").onchange = event => {
  remember();
  base.shape = event.target.value;
  updateBase();
};
$("upload-base").onclick = () => $("base-file").click();
$("base-file").onchange = async event => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;
  const upload = ++baseUpload;
  const version = sceneVersion;
  try {
    const cropped = await cropImage(await decodeImage(file));
    if (!cropped) return;
    const { art } = cropped;
    if (upload !== baseUpload || version !== sceneVersion) return;
    remember();
    Object.assign(base, { art, fileName: file.name });
    refreshBase();
    render();
    notify("已上传底板图案");
  } catch {
    if (upload === baseUpload && version === sceneVersion) notify("无法读取底板图片");
  }
};
$("remove-base-art").onclick = () => {
  remember();
  Object.assign(base, { art: null, fileName: "" });
  updateBase();
};
refreshBase();

$("replacement").onchange = async event => {
  const [file] = event.target.files;
  const layer = active;
  const original = selected;
  const version = sceneVersion;
  event.target.value = "";
  if (!file || !original || original.surround) return;
  try {
    const replacement = await cropImage(await decodeImage(file));
    if (!replacement) return;
    const index = layer.pieces.indexOf(original);
    if (version !== sceneVersion || (layer !== stickerLayer && !layers.includes(layer)) || index === -1) return;
    const fit = Math.max(original.width, original.height) / Math.max(replacement.width, replacement.height);
    replacement.width *= fit;
    replacement.height *= fit;
    replacement.scale = original.scale;
    replacement.orderLocked = original.orderLocked;
    if (layer === stickerLayer) {
      if (!stickerAnchor(replacement)) { notify("替换图片没有可见内容"); return; }
      Object.assign(replacement, { sticker: true, x: original.x, y: original.y });
      keepStickerAttached(replacement);
    } else {
      if (original.frameOnly) replacement.frameOnly = true;
      replacement.rotation = original.rotation;
      replacement.flipX = original.flipX;
      replacement.flipY = original.flipY;
      constrainBasePiece(replacement, original.x, layer);
      if (original.frame) {
        replacement.frame = { ...original.frame };
        constrainFramePiece(replacement, original.frame.x, original.frame.y);
      }
    }
    remember();
    layer.pieces[index] = replacement;
    if (selected === original) choose(layer, replacement);
    else refresh();
    notify("已替换素材");
  } catch {
    notify("无法读取替换图片");
  }
};
function resizePiece(piece, scale) {
  if (piece.sticker) {
    piece.scale = scale;
    keepStickerAttached(piece);
    return;
  }
  const position = placement(piece);
  position.scale = scale;
  movePiece(piece, position.x, position.y);
}

function normalizedArtworkAngle(angle) {
  const turn = Math.PI * 2;
  return (angle % turn + turn) % turn;
}

function artworkRotationDirection(piece) {
  return Boolean(piece.flipX) === Boolean(piece.flipY) ? 1 : -1;
}

function updateArtworkTransform(piece, transform, previous = { ...placement(piece) }) {
  Object.assign(piece, transform);
  delete piece.mask;
  delete piece.foot;
  delete piece.thumbnail;
  if (piece.sticker) {
    delete piece.anchor;
    storeStickerPosition(piece, previous.x, previous.y);
    keepStickerAttached(piece);
    return;
  }
  placement(piece).scale = previous.scale;
  movePiece(piece, previous.x, previous.y);
}

function transformSelectedArtwork(axis) {
  if (!canTransformArtwork(selected)) return;
  stopPaperHover();
  remember();
  const turn = axis === "rotationLeft" ? -1 : 1;
  const transform = axis === "rotation" || axis === "rotationLeft"
    ? { rotation: normalizedArtworkAngle((selected.rotation || 0) + turn * artworkRotationDirection(selected) * Math.PI / 2) }
    : { [axis]: !selected[axis] };
  updateArtworkTransform(selected, transform);
  choose(active, selected, false);
}

for (const button of $("artwork-transform").querySelectorAll("button")) {
  button.onclick = () => transformSelectedArtwork(button.dataset.transform);
}

$("scale").oninput = event => {
  if (!selected) return;
  rememberInput(event);
  resizePiece(selected, Number(event.target.value) / 100);
  syncScale();
  render();
};
function removeLayerPiece(layer, piece) {
  if (layer !== stickerLayer && !layers.includes(layer)) return;
  const index = layer.pieces.indexOf(piece);
  if (index < 0) return;
  remember();
  layer.pieces.splice(index, 1);
  if (layer === active && piece === selected) choose(active);
  else refresh();
}

function removeSelected() {
  if (selected) removeLayerPiece(active, selected);
}

$("copy-selection").onclick = () => {
  if (!selected) return;
  if (!remainingLayerImages(active)) return notifyLayerImageLimit();
  remember();
  const copy = copyPiece(selected);
  delete copy.orderLocked;
  if (canTransformArtwork(copy)) {
    const { x } = placement(copy);
    const y = pieceY(copy);
    movePiece(copy, x + (x > 0 ? -12 : 12), y + (y > 0 ? -12 : 12));
  }
  active.pieces.splice(active.pieces.indexOf(selected) + 1, 0, copy);
  choose(active, copy);
};
$("confirm-selection").onclick = () => choose(active);
$("delete-selection").onclick = removeSelected;
$("perspective").onclick = () => {
  perspective = !perspective;
  const button = $("perspective");
  button.classList.toggle("is-perspective", perspective);
  button.textContent = perspective ? "平行投影" : "透视投影";
  button.title = `切换${button.textContent}`;
  gesture = null;
  render();
};
for (const button of document.querySelectorAll("[data-view]")) {
  button.onclick = () => {
    const { angled, front } = views[mode];
    view = { ...(view.yaw === front.yaw && view.pitch === front.pitch ? angled : front) };
    refreshView();
    render();
  };
}

let exportInProgress = false;

function nextFrameRatio() {
  return frame.width * 16 === frame.height * 9 ? [3, 4] : [9, 16];
}

$("frame-ratio").onclick = () => {
  if (mode !== "frame") return;
  const [wide, tall] = nextFrameRatio();
  const widthRange = $("frame-width");
  const heightRange = $("frame-height");
  const units = clamp(Math.round(frame.height / tall),
    Math.ceil(Math.max(widthRange.min / wide, heightRange.min / tall)),
    Math.floor(Math.min(widthRange.max / wide, heightRange.max / tall)));
  if (frame.width === wide * units && frame.height === tall * units) return;
  remember();
  frame.width = wide * units;
  frame.height = tall * units;
  fitFrameContents();
  refreshFrame();
  render();
};

function closeExportForEdit() {
  const actions = $("export").closest(".scene-actions");
  if (!actions.classList.contains("is-exporting")) return;
  toggleExportActions(false, false);
}

function toggleExportActions(open, moveFocus = true) {
  $("scene-edit-actions").inert = open;
  $("scene-export-actions").inert = !open;
  $("export").closest(".scene-actions").classList.toggle("is-exporting", open);
  if (moveFocus) $(open ? "download-png" : "export").focus();
}

$("workspace").addEventListener("input", closeExportForEdit, true);
canvas.addEventListener("pointerdown", closeExportForEdit, true);

$("export").onclick = () => toggleExportActions(true);
$("cancel-export").onclick = () => toggleExportActions(false);

function modelCropBounds({ data, width, height }) {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < exportAlphaThreshold) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) throw new Error("Empty model");
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

function cropModelPng(source) {
  const { width, height } = source;
  const pixels = source.getContext("2d").getImageData(0, 0, width, height);
  // Ignore nearly invisible edge pixels when finding the crop, while retaining
  // the original antialiasing and transparency inside the exported bounds.
  const crop = modelCropBounds(pixels);
  const cropped = document.createElement("canvas");
  cropped.width = crop.width;
  cropped.height = crop.height;
  cropped.getContext("2d").drawImage(source, crop.left, crop.top, crop.width, crop.height,
    0, 0, crop.width, crop.height);
  return cropped;
}

async function downloadScene(format) {
  if (exportInProgress) return;
  exportInProgress = true;
  const output = document.createElement("canvas");
  const exportSize = isMiniTool ? 800 : 1600;
  output.width = format === "capture" ? 720 : exportSize;
  output.height = format === "capture" ? 960 : exportSize;
  const context = output.getContext("2d", { willReadFrequently: format === "gif" });
  const { width, height } = output;
  try {
    await Promise.all([exampleLoad, loadSceneRenderer()]);
    let blob;
    let result = output;
    const durationSeconds = 3;
    if (format === "gif") {
      const framesPerSecond = 10;
      const animated = mode === "frame" && sceneEffect !== "none" && !reducedMotion.matches;
      const frameCount = animated ? framesPerSecond * durationSeconds : 1;
      const frames = [];
      if (isMiniTool) {
        notify("正在生成 GIF…");
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      let crop;
      for (let index = 0; index < frameCount; index++) {
        context.clearRect(0, 0, width, height);
        const seconds = index / framesPerSecond;
        const effectTime = animated ? { seconds, duration: durationSeconds } : seconds;
        draw(context, width, height, true, effectTime);
        // Effects stay within the stationary outer frame. Crop before storing each frame.
        crop ??= modelCropBounds(context.getImageData(0, 0, width, height));
        frames.push(context.getImageData(crop.left, crop.top, crop.width, crop.height).data);
      }
      result = crop;
      blob = encodeSceneGif(result.width, result.height, frames,
        animated ? 100 / framesPerSecond : durationSeconds * 100);
    } else {
      if (format === "capture") {
        const scale = Math.min(width / canvas.width, height / canvas.height);
        const previewWidth = canvas.width * scale;
        const previewHeight = canvas.height * scale;
        context.drawImage(canvas, (width - previewWidth) / 2, (height - previewHeight) / 2, previewWidth, previewHeight);
      } else {
        draw(context, width, height, true);
      }
      result = cropModelPng(output);
      blob = await new Promise(resolve => result.toBlob(resolve, "image/png"));
    }
    if (!blob) throw new Error("Empty export");
    const dimensions = `${result.width} × ${result.height} ${format === "gif" ? `GIF（${durationSeconds} 秒）` : "PNG"}`;
    if (typeof MINI_TOOL !== "undefined") {
      const saved = await saveMiniToolImage(blob);
      notify(`${saved ? "已保存到相册" : "已生成预览"} · ${dimensions}`);
    } else {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const suffix = format === "capture" ? "截图" : "贴边裁切";
      link.href = url;
      link.download = `${sceneTitle}-${mode === "base" ? "底板" : "外框"}-${suffix}.${format === "gif" ? "gif" : "png"}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      notify(`已生成 ${dimensions}`);
    }
  } catch (error) {
    console.error(error);
    notify(isMiniTool ? "保存图片失败，请检查相册权限后重试" : "图片导出失败，请重试");
  } finally {
    exportInProgress = false;
  }
}

$("download-png").onclick = () => downloadScene("png");
$("download-gif").onclick = () => downloadScene("gif");
$("capture-scene").onclick = () => downloadScene("capture");

const sceneEffects = [
  ["none", "无特效"],
  ["snow", "下雪"],
  ["foam", "泡沫"],
  ["rain", "下雨"],
  ["stardust", "星尘"],
  ["sakura", "樱花"]
];

for (const [effect, name] of sceneEffects) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.effect = effect;
  button.setAttribute("aria-pressed", "false");

  const preview = document.createElement("canvas");
  preview.width = preview.height = 88;
  preview.setAttribute("aria-hidden", "true");
  const target = preview.getContext("2d");
  target.translate(preview.width / 2, preview.height / 2);
  if (effect === "none") {
    target.strokeStyle = "#62532f";
    target.lineWidth = 3;
    target.beginPath();
    target.arc(0, 0, 13, 0, Math.PI * 2);
    target.moveTo(-9, 9);
    target.lineTo(9, -9);
    target.stroke();
  } else {
    paintEffectParticles(target, effect, preview.width, preview.height, .7, 23, true);
  }
  button.append(preview, label("effect-name", name));
  button.onclick = () => {
    if (effect === sceneEffect) return;
    remember();
    sceneEffect = effect;
    refreshSceneEffects();
    if (effect !== "none" && interactionAudio?.state !== "running") void activateInteractionAudio();
    render();
  };
  $("effect-library").append(button);
}

function refreshSceneEffects() {
  $("frame-effects").hidden = mode !== "frame";
  syncSceneAmbience();
  if (isMiniTool) syncMiniDetailTabs();
  for (const button of $("effect-library").children) {
    button.setAttribute("aria-pressed", String(button.dataset.effect === sceneEffect));
  }
}

reducedMotion.addEventListener("change", () => {
  stopPaperHover();
  render();
});

const lightInputs = ["direction", "tilt", "strength"];

function refreshLight() {
  for (const key of lightInputs) {
    const input = $(`light-${key}`);
    input.value = light[key];
    syncRangeControl(input);
  }
}

for (const key of lightInputs) {
  $(`light-${key}`).oninput = event => {
    rememberInput(event);
    light[key] = Number(event.target.value);
    syncRangeControl(event.target);
    render();
  };
}
refreshLight();

const frameInputs = ["width", "height", "depth", "rim"];

function fitFrameContents() {
  for (const sticker of stickerLayer.pieces) keepStickerAttached(sticker);
  for (const layer of layers) {
    for (const piece of layer.pieces) {
      if (piece.frame) constrainFramePiece(piece, piece.frame.x, piece.frame.y);
    }
  }
  if (selected) syncScale();
}

function refreshFrameRatio() {
  const ratio = nextFrameRatio().join(":");
  const button = $("frame-ratio");
  button.textContent = ratio;
  button.setAttribute("aria-label", `切换为 ${ratio} 外框`);
}

const openingInputs = ["openSides", "openTop"];
for (const key of openingInputs) {
  $(key).onchange = event => {
    remember();
    frame[key] = event.target.checked;
    render();
  };
}

function refreshFrame() {
  for (const key of openingInputs) $(key).checked = Boolean(frame[key]);
  refreshFrameRatio();
  $("frame-material").value = frame.material;
  $("frame-color").value = frame.color;
  if (isMiniTool) {
    syncMiniColor();
    syncMiniSelect($("frame-material"));
  }
  for (const key of frameInputs) {
    const input = $(`frame-${key}`);
    input.value = frame[key];
    syncRangeControl(input);
  }
}

for (const key of frameInputs) {
  $(`frame-${key}`).oninput = event => {
    rememberInput(event);
    frame[key] = Number(event.target.value);
    if (key !== "depth") fitFrameContents();
    syncRangeControl(event.target);
    refreshFrameRatio();
    render();
  };
}
$("frame-material").onchange = event => {
  remember();
  frame.material = event.target.value;
  fitFrameContents();
  frame.color = customFrameColors[frame.material];
  refreshFrame();
  render();
};
$("frame-color").oninput = event => {
  rememberInput(event);
  frame.color = event.target.value;
  customFrameColors[frame.material] = frame.color;
  render();
};

const paperBacking = paperDioramaBacking();
function paperAssetUrl(asset) {
  return `assets/paper-diorama/${asset.id}.png`;
}

async function loadPaperAsset(asset) {
  if (!asset.art) {
    const image = new Image();
    if (image.decode) {
      image.src = paperAssetUrl(asset);
      await image.decode();
    } else {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = paperAssetUrl(asset);
      });
    }
    asset.art = image;
    asset.width = asset.height * image.naturalWidth / image.naturalHeight;
  }
  return { name: asset.name, art: asset.art, width: asset.width, height: asset.height, scale: 1 };
}

const moominExample = {
  "layers": [
    {
      "name": "前景",
      "pieces": [
        {"name": "小美", "width": 37.43492063492064, "height": 67, "scale": 0.75, "x": 15, "frame": {"scale": 0.9162169281730841, "x": 191.41954171876324, "y": 66.42699666829677}, "asset": "little-my"},
        {"name": "史力奇", "width": 74.85302593659942, "height": 111, "scale": 0.94, "x": -164, "frame": {"scale": 1.0597612493271307, "x": -213.15752689032323, "y": 40.976026239905636}, "asset": "snufkin"},
        {"name": "姆明", "width": 79.23809523809524, "height": 104, "scale": 1, "x": -49, "frame": {"scale": 1.4859838352335197, "x": 8.109117880685082, "y": 21.334058977027006}, "flipX": true, "asset": "moomin"}
      ],
      "position": 0.07
    },
    {
      "name": "中景",
      "pieces": [
        {"name": "咪宝", "width": 53.6986301369863, "height": 112, "scale": 0.91, "x": -187.42844321457426, "frame": {"scale": 1.2116822667797176, "x": 58.894359218394456, "y": 36.627472716456694}, "flipY": false, "flipX": true, "asset": "mymble"},
        {"name": "姆明爸爸", "width": 81.74930362116991, "height": 116, "scale": 1, "x": 51, "frame": {"scale": 1.2064673916488378, "x": -133.7446976659375, "y": 24.7760137096995}, "flipX": true, "asset": "pappa"},
        {"name": "史诺奇小姐", "width": 74.69688385269122, "height": 103, "scale": 0.97, "x": 125, "frame": {"scale": 1.1739685837126812, "x": 118.84817940370901, "y": 38.33479320992179}, "flipX": true, "asset": "snorkmaiden"},
        {"name": "姆明妈妈", "width": 82.72054794520548, "height": 109, "scale": 0.88, "x": 158.3973375244254, "frame": {"scale": 1.1810011529099365, "x": -88.39715102265849, "y": 29.52955412693875}, "asset": "mamma"}
      ],
      "position": 0.5
    },
    {
      "name": "远景",
      "pieces": [
        {"name": "赫姆伦", "width": 72.46612466124661, "height": 140, "scale": 0.94, "x": -207.9409214092141, "frame": {"scale": 1.088779164050617, "x": -268.95328243672657, "y": 17.085179642982624}, "asset": "hemulen"},
        {"name": "莫兰", "width": 172.10344827586206, "height": 161, "scale": 1, "x": 125.809595788972, "frame": {"scale": 1.1771340859781458, "x": 208.60055799675104, "y": 4.419010395743589}, "asset": "groke"}
      ],
      "position": 0.85
    },
    {
      "name": "背板",
      "pieces": [
        {"name": "黑卡背板", "width": 608, "height": 192, "scale": 1, "x": 0, "frameOnly": true, "fitOpening": true, "frame": {"x": 0, "y": 0, "scale": 1}, "asset": "backing"}
      ],
      "position": 1,
      "defaultBacking": true
    }
  ],
  "stickers": [
    {"name": "电精灵三人组", "width": 59.21167883211679, "height": 52, "scale": 1.2163644765851112, "sticker": true, "x": 0.3881249044691543, "y": 0.3512863103781615, "rotation": 6.236215117786104, "asset": "hattifatteners"},
    {"name": "史丁奇", "width": 72.27480916030534, "height": 72, "scale": 0.83, "sticker": true, "x": -0.45898390064066763, "y": 0.38747421748152583, "asset": "stinky"},
    {"name": "手绘双星", "width": 60.654205607476634, "height": 44, "scale": 1, "sticker": true, "x": -0.4380830835813591, "y": -0.374110970772354, "rotation": 5.91241607208805, "asset": "stars"}
  ],
  "activeIndex": 2,
  "lastLayerIndex": 2,
  "selectedIndex": -1,
  "base": {
    "name": "草地",
    "color": "#929e63",
    "edge": "#b6bd8c",
    "shape": "oval",
    "width": 500,
    "depth": 320,
    "thickness": 12,
    "material": "acrylic"
  },
  "frame": {
    "width": 660,
    "height": 244,
    "depth": 84,
    "rim": 26,
    "material": "paper",
    "color": "#252524"
  },
  "colors": {
    "paper": "#252524",
    "resin": "#ef6069"
  },
  "light": {
    "direction": 315,
    "tilt": 32,
    "strength": 44
  },
  "sceneEffect": "snow",
  "mode": "frame",
  "sceneTitle": "纸盒剧场 · 姆明",
  "view": {
    "yaw": 0.0683586741865424,
    "pitch": -0.057519118317596485
  },
  "modeViews": {

  },
  "perspective": false,
  "previewZoom": 1
};

function animeCharacter(name, asset, width, height, x, y, frameScale) {
  const scale = .34;
  return {
    name, asset, width: width * scale, height: height * scale,
    x: x * .7, scale: .7,
    frame: { x, y, scale: frameScale }
  };
}

function animeBackground(name, asset, position, sourceHeight) {
  // Bottom-align the cropped layers with the original 1652 × 952 sky.
  const height = sourceHeight * 340 / 952;
  return {
    name, position,
    pieces: [{
      name, asset, width: 590, height, x: 0, scale: .58,
      frame: { x: 0, y: (340 - height) / 2, scale: 1 }
    }]
  };
}

const animeExample = {
  layers: [
    {
      name: "前景人物", position: .12,
      pieces: [
        animeCharacter("樋口师父", "kimono", 227, 677, -251.79, 34.01, 1.186),
        animeCharacter("棒打鸳鸯者", "glasses", 200, 629, -19.2, 38.09, 1.24),
        animeCharacter("明石", "blue-dress", 191, 592, 58.91, 48.14, 1.21),
        animeCharacter("小津", "straw-hat", 291, 630, 169.7, 40.54, 1.209)
      ]
    },
    {
      name: "后排人物", position: .26,
      pieces: [
        animeCharacter("羽贯小姐", "black-shirt", 159, 617, -171.02, 46.87, 1.035),
        animeCharacter("城崎学长", "orange-shirt", 218, 656, -101.15, 40.54, 1.049),
        animeCharacter("猫咪拉面老板", "apron", 203, 647, 256.91, 32.94, 1)
      ]
    },
    animeBackground("樱花树", "cherry-tree", .46, 518),
    animeBackground("钟楼建筑", "clock-tower", .73, 790),
    {
      name: "背板", position: 1, defaultBacking: true,
      pieces: [{
        name: "渐变樱花天空", asset: "cherry-sky", width: 590, height: 340,
        frameOnly: true, fitOpening: true, x: 0, scale: 1, frame: { x: 0, y: 0, scale: 1 }
      }]
    }
  ],
  stickers: [],
  activeIndex: 0,
  lastLayerIndex: 0,
  selectedIndex: -1,
  frame: { ...defaultFrame, width: 622, height: 372, depth: 64, rim: 16, color: "#593b48" },
  colors: { ...frameColors, paper: "#593b48" },
  light: { direction: 240, tilt: 17, strength: 48 },
  sceneEffect: "sakura",
  mode: "frame",
  sceneTitle: "谷子 · 四曡半神话大系",
  view: { ...views.frame.front },
  modeViews: {},
  perspective: false,
  previewZoom: 1
};

function loadExampleImage(folder, asset) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = `assets/${folder}/${asset}.png`;
  });
}

const nabiFrame = { ...defaultFrame, width: 620, height: 480, depth: 84, rim: 42, color: "#f5e6ca" };

function carnivalProp(name, asset, width, height, x, y) {
  return { name, asset, width, height, x: x * .65, scale: .65, frame: { x, y, scale: 1 } };
}

function carnivalSticker(name, asset, width, height, x, y) {
  return { name, asset, width, height, x: x / nabiFrame.width, y: y / nabiFrame.height, scale: 1, sticker: true };
}

const nabiExample = {
  layers: [
    { name: "彩旗与招牌", position: .06, pieces: [
      carnivalProp("三角彩旗", "flags", 502, 86, -8, -147),
      carnivalProp("嘉年华路牌", "sign", 169, 88, 180, -53)
    ] },
    { name: "舞台前景", position: .19, pieces: [
      carnivalProp("旋转木马", "carousel", 184, 235, -202, 76),
      carnivalProp("金色弯月", "moon", 90, 103, 147, 109)
    ] },
    { name: "马戏团", position: .4, pieces: [
      carnivalProp("蓝色帐篷", "booth", 103, 154, -113, 61),
      carnivalProp("星星大象", "elephant", 229, 166, 154, 41),
      carnivalProp("红顶帐篷", "tent", 128, 145, 0, 70)
    ] },
    { name: "游乐园", position: .7, pieces: [
      carnivalProp("松树林", "pines", 538, 142, 0, 38),
      carnivalProp("摩天轮", "wheel", 288, 287, -109, -75)
    ] },
    { name: "背板", position: 1, defaultBacking: true, pieces: [
      { ...carnivalProp("蓝色舞台", "sky", 536, 396, 0, 0), frameOnly: true, fitOpening: true }
    ] }
  ],
  stickers: [
    carnivalSticker("薄荷绿帷幔", "valance", 537, 34, 0, -192),
    carnivalSticker("左立柱", "left-column", 54, 414, -288, 9),
    { ...carnivalSticker("右立柱", "right-column", 54, 414, 288, 9), rotation: Math.PI },
    carnivalSticker("嘉年华门楣", "pediment", 455, 84, 0, -238),
    carnivalSticker("左侧鹿纹饰板", "left-deer", 78, 45, -267, -219),
    carnivalSticker("右侧鹿纹饰板", "right-deer", 78, 45, 267, -219)
  ],
  activeIndex: 0, lastLayerIndex: 0, selectedIndex: -1,
  frame: nabiFrame,
  colors: { ...frameColors, paper: nabiFrame.color },
  light: { direction: 315, tilt: 25, strength: 36 },
  sceneEffect: "stardust",
  mode: "frame",
  sceneTitle: "应援 · Nabi嘉年华演唱会",
  view: { ...views.frame.front },
  modeViews: {},
  perspective: false,
  previewZoom: 1
};

const sceneExamples = {
  moomin: {
    state: moominExample,
    async loadArt(asset) {
      return asset === "backing" ? paperBacking
        : (await loadPaperAsset(paperDioramaCutouts.find(item => item.id === asset))).art;
    }
  },
  anime: { state: animeExample, loadArt: asset => loadExampleImage("anime-diorama", asset) },
  nabi: { state: nabiExample, loadArt: asset => loadExampleImage("nabi-carnival", asset) }
};

async function chooseExample(example) {
  const workspace = $("workspace");
  if (workspace.inert) return;
  const hasContent = base.art || stickerLayer.pieces.length || layers.some(layer => layer.pieces.length);
  const title = example.state.sceneTitle;
  if (hasContent && !await confirmAction(`载入${title}并替换当前场景？可先下载当前作品。`, "载入示例")) return;
  if (workspace.inert) return;
  const loadingMessage = `正在载入${title}…`;
  workspace.inert = true;
  notify(loadingMessage, 0);
  updateHistoryButtons();
  exampleLoad = loadExample(example).catch(error => {
    console.error("Unable to load scene example", error);
    notify(`${title}加载失败`);
  }).finally(() => {
    if ($("status").textContent === loadingMessage) notify("", 0);
    workspace.inert = false;
    updateHistoryButtons();
  });
}

async function loadExample({ state, loadArt }) {
  async function hydratePiece({ asset, ...piece }) {
    return copyPiece({ ...piece, art: await loadArt(asset) });
  }
  const [exampleLayers, stickers] = await Promise.all([
    Promise.all(state.layers.map(async layer => ({
      ...layer,
      pieces: await Promise.all(layer.pieces.map(hydratePiece))
    }))),
    Promise.all(state.stickers.map(hydratePiece))
  ]);
  remember();
  sceneVersion++;
  rangeEdit = null;
  gesture = null;
  delete modeViews.base;
  delete modeViews.frame;
  layers = exampleLayers;
  stickerLayer.pieces = stickers;
  active = state.activeIndex < 0 ? stickerLayer : layers[state.activeIndex];
  lastSceneLayer = layers[state.lastLayerIndex] ?? layers[0];
  selected = active.pieces[state.selectedIndex] ?? null;
  base = { ...defaultBase, ...state.base };
  frame = { ...state.frame };
  customFrameColors = { ...state.colors };
  light = { ...state.light };
  sceneEffect = state.sceneEffect;
  sceneTitle = state.sceneTitle;
  mode = state.mode;
  view = { ...state.view };
  for (const key of Object.keys(state.modeViews)) modeViews[key] = { ...state.modeViews[key] };
  perspective = state.perspective;
  previewZoom = state.previewZoom;
  $("preview-zoom").value = previewZoom * 100;
  syncRangeControl($("preview-zoom"));
  refreshBase();
  refreshFrame();
  refreshLight();
  refreshMode();
}

async function addLibraryAsset(asset, layer) {
  if (!remainingLayerImages(layer)) return notifyLayerImageLimit();
  const version = sceneVersion;
  let piece;
  try {
    piece = asset.id ? await loadPaperAsset(asset) : { ...asset, scale: 1 };
  } catch {
    notify("无法加载此素材");
    return;
  }
  if (version !== sceneVersion || (layer !== stickerLayer && !layers.includes(layer))) return;
  if (!remainingLayerImages(layer)) return notifyLayerImageLimit();
  remember();
  if (piece.surround) piece.wrapsFrame = true;
  if (layer === stickerLayer) {
    piece.sticker = true;
    if (piece.surround) {
      layer.pieces = layer.pieces.filter(item => !item.surround);
      layer.pieces.unshift(piece);
    } else {
      placeNewSticker(piece, asset.id ? 0 : piece.width > 75 ? .56 : -.56);
      layer.pieces.push(piece);
    }
  } else {
    if (piece.surround) {
      delete piece.surround;
      piece.scale = .35;
    }
    constrainBasePiece(piece, 0, layer);
    if (mode === "frame") constrainFramePiece(piece, 0, 0);
    layer.pieces.push(piece);
  }
  if (active === layer) choose(layer, piece);
  else refresh();
}

const libraryAssets = [...builtInStickers(), ...paperDioramaCutouts.filter(asset => asset.sticker)];
for (const asset of libraryAssets) {
  const button = document.createElement("button");
  const preview = document.createElement("img");
  preview.alt = "";
  preview.src = asset.id ? paperAssetUrl(asset) : thumbnail(asset);
  button.append(preview, asset.name);
  button.onclick = () => addLibraryAsset(asset, active);
  $("asset-grid").append(button);
}

function refreshMode() {
  stopPaperHover();
  const grounded = mode === "base";
  $("base-panel").hidden = !grounded;
  $("frame-panel").hidden = grounded;
  $("frame-ratio").hidden = grounded;
  refreshSceneEffects();
  canvas.setAttribute("aria-label", grounded ? "场景预览。可点击各图层的素材，选中后沿底板左右移动。" :
    "场景预览。可点击各图层的素材，选中后可上下左右移动，支持方向键微调。");
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  }
  refresh();
}

for (const button of document.querySelectorAll("[data-mode]")) {
  button.onclick = () => {
    if (button.dataset.mode === mode) return;
    modeViews[mode] = { ...view };
    mode = button.dataset.mode;
    if (mode === "base" && active === stickerLayer) {
      active = lastSceneLayer;
      selected = null;
    }
    view = { ...(modeViews[mode] ?? views[mode].angled) };
    gesture = null;
    refreshMode();
  };
}

function drawModeIndicator(entry) {
  const modeIndicator = entry.target;
  const modeIndicatorPath = modeIndicator.querySelector("path");
  const { width, height } = entry.contentRect;
  if (!width || !height) return;

  const middle = width / 2;
  const bottom = height - 3;
  const underline = `M 2 ${bottom} C ${middle * .35} ${bottom + 2} ${middle * .43} ${bottom + 1}
    ${middle * .56} ${bottom} S ${middle * .83} ${bottom - 4} ${middle - 3} ${bottom - 2}`;
  modeIndicatorPath.setAttribute("d", underline);
  const underlineLength = modeIndicatorPath.getTotalLength();

  const left = middle + 9;
  const right = width - 3;
  const span = right - left;
  const startOfOutline = `${underline} C ${middle + 1} ${bottom - 2} ${left - 3} ${bottom - 1} ${left} ${bottom}`;
  modeIndicatorPath.setAttribute("d", startOfOutline);
  const travel = modeIndicatorPath.getTotalLength();

  modeIndicatorPath.setAttribute("d", `${startOfOutline}
    C ${left + span * .19} ${bottom + 3} ${right - 22} ${bottom + 3} ${right - 4} ${bottom}
    Q ${right} ${bottom - 1} ${right} ${height * .4}
    Q ${right + 1} 7 ${right - 9} 6
    C ${right - span * .33} 2 ${left + 12} 0 ${left + 2} 6
    C ${left - 8} 13 ${left - 4} 21 ${left - 2} 28
    Q ${left - 1} ${bottom - 1} ${left} ${bottom}`);
  const pathLength = modeIndicatorPath.getTotalLength();
  modeIndicator.style.setProperty("--mode-travel", travel);
  modeIndicator.style.setProperty("--mode-underline", underlineLength);
  modeIndicator.style.setProperty("--mode-capsule", pathLength - travel);
  modeIndicator.style.setProperty("--mode-path-length", pathLength);
}

const modeIndicatorObserver = new ResizeObserver(entries => entries.forEach(drawModeIndicator));
modeIndicatorObserver.observe(document.querySelector(".mode-indicator"));

$("preview-zoom").addEventListener("input", event => {
  const zoom = event.currentTarget.valueAsNumber;
  previewZoom = zoom / 100;
  syncRangeControl(event.currentTarget);
  gesture = null;
  render();
});

function rangeValueDisplay(range) {
  return (range.closest(".mini-light-track") || range).nextElementSibling;
}

function syncRangeControl(range) {
  const min = Number(range.min);
  const max = Number(range.max);
  const progress = max > min ? (range.valueAsNumber - min) / (max - min) : 1;
  range.style.setProperty("--range-progress", progress);

  const track = range.closest(".mini-light-track");
  if (track) {
    track.style.setProperty("--range-progress", progress);
    track.setAttribute("aria-valuemin", min);
    track.setAttribute("aria-valuemax", max);
    track.setAttribute("aria-valuenow", range.value);
  }
  const display = rangeValueDisplay(range);
  if (!display?.matches(".range-value, output")) return;
  const number = display.querySelector("input[type=number]");
  if (number) {
    number.min = range.min;
    number.max = range.max;
    number.step = range.step || "1";
    number.disabled = range.disabled;
    number.value = range.value;
  } else {
    display.value = `${range.value}%`;
  }
}

for (const range of document.querySelectorAll('input[type="range"]')) {
  syncRangeControl(range);
  const number = rangeValueDisplay(range)?.querySelector("input[type=number]");
  if (!number) continue;

  number.addEventListener("blur", () => {
    const previous = range.value;
    if (!range.disabled && Number.isFinite(number.valueAsNumber)) {
      // The native range clamps and rounds to the current bounds and step.
      range.valueAsNumber = number.valueAsNumber;
      if (range.value !== previous) {
        range.dispatchEvent(new Event("input", { bubbles: true }));
        range.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    syncRangeControl(range);
  });
  number.addEventListener("keydown", event => {
    if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Escape") syncRangeControl(range);
    number.blur();
  });
}

function resizeCanvas() {
  const ratio = Math.min(devicePixelRatio || 1, useCompactMiniEditor() ? 1.5 : 2);
  const width = Math.round(canvas.clientWidth * ratio);
  const height = Math.round(canvas.clientHeight * ratio);
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width;
  canvas.height = height;
  gesture = null;
  if (isMiniTool && active) {
    cancelAnimationFrame(renderFrame);
    paintPreview();
  } else render();
}

resizeCanvas();
new ResizeObserver(resizeCanvas).observe(canvas);
reset(false);
void loadSceneRenderer();

const editorTabs = [...document.querySelectorAll(".editor-tabs [role=tab]")];

function selectEditorTab(activeTab) {
  for (const tab of editorTabs) {
    const selected = tab === activeTab;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
    $(tab.getAttribute("aria-controls")).hidden = !selected;
  }
  if (activeTab.id === "lighting-tab" && active === stickerLayer) choose(lastSceneLayer);
  if (isMiniTool) syncMiniDetailTabs();
}

editorTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => selectEditorTab(tab));
  tab.addEventListener("keydown", event => {
    let nextIndex;
    switch (event.key) {
      case "ArrowLeft":
        nextIndex = (index - 1 + editorTabs.length) % editorTabs.length;
        break;
      case "ArrowRight":
        nextIndex = (index + 1) % editorTabs.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = editorTabs.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const nextTab = editorTabs[nextIndex];
    selectEditorTab(nextTab);
    nextTab.focus();
  });
});

const brandWord = document.querySelector(".brand-word");
const brandLetters = [...brandWord.children];
const svgNamespace = "http://www.w3.org/2000/svg";
function titleSvgElement(name, attributes) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

for (const letter of brandLetters) {
  const glyph = `assets/title-glyphs.svg?v=syaoran#glyph-${letter.dataset.glyph}`;
  const sides = document.createElementNS(svgNamespace, "svg");
  const face = document.createElementNS(svgNamespace, "svg");
  for (const svg of [sides, face]) svg.setAttribute("viewBox", "0 0 1000 1150");
  sides.classList.add("brand-side");
  face.classList.add("brand-face");

  // Overlap filled slices to form one continuous side surface.
  const rear = document.createElementNS(svgNamespace, "use");
  rear.setAttribute("href", glyph);
  rear.style.setProperty("--slice", 1);
  rear.classList.add("brand-outline");
  sides.append(rear);

  const maskId = `brand-side-mask-${letter.dataset.glyph}`;
  const patternId = `brand-side-hatch-${letter.dataset.glyph}`;
  const mask = titleSvgElement("mask", {
    id: maskId, maskUnits: "userSpaceOnUse", "mask-type": "alpha",
    x: -250, y: -250, width: 1500, height: 1650
  });
  const sliceCount = 24;
  for (let i = 0; i <= sliceCount; i++) {
    const slice = document.createElementNS(svgNamespace, "use");
    slice.setAttribute("href", glyph);
    slice.style.setProperty("--slice", i / sliceCount);
    sides.append(slice);
    mask.append(slice.cloneNode());
  }
  const pattern = titleSvgElement("pattern", {
    id: patternId, patternUnits: "userSpaceOnUse", width: 70, height: 70,
    patternTransform: "rotate(-45)"
  });
  pattern.append(titleSvgElement("path", {
    class: "brand-hatch-line", d: "M35 0V70"
  }));
  const defs = document.createElementNS(svgNamespace, "defs");
  defs.append(mask, pattern);
  sides.append(defs, titleSvgElement("rect", {
    x: -250, y: -250, width: 1500, height: 1650,
    fill: `url(#${patternId})`, mask: `url(#${maskId})`
  }));
  const front = document.createElementNS(svgNamespace, "use");
  front.setAttribute("href", glyph);
  front.classList.add("brand-outline");
  face.append(front);
  letter.prepend(sides);
  letter.append(face);
}

let corkPop;
const liftedLetters = new Set();


async function activateInteractionAudio() {
  const AudioContext = window.AudioContext ?? window.webkitAudioContext;
  if (!soundEnabled || !AudioContext) return;
  try {
    interactionAudio ??= new AudioContext();
    if (!interactionOutput) {
      interactionOutput = interactionAudio.createGain();
      interactionOutput.connect(interactionAudio.destination);
    }
    if (interactionAudio.state !== "running") await interactionAudio.resume();
    if (interactionAudio.state !== "running") return;
    syncSceneAmbience();
    if (corkPop) return;

    const sampleRate = interactionAudio.sampleRate;
    corkPop = interactionAudio.createBuffer(1, Math.ceil(sampleRate * .095), sampleRate);
    const samples = corkPop.getChannelData(0);
    let phase = 0;
    let air = 0;
    for (let i = 0; i < samples.length; i++) {
      const time = i / sampleRate;
      const attack = Math.min(1, time / .002);
      phase += 2 * Math.PI * (245 + 360 * Math.exp(-time * 84)) / sampleRate;
      air = air * .72 + (Math.random() * 2 - 1) * .28;
      samples[i] = attack * (Math.sin(phase) * .57 * Math.exp(-time * 69) +
        air * .48 * Math.exp(-time * 125));
    }
    for (const type of ["click", "keydown"]) window.removeEventListener(type, activateInteractionAudio);
  } catch {
    // Browsers can defer audio until a later, qualifying user gesture.
  }
}

for (const type of ["click", "keydown"]) {
  window.addEventListener(type, activateInteractionAudio);
}

if (isMiniTool) {
  canvas.addEventListener("touchend", async () => {
    // Touch WebViews may only grant audio activation when the first finger lifts.
    const previous = pendingRotationSound;
    pendingRotationSound = null;
    if (interactionAudio?.state !== "running") await activateInteractionAudio();
    if (previous) playRotationTick(previous);
  }, { passive: true });
  canvas.addEventListener("touchcancel", () => { pendingRotationSound = null; });
}


const soundToggle = $("sound-toggle");
soundToggle.onclick = () => {
  soundEnabled = !soundEnabled;
  soundToggle.setAttribute("aria-pressed", String(soundEnabled));
  soundToggle.title = soundEnabled ? "关闭音效" : "开启音效";
  if (interactionOutput) interactionOutput.gain.value = soundEnabled ? 1 : 0;
  syncSceneAmbience();
  if (soundEnabled) void playButtonStep();
  else pendingRotationSound = null;
};

const ambienceBuffers = new Map();

function fillAquariumBubbles(samples, rate) {
  // Each short stream contains differently sized bubbles and a soft body resonance.
  const streamCount = 18;
  const spacing = samples.length / rate / streamCount;
  for (let stream = 0; stream < streamCount; stream++) {
    const bubbleCount = 4 + Math.floor(Math.random() * 3);
    let onset = (stream + .04 + Math.random() * .15) * spacing;
    for (let bubble = 0; bubble < bubbleCount; bubble++) {
      const size = Math.random();
      const start = Math.round(onset * rate);
      const frequency = 215 + size * 320;
      const duration = .095 + (1 - size) * .07;
      const level = .048 + (1 - size) * .04;
      for (let i = 0; i < duration * rate; i++) {
        const t = i / rate;
        const envelope = Math.min(1, t / .009, (duration - t) / .03);
        const phase = 2 * Math.PI * frequency * (t + .18 * (t - (1 - Math.exp(-38 * t)) / 38));
        const body = .26 * Math.sin(2 * Math.PI * 132 * t) * Math.exp(-t * 28);
        const bubbleSound = Math.sin(phase) * Math.exp(-t * (24 + size * 9));
        samples[(start + i) % samples.length] += level * envelope * (bubbleSound + body);
      }
      onset += .055 + Math.random() * .037;
    }
  }
}

function buildSceneAmbience(effect) {
  const rate = 22050;
  const snow = effect === "snow";
  const rain = effect === "rain";
  const foam = effect === "foam";
  const seconds = snow ? 14 : rain ? 13 : foam ? 11 : 16;
  const buffer = interactionAudio.createBuffer(1, seconds * rate, rate);
  const samples = buffer.getChannelData(0);
  if (foam) {
    fillAquariumBubbles(samples, rate);
    return buffer;
  }

  if (snow || rain) {
    // A soft noise bed belongs to wind and rainfall only.
    const overlap = Math.round(.16 * rate);
    let wind = 0;
    let surface = 0;
    let shade = 0;
    for (let i = 0; i < samples.length + overlap; i++) {
      const noise = Math.random() * 2 - 1;
      wind += (noise - wind) * .022;
      surface += (noise - surface) * (snow ? .14 : .28);
      shade += (surface - shade) * (snow ? .23 : .41);
      const gust = .75 + .2 * Math.sin(i * Math.PI * 6 / samples.length);
      const sample = snow ? wind * gust * .15 + shade * .024 : shade * .031;
      if (i < samples.length) samples[i] = sample;
      else {
        const index = i - samples.length;
        const mix = index / overlap;
        samples[index] = sample * (1 - mix) + samples[index] * mix;
      }
    }
  }

  const count = snow ? 41 : rain ? 510 : 44;
  for (let event = 0; event < count; event++) {
    const position = snow || rain ? Math.random() : (event + .2 + .6 * Math.random()) / count;
    const start = Math.floor(position * samples.length);
    const size = Math.random();
    const duration = snow ? .13 + size * .22 : rain ? .019 + size * .047 : .33 + size * .31;
    const volume = (snow ? .012 : rain ? .023 : .041) * (.45 + .55 * Math.random());
    const frequency = 790 + 1060 * size;
    let filtered = 0;
    for (let i = 0; i < duration * rate; i++) {
      const t = i / rate;
      const attack = snow ? .045 : rain ? .002 : .008;
      const envelope = Math.min(1, t / attack, (duration - t) / (duration * .24));
      let texture;
      if (snow || rain) {
        filtered += (Math.random() * 2 - 1 - filtered) * (snow ? .15 : .29);
        texture = filtered * Math.exp(-t * (snow ? 4 : 47));
        if (rain) texture += Math.sin(2 * Math.PI * (360 + size * 480) * t) * .42 * Math.exp(-t * 145);
      } else {
        const phase = 2 * Math.PI * frequency * t;
        texture = .64 * Math.sin(phase) * Math.exp(-t * 8) +
          .29 * Math.sin(phase * 1.49) * Math.exp(-t * 15) +
          .14 * Math.sin(phase * 2.27) * Math.exp(-t * 24);
      }
      samples[(start + i) % samples.length] += texture * volume * envelope;
    }
  }
  return buffer;
}

function syncSceneAmbience() {
  // Called during the initial scene reset, before Web Audio is available.
  if (!interactionAudio) return;
  const effect = soundEnabled && !document.hidden && mode === "frame" ? sceneEffect : "none";
  if (playingAmbience?.effect === effect) return;
  if (playingAmbience) {
    const { source, gain } = playingAmbience;
    playingAmbience = null;
    source.disconnect();
    gain.disconnect();
    source.stop();
  }
  if (effect === "none" || effect === "sakura" || interactionAudio.state !== "running") return;
  if (!ambienceBuffers.has(effect)) ambienceBuffers.set(effect, buildSceneAmbience(effect));
  const source = interactionAudio.createBufferSource();
  const gain = interactionAudio.createGain();
  source.buffer = ambienceBuffers.get(effect);
  source.loop = true;
  source.connect(gain);
  gain.connect(interactionOutput);
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(1, interactionAudio.currentTime, .045);
  source.start();
  playingAmbience = { effect, source, gain };
}

document.addEventListener("visibilitychange", syncSceneAmbience);

let selectionChime;
async function playSelectionChime(piece) {
  if (!soundEnabled) return;
  if (interactionAudio?.state !== "running") await activateInteractionAudio();
  if (!soundEnabled || selected !== piece || interactionAudio?.state !== "running") return;
  if (!selectionChime) {
    const rate = interactionAudio.sampleRate;
    selectionChime = interactionAudio.createBuffer(1, Math.ceil(rate * .24), rate);
    const samples = selectionChime.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const time = i / rate;
      const angle = 2 * Math.PI * 1046.5 * time;
      const envelope = Math.min(1, time / .004, (.24 - time) / .032) * Math.exp(-19 * time);
      samples[i] = envelope * (.085 * Math.sin(angle) + .022 * Math.sin(angle * 2.48));
    }
  }
  const chime = interactionAudio.createBufferSource();
  chime.buffer = selectionChime;
  chime.connect(interactionOutput);
  chime.start();
}

let buttonStepBuffer;

async function playButtonStep() {
  if (!soundEnabled) return;
  if (interactionAudio?.state !== "running") await activateInteractionAudio();
  if (!soundEnabled || interactionAudio?.state !== "running") return;

  if (!buttonStepBuffer) {
    const rate = interactionAudio.sampleRate;
    buttonStepBuffer = interactionAudio.createBuffer(1, Math.ceil(rate * .1), rate);
    const samples = buttonStepBuffer.getChannelData(0);
    let phase = 0;
    let noise = 0;
    for (let i = 0; i < samples.length; i++) {
      const time = i / rate;
      const attack = Math.min(1, time / .002);
      phase += 2 * Math.PI * (94 + 85 * Math.exp(-time * 100)) / rate;
      noise += (Math.random() * 2 - 1 - noise) * .32;
      samples[i] = attack * (.22 * Math.sin(phase) * Math.exp(-time * 56) +
        .16 * noise * Math.exp(-time * 120));
    }
  }

  const step = interactionAudio.createBufferSource();
  step.buffer = buttonStepBuffer;
  step.connect(interactionOutput);
  step.start();
}

document.addEventListener("click", event => {
  const button = event.target.closest?.("button:enabled");
  if (!button || button === soundToggle) return;
  const touchClick = isMiniTool && consumeMiniButtonTap(button);
  if ((!event.isTrusted && !touchClick) || !soundEnabled) return;
  if (getComputedStyle(button).getPropertyValue("--raised-button").trim() === "1") {
    void playButtonStep();
  }
}, true);

function playTitlePop(letter, delay) {
  if (!soundEnabled || !corkPop || interactionAudio.state !== "running") return;
  const pop = interactionAudio.createBufferSource();
  const volume = interactionAudio.createGain();
  pop.buffer = corkPop;
  pop.playbackRate.value = .92 + Number(letter.dataset.glyph) * .04;
  volume.gain.value = .20;
  pop.connect(volume).connect(interactionOutput);
  pop.start(interactionAudio.currentTime + delay);
}

let paperFlipBuffer;
let rotationTickBuffer;
let lastRotationTick = -Infinity;
let highRotationTick = false;

function playRotationTick(previous) {
  if (!soundEnabled || interactionAudio?.state !== "running" ||
      Math.hypot(view.yaw - previous.yaw, view.pitch - previous.pitch) < .035) return false;

  const now = interactionAudio.currentTime;
  if (now - lastRotationTick < .085) return false;
  if (!rotationTickBuffer) {
    const rate = interactionAudio.sampleRate;
    rotationTickBuffer = interactionAudio.createBuffer(1, Math.ceil(rate * .11), rate);
    const samples = rotationTickBuffer.getChannelData(0);
    let phase = 0;
    for (let i = 0; i < samples.length; i++) {
      const time = i / rate;
      phase += 2 * Math.PI * (365 + 190 * Math.exp(-time * 105)) / rate;
      samples[i] = Math.min(1, time / .002) * Math.exp(-time * 52) *
        (.15 * Math.sin(phase) + .035 * Math.sin(phase * 2.7));
    }
  }
  const tick = interactionAudio.createBufferSource();
  tick.buffer = rotationTickBuffer;
  tick.playbackRate.value = highRotationTick ? 1.08 : .94;
  tick.connect(interactionOutput);
  tick.start();
  highRotationTick = !highRotationTick;
  lastRotationTick = now;
  return true;
}

function playPaperFlipSound(flip) {
  if (!soundEnabled) return;
  if (!interactionAudio) {
    void activateInteractionAudio().then(() => {
      if (interactionAudio?.state === "running" && paperFlip === flip && performance.now() - flip.startedAt < 120) {
        playPaperFlipSound(flip);
      }
    });
    return;
  }
  if (interactionAudio.state !== "running") return;
  if (!paperFlipBuffer) {
    const rate = interactionAudio.sampleRate;
    paperFlipBuffer = interactionAudio.createBuffer(1, Math.ceil(rate * .19), rate);
    const samples = paperFlipBuffer.getChannelData(0);
    let smooth = 0;
    for (let i = 0; i < samples.length; i++) {
      const time = i / rate;
      const noise = Math.random() * 2 - 1;
      smooth += (noise - smooth) * .14;
      const sweep = Math.sin(Math.PI * i / samples.length) ** 2;
      const flutter = .54 + .25 * Math.sin(time * 183) + .19 * Math.sin(time * 437);
      samples[i] = (noise * .21 + smooth * .79) * sweep * flutter;
    }
  }
  const flipSound = interactionAudio.createBufferSource();
  const volume = interactionAudio.createGain();
  flipSound.buffer = paperFlipBuffer;
  flipSound.playbackRate.value = flip.side < 0 ? .96 : 1.04;
  volume.gain.value = .10;
  flipSound.connect(volume).connect(interactionOutput);
  flipSound.start();
}

function liftTitleLetters(event) {
  if (event.pointerType === "touch" && !isMiniTool) return;
  const rising = [];
  for (const letter of brandLetters) {
    const { left, width } = letter.getBoundingClientRect();
    const distance = Math.abs(event.clientX - left - width / 2);
    const proximity = Math.max(0, 1 - distance / (width * 1.8));
    const lift = .18 * (1 - Math.cos(Math.PI * proximity)) / 2;
    letter.style.setProperty("--letter-lift", lift);
    if (lift < .022) liftedLetters.delete(letter);
    if (lift < .055 || liftedLetters.has(letter)) continue;
    liftedLetters.add(letter);
    rising.push({ letter, distance });
  }
  if (!soundEnabled || reducedMotion.matches || !rising.length) return;
  rising.sort((a, b) => a.distance - b.distance);
  const playRisingLetters = () => rising.filter(({ letter }) => liftedLetters.has(letter))
    .forEach(({ letter }, index) => playTitlePop(letter, index * .024));
  if (interactionAudio?.state === "running") {
    playRisingLetters();
  } else {
    const enteredAt = performance.now();
    void activateInteractionAudio().then(() => {
      // Do not play an old hover after a browser has deferred audio playback.
      if (performance.now() - enteredAt < 120) playRisingLetters();
    });
  }
}

function lowerTitleLetters() {
  liftedLetters.clear();
  for (const letter of brandLetters) letter.style.removeProperty("--letter-lift");
}

brandWord.addEventListener("pointermove", event => {
  if (event.pointerType === "touch" && isMiniTool) {
    const { left, right, top, bottom } = brandWord.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
      lowerTitleLetters();
      return;
    }
  }
  liftTitleLetters(event);
});
brandWord.addEventListener("pointerleave", lowerTitleLetters);
if (isMiniTool) {
  brandWord.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch") return;
    brandWord.setPointerCapture(event.pointerId);
    liftTitleLetters(event);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    brandWord.addEventListener(type, lowerTitleLetters);
  }
}

if (typeof MINI_TOOL !== "undefined") setupMiniTool();
