'use strict';

const DEBUGGER_PROTOCOL_VERSION = '1.3';
const MAX_IMAGE_SIDE = 12000;
const MAX_IMAGE_PIXELS = 40_000_000;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== 'CAPTURE_PAGE') {
    return false;
  }

  capturePage(message)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error) => {
      console.error('[PageShot] Capture failed:', error);
      sendResponse({
        ok: false,
        error: toUserMessage(error)
      });
    });

  return true;
});

async function capturePage(message) {
  const tab = await getTab(message.tabId);
  ensureCapturable(tab);

  return message.kind === 'full'
    ? captureFullPage(tab)
    : captureVisiblePage(tab);
}

function getTab(tabId) {
  return new Promise((resolve, reject) => {
    const handleTab = (tab) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }

      if (!tab || typeof tab.id !== 'number') {
        reject(new Error('找不到当前标签页，请重试。'));
        return;
      }

      resolve(tab);
    };

    if (Number.isInteger(tabId)) {
      chrome.tabs.get(tabId, handleTab);
      return;
    }

    chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
      handleTab(tabs && tabs[0]);
    });
  });
}

function ensureCapturable(tab) {
  const url = tab.url || '';

  if (!url) {
    return;
  }

  if (/^(chrome|edge|about|devtools|chrome-extension|edge-extension|chrome-untrusted|edge-untrusted|view-source):/i.test(url)) {
    throw new Error('浏览器内置页面不支持截图，请打开普通网页后重试。');
  }

  if (
    /^https:\/\/(?:chromewebstore\.google\.com|microsoftedge\.microsoft\.com\/addons)\//i.test(url) ||
    /^https:\/\/chrome\.google\.com\/webstore(?:\/|$)/i.test(url)
  ) {
    throw new Error('浏览器扩展商店页面受保护，无法截图。');
  }
}

async function captureVisiblePage(tab) {
  const dataUrl = await captureVisibleTab(tab.windowId);

  return {
    kind: 'visible',
    dataUrl,
    filename: buildFilename(tab, 'visible'),
    width: 0,
    height: 0,
    scaled: false
  };
}

async function captureFullPage(tab) {
  const target = { tabId: tab.id };
  let attached = false;

  try {
    await attachDebugger(target, DEBUGGER_PROTOCOL_VERSION);
    attached = true;

    await sendDebuggerCommand(target, 'Page.enable');
    await sleep(120);

    const metrics = await sendDebuggerCommand(target, 'Page.getLayoutMetrics');
    const contentSize = metrics && (metrics.cssContentSize || metrics.contentSize);

    const width = Math.max(1, Math.ceil(Number(contentSize && contentSize.width) || 0));
    const height = Math.max(1, Math.ceil(Number(contentSize && contentSize.height) || 0));

    if (width <= 1 || height <= 1) {
      throw new Error('无法获取页面尺寸，请等待页面加载完成后重试。');
    }

    const dpr = await getDevicePixelRatio(target);
    const scale = calculateCaptureScale(width, height, dpr);

    const screenshot = await sendDebuggerCommand(
      target,
      'Page.captureScreenshot',
      {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: {
          x: Math.floor(Number(contentSize.x) || 0),
          y: Math.floor(Number(contentSize.y) || 0),
          width,
          height,
          scale
        }
      }
    );

    if (!screenshot || !screenshot.data) {
      throw new Error('浏览器没有返回截图数据，请重试。');
    }

    return {
      kind: 'full',
      dataUrl: `data:image/png;base64,${screenshot.data}`,
      filename: buildFilename(tab, 'full'),
      width: Math.max(1, Math.round(width * dpr * scale)),
      height: Math.max(1, Math.round(height * dpr * scale)),
      scaled: scale < 0.999
    };
  } finally {
    if (attached) {
      try {
        await detachDebugger(target);
      } catch (error) {
        console.warn('[PageShot] Failed to detach debugger:', error);
      }
    }
  }
}

function calculateCaptureScale(width, height, dpr) {
  const pixelWidth = Math.max(1, width * dpr);
  const pixelHeight = Math.max(1, height * dpr);

  let scale = Math.min(
    1,
    MAX_IMAGE_SIDE / Math.max(pixelWidth, pixelHeight)
  );

  const area = pixelWidth * pixelHeight * scale * scale;
  if (area > MAX_IMAGE_PIXELS) {
    scale *= Math.sqrt(MAX_IMAGE_PIXELS / area);
  }

  return Math.max(0.02, Math.min(1, scale));
}

async function getDevicePixelRatio(target) {
  try {
    const response = await sendDebuggerCommand(
      target,
      'Runtime.evaluate',
      {
        expression: 'window.devicePixelRatio || 1',
        returnByValue: true
      }
    );

    const value = Number(response && response.result && response.result.value);
    return Number.isFinite(value) && value > 0 ? value : 1;
  } catch {
    return 1;
  }
}

function captureVisibleTab(windowId) {
  return new Promise((resolve, reject) => {
    chrome.tabs.captureVisibleTab(
      windowId,
      { format: 'png' },
      (dataUrl) => {
        const error = chrome.runtime.lastError;

        if (error) {
          reject(new Error(error.message));
          return;
        }

        if (!dataUrl) {
          reject(new Error('当前页面没有返回截图数据。'));
          return;
        }

        resolve(dataUrl);
      }
    );
  });
}

function attachDebugger(target, version) {
  return new Promise((resolve, reject) => {
    chrome.debugger.attach(target, version, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve();
    });
  });
}

function detachDebugger(target) {
  return new Promise((resolve, reject) => {
    chrome.debugger.detach(target, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve();
    });
  });
}

function sendDebuggerCommand(target, method, params = {}) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand(target, method, params, (result) => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve(result);
    });
  });
}

function buildFilename(tab, kind) {
  const rawTitle = tab.title || 'page';

  const title =
    rawTitle
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60) || 'page';

  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');

  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

  const suffix = kind === 'full' ? 'full-page' : 'viewport';
  return `${title}_${suffix}_${stamp}.png`;
}

function toUserMessage(error) {
  const raw = error instanceof Error ? error.message : String(error);

  if (/Another debugger is already attached/i.test(raw)) {
    return '当前标签页已被 DevTools 或其他调试工具占用，请关闭后重试。';
  }

  if (/Cannot attach to this target|Cannot access a chrome|extensions gallery/i.test(raw)) {
    return '当前页面受浏览器保护，无法截图。';
  }

  if (/No tab with given id/i.test(raw)) {
    return '当前标签页已关闭，请重新打开网页。';
  }

  if (/^[\u4e00-\u9fa5]/.test(raw)) {
    return raw;
  }

  return `截图失败：${raw}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}