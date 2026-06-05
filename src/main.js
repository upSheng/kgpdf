import * as pdfjsLib from "./vendor/pdfjs/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "./vendor/pdfjs/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const app = document.querySelector(".app-shell");
const stage = document.querySelector("#pdf-stage");
const status = document.querySelector("#reader-status");
const fileInput = document.querySelector("#pdf-file");
const fileName = document.querySelector("#file-name");
const topbar = document.querySelector("#topbar");
const controlPanel = document.querySelector("#control-panel");

const opacity = document.querySelector("#opacity");
const inkColor = document.querySelector("#ink-color");
const panel = document.querySelector("#panel");
const contrast = document.querySelector("#contrast");
const opacityValue = document.querySelector("#opacity-value");
const inkColorValue = document.querySelector("#ink-color-value");
const panelValue = document.querySelector("#panel-value");
const contrastValue = document.querySelector("#contrast-value");

let pdfDocument = null;
let renderVersion = 0;
let resizeTimer = null;
let colorTimer = null;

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

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function applyReaderEffects() {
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
}

function setStatus(message, visible = true) {
  status.textContent = message;
  status.hidden = !visible;
}

function clearStage() {
  stage.replaceChildren();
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

async function renderPdf({ preserveScroll = true } = {}) {
  if (!pdfDocument) return;

  const version = ++renderVersion;
  const previousScrollTop = preserveScroll ? stage.scrollTop : 0;
  clearStage();
  setStatus("正在渲染 PDF");

  const deviceScale = clamp(window.devicePixelRatio || 1, 1, 3);
  const stageStyles = getComputedStyle(stage);
  const stagePadding =
    parseFloat(stageStyles.paddingLeft) + parseFloat(stageStyles.paddingRight);
  const availableWidth = Math.max(240, stage.clientWidth - stagePadding);

  for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
    if (version !== renderVersion) return;

    const page = await pdfDocument.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    const cssScale = clamp(availableWidth / baseViewport.width, 0.35, 2.2);
    const viewport = page.getViewport({ scale: cssScale * deviceScale });
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { alpha: true });

    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    canvas.style.width = `${viewport.width / deviceScale}px`;
    canvas.style.height = `${viewport.height / deviceScale}px`;
    canvas.style.opacity = String(getInkAlpha());
    canvas.style.filter = `contrast(${Number(contrast.value)}%)`;
    canvas.setAttribute("aria-label", `PDF 第 ${pageNumber} 页`);
    stage.append(canvas);

    await page.render({
      canvasContext: context,
      viewport,
      background: "rgba(255,255,255,0)",
    }).promise;

    if (version !== renderVersion) return;

    transparentizePaper(canvas);
    if (pageNumber === 1) {
      stage.scrollTop = previousScrollTop;
    }
    setStatus(`已渲染 ${pageNumber} / ${pdfDocument.numPages} 页`);
  }

  setStatus("", false);
}

async function loadPdf(source, name) {
  ++renderVersion;
  clearStage();
  setStatus("正在载入 PDF");
  fileName.textContent = `正在载入 ${name}`;

  try {
    if (pdfDocument) {
      await pdfDocument.destroy();
    }

    pdfDocument = await pdfjsLib.getDocument(source).promise;
    fileName.textContent = name;
    await renderPdf({ preserveScroll: false });
  } catch (error) {
    console.error(error);
    fileName.textContent = name;
    setStatus("PDF 载入失败");
  }
}

function adjustOpacity(delta) {
  const next = Math.max(3, Math.min(100, Number(opacity.value) + delta));
  opacity.value = String(next);
  applyReaderEffects();
}

fileInput.addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;

  const data = new Uint8Array(await file.arrayBuffer());
  await loadPdf({ data }, file.name);
});

[opacity, panel, contrast].forEach((input) => {
  input.addEventListener("input", applyReaderEffects);
});

inkColor.addEventListener("input", () => {
  applyReaderEffects();
  window.clearTimeout(colorTimer);
  colorTimer = window.setTimeout(recolorRenderedCanvases, 80);
});

topbar.addEventListener("pointerdown", async (event) => {
  if (event.button !== 0) return;
  if (event.target.closest("button, input, label")) return;

  try {
    await window.__TAURI_INTERNALS__?.invoke?.("plugin:window|start_dragging");
  } catch {
    // data-tauri-drag-region remains as the primary fallback.
  }
});

[topbar, controlPanel].forEach((panelElement) => {
  panelElement.addEventListener("pointerleave", () => {
    if (panelElement.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  });
});

document.addEventListener("keydown", (event) => {
  if (event.target.matches("input[type='file'], input[type='range'], input[type='color']")) return;

  if (event.key === "ArrowUp") {
    event.preventDefault();
    adjustOpacity(4);
  }

  if (event.key === "ArrowDown") {
    event.preventDefault();
    adjustOpacity(-4);
  }
});

window.addEventListener("resize", () => {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => renderPdf(), 180);
});

applyReaderEffects();
loadPdf({ url: "kk.pdf" }, "kk.pdf");
