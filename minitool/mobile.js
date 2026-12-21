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
  input.after(miniColorTrigger);
  syncMiniColor();

  const sheet = document.createElement("dialog");
  sheet.className = "mini-color-sheet";
  sheet.setAttribute("aria-labelledby", "mini-color-title");
  sheet.innerHTML = `
    <h2 id="mini-color-title">外框颜色</h2>
    <div class="color-samples" aria-label="常用颜色"></div>
    <label>红 <input type="range" min="0" max="255"></label>
    <label>绿 <input type="range" min="0" max="255"></label>
    <label>蓝 <input type="range" min="0" max="255"></label>
    <label>色值 <input type="text" maxlength="7" spellcheck="false" autocapitalize="off" autocomplete="off"><span class="mini-color-preview" aria-hidden="true"></span></label>
    <footer><button type="button">取消</button><button type="button">应用</button></footer>`;
  document.body.append(sheet);
  const hex = sheet.querySelector('input[type="text"]');
  const channels = Array.from(sheet.querySelectorAll('input[type="range"]'));
  const sampleList = sheet.querySelector(".color-samples");
  const colors = [["纸棕", "#caac83"], ["米白", "#fff0cb"], ["橙棕", "#b76f43"], ["珊瑚红", "#ef6069"],
    ["橄榄绿", "#707859"], ["深棕", "#534626"], ["黑", "#252524"]];
  const [cancel, apply] = sheet.querySelectorAll("footer button");
  const validHex = color => /^#[0-9a-f]{6}$/i.test(color);
  function updateColor(color) {
    hex.value = color;
    sheet.style.setProperty("--mini-swatch", color);
    for (const [index, channel] of channels.entries()) {
      channel.valueAsNumber = parseInt(color.slice(1 + 2 * index, 3 + 2 * index), 16);
    }
    for (const swatch of sampleList.children) {
      swatch.setAttribute("aria-pressed", String(swatch.dataset.color === color.toLowerCase()));
    }
    apply.disabled = false;
  }
  for (const [name, color] of colors) {
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.dataset.color = color;
    swatch.setAttribute("aria-label", name);
    swatch.style.background = color;
    swatch.onclick = () => updateColor(color);
    sampleList.append(swatch);
  }
  for (const channel of channels) {
    channel.oninput = () => updateColor("#" + channels.map(range => range.valueAsNumber.toString(16).padStart(2, "0")).join(""));
  }
  hex.oninput = () => {
    apply.disabled = !validHex(hex.value);
    if (!apply.disabled) updateColor(hex.value);
  };
  miniColorTrigger.onclick = () => {
    updateColor(input.value);
    sheet.showModal();
  };
  cancel.onclick = () => sheet.close();
  apply.onclick = () => {
    if (!validHex(hex.value)) return;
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

function setupMiniDetailSheet() {
  const sidebar = document.querySelector(".editor-sidebar");
  const bar = sidebar.querySelector(".mini-editor-bar");
  const close = $("mini-detail-close");
  const tabs = bar.querySelector(".editor-tabs");
  const modeSwitch = $("structure-tools").querySelector(".mode-switch");
  modeSwitch.dataset.detailTab = "structure-tab";


  for (const [tab, panel, options] of [
    ["layers-tab", $("layer-tools"), [["layers", "图层"], ["library", "素材库"]]],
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

  function finishClose() {
    if (!sidebar.classList.contains("is-detail-closing")) return;
    clearTimeout(closeTimer);
    sidebar.classList.remove("is-detail-closing");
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

  function overflowsCollapsedSheet(panel) {
    // The panel can briefly be shorter while the sheet is sliding in.
    const remainingGrowth = Math.max(0, innerHeight / 3 - sidebar.getBoundingClientRect().height);
    return panel && !panel.hidden && panel.scrollHeight > panel.clientHeight + remainingGrowth + 1;
  }

  let swipe;
  sidebar.addEventListener("touchstart", event => {
    swipe = null;
    if (!sidebar.classList.contains("is-detail-open") || sidebar.classList.contains("is-detail-expanded") ||
        event.touches.length !== 1 ||
        event.target.closest('input, select, .layer-handle, .dock-piece[aria-pressed="true"]')) return;
    const panel = sidebar.querySelector('[role="tabpanel"]:not([hidden])');
    if (!overflowsCollapsedSheet(panel)) return;
    const finger = event.touches[0];
    swipe = { id: finger.identifier, x: finger.clientX, y: finger.clientY, panel };
  }, { passive: true });
  sidebar.addEventListener("touchmove", event => {
    if (!swipe || event.touches.length !== 1 || event.touches[0].identifier !== swipe.id) return;
    const finger = event.touches[0];
    const dy = swipe.y - finger.clientY;
    if (dy < 16 || dy < Math.abs(finger.clientX - swipe.x)) return;
    if (overflowsCollapsedSheet(swipe.panel)) sidebar.classList.add("is-detail-expanded");
    swipe = null;
  }, { passive: true });
  for (const type of ["touchend", "touchcancel"]) {
    sidebar.addEventListener(type, () => { swipe = null; }, { passive: true });
  }

  function closeDetail() {
    if (!sidebar.classList.contains("is-detail-open")) return;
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
    sidebar.classList.remove("is-detail-open", "is-detail-closing", "is-detail-expanded");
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
    stage.setPointerCapture(event.pointerId);
    if (fingers.size === 2) {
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
    $("frame-color").hidden = compact;
    miniColorTrigger.hidden = !compact;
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
