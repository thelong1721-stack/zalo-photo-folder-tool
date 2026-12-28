// Background Service Worker — Zalo Tải Ảnh & Tự Tạo Thư Mục
// Xử lý tải ảnh gốc HD xuyên CORS từ CDN Zalo (*.zdn.vn / *.zadn.vn) và hỗ trợ lưu file dự phòng qua chrome.downloads

const REFERER_RULE_ID = 1001;

async function ensureZaloCdnRefererRule() {
  try {
    const extDomain = chrome.runtime.id;
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [REFERER_RULE_ID],
      addRules: [
        {
          id: REFERER_RULE_ID,
          priority: 1,
          action: {
            type: 'modifyHeaders',
            requestHeaders: [
              {
                header: 'Referer',
                operation: 'set',
                value: 'https://chat.zalo.me/'
              },
              {
                header: 'Origin',
                operation: 'set',
                value: 'https://chat.zalo.me'
              }
            ]
          },
          condition: {
            initiatorDomains: [extDomain],
            requestDomains: ['zdn.vn', 'zadn.vn', 'zalo.me'],
            resourceTypes: ['xmlhttprequest', 'image', 'other']
          }
        }
      ]
    });
  } catch (err) {
    console.warn('[ZFT Background] Không thể cài đặt rule Referer:', err);
  }
}

ensureZaloCdnRefererRule();
chrome.runtime.onInstalled.addListener(() => ensureZaloCdnRefererRule());
chrome.runtime.onStartup.addListener(() => ensureZaloCdnRefererRule());

chrome.action.onClicked.addListener(async (tab) => {
  if (tab && tab.id) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'ZFT_TOGGLE_PANEL' });
    } catch (_) {
      // Nếu tab Zalo chưa mở hoặc chưa refresh sau khi cài extension
    }
  }
});

function detectMediaType(bytes, contentTypeHeader = '', expectedType = 'image') {
  // Video MP4/MOV: bytes[4..7] === 'ftyp'
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return { ext: 'mp4', mime: 'video/mp4' };
  }
  // WebM / MKV: 1A 45 DF A3
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return { ext: 'webm', mime: 'video/webm' };
  }
  // AVI: RIFF....AVI
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x41 &&
    bytes[9] === 0x56 &&
    bytes[10] === 0x49
  ) {
    return { ext: 'avi', mime: 'video/x-msvideo' };
  }

  if (bytes.length >= 2) {
    // JPEG XL raw codestream (FF 0A) hoặc JXL container (00 00 00 0C 4A 58 4C 20) — Windows Photos không mở được khi đổi đuôi .jpg!
    if (
      (bytes[0] === 0xff && bytes[1] === 0x0a) ||
      (bytes.length >= 12 &&
        bytes[0] === 0x00 &&
        bytes[1] === 0x00 &&
        bytes[2] === 0x00 &&
        bytes[3] === 0x0c &&
        bytes[4] === 0x4a &&
        bytes[5] === 0x58 &&
        bytes[6] === 0x4c &&
        bytes[7] === 0x20)
    ) {
      return { ext: 'jxl', mime: 'image/jxl', unsupportedOnWindows: true };
    }
  }

  if (bytes.length >= 4) {
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return { ext: 'jpg', mime: 'image/jpeg' };
    }
    // PNG: 89 50 4E 47
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return { ext: 'png', mime: 'image/png' };
    }
    // GIF: 47 49 46 38
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
      return { ext: 'gif', mime: 'image/gif' };
    }
    // WEBP: RIFF....WEBP
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return { ext: 'webp', mime: 'image/webp' };
    }
  }

  const ct = (contentTypeHeader || '').toLowerCase();
  if (ct.includes('jxl')) return { ext: 'jxl', mime: 'image/jxl', unsupportedOnWindows: true };
  if (ct.includes('video/webm')) return { ext: 'webm', mime: 'video/webm' };
  if (ct.includes('video/quicktime')) return { ext: 'mov', mime: 'video/quicktime' };
  if (ct.includes('video/') || expectedType === 'video') return { ext: 'mp4', mime: 'video/mp4' };
  if (ct.includes('png')) return { ext: 'png', mime: 'image/png' };
  if (ct.includes('webp')) return { ext: 'webp', mime: 'image/webp' };
  if (ct.includes('gif')) return { ext: 'gif', mime: 'image/gif' };
  if (ct.includes('jpeg') || ct.includes('jpg')) return { ext: 'jpg', mime: 'image/jpeg' };
  return { ext: 'bin', mime: 'application/octet-stream', unsupportedOnWindows: true };
}

function uint8ToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

async function fetchBestHttpMedia(urls, expectedType = 'image') {
  const errors = [];
  const timeoutMs = expectedType === 'video' ? 90000 : 25000;
  for (const rawUrl of urls) {
    if (!rawUrl || typeof rawUrl !== 'string') continue;
    if (!/^https?:\/\//i.test(rawUrl)) continue;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(rawUrl, {
        method: 'GET',
        credentials: 'include',
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) {
        errors.push(`${res.status} @ ${rawUrl.slice(0, 60)}`);
        continue;
      }
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (bytes.length < 150) {
        errors.push(`File quá nhỏ (${bytes.length}B)`);
        continue;
      }
      // Tránh nhận nhầm trang HTML báo lỗi
      if (bytes[0] === 0x3c && (bytes[1] === 0x21 || bytes[1] === 0x68 || bytes[1] === 0x48)) {
        errors.push('Phản hồi HTML thay vì media');
        continue;
      }
      const info = detectMediaType(bytes, res.headers.get('content-type') || '', expectedType);
      // Bỏ qua định dạng JPEG XL (.jxl) hoặc nhị phân lạ chưa giải mã để tool tự chuyển sang ảnh JPEG/PNG chuẩn xem được trên Windows
      if (expectedType === 'image' && (info.unsupportedOnWindows || !info.mime.startsWith('image/'))) {
        errors.push(`Bỏ qua định dạng ảnh không chuẩn Windows (${info.ext})`);
        continue;
      }
      // Nếu đang tìm video mà URL lại trả về ảnh thumbnail (jpg/png/webp), bỏ qua để thử URL tiếp theo
      if (expectedType === 'video' && info.mime.startsWith('image/')) {
        errors.push(`Bỏ qua link ảnh thumbnail khi tải video (${info.ext})`);
        continue;
      }
      return {
        ok: true,
        base64: uint8ToBase64(bytes),
        ext: info.ext,
        mime: info.mime,
        byteLength: bytes.length,
        usedUrl: rawUrl
      };
    } catch (err) {
      errors.push(err && err.message ? err.message : String(err));
    }
  }
  return {
    ok: false,
    error: errors.join(' | ') || 'Không có URL HTTP hợp lệ'
  };
}

const GITHUB_REPO = 'thelong1721-stack/zalo-photo-folder-tool';
const GITHUB_BRANCH = 'main';

function compareSemVer(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

async function checkGithubUpdate() {
  const currentVersion = (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || '1.0.0';
  const url = `https://raw.githubusercontent.com/${GITHUB_REPO}/${GITHUB_BRANCH}/version.json?t=${Date.now()}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      return { ok: false, currentVersion, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    const remoteVersion = String(data.version || currentVersion).trim();
    const hasUpdate = compareSemVer(remoteVersion, currentVersion) > 0;
    return {
      ok: true,
      currentVersion,
      remoteVersion,
      hasUpdate,
      changelog: data.changelog || '',
      zipUrl: `https://github.com/${GITHUB_REPO}/archive/refs/heads/${GITHUB_BRANCH}.zip`,
      repoUrl: `https://github.com/${GITHUB_REPO}`
    };
  } catch (err) {
    return {
      ok: false,
      currentVersion,
      error: err && err.message ? err.message : String(err)
    };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'ZFT_CHECK_GITHUB_UPDATE') {
    checkGithubUpdate()
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === 'ZFT_RELOAD_EXTENSION') {
    sendResponse({ ok: true });
    setTimeout(() => {
      try {
        chrome.runtime.reload();
      } catch (_) {}
    }, 180);
    return true;
  }

  if (msg.type === 'ZFT_FETCH_HTTP_IMAGE' || msg.type === 'ZFT_FETCH_HTTP_MEDIA') {
    const expectedType = msg.mediaType === 'video' ? 'video' : 'image';
    fetchBestHttpMedia(Array.isArray(msg.urls) ? msg.urls : [], expectedType)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === 'ZFT_CHROME_DOWNLOAD') {
    const { url, filename } = msg;
    chrome.downloads.download(
      {
        url,
        filename,
        conflictAction: 'uniquify',
        saveAs: false
      },
      (downloadId) => {
        if (chrome.runtime.lastError || !downloadId) {
          sendResponse({
            ok: false,
            error: chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Download thất bại'
          });
        } else {
          sendResponse({ ok: true, downloadId });
        }
      }
    );
    return true;
  }

  return false;
});
