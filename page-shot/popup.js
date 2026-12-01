'use strict';

const elements = {};
let currentTab = null;
let currentCapture = null;
let busy = false;
let pageUnavailable = false;

const INTERNAL_URL_RE =
  /^(chrome|edge|about|devtools|chrome-extension|edge-extension|chrome-untrusted|edge-untrusted|view-source):/i;

const WEBSTORE_URL_RE =
  /^https:\/\/(?:chromewebstore\.google\.com\/|microsoftedge\.microsoft\.com\/addons\/)/i;

const GOOGLE_WEBSTORE_URL_RE =
  /^https:\/\/chrome\.google\.com\/webstore(?:\/|$)/i;

init().catch((error) => {
  console.error('[PageShot] Initialization failed:', error);
  if (elements.status) {
    setStatus(error.message || '插件初始化失败。', 'error');
  }
});

async function init() {
  cacheElements();
  bindEvents();

  try {
    const tab = await getActiveTab();
    currentTab = tab;
    renderTab(tab);

    if (tab.url && isRestrictedPage(tab.url)) {
      markUnavailable('浏览器内置页面或扩展商店页面无法截图，请打开普通网页后重试。');
      return;
    }

    setCaptureBusy(false);
  } catch (error) {
    markUnavailable(error.message || '无法读取当前标签页。');
  }
}

function cacheElements() {
  elements.pageFavicon = document.getElementById('pageFavicon');
  elements.faviconBox = document.getElementById('faviconBox');
  elements.pageTitle = document.getElementById('pageTitle');
  elements.pageUrl = document.getElementById('pageUrl');
  elements.captureFull = document.getElementById('captureFull');
  elements.captureVisible = document.getElementById('captureVisible');
  elements.status = document.getElementById('status');
  elements.statusText = document.getElementById('statusText');
  elements.resultPanel = document.getElementById('resultPanel');
  elements.preview = document.getElementById('preview');
  elements.captureInfo = document.getElementById('captureInfo');
  elements.scaleHint = document.getElementById('scaleHint');
  elements.downloadBtn = document.getElementById('downloadBtn');
  elements.copyBtn = document.getElementById('copyBtn');
}

function bindEvents() {
  elements.captureFull.addEventListener('click', () => startCapture('full'));
  elements.captureVisible.addEventListener('click', () => startCapture('visible'));
  elements.downloadBtn.addEventListener('click', downloadCapture);
  elements.copyBtn.addEventListener('click', copyCapture);

  elements.pageFavicon.addEventListener('error', () => {
    elements.pageFavicon.hidden = true;
    elements.faviconBox.classList.add('empty');
  });
}

function getActiveTab() {
  return new Promise((resolve, reject) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const error = chrome.runtime.lastError;

      if (error) {
        reject(new Error(error.message));
        return;
      }

      if (!tabs || !tabs[0]) {
        reject(new Error('没有找到当前标签页。'));
        return;
      }

      resolve(tabs[0]);
    });
  });
}

function renderTab(tab) {
  const title = tab.title || '未命名页面';
  elements.pageTitle.textContent = title;
  elements.pageTitle.title = title;

  let displayUrl = tab.url || '';

  try {
    const url = new URL(tab.url);
    displayUrl = url.hostname + (url.pathname === '/' ? '' : url.pathname);
  } catch {
    // 保留原始 URL
  }

  elements.pageUrl.textContent = displayUrl || '当前标签页';
  elements.pageUrl.title = tab.url || '';

  if (tab.favIconUrl) {
    elements.pageFavicon.src = tab.favIconUrl;
    elements.faviconBox.classList.remove('empty');
  } else {
    elements.faviconBox.classList.add('empty');
  }
}

function isRestrictedPage(url) {
  if (!url) {
    return false;
  }

  return (
    INTERNAL_URL_RE.test(url) ||
    WEBSTORE_URL_RE.test(url) ||
    GOOGLE_WEBSTORE_URL_RE.test(url)
  );
}

function markUnavailable(message) {
  pageUnavailable = true;
  currentTab = null;
  elements.captureFull.disabled = true;
  elements.captureVisible.disabled = true;
  setStatus(message, 'error');
}

async function startCapture(kind) {
  if (busy || pageUnavailable || !currentTab) {
    return;
  }

  busy = true;
  currentCapture = null;
  elements.resultPanel.hidden = true;
  setCaptureBusy(true);

  setStatus(
    kind === 'full'
      ? '正在生成整页截图，页面较长时可能需要几秒…'
      : '正在截取当前可视区域…',
    'loading'
  );

  try {
    const response = await sendRuntimeMessage({
      type: 'CAPTURE_PAGE',
      kind,
      tabId: currentTab.id
    });

    if (!response) {
      throw new Error('扩展后台没有响应，请重新加载插件后重试。');
    }

    if (!response.ok) {
      throw new Error(response.error || '截图失败，请重试。');
    }

    await showResult(response);
    setStatus('截图完成，可下载或复制。', 'success');
  } catch (error) {
    setStatus(error.message || '截图失败，请重试。', 'error');
  } finally {
    busy = false;
    setCaptureBusy(false);
  }
}

async function showResult(capture) {
  currentCapture = capture;

  elements.preview.src = capture.dataUrl;
  elements.resultPanel.hidden = false;
  elements.downloadBtn.disabled = false;
  elements.copyBtn.disabled = false;

  const dimensions = await getImageDimensions(capture.dataUrl).catch(() => null);
  const kindText = capture.kind === 'full' ? '整页' : '可视区域';
  const dimensionText = dimensions
    ? `${dimensions.width} × ${dimensions.height} px`
    : '';
  const sizeText = formatBytes(estimateDataUrlBytes(capture.dataUrl));

  elements.captureInfo.textContent = [kindText, dimensionText, sizeText]
    .filter(Boolean)
    .join(' · ');

  elements.scaleHint.hidden = !capture.scaled;

  if (capture.scaled) {
    elements.scaleHint.title = '页面尺寸过大，已按比例缩小以适配浏览器截图限制。';
  }
}

function setCaptureBusy(value) {
  const disabled = value || pageUnavailable;
  elements.captureFull.disabled = disabled;
  elements.captureVisible.disabled = disabled;
  document.body.classList.toggle('is-busy', value);
}

function setStatus(message, type = 'info') {
  if (!message) {
    elements.status.hidden = true;
    elements.status.className = 'status';
    return;
  }

  elements.status.hidden = false;
  elements.status.className = `status status-${type}`;
  elements.statusText.textContent = message;
}

async function downloadCapture() {
  if (!currentCapture) {
    return;
  }

  elements.downloadBtn.disabled = true;

  try {
    await downloadFile({
      url: currentCapture.dataUrl,
      filename: currentCapture.filename,
      saveAs: true
    });

    setStatus('已打开截图下载窗口。', 'success');
  } catch (error) {
    setStatus(`下载失败：${error.message}`, 'error');
  } finally {
    elements.downloadBtn.disabled = false;
  }
}

async function copyCapture() {
  if (!currentCapture) {
    return;
  }

  if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
    setStatus('当前浏览器不支持复制图片，请使用下载功能。', 'error');
    return;
  }

  elements.copyBtn.disabled = true;

  try {
    const blob = await dataUrlToBlob(currentCapture.dataUrl);
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': blob })
    ]);
    setStatus('截图已复制到剪贴板。', 'success');
  } catch (error) {
    const message = /not focused/i.test(error.message)
      ? '请保持插件窗口处于焦点状态后再复制。'
      : `复制失败：${error.message}`;
    setStatus(message, 'error');
  } finally {
    elements.copyBtn.disabled = false;
  }
}

function sendRuntimeMessage(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response) => {
      const error = chrome.runtime.lastError;

      if (error) {
        reject(new Error(error.message));
        return;
      }

      resolve(response);
    });
  });
}

function downloadFile(options) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(options, (downloadId) => {
      const error = chrome.runtime.lastError;

      if (error) {
        reject(new Error(error.message));
        return;
      }

      if (typeof downloadId !== 'number') {
        reject(new Error('浏览器未创建下载任务。'));
        return;
      }

      resolve(downloadId);
    });
  });
}

async function dataUrlToBlob(dataUrl) {
  const response = await fetch(dataUrl);

  if (!response.ok) {
    throw new Error('无法读取截图数据。');
  }

  return response.blob();
}

function getImageDimensions(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => {
      resolve({
        width: image.naturalWidth,
        height: image.naturalHeight
      });
    };

    image.onerror = () => {
      reject(new Error('无法加载截图预览。'));
    };

    image.src = dataUrl;
  });
}

function estimateDataUrlBytes(dataUrl) {
  const commaIndex = dataUrl.indexOf(',');
  const base64 = commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : '';
  return Math.round(base64.length * 0.75);
}

function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB'];
  let value = Number(bytes) || 0;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const formatted =
    unitIndex === 0
      ? Math.round(value)
      : value >= 10
        ? Math.round(value)
        : value.toFixed(1);

  return `${formatted} ${units[unitIndex]}`;
}