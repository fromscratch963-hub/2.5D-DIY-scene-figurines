"use strict";

const $ = id => document.getElementById(id);
const canvas = $("scene");
const ctx = canvas.getContext("2d");
const rim = 26;
let edgeX = 241;
let edgeY = 210;
let depth = 144;
let openingX = edgeX - rim;
let openingY = edgeY - rim;
const stickerLayer = { name: "外框贴纸", pieces: [] };
const angled = { yaw: .18, pitch: .10 };
const front = { yaw: 0, pitch: 0 };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

let layers = sampleLayers();
let active = layers[0];
let selected = null;
let view = { ...angled };
let gesture;
let sceneTitle = "林间一隅";
let statusTimer;
let sceneVersion = 0;

function notify(message) {
  $("status").textContent = message;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { $("status").textContent = ""; }, 2700);
}

function projection(width, height) {
  const margin = gesture?.resize?.margin ?? stickerLayer.pieces.reduce((padding, piece) => {
    if (piece.surround) return padding;
    const [u, v] = stickerAnchor(piece);
    const [w, h] = dimensions(piece);
    const reach = Math.max(w * (.5 + Math.abs(u)), h * (.5 + Math.abs(v)));
    return Math.max(padding, 2 * reach + 24);
  }, 64);
  const scale = Math.min(width / (edgeX * 2 + depth * Math.abs(Math.sin(view.yaw)) + margin),
    height / (edgeY * 2 + edgeX * 2 * Math.abs(Math.sin(view.yaw) * Math.sin(view.pitch)) + depth * Math.abs(Math.sin(view.pitch)) + margin + 22));
  const cosYaw = Math.cos(view.yaw);
  const sinYaw = Math.sin(view.yaw);
  const cosPitch = Math.cos(view.pitch);
  const sinPitch = Math.sin(view.pitch);
  const dx = sinYaw;
  const dy = -cosYaw * sinPitch;
  const centerX = width / 2 - dx * depth * scale / 2;
  const centerY = height / 2 - dy * depth * scale / 2 - 6 * scale;
  const matrix = z => [
    scale * cosYaw, scale * sinYaw * sinPitch,
    0, scale * cosPitch,
    centerX + scale * dx * z, centerY + scale * dy * z
  ];
  return {
    scale, matrix, margin,
    point(x, y, z) {
      const [a, b, , d, e, f] = matrix(z);
      return [e + a * x, f + b * x + d * y];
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

function layerDepth(layer) {
  return layer === stickerLayer ? 0 : depth * layer.position;
}

function dimensions(piece) {
  if (piece.surround) return [edgeX * 2 + 24, edgeY * 2 + 24];
  return [piece.width * piece.scale, piece.height * piece.scale];
}

function draw(target, width, height, exporting = false) {
  const camera = projection(width, height);
  const { scale, point, matrix } = camera;
  if (exporting) {
    const background = target.createRadialGradient(width * .46, height * .37, 0, width / 2, height / 2, width * .73);
    background.addColorStop(0, "#faf8e8");
    background.addColorStop(1, "#dce7d9");
    target.fillStyle = background;
    target.fillRect(0, 0, width, height);
  }

  const outside = rectangle(edgeX, edgeY, 0, point);
  const back = rectangle(edgeX, edgeY, depth, point);
  const mouth = rectangle(openingX, openingY, 0, point);
  const rear = rectangle(openingX, openingY, depth, point);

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

  const material = $("material").value;
  const finish = frameFinishes[material];
  const base = $("frame-color").value;
  const texture = target.createPattern(frameTexture(material), "repeat");
  texture.setTransform(new DOMMatrix().scale(scale));
  const tint = amount => {
    const color = Number.parseInt(base.slice(1), 16);
    const toward = amount < 0 ? 0 : 255;
    const channels = [16, 8, 0].map(shift => {
      const channel = (color >> shift) & 255;
      return Math.round(channel + (toward - channel) * Math.abs(amount));
    });
    return `rgb(${channels.join(",")})`;
  };
  const paintFrame = (points, light, shade) => {
    face(target, points, tint(light), tint(shade));
    if (finish.gloss) {
      const [a,b,c,d] = points;
      const start = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const end = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2];
      if (Math.hypot(end[0] - start[0], end[1] - start[1]) > .01) {
        const highlight = target.createLinearGradient(...start, ...end);
        highlight.addColorStop(0, "transparent");
        highlight.addColorStop(.35, `rgba(255,255,255,${finish.gloss})`);
        highlight.addColorStop(material === "metal" ? .47 : .82, "transparent");
        polygon(target, points, highlight);
      }
    }
    polygon(target, points, texture);
  };

  const outerFace = (index, light, shade) => {
    const next = (index + 1) % 4;
    paintFrame([outside[index], outside[next], back[next], back[index]], light, shade);
  };
  if (Math.abs(view.yaw) > .001) outerFace(view.yaw > 0 ? 1 : 3, -finish.shadow, -.12);
  if (Math.abs(view.pitch) > .001) outerFace(view.pitch > 0 ? 0 : 2, finish.light, -.14);

  target.save();
  polygon(target, mouth);
  target.clip();
  const innerFace = index => {
    const next = (index + 1) % 4;
    paintFrame([mouth[index], mouth[next], rear[next], rear[index]], -.20, -finish.shadow);
  };
  if (Math.abs(view.yaw) > .001) innerFace(view.yaw > 0 ? 3 : 1);
  if (Math.abs(view.pitch) > .001) innerFace(view.pitch > 0 ? 2 : 0);

  for (let index = layers.length - 1; index >= 0; index--) {
    target.save();
    target.transform(...matrix(layerDepth(layers[index])));
    target.beginPath();
    target.rect(-openingX, -openingY, openingX * 2, openingY * 2);
    target.clip();
    for (const piece of layers[index].pieces) {
      const [w, h] = dimensions(piece);
      target.save();
      if (layers[index].position < .95) {
        target.shadowColor = "#201a1570";
        target.shadowBlur = 7 * scale;
        target.shadowOffsetY = 4 * scale;
        target.shadowOffsetX = 2 * scale;
      }
      target.drawImage(piece.art, piece.x - w / 2, piece.y - h / 2, w, h);
      target.restore();
    }
    target.restore();
  }

  target.restore();

  for (let index = 0; index < 4; index++) {
    const next = (index + 1) % 4;
    paintFrame([outside[index], outside[next], mouth[next], mouth[index]],
      [finish.light, -.19, -.13, .04][index], -finish.shadow * .35);
  }
  polygon(target, rectangle(edgeX - 3, edgeY - 3, 0, point));
  target.lineWidth = Math.max(1, scale);
  target.strokeStyle = tint(finish.light * .85);
  target.stroke();
  polygon(target, mouth);
  target.strokeStyle = tint(-finish.shadow);
  target.stroke();

  target.save();
  target.transform(...matrix(0));
  for (const sticker of stickerLayer.pieces) {
    const [w, h] = dimensions(sticker);
    target.drawImage(sticker.art, sticker.x - w / 2, sticker.y - h / 2, w, h);
  }
  target.restore();

  if (selected && !exporting && !selected.surround) drawSelection(target, camera);
}

const cornerSigns = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

function selectionCorners(camera) {
  const [w, h] = dimensions(selected);
  const z = layerDepth(active);
  return cornerSigns.map(([dx, dy]) => camera.point(selected.x + dx * w / 2, selected.y + dy * h / 2, z));
}

function drawSelection(target, camera) {
  const z = layerDepth(active);
  const [w, h] = dimensions(selected);
  const x = selected.x - w / 2;
  const y = selected.y - h / 2;
  const pixel = canvas.width / canvas.clientWidth;
  target.save();
  target.transform(...camera.matrix(z));
  if (active !== stickerLayer) {
    const cameraOpening = camera.local(...camera.point(0, 0, 0), z);
    const left = Math.max(-openingX, cameraOpening.x - openingX);
    const right = Math.min(openingX, cameraOpening.x + openingX);
    const top = Math.max(-openingY, cameraOpening.y - openingY);
    const bottom = Math.min(openingY, cameraOpening.y + openingY);
    if (x < left || y < top || x + w > right || y + h > bottom) {
      target.save();
      target.beginPath();
      target.rect(x, y, w, h);
      target.clip();
      target.save();
      target.beginPath();
      target.rect(-edgeX, -edgeY, edgeX * 2, edgeY * 2);
      target.rect(left, top, right - left, bottom - top);
      target.clip("evenodd");
      target.globalAlpha = .37;
      target.drawImage(selected.art, x, y, w, h);
      target.restore();
      target.setLineDash([5, 4]);
      target.lineWidth = 2 * pixel / camera.scale;
      target.strokeStyle = "#ff4545";
      target.strokeRect(left, top, right - left, bottom - top);
      target.restore();
    }
  }
  target.restore();

  const corners = selectionCorners(camera);
  polygon(target, corners);
  target.save();
  target.setLineDash([5 * pixel, 4 * pixel]);
  target.lineWidth = 1.5 * pixel;
  target.strokeStyle = "#f1f8df";
  target.stroke();
  target.restore();
  for (const [cx, cy] of corners) {
    target.beginPath();
    target.arc(cx, cy, 5 * pixel, 0, Math.PI * 2);
    target.fillStyle = "#f1f8df";
    target.fill();
    target.lineWidth = pixel;
    target.strokeStyle = "#274337";
    target.stroke();
  }
}

function render() {
  if (canvas.width && canvas.height) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    draw(ctx, canvas.width, canvas.height);
  }
}

function refreshView() {
  for (const button of document.querySelectorAll("[data-view]")) {
    const preset = button.dataset.view === "front" ? front : angled;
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

function choose(layer, piece = null) {
  if (active !== layer) gesture = null;
  active = layer;
  selected = piece;
  refresh();
}

function refresh() {
  const index = layers.indexOf(active);
  $("scene-name").textContent = sceneTitle;
  $("count").textContent = `${layers.length} / 5 层`;
  const editingStickers = active === stickerLayer;
  $("active-layer").textContent = editingStickers ? "贴纸可沿外框移动" : `第 ${index + 1} 层 · ${active.name}`;
  $("pieces-heading").textContent = editingStickers ? "外框贴纸" : "层内素材";
  $("upload-label").textContent = editingStickers ? "导入贴纸" : "导入图片";
  $("sticker-library").hidden = !editingStickers;
  $("stickers").setAttribute("aria-pressed", String(editingStickers));
  $("add-layer").disabled = layers.length >= 5;
  $("delete-layer").disabled = editingStickers || layers.length <= 2;
  $("near").disabled = index <= 0;
  $("far").disabled = index < 0 || index === layers.length - 1;
  $("layers").replaceChildren(...layers.map((layer, i) => {
    const button = row(layer.name, layer === active, () => {
      choose(layer);
      $("layers").children[i].focus();
    });
    button.append(label("row-num", String(i + 1).padStart(2, "0")),
      label("row-title", layer.name), label("row-meta", `${layer.pieces.length} 张`));
    return button;
  }));
  $("pieces").replaceChildren(...active.pieces.map((piece, i) => {
    const button = row(piece.name, piece === selected, () => {
      choose(active, piece);
      $("pieces").children[i].focus();
    });
    const thumb = document.createElement("img");
    thumb.className = "thumb";
    thumb.src = thumbnail(piece);
    thumb.alt = "";
    button.append(thumb, label("row-title", piece.name));
    return button;
  }));
  if (!active.pieces.length) $("pieces").append(label("empty", "此层还没有图片"));
  $("settings").hidden = !selected;
  $("piece-scale").hidden = Boolean(selected?.surround);
  $("replace-piece").hidden = Boolean(selected?.surround);
  if (selected) {
    $("scale").value = Math.round(selected.scale * 100);
    $("scale-value").value = `${$("scale").value}%`;
  }
  refreshView();
  render();
}

function thumbnail(piece) {
  if (!piece.thumbnail) {
    const thumb = document.createElement("canvas");
    thumb.width = thumb.height = 42;
    const ratio = 42 / Math.max(piece.width, piece.height);
    const width = piece.width * ratio;
    const height = piece.height * ratio;
    thumb.getContext("2d").drawImage(piece.art, (42 - width) / 2, (42 - height) / 2, width, height);
    piece.thumbnail = thumb.toDataURL();
  }
  return piece.thumbnail;
}

function addLayer() {
  if (layers.length >= 5) return;
  const index = layers.indexOf(active) + 1;
  const before = layers[index - 1]?.position ?? 0;
  const after = layers[index]?.position ?? 1;
  const layer = { name: "新图层", pieces: [], position: (before + after) / 2 };
  layers.splice(index, 0, layer);
  choose(layer);
}

function shiftLayer(offset) {
  const index = layers.indexOf(active);
  const next = index + offset;
  if (index < 0 || next < 0 || next >= layers.length) return;
  [layers[index].position, layers[next].position] = [layers[next].position, layers[index].position];
  [layers[index], layers[next]] = [layers[next], layers[index]];
  refresh();
}

function reset(example) {
  if ((stickerLayer.pieces.length || layers.some(layer => layer.pieces.length)) && !window.confirm("替换当前场景？可先下载当前作品。")) return;
  sceneVersion++;
  $("material").value = "paper";
  $("frame-color").value = "#000000";
  stickerLayer.pieces = [];
  for (const input of frameInputs) input.value = input.defaultValue;
  resizeFrame();
  layers = example ? sampleLayers() : [{ name: "前景", pieces: [], position: .06 }, { name: "远景", pieces: [], position: .99 }];
  sceneTitle = example ? "林间一隅" : "我的场景盒";
  view = { ...angled };
  choose(layers[0]);
}

function decodeImage(file) {
  const url = URL.createObjectURL(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const fit = 200 / Math.max(img.naturalWidth, img.naturalHeight);
        const reduction = Math.min(1, 2048 / Math.max(img.naturalWidth, img.naturalHeight));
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

async function importFiles(files, layer) {
  if (!files.length) return;
  const version = sceneVersion;
  let latest = null;
  let imported = 0;
  for (const file of files) {
    let piece;
    try { piece = await decodeImage(file); }
    catch { continue; }
    if (version !== sceneVersion || (layer !== stickerLayer && !layers.includes(layer))) return;
    const offset = (imported % 5) * 12;
    Object.assign(piece, { x: offset, y: offset });
    if (layer === stickerLayer) {
      piece.width *= .28;
      piece.height *= .28;
      if (!stickerAnchor(piece)) continue;
      positionSticker(piece, -edgeX / 2 + offset * 1.7, edgeY);
    }
    if (layer !== stickerLayer) constrainPiece(piece, piece.x, piece.y);
    layer.pieces.push(piece);
    latest = piece;
    imported++;
  }
  if (version !== sceneVersion || (layer !== stickerLayer && !layers.includes(layer))) return;
  if (latest && layer === active) choose(layer, latest);
  else refresh();
  notify(imported === files.length ? `已导入 ${imported} 张图片` :
    `已导入 ${imported} 张，${files.length - imported} 张无法读取`);
}

function stickerAnchor(piece) {
  if (piece.anchor !== undefined) return piece.anchor;
  const mask = imageMask(piece);
  let nearest = Infinity;
  piece.anchor = null;
  for (let y = 0; y < 96; y++) {
    for (let x = 0; x < 96; x++) {
      if (mask[(y * 96 + x) * 4 + 3] < 110) continue;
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

function positionSticker(piece, x, y) {
  if (piece.surround) return;
  const [u, v] = stickerAnchor(piece);
  const [w, h] = dimensions(piece);
  const offsetX = u * w;
  const offsetY = v * h;
  x += offsetX;
  y += offsetY;
  const rimX = edgeX - rim / 2;
  const rimY = edgeY - rim / 2;
  const horizontal = Math.abs(Math.abs(y) - rimY) <= Math.abs(Math.abs(x) - rimX);
  piece.x = (horizontal ? clamp(x, -rimX, rimX) : (x < 0 ? -rimX : rimX)) - offsetX;
  piece.y = (horizontal ? (y < 0 ? -rimY : rimY) : clamp(y, -rimY, rimY)) - offsetY;
}

function constrainPiece(piece, x, y) {
  const maxScale = Math.min(2.5, edgeX * 2 / piece.width, edgeY * 2 / piece.height);
  piece.scale = clamp(piece.scale, .15, maxScale);
  const [w, h] = dimensions(piece);
  const boundX = Math.max(0, edgeX - w / 2);
  const boundY = Math.max(0, edgeY - h / 2);
  piece.x = clamp(x, -boundX, boundX);
  piece.y = clamp(y, -boundY, boundY);
}

function movePiece(piece, x, y) {
  if (active === stickerLayer) positionSticker(piece, x, y);
  else constrainPiece(piece, x, y);
}

function syncScale() {
  $("scale").value = Math.round(selected.scale * 100);
  $("scale-value").value = `${$("scale").value}%`;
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
  const u = (x - piece.x) / w + .5;
  const v = (y - piece.y) / h + .5;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
  return imageMask(piece)[(Math.floor(v * 96) * 96 + Math.floor(u * 96)) * 4 + 3] > 32;
}

function imageMask(piece) {
  if (!piece.mask) {
    const mask = document.createElement("canvas");
    mask.width = mask.height = 96;
    const context = mask.getContext("2d", { willReadFrequently: true });
    context.drawImage(piece.art, 0, 0, 96, 96);
    piece.mask = context.getImageData(0, 0, 96, 96).data;
  }
  return piece.mask;
}

function findPiece(position, camera) {
  const portal = camera.local(position.x, position.y, 0);
  if (active !== stickerLayer && (Math.abs(portal.x) > openingX || Math.abs(portal.y) > openingY)) return null;
  const z = layerDepth(active);
  const local = camera.local(position.x, position.y, z);
  if (active !== stickerLayer && (Math.abs(local.x) > openingX || Math.abs(local.y) > openingY)) return null;
  const piece = active.pieces.findLast(item => imageHit(item, local.x, local.y));
  return piece ? { piece, local, z } : null;
}

canvas.addEventListener("pointerdown", event => {
  if (event.button !== 0 || gesture) return;
  canvas.focus({ preventScroll: true });
  canvas.setPointerCapture(event.pointerId);
  const position = coordinates(event);
  const camera = projection(canvas.width, canvas.height);
  if (selected && !selected.surround) {
    const distances = selectionCorners(camera).map(([x, y]) => Math.hypot(position.x - x, position.y - y));
    const closest = Math.min(...distances);
    if (closest <= 12 * canvas.width / canvas.clientWidth) {
      const z = layerDepth(active);
      const local = camera.local(position.x, position.y, z);
      const signs = cornerSigns[distances.indexOf(closest)];
      const corner = dimensions(selected).map((size, index) => size * signs[index]);
      gesture = { id: event.pointerId, piece: selected, z, resize: { local, corner, scale: selected.scale, margin: camera.margin } };
      return;
    }
  }
  const hit = findPiece(position, camera);
  if (hit?.piece.surround) {
    choose(active, hit.piece);
    return;
  }
  if (hit) {
    gesture = {
      id: event.pointerId, piece: hit.piece, z: hit.z,
      offsetX: hit.local.x - hit.piece.x, offsetY: hit.local.y - hit.piece.y
    };
    choose(active, hit.piece);
  } else {
    gesture = { id: event.pointerId, position, view: { ...view } };
    choose(active);
  }
});

canvas.addEventListener("pointermove", event => {
  if (gesture?.id !== event.pointerId) return;
  const position = coordinates(event);
  const camera = projection(canvas.width, canvas.height);
  if (gesture.resize) {
    const { local, corner, scale } = gesture.resize;
    const current = camera.local(position.x, position.y, gesture.z);
    const [dx, dy] = corner.map(size => size / 2);
    const growth = ((current.x - local.x) * dx + (current.y - local.y) * dy) / (dx * dx + dy * dy);
    gesture.piece.scale = clamp(scale * (1 + growth), .15, 2.5);
    movePiece(gesture.piece, gesture.piece.x, gesture.piece.y);
    if (selected === gesture.piece) {
      syncScale();
    }
  } else if (gesture.piece) {
    const { x, y } = camera.local(position.x, position.y, gesture.z);
    movePiece(gesture.piece, x - gesture.offsetX, y - gesture.offsetY);
  } else {
    view.yaw = clamp(gesture.view.yaw + (position.x - gesture.position.x) / camera.scale / 290, -.65, .65);
    view.pitch = clamp(gesture.view.pitch - (position.y - gesture.position.y) / camera.scale / 290, -.5, .5);
    refreshView();
  }
  render();
});

canvas.addEventListener("lostpointercapture", () => {
  gesture = null;
  render();
});
canvas.addEventListener("keydown", event => {
  const offsets = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] };
  const direction = offsets[event.key];
  if (!direction) return;
  event.preventDefault();
  const [x,y] = direction;
  if (selected) {
    const step = event.shiftKey ? 10 : 2;
    movePiece(selected, selected.x + x * step, selected.y + y * step);
  } else {
    view.yaw = clamp(view.yaw + x * .055, -.65, .65);
    view.pitch = clamp(view.pitch - y * .055, -.5, .5);
    refreshView();
  }
  render();
});

$("add-layer").onclick = addLayer;
$("near").onclick = () => shiftLayer(-1);
$("far").onclick = () => shiftLayer(1);
$("delete-layer").onclick = () => {
  if (active === stickerLayer || layers.length <= 2) return;
  if (active.pieces.length && !window.confirm("删除这一层及其中的图片？")) return;
  const index = layers.indexOf(active);
  layers.splice(index, 1);
  choose(layers[Math.min(index, layers.length - 1)]);
};
$("blank").onclick = () => reset(false);
$("example").onclick = () => reset(true);
$("upload").onclick = () => $("files").click();
$("files").onchange = event => {
  const files = Array.from(event.target.files);
  event.target.value = "";
  void importFiles(files, active);
};
const frameInputs = ["frame-width", "frame-height", "frame-depth"].map($);

function resizeFrame() {
  const previousX = edgeX - rim / 2;
  const previousY = edgeY - rim / 2;
  const [width, height, thickness] = frameInputs.map(input => {
    input.nextElementSibling.value = input.value;
    return Number(input.value);
  });
  edgeX = width / 2;
  edgeY = height / 2;
  openingX = edgeX - rim;
  openingY = edgeY - rim;
  depth = thickness;
  for (const sticker of stickerLayer.pieces) {
    if (sticker.surround) continue;
    const [u, v] = stickerAnchor(sticker);
    const [w, h] = dimensions(sticker);
    positionSticker(sticker, (sticker.x + u * w) * (edgeX - rim / 2) / previousX - u * w,
      (sticker.y + v * h) * (edgeY - rim / 2) / previousY - v * h);
  }
  for (const layer of layers) {
    for (const piece of layer.pieces) constrainPiece(piece, piece.x, piece.y);
  }
  if (selected && !selected.surround) syncScale();
}
for (const input of frameInputs) input.oninput = () => {
  resizeFrame();
  render();
};
$("stickers").onclick = () => choose(active === stickerLayer ? layers[0] : stickerLayer);
$("material").onchange = render;
$("frame-color").oninput = render;
$("replace-piece").onclick = () => {
  if (selected) $("replacement").click();
};
$("replacement").onchange = async event => {
  const [file] = event.target.files;
  const layer = active;
  const original = selected;
  event.target.value = "";
  if (!file || !original) return;
  try {
    const replacement = await decodeImage(file);
    const index = layer.pieces.indexOf(original);
    if ((layer !== stickerLayer && !layers.includes(layer)) || index === -1) return;
    const fit = Math.max(original.width, original.height) / Math.max(replacement.width, replacement.height);
    replacement.width *= fit;
    replacement.height *= fit;
    Object.assign(replacement, { x: original.x, y: original.y, scale: original.scale });
    if (layer === stickerLayer) {
      if (!stickerAnchor(replacement)) { notify("替换图片没有可见内容"); return; }
      positionSticker(replacement, replacement.x, replacement.y);
    } else {
      constrainPiece(replacement, replacement.x, replacement.y);
    }
    layer.pieces[index] = replacement;
    if (selected === original) choose(layer, replacement);
    else refresh();
    notify("已替换素材");
  } catch {
    notify("无法读取替换图片");
  }
};
$("scale").oninput = event => {
  if (!selected) return;
  selected.scale = Number(event.target.value) / 100;
  movePiece(selected, selected.x, selected.y);
  syncScale();
  render();
};
$("delete-piece").onclick = () => {
  if (!selected) return;
  active.pieces.splice(active.pieces.indexOf(selected), 1);
  choose(active);
};
for (const button of document.querySelectorAll("[data-view]")) {
  button.onclick = () => {
    view = { ...(view.yaw === 0 && view.pitch === 0 ? angled : front) };
    refreshView();
    render();
  };
}

$("export").onclick = () => {
  const output = document.createElement("canvas");
  output.width = output.height = 1600;
  draw(output.getContext("2d"), output.width, output.height, true);
  output.toBlob(blob => {
    if (!blob) { notify("图片导出失败，请重试"); return; }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${sceneTitle}-2.5D.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    notify("已生成 1600 × 1600 PNG");
  }, "image/png");
};

for (const template of builtInStickers()) {
  const button = document.createElement("button");
  const preview = document.createElement("img");
  preview.alt = "";
  preview.src = thumbnail(template);
  button.append(preview, template.name);
  button.onclick = () => {
    const piece = { ...template, x: 0, y: 0, scale: 1 };
    if (piece.surround) {
      stickerLayer.pieces = stickerLayer.pieces.filter(item => !item.surround);
      stickerLayer.pieces.unshift(piece);
    } else {
      positionSticker(piece, template.width > 75 ? edgeX * .55 : -edgeX * .55, edgeY);
      stickerLayer.pieces.push(piece);
    }
    choose(stickerLayer, piece);
  };
  $("sticker-library").append(button);
}

new ResizeObserver(() => {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(canvas.clientHeight * ratio);
  render();
}).observe(canvas);

refresh();
