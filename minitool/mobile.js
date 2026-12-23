"use strict";

// These fallbacks are scoped to the offline package's Chrome 61 target.
if (!Array.prototype.flatMap) {
  Array.prototype.flatMap = function (map) {
    return [].concat(...this.map(map));
  };
}
if (!Element.prototype.replaceChildren) {
  Element.prototype.replaceChildren = function (...children) {
    this.textContent = "";
    this.append(...children);
  };
}
if (!Promise.allSettled) {
  Promise.allSettled = promises => Promise.all(promises.map(promise =>
    Promise.resolve(promise).then(value => ({ status: "fulfilled", value }),
      reason => ({ status: "rejected", reason }))));
}
if (!Promise.prototype.finally) {
  Promise.prototype.finally = function (action) {
    return this.then(value => Promise.resolve(action()).then(() => value),
      error => Promise.resolve(action()).then(() => { throw error; }));
  };
}
if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    this.moveTo(x + r, y);
    this.arcTo(x + width, y, x + width, y + height, r);
    this.arcTo(x + width, y + height, x, y + height, r);
    this.arcTo(x, y + height, x, y, r);
    this.arcTo(x, y, x + width, y, r);
    this.closePath();
  };
}
if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(element) {
      const update = () => this.callback([{ contentRect: element.getBoundingClientRect() }]);
      window.addEventListener("resize", update);
      update();
    }
  };
}

async function loadMiniToolRenderer(onContextLost) {
  const surface = document.createElement("canvas");
  const context = surface.getContext("webgl2", { alpha: true, antialias: true, preserveDrawingBuffer: true });
  if (!context) return null;

  // The studio environment renders to a half-float texture.
  if (!context.getExtension("EXT_color_buffer_float") && !context.getExtension("EXT_color_buffer_half_float")) {
    context.getExtension("WEBGL_lose_context")?.loseContext();
    return null;
  }

  try {
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./frame-renderer.js";
      script.onload = resolve;
      script.onerror = () => reject(new Error("Unable to load the packaged Three.js renderer"));
      document.head.append(script);
    });
    if (context.isContextLost()) return null;
    const renderer = window.miniToolFrameRenderer.createSceneRenderer(context);
    surface.addEventListener("webglcontextlost", onContextLost, { once: true });
    return renderer;
  } catch (error) {
    context.getExtension("WEBGL_lose_context")?.loseContext();
    throw error;
  }
}

function miniToolBridge() {
  return window.xhs && window.xhs.miniTool;
}

async function miniToolVersion(api) {
  function read(options) {
    const env = options && options.miniToolEnv;
    const number = Number(env && env.buildVersion);
    return Number.isSafeInteger(number) && number >= 1000000 ? Math.floor(number / 1000) : 0;
  }
  const version = read(window.xhs.launchOptions);
  if (version || typeof api.getLaunchOptions !== "function") return version;
  return read(await api.getLaunchOptions());
}

async function updateMiniToolSafeArea() {
  const api = miniToolBridge();
  if (!api || typeof api.getWindowInfo !== "function") return;
  try {
    const version = await miniToolVersion(api);
    if (version && version < 9490) return;
    const info = await api.getWindowInfo();
    const buttons = info.menuButtons || {};
    const area = info.safeArea || {};
    const visible = rect => rect && rect.width > 0 && rect.height > 0;
    const rects = visible(buttons.capsule) ? [buttons.capsule] : [buttons.back, buttons.me, buttons.share].filter(visible);
    const top = area.top || 0;
    const bottom = Math.max(0, (info.windowHeight || 0) - (area.bottom || info.windowHeight || 0));
    const left = Math.max(area.left || 0, visible(info.gestureArea) ? info.gestureArea.right : 0);
    const right = Math.max(0, (info.windowWidth || 0) - (area.right || info.windowWidth || 0));
    const style = document.documentElement.style;
    const width = info.windowWidth || window.innerWidth;
    const nearTitle = rects.filter(rect => rect.top < top + 38 && rect.bottom > top);
    const menuLeft = nearTitle.filter(rect => rect.left < width / 2);
    const menuRight = nearTitle.filter(rect => rect.left >= width / 2);
    const reserveLeft = Math.max(0, ...menuLeft.map(rect => rect.right - left + 4));
    const reserveRight = Math.max(0, ...menuRight.map(rect => width - rect.left - right + 4));
    style.setProperty("--header-left", reserveLeft + "px");
    style.setProperty("--header-side", Math.max(reserveLeft + 44, reserveRight) + "px");
    for (const [side, pixels] of Object.entries({ top, bottom, left, right })) {
      style.setProperty("--safe-" + side, pixels + "px");
    }
  } catch (error) {
    console.warn("无法读取容器安全区", error);
  }
}

async function saveMiniToolImage(blob) {
  const api = miniToolBridge();
  const version = api ? await miniToolVersion(api) : 0;
  const modernSave = api && typeof api.saveMediaToPhotosAlbum === "function" && version >= 9560;
  const legacySave = api && typeof api.saveImageToPhotosAlbum === "function" && (!version || version >= 9420);
  if (!modernSave && !legacySave) {
    const dialog = document.getElementById("export-preview");
    const image = dialog.querySelector("img");
    const url = URL.createObjectURL(blob);
    image.src = url;
    dialog.addEventListener("close", () => {
      image.removeAttribute("src");
      URL.revokeObjectURL(url);
    }, { once: true });
    dialog.showModal();
    return false;
  }
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  let filePath = data;
  if (blob.size > 256 * 1024 && typeof api.writeTempFile === "function") {
    const result = await api.writeTempFile({ data });
    if (!result.filePath) throw new Error("未取得导出文件路径");
    filePath = result.filePath;
  }
  if (modernSave) {
    const result = await api.saveMediaToPhotosAlbum({ items: [{ type: "image", filePath }] });
    if (!result.results || !result.results[0] || result.results[0].errCode !== 0) {
      throw new Error("相册保存未成功");
    }
  } else {
    await api.saveImageToPhotosAlbum({ filePath });
  }
  return true;
}

function bindTouchLayerSort(handle, entry, layer) {
  const list = document.getElementById("layers");
  const panel = document.getElementById("layer-tools");
  const trash = document.getElementById("delete-layer");
  let drag;

  function updateDrop() {
    if (!drag || !drag.started) return;
    const bounds = panel.getBoundingClientRect();
    if (drag.y < bounds.top + 24) panel.scrollTop -= 8;
    if (drag.y > bounds.bottom - 24) panel.scrollTop += 8;
    const beneath = document.elementFromPoint(drag.x, drag.y);
    const overTrash = beneath && trash.contains(beneath);
    trash.classList.toggle("is-drop-target", Boolean(overTrash && visibleLayers().length > 2));
    markLayerDrop(overTrash ? -1 : layerDropIndex(drag.y));
    drag.frame = requestAnimationFrame(updateDrop);
  }

  handle.addEventListener("pointerdown", event => {
    if (event.button !== 0 || (!useCompactMiniEditor() && event.pointerType !== "touch") || drag || draggedLayer) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startY: event.clientY };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener("pointermove", event => {
    if (!drag || drag.id !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.started || Math.abs(drag.y - drag.startY) < 5) return;
    drag.started = true;
    draggedLayer = layer;
    syncLayerTrash();
    entry.classList.add("is-dragging");
    updateDrop();
  });
  function finish(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const current = drag;
    drag = null;
    if (!current.started) return;
    cancelAnimationFrame(current.frame);
    const target = event.type === "pointerup" && document.elementFromPoint(event.clientX, event.clientY);
    const from = Array.from(list.children).indexOf(entry);
    const index = layerDropIndex(event.clientY);
    endLayerDrag();
    if (!target) return;
    if (trash.contains(target)) void deleteLayer(layer);
    else if (panel.contains(target)) moveLayer(from, index > from ? index - 1 : index);
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) handle.addEventListener(type, finish);
}

function setupMiniToolSelects() {
  const menu = document.createElement("div");
  menu.className = "mini-select-menu";
  menu.id = "mini-select-menu";
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  document.body.append(menu);
  let active;

  function close(returnFocus = false) {
    if (!active) return;
    active.trigger.setAttribute("aria-expanded", "false");
    if (returnFocus) active.trigger.focus();
    active = null;
    menu.hidden = true;
  }

  for (const select of document.querySelectorAll("#workspace select")) {
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "mini-select-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-controls", menu.id);
    trigger.setAttribute("aria-expanded", "false");
    const label = select.parentElement.firstChild.textContent.trim();
    select.hidden = true;
    select.after(trigger);
    miniSelectTriggers.set(select, { trigger, label });
    syncMiniSelect(select);

    trigger.onclick = () => {
      if (active && active.trigger === trigger) {
        close();
        return;
      }
      close();
      active = { trigger };
      trigger.setAttribute("aria-expanded", "true");
      menu.setAttribute("aria-label", label);
      menu.replaceChildren();
      for (const option of select.options) {
        const choice = document.createElement("button");
        choice.type = "button";
        choice.setAttribute("role", "option");
        choice.setAttribute("aria-selected", String(option.selected));
        choice.textContent = option.textContent;
        choice.disabled = option.disabled;
        choice.onclick = () => {
          if (select.value !== option.value) {
            select.value = option.value;
            select.dispatchEvent(new Event("change", { bubbles: true }));
          }
          syncMiniSelect(select);
          close(true);
        };
        menu.append(choice);
      }
      const bounds = trigger.getBoundingClientRect();
      menu.hidden = false;
      menu.style.minWidth = Math.max(108, bounds.width) + "px";
      menu.style.maxHeight = "none";
      const below = innerHeight - bounds.bottom - 8;
      const above = bounds.top - 8;
      const openAbove = menu.offsetHeight > below && above > below;
      menu.style.maxHeight = Math.max(0, openAbove ? above : below) + "px";
      menu.style.left = Math.max(8, Math.min(bounds.left, innerWidth - menu.offsetWidth - 8)) + "px";
      menu.style.top = (openAbove ? bounds.top - menu.offsetHeight - 3 : bounds.bottom + 3) + "px";
      const selected = menu.querySelector('[aria-selected="true"]');
      if (selected) selected.focus({ preventScroll: true });
    };
  }
  document.addEventListener("pointerdown", event => {
    if (active && !menu.contains(event.target) && !active.trigger.contains(event.target)) close();
  });
  document.addEventListener("keydown", event => {
    if (!active) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (menu.contains(document.activeElement) && ["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const choices = Array.from(menu.querySelectorAll("button:not(:disabled)"));
      const next = choices.indexOf(document.activeElement) + (event.key === "ArrowDown" ? 1 : -1);
      choices[(next + choices.length) % choices.length].focus();
    }
  });
  window.addEventListener("resize", () => close());
  for (const panel of document.querySelectorAll('.editor-sidebar [role="tabpanel"]')) {
    panel.addEventListener("scroll", () => close());
  }
}

const miniSelectTriggers = new Map();
function syncMiniSelect(select) {
  const item = miniSelectTriggers.get(select);
  if (!item) return;
  const choice = select.options[select.selectedIndex];
  item.trigger.textContent = choice ? choice.textContent : "";
  item.trigger.setAttribute("aria-label", item.label + " " + item.trigger.textContent);
}

let miniColorTrigger;
function syncMiniColor() {
  if (miniColorTrigger) miniColorTrigger.style.setProperty("--mini-swatch", $("frame-color").value);
}

function setupMiniToolColor() {
  const input = $("frame-color");
  miniColorTrigger = document.createElement("button");
  miniColorTrigger.className = "mini-color-trigger";
  miniColorTrigger.type = "button";
  miniColorTrigger.setAttribute("aria-label", "选择外框颜色");
  miniColorTrigger.setAttribute("aria-haspopup", "dialog");
  input.hidden = true;
  input.after(miniColorTrigger);
  syncMiniColor();

  const sheet = document.createElement("dialog");
  sheet.className = "mini-color-sheet";
  sheet.setAttribute("aria-labelledby", "mini-color-title");
  sheet.innerHTML = `
    <h2 id="mini-color-title">外框颜色</h2>
    <div class="mini-color-plane" tabindex="0" aria-label="饱和度和明度，方向键调整">
      <span aria-hidden="true"></span>
    </div>
    <div class="mini-color-hue-row">
      <span class="mini-color-preview" aria-hidden="true"></span>
      <input class="mini-color-hue" type="range" min="0" max="359" aria-label="色相">
    </div>
    <div class="mini-color-values">
      <label>R<input type="number" min="0" max="255" step="1"></label>
      <label>G<input type="number" min="0" max="255" step="1"></label>
      <label>B<input type="number" min="0" max="255" step="1"></label>
      <label>HEX<input type="text" maxlength="7" spellcheck="false" autocapitalize="off" autocomplete="off"></label>
    </div>
    <footer><button type="button">取消</button><button type="button">应用</button></footer>`;
  document.body.append(sheet);
  const hex = sheet.querySelector('input[type="text"]');
  const channels = Array.from(sheet.querySelectorAll('input[type="number"]'));
  const plane = sheet.querySelector(".mini-color-plane");
  const hue = sheet.querySelector(".mini-color-hue");
  const [cancel, apply] = sheet.querySelectorAll("footer button");
  const validHex = color => /^#[0-9a-f]{6}$/i.test(color);
  let h = 0;
  let s = 0;
  let v = 0;

  function showColor(color) {
    hex.value = color;
    for (const [index, channel] of channels.entries()) {
      channel.valueAsNumber = parseInt(color.slice(1 + 2 * index, 3 + 2 * index), 16);
    }
    hue.value = Math.round(h) % 360;
    sheet.style.setProperty("--mini-hue", h);
    sheet.style.setProperty("--mini-saturation", s * 100 + "%");
    sheet.style.setProperty("--mini-darkness", (1 - v) * 100 + "%");
    sheet.style.setProperty("--mini-swatch", color);
    apply.disabled = false;
  }

  function updateColor(color) {
    const rgb = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255);
    const [red, green, blue] = rgb;
    v = Math.max(...rgb);
    const delta = v - Math.min(...rgb);
    s = v ? delta / v : 0;
    if (delta) {
      const sector = v === red ? (green - blue) / delta
        : v === green ? 2 + (blue - red) / delta : 4 + (red - green) / delta;
      h = (sector * 60 + 360) % 360;
    }
    showColor(color);
  }

  function colorFromPalette() {
    const chroma = v * s;
    const sector = h / 60;
    const mid = chroma * (1 - Math.abs(sector % 2 - 1));
    const rgb = [[chroma, mid, 0], [mid, chroma, 0], [0, chroma, mid],
      [0, mid, chroma], [mid, 0, chroma], [chroma, 0, mid]][Math.floor(sector)];
    showColor("#" + rgb.map(channel => Math.round((channel + v - chroma) * 255).toString(16).padStart(2, "0")).join(""));
  }

  hue.oninput = () => {
    h = hue.valueAsNumber;
    colorFromPalette();
  };
  let pointer;
  function pick(event) {
    const bounds = plane.getBoundingClientRect();
    s = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
    v = 1 - clamp((event.clientY - bounds.top) / bounds.height, 0, 1);
    colorFromPalette();
  }
  plane.onpointerdown = event => {
    if (event.button !== 0 || pointer !== undefined) return;
    pointer = event.pointerId;
    if (event.isTrusted) plane.setPointerCapture(pointer);
    pick(event);
  };
  plane.onpointermove = event => { if (event.pointerId === pointer) pick(event); };
  plane.onpointerup = plane.onpointercancel = plane.onlostpointercapture = event => {
    if (event.pointerId === pointer) pointer = undefined;
  };
  plane.onkeydown = event => {
    const change = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (!change) return;
    event.preventDefault();
    s = clamp(s + change[0] / 100, 0, 1);
    v = clamp(v + change[1] / 100, 0, 1);
    colorFromPalette();
  };
  for (const channel of channels) {
    channel.oninput = () => {
      apply.disabled = channels.some(field => !field.validity.valid || !Number.isFinite(field.valueAsNumber));
      if (!apply.disabled) {
        updateColor("#" + channels.map(field => field.valueAsNumber.toString(16).padStart(2, "0")).join(""));
      }
    };
  }
  hex.oninput = () => {
    apply.disabled = !validHex(hex.value);
    if (!apply.disabled) updateColor(hex.value);
  };
  function positionColorSheet() {
    if (!sheet.open || useCompactMiniEditor()) return;
    const trigger = miniColorTrigger.getBoundingClientRect();
    const { width, height } = sheet.getBoundingClientRect();
    const inset = 8;
    const gap = 5;
    const below = trigger.bottom + gap;
    const above = trigger.top - height - gap;
    const top = below + height > innerHeight - inset && above >= inset ? above : below;
    sheet.style.setProperty("--color-sheet-left", clamp(trigger.left, inset, Math.max(inset, innerWidth - width - inset)) + "px");
    sheet.style.setProperty("--color-sheet-top", clamp(top, inset, Math.max(inset, innerHeight - height - inset)) + "px");
  }
  window.addEventListener("resize", positionColorSheet);
  sheet.addEventListener("click", event => {
    if (event.target !== sheet || useCompactMiniEditor()) return;
    const bounds = sheet.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) sheet.close();
  });
  miniColorTrigger.onclick = () => {
    updateColor(input.value);
    sheet.showModal();
    positionColorSheet();
  };
  cancel.onclick = () => sheet.close();
  apply.onclick = () => {
    if (apply.disabled || !validHex(hex.value)) return;
    if (input.value !== hex.value.toLowerCase()) {
      input.value = hex.value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      syncMiniColor();
    }
    sheet.close();
  };
}

function syncMiniDetailTabs() {
  const bar = document.querySelector(".mini-editor-bar");
  if (!bar || !bar.querySelector(".mini-detail-switch")) return;
  const activeTab = bar.querySelector('[role="tab"][aria-selected="true"]');
  for (const switcher of bar.querySelectorAll("[data-detail-tab]")) {
    switcher.hidden = switcher.classList.contains("mini-detail-switch") ?
      !useCompactMiniEditor() || !activeTab || switcher.dataset.detailTab !== activeTab.id :
      useCompactMiniEditor() && (!activeTab || switcher.dataset.detailTab !== activeTab.id);
  }
  const effects = bar.querySelector('[data-detail-option="effects"]');
  effects.hidden = $("frame-effects").hidden;
  if (effects.hidden && effects.getAttribute("aria-pressed") === "true") {
    bar.querySelector('[data-detail-option="lighting"]').click();
  }
}

function setupMiniArtworkControls() {
  const right = $("artwork-transform").querySelector('[data-transform="rotation"]');
  const left = right.cloneNode(true);
  left.dataset.transform = "rotationLeft";
  left.setAttribute("aria-label", "逆时针旋转 90 度");
  left.onclick = () => transformSelectedArtwork("rotationLeft");
  right.after(left);
  const order = document.createElement("div");
  order.className = "mini-order";
  order.setAttribute("role", "group");
  order.setAttribute("aria-label", "本层素材，从左到右由后到前，拖动六点手柄排序");
  document.querySelector(".mini-edit-hint").after(order);
  return compact => {
    left.hidden = order.hidden = !compact;
  };
}

function syncMiniOrder() {
  const order = document.querySelector(".mini-order");
  if (!order || order.hidden) return;
  const pieces = visiblePieces(active);
  order.replaceChildren();
  for (const piece of pieces) {
    const current = piece === selected;
    const tile = document.createElement("div");
    tile.className = "mini-order-tile";
    const card = document.createElement("button");
    card.className = "mini-order-card";
    card.setAttribute("aria-label", piece.name);
    card.setAttribute("aria-pressed", String(current));
    const image = document.createElement("img");
    image.src = thumbnail(piece);
    image.alt = "";
    image.draggable = false;
    card.append(image);
    card.onclick = () => {
      if (piece !== selected) choose(active, piece, false);
    };
    tile.append(card);
    const lock = document.createElement("button");
    lock.className = "mini-order-lock";
    lock.setAttribute("aria-pressed", String(Boolean(piece.orderLocked)));
    lock.setAttribute("aria-label", (piece.orderLocked ? "解锁排序 " : "锁定排序 ") + piece.name);
    lock.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="8.5" width="12" height="9" rx="2"/><path d="M10 12v2M7 8V5.5a3 3 0 0 1 6 0v' + (piece.orderLocked ? '3' : '.2') + '"/></svg>';
    lock.onclick = () => {
      remember();
      piece.orderLocked = !piece.orderLocked;
      syncMiniOrder();
    };
    tile.append(lock);
    if (!piece.orderLocked) bindMiniOrderDrag(order, tile, pieces, piece);
    order.append(tile);
  }
}

function bindMiniOrderDrag(order, tile, pieces, piece) {
  const grip = document.createElement("span");
  grip.className = "mini-order-grip";
  grip.setAttribute("role", "button");
  grip.tabIndex = 0;
  grip.setAttribute("aria-label", `拖动${piece.name}排序，向左移后，向右移前`);
  grip.innerHTML = '<svg viewBox="0 0 20 14" aria-hidden="true"><path d="M2 4h16M2 10h16" stroke="currentColor" stroke-width="3.5" stroke-dasharray="3.5 2.5" fill="none"/></svg>';
  tile.append(grip);
  let drag;
  const index = pieces.indexOf(piece);
  const movable = pieces.filter(item => !item.orderLocked);
  grip.onkeydown = event => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const next = movable[movable.indexOf(piece) + (event.key === "ArrowLeft" ? -1 : 1)];
    if (next) {
      reorderArtwork(active, piece, next);
      order.querySelector('.mini-order-card[aria-pressed="true"] ~ .mini-order-grip')?.focus({ preventScroll: true });
    }
  };
  tile.onpointerdown = event => {
    if (event.button !== 0 || drag || event.target.closest(".mini-order-lock") || movable.length < 2) return;
    if (piece !== selected && !grip.contains(event.target)) return;
    const centers = Array.from(order.children, item => {
      const bounds = item.getBoundingClientRect();
      return bounds.left + bounds.width / 2;
    });
    drag = { id: event.pointerId, x: event.clientX, centers, target: index };
    if (event.isTrusted) tile.setPointerCapture(event.pointerId);
  };
  tile.onpointermove = event => {
    if (event.pointerId !== drag?.id) return;
    const { centers } = drag;
    const x = clamp(centers[index] + event.clientX - drag.x, centers[0], centers[centers.length - 1]);
    tile.style.transform = `translateX(${x - centers[index]}px)`;
    tile.classList.add("is-moving");
    let target = index;
    for (let i = 0; i < pieces.length; i++) {
      if (!pieces[i].orderLocked && Math.abs(x - centers[i]) < Math.abs(x - centers[target])) target = i;
    }
    drag.target = target;
    const preview = artworkOrder(pieces, piece, pieces[target]);
    for (const [i, item] of pieces.entries()) {
      if (item === piece || item.orderLocked) continue;
      const dest = preview.indexOf(item);
      order.children[i].style.transform = `translateX(${centers[dest] - centers[i]}px)`;
    }
  };
  function finish(event) {
    if (event.pointerId !== drag?.id) return;
    const { target } = drag;
    drag = null;
    tile.classList.remove("is-moving");
    for (const item of order.children) item.style.transform = "";
    if (event.type === "pointerup" && target !== index) reorderArtwork(active, piece, pieces[target]);
  }
  tile.onpointerup = tile.onpointercancel = tile.onlostpointercapture = finish;
}

function setupMiniDetailSheet() {
  const sidebar = document.querySelector(".editor-sidebar");
  const bar = sidebar.querySelector(".mini-editor-bar");
  const close = $("mini-detail-close");
  const tabs = bar.querySelector(".editor-tabs");
  const modeSwitch = $("structure-tools").querySelector(".mode-switch");
  modeSwitch.dataset.detailTab = "structure-tab";
  const editHint = document.createElement("p");
  editHint.className = "mini-edit-hint";
  editHint.hidden = true;
  editHint.textContent = "请先在画布或图层中选中要编辑的素材";
  $("settings").after(editHint);
  const syncArtworkControls = setupMiniArtworkControls();

  for (const [tab, panel, options] of [
    ["layers-tab", $("layer-tools"), [["layers", "图层"], ["library", "素材库"], ["edit", "编辑"]]],
    ["lighting-tab", $("lighting-tools"), [["lighting", "光影"], ["effects", "特效"]]]
  ]) {
    const group = document.createElement("div");
    group.className = "mode-switch mini-detail-switch";
    group.dataset.detailTab = tab;
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", tab === "layers-tab" ? "素材详情" : "场景详情");
    for (const [key, label] of options) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.detailOption = key;
      button.setAttribute("aria-label", label);
      const title = document.createElementNS(svgNamespace, "svg");
      title.setAttribute("class", "mode-label");
      title.setAttribute("aria-hidden", "true");
      const glyph = document.createElementNS(svgNamespace, "use");
      glyph.setAttribute("href", `./assets/editor-tabs.svg#detail-${key}-label`);
      title.append(glyph);
      button.append(title);
      button.setAttribute("aria-controls", panel.id);
      button.onclick = () => {
        panel.dataset.detailOption = key;
        panel.scrollTop = 0;
        for (const choice of group.querySelectorAll("button")) {
          choice.setAttribute("aria-pressed", String(choice === button));
        }
      };
      group.append(button);
    }
    bar.insertBefore(group, close);
    group.firstElementChild.click();
    const indicator = modeSwitch.querySelector(".mode-indicator").cloneNode(true);
    group.append(indicator);
    modeIndicatorObserver.observe(indicator);
  }
  syncMiniDetailTabs();
  let opener;
  let closeTimer;
  const sheetHeight = "--mini-detail-edit-height";
  sidebar.addEventListener("focusin", event => {
    if (!sidebar.classList.contains("is-detail-open") ||
        !event.target.matches('.light-controls input[type="number"], #piece-scale input[type="number"]') ||
        sidebar.style.getPropertyValue(sheetHeight)) return;
    // Hold the current height through the keyboard opening and closing.
    sidebar.style.setProperty(sheetHeight, sidebar.getBoundingClientRect().height + "px");
  });

  function finishClose() {
    if (!sidebar.classList.contains("is-detail-closing")) return;
    clearTimeout(closeTimer);
    sidebar.classList.remove("is-detail-closing");
    sidebar.style.removeProperty(sheetHeight);
    if (opener) opener.focus({ preventScroll: true });
    resizeCanvas();
  }

  bar.addEventListener("click", event => {
    const button = event.target.closest("[role=tab]");
    if (!button || !useCompactMiniEditor()) return;
    opener = button;
    closeExportForEdit();
    clearTimeout(closeTimer);
    sidebar.classList.remove("is-detail-closing", "is-detail-expanded");
    sidebar.classList.add("is-detail-open");
  });

  let touch;
  let previousTap;
  canvas.addEventListener("pointerdown", event => {
    if (!useCompactMiniEditor() || event.button !== 0 || !selected) {
      previousTap = touch = null;
      return;
    }
    touch = { id: event.pointerId, piece: selected, x: event.clientX, y: event.clientY, time: event.timeStamp };
  });
  function cancelTap() {
    previousTap = touch = null;
  }
  canvas.addEventListener("pointercancel", cancelTap);
  canvas.addEventListener("touchstart", event => {
    if (event.touches.length > 1) cancelTap();
  }, { passive: true });
  canvas.addEventListener("pointermove", event => {
    if (touch && Math.hypot(event.clientX - touch.x, event.clientY - touch.y) >= 6) cancelTap();
  });
  canvas.addEventListener("pointerup", event => {
    const tap = touch;
    touch = null;
    if (!tap || tap.id !== event.pointerId || tap.piece !== selected ||
        event.timeStamp - tap.time > 350 || Math.hypot(event.clientX - tap.x, event.clientY - tap.y) >= 6 ||
        findPiece(coordinates(event), projection(canvas.width, canvas.height))?.piece !== selected) {
      previousTap = null;
      return;
    }
    if (previousTap?.piece !== selected || event.timeStamp - previousTap.time > 350 ||
        Math.hypot(tap.x - previousTap.x, tap.y - previousTap.y) > 24) {
      previousTap = { ...tap, time: event.timeStamp };
      return;
    }
    previousTap = null;
    bar.querySelector('[data-detail-option="edit"]').click();
    $("layers-tab").click();
  });

  function overflowsCollapsedSheet(panel) {
    // The panel can briefly be shorter while the sheet is sliding in.
    const remainingGrowth = Math.max(0, innerHeight / 3 - sidebar.getBoundingClientRect().height);
    return panel && !panel.hidden && panel.scrollHeight > panel.clientHeight + remainingGrowth + 1;
  }

  let swipe;
  let draggingSheetRange = false;
  sidebar.addEventListener("touchstart", event => {
    swipe = null;
    draggingSheetRange = Boolean(event.target.closest('input[type="range"], .mini-light-track'));
    if (draggingSheetRange || !sidebar.classList.contains("is-detail-open") || sidebar.classList.contains("is-detail-expanded") ||
        event.touches.length !== 1 ||
        event.target.closest('input, select, .layer-handle, .mini-order, .dock-piece[aria-pressed="true"]')) return;
    const panel = sidebar.querySelector('[role="tabpanel"]:not([hidden])');
    if (!overflowsCollapsedSheet(panel)) return;
    const finger = event.touches[0];
    swipe = { id: finger.identifier, x: finger.clientX, y: finger.clientY, panel };
  }, { passive: true });
  sidebar.addEventListener("touchmove", event => {
    if (draggingSheetRange) {
      if (event.cancelable) event.preventDefault();
      return;
    }
    if (!swipe || event.touches.length !== 1 || event.touches[0].identifier !== swipe.id) return;
    const finger = event.touches[0];
    const dy = swipe.y - finger.clientY;
    if (dy < 16 || dy < Math.abs(finger.clientX - swipe.x)) return;
    if (overflowsCollapsedSheet(swipe.panel)) sidebar.classList.add("is-detail-expanded");
    if (sidebar.classList.contains("is-detail-expanded")) sidebar.style.removeProperty(sheetHeight);
    swipe = null;
  }, { passive: false });
  for (const type of ["touchend", "touchcancel"]) {
    sidebar.addEventListener(type, () => {
      swipe = null;
      draggingSheetRange = false;
    }, { passive: true });
  }

  function closeDetail() {
    if (!sidebar.classList.contains("is-detail-open")) return;
    const bounds = sidebar.getBoundingClientRect();
    const departing = sidebar.cloneNode(true);
    departing.classList.add("mini-departing-sheet");
    departing.classList.remove("is-detail-expanded");
    departing.style.cssText = `position:fixed;left:${bounds.left}px;top:${bounds.top}px;width:${bounds.width}px;height:${bounds.height}px;margin:0;pointer-events:none;`;
    departing.setAttribute("aria-hidden", "true");
    departing.inert = true;
    departing.removeAttribute("id");
    for (const node of departing.querySelectorAll("[id]")) node.removeAttribute("id");
    document.body.append(departing);
    departing.addEventListener("animationend", () => departing.remove(), { once: true });
    if (reducedMotion.matches) departing.remove();
    sidebar.classList.add("is-detail-closing");
    sidebar.classList.remove("is-detail-open");
    if (reducedMotion.matches) finishClose();
    else closeTimer = setTimeout(finishClose, 260);
  }

  sidebar.addEventListener("transitionend", event => {
    if (event.target === sidebar && event.propertyName === "height") finishClose();
  });
  close.addEventListener("click", closeDetail);
  sidebar.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.defaultPrevented || !sidebar.classList.contains("is-detail-open")) return;
    event.preventDefault();
    closeDetail();
  });

  return function syncDetailLayout(compact) {
    clearTimeout(closeTimer);
    sidebar.style.removeProperty(sheetHeight);
    sidebar.classList.remove("is-detail-open", "is-detail-closing", "is-detail-expanded");
    syncArtworkControls(compact);
    editHint.hidden = !compact;
    close.hidden = !compact;
    bar.hidden = !compact;
    if (compact) {
      bar.prepend(tabs);
      bar.insertBefore(modeSwitch, close);
    } else {
      sidebar.insertBefore(tabs, bar);
      $("structure-tools").prepend(modeSwitch);
    }
    syncMiniDetailTabs();
  };
}

let miniButtonTap;
function consumeMiniButtonTap(button) {
  if (!miniButtonTap || miniButtonTap.button !== button || performance.now() > miniButtonTap.expires) return false;
  miniButtonTap = null;
  return true;
}

function setupMiniButtonPress() {
  const raised = ".stage button, .sound-toggle, .editor-sidebar button:not([aria-pressed], [aria-selected], .base-library button, .layer-add, .mini-select-trigger, .mini-color-trigger)";
  let press;
  let releaseTimer;
  let pendingButton;

  function clearReleasedButton() {
    clearTimeout(releaseTimer);
    if (pendingButton) pendingButton.classList.remove("is-touch-pressed");
    pendingButton = null;
  }

  function release(event, keepVisible = false) {
    if (!press || press.id !== event.pointerId) return;
    const { button, start } = press;
    press = null;
    if (keepVisible) miniButtonTap = { button, expires: performance.now() + 400 };
    const remaining = keepVisible && !reducedMotion.matches ? 110 - (performance.now() - start) : 0;
    if (remaining > 0) {
      pendingButton = button;
      releaseTimer = setTimeout(clearReleasedButton, remaining);
    } else button.classList.remove("is-touch-pressed");
  }

  document.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch" || press) return;
    const button = event.target.closest(raised);
    if (!button || button.disabled) return;
    clearReleasedButton();
    press = { button, id: event.pointerId, x: event.clientX, y: event.clientY, start: performance.now() };
    button.classList.add("is-touch-pressed");
  }, true);
  document.addEventListener("pointermove", event => {
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) release(event);
  }, true);
  document.addEventListener("pointerup", event => release(event, true), true);
  document.addEventListener("pointercancel", event => release(event), true);
}

function setupMiniTool() {
  const syncDetailLayout = setupMiniDetailSheet();
  setupMiniSliders();
  setupMiniButtonPress();
  setupMiniToolSelects();
  setupMiniToolColor();
  const stage = document.getElementById("scene");
  const zoom = document.getElementById("preview-zoom");
  const meter = document.getElementById("mini-zoom-meter");
  const value = meter.querySelector(".mini-zoom-value");
  let hideMeter;
  function updateMeter() {
    const progress = (zoom.valueAsNumber - Number(zoom.min)) / (Number(zoom.max) - Number(zoom.min));
    meter.style.setProperty("--zoom-level", String(progress));
    value.textContent = zoom.value + "%";
  }
  const fingers = new Map();
  let pinch;
  const distance = () => {
    const [first, second] = [...fingers.values()];
    return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
  };
  stage.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch" || !useCompactMiniEditor()) return;
    fingers.set(event.pointerId, event);
    if (fingers.size < 2) return;
    if (event.isTrusted) stage.setPointerCapture(event.pointerId);
    if (fingers.size === 2) {
      gesture = null;
      pendingRotationSound = null;
      pinch = { distance: Math.max(1, distance()), start: zoom.valueAsNumber };
      clearTimeout(hideMeter);
      updateMeter();
      meter.classList.add("is-visible");
    }
    event.stopImmediatePropagation();
  }, true);
  stage.addEventListener("pointermove", event => {
    if (!fingers.has(event.pointerId)) return;
    fingers.set(event.pointerId, event);
    if (!pinch) return;
    if (fingers.size >= 2) {
      zoom.valueAsNumber = pinch.start * distance() / pinch.distance;
      zoom.dispatchEvent(new Event("input", { bubbles: true }));
      updateMeter();
    }
    event.stopImmediatePropagation();
  }, true);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    stage.addEventListener(type, event => {
      if (!fingers.delete(event.pointerId) || !pinch) return;
      if (fingers.size >= 2) {
        pinch = { distance: Math.max(1, distance()), start: zoom.valueAsNumber };
      } else if (fingers.size === 1) {
        clearTimeout(hideMeter);
        hideMeter = setTimeout(() => meter.classList.remove("is-visible"), 360);
      } else {
        pinch = null;
      }
    });
  }
  if (!("inert" in HTMLElement.prototype)) {
    const workspace = document.getElementById("workspace");
    for (const type of ["click", "pointerdown", "input", "keydown"]) {
      workspace.addEventListener(type, event => {
        if (!workspace.inert) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      }, true);
    }
  }
  const preview = document.getElementById("export-preview");
  preview.querySelector("button").addEventListener("click", () => preview.close());
  requestAnimationFrame(() => {
    document.getElementById("mini-startup").hidden = true;
    document.getElementById("workspace").removeAttribute("data-starting");
    document.getElementById("workspace").removeAttribute("aria-busy");
  });
  const zoomBox = zoom.closest(".preview-zoom");
  const originalZoomStep = zoom.step;
  function syncLayout() {
    const compact = useCompactMiniEditor();
    syncDetailLayout(compact);
    zoomBox.hidden = compact;
    zoom.step = compact ? "1" : originalZoomStep;
    meter.hidden = !compact;
    meter.classList.remove("is-visible");
    clearTimeout(hideMeter);
    fingers.clear();
    pinch = null;
    refresh();
    resizeCanvas();
  }
  syncLayout();
  if (miniCompactViewport.addEventListener) miniCompactViewport.addEventListener("change", syncLayout);
  else miniCompactViewport.addListener(syncLayout);
  void updateMiniToolSafeArea();
  window.addEventListener("resize", updateMiniToolSafeArea);
}

function setupMiniSliders() {
  const sizeInput = $("piece-scale").querySelector('input[type="number"]');
  sizeInput.inputMode = "numeric";
  sizeInput.enterKeyHint = "done";
  sizeInput.addEventListener("click", () => {
    if (!useCompactMiniEditor()) return;
    sizeInput.focus({ preventScroll: true });
    sizeInput.select();
  });

  for (const range of document.querySelectorAll('.light-controls input[type="range"], #scale')) {
    const track = document.createElement("div");
    track.className = "mini-light-track";
    track.setAttribute("role", "slider");
    track.setAttribute("aria-label", range.previousElementSibling.textContent);
    track.tabIndex = 0;
    range.before(track);
    track.append(range);

    function setValue(value) {
      const previous = range.value;
      range.valueAsNumber = value;
      if (range.value !== previous) range.dispatchEvent(new Event("input", { bubbles: true }));
    }
    function pick(event) {
      const bounds = track.getBoundingClientRect();
      const fraction = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
      setValue(Number(range.min) + fraction * (Number(range.max) - Number(range.min)));
    }
    let pointer;
    track.onpointerdown = event => {
      if (event.button !== 0 || event.target === range || pointer !== undefined) return;
      if (document.activeElement === sizeInput) sizeInput.blur();
      pointer = event.pointerId;
      if (event.isTrusted) track.setPointerCapture(pointer);
      pick(event);
    };
    track.onpointermove = event => { if (event.pointerId === pointer) pick(event); };
    track.onpointerup = track.onpointercancel = track.onlostpointercapture = event => {
      if (event.pointerId !== pointer) return;
      pointer = undefined;
      range.dispatchEvent(new Event("change", { bubbles: true }));
    };
    track.onkeydown = event => {
      if (event.target === range) return;
      const offsets = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
      const offset = offsets[event.key];
      if (!offset && event.key !== "Home" && event.key !== "End") return;
      event.preventDefault();
      setValue(offset ? range.valueAsNumber + offset * Number(range.step || 1)
        : Number(event.key === "Home" ? range.min : range.max));
      range.dispatchEvent(new Event("change", { bubbles: true }));
    };
    syncRangeControl(range);
  }
}
