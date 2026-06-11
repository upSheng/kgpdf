import * as pdfjsLib from "./vendor/pdfjs/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "./vendor/pdfjs/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const SETTINGS_KEY = "kgpdf.reader.settings.v1";
const ZOOM_MIN = 35;
const ZOOM_MAX = 240;
const ZOOM_STEP = 10;
const SCROLLBAR_REVEAL_DISTANCE = 32;
const SCROLLBAR_HIDE_DELAY = 850;
const CONTROL_PANEL_REVEAL_DISTANCE = 112;
const CONTROL_PANEL_HIDE_DELAY = 220;

const DEFAULT_SETTINGS = Object.freeze({
  opacity: 64,
  inkColor: "#6f7b72",
  panel: 42,
  contrast: 88,
  zoom: 100,
  fitWidth: true,
});

const app = document.querySelector(".app-shell");
const stage = document.querySelector("#pdf-stage");
const status = document.querySelector("#reader-status");
const fileInput = document.querySelector("#pdf-file");
const openFileButton = document.querySelector("#open-file");
const fileName = document.querySelector("#file-name");
const topbar = document.querySelector("#topbar");
const controlPanel = document.querySelector("#control-panel");

const prevPageButton = document.querySelector("#prev-page");
const nextPageButton = document.querySelector("#next-page");
const pageNumberInput = document.querySelector("#page-number");
const pageCount = document.querySelector("#page-count");
const zoomOutButton = document.querySelector("#zoom-out");
const zoomInButton = document.querySelector("#zoom-in");
const zoomResetButton = document.querySelector("#zoom-reset");
const fitWidthButton = document.querySelector("#fit-width");
const zoomValue = document.querySelector("#zoom-value");

const opacity = document.querySelector("#opacity");
const inkColor = document.querySelector("#ink-color");
const panel = document.querySelector("#panel");
const contrast = document.querySelector("#contrast");
const opacityValue = document.querySelector("#opacity-value");
const inkColorValue = document.querySelector("#ink-color-value");
const panelValue = document.querySelector("#panel-value");
const contrastValue = document.querySelector("#contrast-value");

let pdfDocument = null;
let activeLoadingTask = null;
let activeRenderTask = null;
let renderVersion = 0;
let renderTimer = null;
let colorTimer = null;
let settingsTimer = null;
let scrollbarTimer = null;
let controlPanelTimer = null;
let scrollFrame = null;
let pointerNearScrollbar = false;
let currentPage = 1;
let zoomPercent = DEFAULT_SETTINGS.zoom;
let fitWidth = DEFAULT_SETTINGS.fitWidth;
let lastFitZoomPercent = 0;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function coerceNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return clamp(Math.round(number), min, max);
}

function normalizeHexColor(value) {
  if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) {
    return value.toLowerCase();
  }

  return DEFAULT_SETTINGS.inkColor;
}

function readStoredSettings() {
  try {
    const raw = window.localStorage?.getItem(SETTINGS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveSettingsNow() {
  try {
    window.localStorage?.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        opacity: Number(opacity.value),
        inkColor: inkColor.value,
        panel: Number(panel.value),
        contrast: Number(contrast.value),
        zoom: zoomPercent,
        fitWidth,
      }),
    );
  } catch {
    // Reading must keep working even when storage is blocked.
  }
}

function saveSettingsSoon() {
  window.clearTimeout(settingsTimer);
  settingsTimer = window.setTimeout(saveSettingsNow, 120);
}

function applyInitialSettings() {
  const stored = readStoredSettings();

  opacity.value = String(
    coerceNumber(stored.opacity, DEFAULT_SETTINGS.opacity, 3, 100),
  );
  inkColor.value = normalizeHexColor(stored.inkColor);
  panel.value = String(coerceNumber(stored.panel, DEFAULT_SETTINGS.panel, 0, 85));
  contrast.value = String(
    coerceNumber(stored.contrast, DEFAULT_SETTINGS.contrast, 25, 140),
  );
  zoomPercent = coerceNumber(
    stored.zoom,
    DEFAULT_SETTINGS.zoom,
    ZOOM_MIN,
    ZOOM_MAX,
  );
  fitWidth =
    typeof stored.fitWidth === "boolean"
      ? stored.fitWidth
      : DEFAULT_SETTINGS.fitWidth;
}

function getInkAlpha() {
  const value = Number(opacity.value) / 100;
  return 0.04 + Math.pow(value, 1.55) * 0.9;
}

function getInkRgb() {
  const hex = inkColor.value.replace("#", "");
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

function getPageTotal() {
  return pdfDocument?.numPages ?? 0;
}

function applyReaderEffects({ persist = true } = {}) {
  const opacityPercent = Number(opacity.value);
  const panelPercent = Number(panel.value);
  const contrastPercent = Number(contrast.value);

  app.style.setProperty("--panel-alpha", String(panelPercent / 100));
  opacityValue.textContent = `${opacityPercent}%`;
  inkColorValue.textContent = inkColor.value.toUpperCase();
  panelValue.textContent = `${panelPercent}%`;
  contrastValue.textContent = `${contrastPercent}%`;

  for (const canvas of stage.querySelectorAll("canvas")) {
    canvas.style.opacity = String(getInkAlpha());
    canvas.style.filter = `contrast(${contrastPercent}%)`;
  }

  if (persist) saveSettingsSoon();
}

function syncZoomControls({ persist = true } = {}) {
  const hasPages = getPageTotal() > 0;
  const zoomLabel =
    fitWidth && lastFitZoomPercent > 0
      ? `适宽 ${lastFitZoomPercent}%`
      : fitWidth
        ? "适宽"
        : `${zoomPercent}%`;

  fitWidthButton.classList.toggle("active", fitWidth);
  fitWidthButton.setAttribute("aria-pressed", String(fitWidth));
  fitWidthButton.disabled = !hasPages;
  zoomOutButton.disabled = !hasPages || (!fitWidth && zoomPercent <= ZOOM_MIN);
  zoomInButton.disabled = !hasPages || (!fitWidth && zoomPercent >= ZOOM_MAX);
  zoomResetButton.disabled = !hasPages || (!fitWidth && zoomPercent === 100);
  zoomValue.textContent = zoomLabel;

  if (persist) saveSettingsSoon();
}

function updateNavigationState() {
  const total = getPageTotal();
  const hasPages = total > 0;

  pageNumberInput.disabled = !hasPages;
  pageNumberInput.max = String(Math.max(total, 1));
  pageNumberInput.value = String(currentPage);
  pageCount.textContent = `/ ${total}`;
  prevPageButton.disabled = !hasPages || currentPage <= 1;
  nextPageButton.disabled = !hasPages || currentPage >= total;
  syncZoomControls({ persist: false });
}

function setCurrentPage(page, { syncInput = true } = {}) {
  const total = Math.max(getPageTotal(), 1);
  currentPage = clamp(coerceNumber(page, currentPage, 1, total), 1, total);

  if (syncInput) {
    pageNumberInput.value = String(currentPage);
  }

  updateNavigationState();
}

function setStatus(message, visible = true) {
  status.textContent = message;
  status.hidden = !visible;
}

function clearStage() {
  stage.replaceChildren();
}

function cancelActiveRender() {
  if (!activeRenderTask) return;

  try {
    activeRenderTask.cancel();
  } catch {
    // The task may already have completed.
  }

  activeRenderTask = null;
}

function getStageTopPadding() {
  return parseFloat(getComputedStyle(stage).paddingTop) || 0;
}

function scrollToPage(page, behavior = "smooth") {
  const total = getPageTotal();
  if (!total) return;

  const targetPage = clamp(coerceNumber(page, currentPage, 1, total), 1, total);
  const target = stage.querySelector(`[data-page-number="${targetPage}"]`);
  setCurrentPage(targetPage);

  if (!target) return;

  stage.scrollTo({
    top: Math.max(0, target.offsetTop - getStageTopPadding()),
    behavior,
  });
}

function updateCurrentPageFromScroll() {
  const pages = [...stage.querySelectorAll(".pdf-page")];
  if (!pages.length) return;

  const stageRect = stage.getBoundingClientRect();
  const readingLine = stageRect.top + stageRect.height * 0.45;
  let closestPage = Number(pages[0].dataset.pageNumber);
  let closestDistance = Number.POSITIVE_INFINITY;

  for (const canvas of pages) {
    const rect = canvas.getBoundingClientRect();
    const pageMiddle = rect.top + rect.height / 2;
    const distance = Math.abs(pageMiddle - readingLine);

    if (distance < closestDistance) {
      closestDistance = distance;
      closestPage = Number(canvas.dataset.pageNumber);
    }
  }

  setCurrentPage(closestPage);
}

function schedulePageSync() {
  if (scrollFrame) return;

  scrollFrame = window.requestAnimationFrame(() => {
    scrollFrame = null;
    updateCurrentPageFromScroll();
  });
}

function setScrollbarVisible(visible) {
  stage.classList.toggle("scrollbar-visible", visible);
}

function hideScrollbarSoon() {
  window.clearTimeout(scrollbarTimer);
  scrollbarTimer = window.setTimeout(() => {
    if (!pointerNearScrollbar) {
      setScrollbarVisible(false);
    }
  }, SCROLLBAR_HIDE_DELAY);
}

function hasScrollableOverflow() {
  return (
    stage.scrollHeight > stage.clientHeight + 1 ||
    stage.scrollWidth > stage.clientWidth + 1
  );
}

function isPointerNearStageScrollbar(event) {
  if (!hasScrollableOverflow()) return false;

  const rect = stage.getBoundingClientRect();
  const nearVertical =
    stage.scrollHeight > stage.clientHeight + 1 &&
    event.clientX >= rect.right - SCROLLBAR_REVEAL_DISTANCE;
  const nearHorizontal =
    stage.scrollWidth > stage.clientWidth + 1 &&
    event.clientY >= rect.bottom - SCROLLBAR_REVEAL_DISTANCE;

  return nearVertical || nearHorizontal;
}

function handleStagePointerMove(event) {
  pointerNearScrollbar = isPointerNearStageScrollbar(event);
  setScrollbarVisible(pointerNearScrollbar);

  if (!pointerNearScrollbar) {
    hideScrollbarSoon();
  } else {
    window.clearTimeout(scrollbarTimer);
  }
}

function handleStagePointerLeave() {
  pointerNearScrollbar = false;
  hideScrollbarSoon();
}

function handleStageScroll() {
  setScrollbarVisible(true);
  schedulePageSync();
  hideScrollbarSoon();
}

function setControlPanelVisible(visible) {
  app.classList.toggle("controls-visible", visible);
}

function isControlPanelActive() {
  return controlPanel.matches(":hover") || controlPanel.contains(document.activeElement);
}

function hideControlPanelSoon() {
  window.clearTimeout(controlPanelTimer);
  controlPanelTimer = window.setTimeout(() => {
    if (!isControlPanelActive()) {
      setControlPanelVisible(false);
    }
  }, CONTROL_PANEL_HIDE_DELAY);
}

function getDistanceFromBottom(event) {
  return window.innerHeight - event.clientY;
}

function isPointerInBottomScrollbarZone(event) {
  return getDistanceFromBottom(event) <= SCROLLBAR_REVEAL_DISTANCE;
}

function isPointerInControlPanelRevealZone(event) {
  const distanceFromBottom = getDistanceFromBottom(event);
  return (
    distanceFromBottom > SCROLLBAR_REVEAL_DISTANCE &&
    distanceFromBottom <= CONTROL_PANEL_REVEAL_DISTANCE
  );
}

function handleDocumentPointerMove(event) {
  const target = event.target instanceof Element ? event.target : null;

  if (isPointerInBottomScrollbarZone(event) && !target?.closest(".control-group")) {
    setControlPanelVisible(false);
    return;
  }

  if (isPointerInControlPanelRevealZone(event) || target?.closest("#control-panel")) {
    window.clearTimeout(controlPanelTimer);
    setControlPanelVisible(true);
    return;
  }

  hideControlPanelSoon();
}

function handleControlPanelFocusOut() {
  hideControlPanelSoon();
}

function recolorCanvas(canvas) {
  const context = canvas.getContext("2d");
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const ink = getInkRgb();

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;

    data[i] = ink.r;
    data[i + 1] = ink.g;
    data[i + 2] = ink.b;
  }

  context.putImageData(image, 0, 0);
}

function recolorRenderedCanvases() {
  for (const canvas of stage.querySelectorAll("canvas")) {
    recolorCanvas(canvas);
  }
}

function transparentizePaper(canvas) {
  const context = canvas.getContext("2d");
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const ink = getInkRgb();

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const originalAlpha = data[i + 3] / 255;
    const average = (r + g + b) / 3;
    const channelSpread = Math.max(r, g, b) - Math.min(r, g, b);
    const isPaperLike = average > 212 && channelSpread < 28;

    if (isPaperLike) {
      data[i + 3] = 0;
      continue;
    }

    const darkness = clamp((252 - average) / 150, 0, 1);
    const boosted = clamp(Math.pow(darkness, 0.72), 0.08, 1);

    data[i] = ink.r;
    data[i + 1] = ink.g;
    data[i + 2] = ink.b;
    data[i + 3] = Math.round(originalAlpha * boosted * 255);
  }

  context.putImageData(image, 0, 0);
}

async function renderPdf({ preservePage = true } = {}) {
  if (!pdfDocument) return;

  cancelActiveRender();
  const version = ++renderVersion;
  const anchorPage = preservePage ? currentPage : 1;
  const pageTotal = pdfDocument.numPages;

  setCurrentPage(anchorPage);
  clearStage();
  setStatus("正在渲染 PDF");

  const deviceScale = clamp(window.devicePixelRatio || 1, 1, 3);
  const stageStyles = getComputedStyle(stage);
  const stagePadding =
    parseFloat(stageStyles.paddingLeft) + parseFloat(stageStyles.paddingRight);
  const availableWidth = Math.max(240, stage.clientWidth - stagePadding);

  try {
    for (let pageNumber = 1; pageNumber <= pageTotal; pageNumber += 1) {
      if (version !== renderVersion) return;

      const page = await pdfDocument.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const fitScale = clamp(
        availableWidth / baseViewport.width,
        ZOOM_MIN / 100,
        ZOOM_MAX / 100,
      );
      const cssScale = fitWidth ? fitScale : zoomPercent / 100;
      const viewport = page.getViewport({ scale: cssScale * deviceScale });
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { alpha: true });

      if (pageNumber === 1) {
        lastFitZoomPercent = Math.round(fitScale * 100);
        syncZoomControls({ persist: false });
      }

      canvas.className = "pdf-page";
      canvas.dataset.pageNumber = String(pageNumber);
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      canvas.style.width = `${viewport.width / deviceScale}px`;
      canvas.style.height = `${viewport.height / deviceScale}px`;
      canvas.style.opacity = String(getInkAlpha());
      canvas.style.filter = `contrast(${Number(contrast.value)}%)`;
      canvas.setAttribute("aria-label", `PDF 第 ${pageNumber} 页`);
      stage.append(canvas);

      const renderTask = page.render({
        canvasContext: context,
        viewport,
        background: "rgba(255,255,255,0)",
      });
      activeRenderTask = renderTask;

      try {
        await renderTask.promise;
      } finally {
        if (activeRenderTask === renderTask) {
          activeRenderTask = null;
        }
      }

      if (version !== renderVersion) return;

      transparentizePaper(canvas);
      if (pageNumber === currentPage) {
        scrollToPage(currentPage, "auto");
      }
      setStatus(`已渲染 ${pageNumber} / ${pageTotal} 页`);
    }

    if (version !== renderVersion) return;

    setStatus("", false);
    window.requestAnimationFrame(updateCurrentPageFromScroll);
  } catch (error) {
    if (version !== renderVersion || error?.name === "RenderingCancelledException") {
      return;
    }

    console.error(error);
    setStatus("PDF 渲染失败");
  } finally {
    updateNavigationState();
  }
}

function scheduleRender() {
  if (!pdfDocument) {
    syncZoomControls();
    return;
  }

  window.clearTimeout(renderTimer);
  renderTimer = window.setTimeout(() => renderPdf(), 140);
}

function getLoadErrorMessage(error, passwordCanceled) {
  if (passwordCanceled) return "已取消输入密码";
  if (error?.name === "PasswordException") return "PDF 需要密码，未能打开";
  if (error?.name === "InvalidPDFException") return "PDF 文件无效或已损坏";
  if (error?.name === "MissingPDFException") return "找不到 PDF 文件";
  return "PDF 载入失败，请确认文件未损坏";
}

async function destroyActiveDocument() {
  if (activeLoadingTask) {
    try {
      await activeLoadingTask.destroy();
    } catch {
      // Loading task may already have been rejected.
    }

    activeLoadingTask = null;
  }

  if (!pdfDocument) return;

  try {
    await pdfDocument.destroy();
  } finally {
    pdfDocument = null;
  }
}

async function loadPdf(source, name) {
  cancelActiveRender();
  const version = ++renderVersion;
  let passwordCanceled = false;

  clearStage();
  setCurrentPage(1);
  setStatus("正在载入 PDF");
  fileName.textContent = `正在载入 ${name}`;
  lastFitZoomPercent = 0;
  updateNavigationState();

  try {
    await destroyActiveDocument();
    setCurrentPage(1);
    updateNavigationState();

    const loadingTask = pdfjsLib.getDocument(source);
    activeLoadingTask = loadingTask;
    loadingTask.onPassword = (updatePassword, reason) => {
      const retry = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
      const password = window.prompt(
        retry ? "密码不正确，请重新输入 PDF 密码：" : "请输入 PDF 密码：",
      );

      if (password === null) {
        passwordCanceled = true;
        loadingTask.destroy();
        return;
      }

      updatePassword(password);
    };

    const loadedDocument = await loadingTask.promise;
    if (version !== renderVersion) {
      await loadedDocument.destroy();
      return;
    }

    pdfDocument = loadedDocument;
    activeLoadingTask = null;
    fileName.textContent = name;
    setCurrentPage(1);
    await renderPdf({ preservePage: false });
  } catch (error) {
    if (version !== renderVersion && !passwordCanceled) return;

    console.error(error);
    activeLoadingTask = null;
    pdfDocument = null;
    clearStage();
    setCurrentPage(1);
    fileName.textContent = name;
    setStatus(getLoadErrorMessage(error, passwordCanceled));
    updateNavigationState();
  }
}

function adjustOpacity(delta) {
  const next = clamp(Number(opacity.value) + delta, 3, 100);
  opacity.value = String(next);
  applyReaderEffects();
}

function setManualZoom(nextPercent) {
  zoomPercent = coerceNumber(nextPercent, zoomPercent, ZOOM_MIN, ZOOM_MAX);
  fitWidth = false;
  syncZoomControls();
  scheduleRender();
}

function adjustZoom(delta) {
  const baseZoom = fitWidth ? lastFitZoomPercent || zoomPercent : zoomPercent;
  setManualZoom(baseZoom + delta);
}

function resetZoom() {
  setManualZoom(100);
}

function toggleFitWidth() {
  if (fitWidth) {
    zoomPercent = lastFitZoomPercent || zoomPercent;
    fitWidth = false;
  } else {
    fitWidth = true;
  }

  syncZoomControls();
  scheduleRender();
}

function openFileDialog() {
  fileInput.click();
}

function commitPageInput() {
  scrollToPage(pageNumberInput.value);
}

const DRAG_CONTROL_SELECTOR = [
  "button",
  "input",
  "select",
  "textarea",
  "label",
  "a[href]",
  "[role='button']",
  "[role='link']",
  "[role='tab']",
  "[contenteditable='true']",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function isEditableTarget(target) {
  return target instanceof Element
    ? Boolean(target.closest("input, textarea, select, [contenteditable='true']"))
    : false;
}

function isDragBlockedTarget(target) {
  return target instanceof Element
    ? Boolean(target.closest(DRAG_CONTROL_SELECTOR))
    : true;
}

async function invokeStartDragging(invoke) {
  const label = window.__TAURI_INTERNALS__?.metadata?.currentWindow?.label;

  try {
    await invoke("plugin:window|start_dragging", label ? { label } : undefined);
  } catch (error) {
    if (!label) throw error;
    await invoke("plugin:window|start_dragging");
  }
}

async function startWindowDrag() {
  const currentWindow = window.__TAURI__?.window?.getCurrentWindow?.();
  if (currentWindow?.startDragging) {
    await currentWindow.startDragging();
    return;
  }

  const currentWebviewWindow =
    window.__TAURI__?.webviewWindow?.getCurrentWebviewWindow?.();
  if (currentWebviewWindow?.startDragging) {
    await currentWebviewWindow.startDragging();
    return;
  }

  const invoke = window.__TAURI__?.core?.invoke ?? window.__TAURI_INTERNALS__?.invoke;
  if (invoke) {
    await invokeStartDragging(invoke);
  }
}

function shouldStartTopbarDrag(event) {
  return (
    event.button === 0 &&
    event.detail === 1 &&
    event.target instanceof Element &&
    topbar.contains(event.target) &&
    !isDragBlockedTarget(event.target)
  );
}

function handleTopbarMouseDown(event) {
  if (!shouldStartTopbarDrag(event)) return;

  event.preventDefault();
  event.stopPropagation();
  void startWindowDrag().catch((error) => {
    if (window.__TAURI__ || window.__TAURI_INTERNALS__) {
      console.warn("Window drag failed", error);
    }
  });
}

openFileButton.addEventListener("click", openFileDialog);

fileInput.addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;

  const data = new Uint8Array(await file.arrayBuffer());
  await loadPdf({ data }, file.name);
  fileInput.value = "";
});

prevPageButton.addEventListener("click", () => scrollToPage(currentPage - 1));
nextPageButton.addEventListener("click", () => scrollToPage(currentPage + 1));
pageNumberInput.addEventListener("change", commitPageInput);
pageNumberInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    commitPageInput();
    pageNumberInput.blur();
  }
});

zoomOutButton.addEventListener("click", () => adjustZoom(-ZOOM_STEP));
zoomInButton.addEventListener("click", () => adjustZoom(ZOOM_STEP));
zoomResetButton.addEventListener("click", resetZoom);
fitWidthButton.addEventListener("click", toggleFitWidth);

[opacity, panel, contrast].forEach((input) => {
  input.addEventListener("input", applyReaderEffects);
});

inkColor.addEventListener("input", () => {
  applyReaderEffects();
  window.clearTimeout(colorTimer);
  colorTimer = window.setTimeout(recolorRenderedCanvases, 80);
});

topbar.addEventListener("mousedown", handleTopbarMouseDown);

controlPanel.addEventListener("focusin", () => setControlPanelVisible(true));
controlPanel.addEventListener("focusout", handleControlPanelFocusOut);

stage.addEventListener("pointermove", handleStagePointerMove);
stage.addEventListener("pointerleave", handleStagePointerLeave);
stage.addEventListener("scroll", handleStageScroll);

document.addEventListener("pointermove", handleDocumentPointerMove);

document.addEventListener("keydown", (event) => {
  const hasShortcutModifier = event.ctrlKey || event.metaKey;

  if (hasShortcutModifier && event.key.toLowerCase() === "o") {
    event.preventDefault();
    openFileDialog();
    return;
  }

  if (hasShortcutModifier && (event.key === "+" || event.key === "=")) {
    event.preventDefault();
    adjustZoom(ZOOM_STEP);
    return;
  }

  if (hasShortcutModifier && event.key === "-") {
    event.preventDefault();
    adjustZoom(-ZOOM_STEP);
    return;
  }

  if (hasShortcutModifier && event.key === "0") {
    event.preventDefault();
    resetZoom();
    return;
  }

  if (isEditableTarget(event.target)) return;

  if (event.key === "ArrowUp") {
    event.preventDefault();
    adjustOpacity(4);
    return;
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    adjustOpacity(-4);
    return;
  }

  if (event.key === "PageUp") {
    event.preventDefault();
    scrollToPage(currentPage - 1);
    return;
  }

  if (event.key === "PageDown") {
    event.preventDefault();
    scrollToPage(currentPage + 1);
    return;
  }

  if (event.key === "Home") {
    event.preventDefault();
    scrollToPage(1);
    return;
  }

  if (event.key === "End") {
    event.preventDefault();
    scrollToPage(getPageTotal());
  }
});

window.addEventListener("resize", scheduleRender);

applyInitialSettings();
applyReaderEffects({ persist: false });
syncZoomControls({ persist: false });
updateNavigationState();
loadPdf({ url: "kk.pdf" }, "kk.pdf");
