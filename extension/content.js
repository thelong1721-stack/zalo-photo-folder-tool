// Isolated Content Script — Zalo Tải Ảnh & Tự Tạo Thư Mục
// Điều phối giao diện nút tải 1 chạm trên bong bóng chat, bảng quản lý tải hàng loạt,
// tự tạo thư mục đúng tên bên dưới cụm ảnh và ghi file ảnh gốc HD trực tiếp vào ổ đĩa.

(function () {
  if (window.__ZFT_CONTENT_LOADED__) return;
  window.__ZFT_CONTENT_LOADED__ = true;

  // ==================== LƯU TRỮ DIRECTORY HANDLE TRONG INDEXEDDB ====================
  const IDB_NAME = 'zalo_folder_photo_tool_db';
  const IDB_STORE = 'handles';
  const IDB_KEY_ROOT = 'root_dir_handle';

  function openHandleDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveRootDirHandle(handle) {
    try {
      const db = await openHandleDb();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(handle, IDB_KEY_ROOT);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      return false;
    }
  }

  async function loadRootDirHandle() {
    try {
      const db = await openHandleDb();
      return new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY_ROOT);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) {
      return null;
    }
  }

  // ==================== TRẠNG THÁI ỨNG DỤNG ====================
  const state = {
    isOpen: false,
    isBusy: false,
    rootDirHandle: null,
    chatName: 'Zalo_Chat',
    groups: [], // [{ groupId, rawText, folderName, labelUid, photos, selected, removedPhotoKeys }]
    unpairedBottomPhotos: [],
    manualUnpairedName: '',
    customNamesByGroupId: new Map(), // Giữ tên thư mục người dùng tự sửa kể cả khi cuộn qua lại
    lastRenderedListSig: '',
    downloadedMap: {}, // groupId -> { folderName, count, at }
    settings: {
      saveMode: 'picker', // 'picker' (thư mục bất kỳ C:, D:...) | 'downloads' (Downloads\Zalo_Anh)
      groupBySender: false,
      firstLineOnly: true,
      preferFullHd: true,
      includeVideos: true,
      theme: 'vip-cafe', // 'vip-cafe' | 'winter-3d' | 'zalo-blue' | 'dark-pro' | 'emerald' | 'purple' | 'sunset'
      snowEnabled: true,
      duplicateFolderMode: 'merge', // 'merge' | 'new_index'
      scrollPages: 10
    }
  };

  // ==================== TIỆN ÍCH CHUẨN HÓA TÊN THƯ MỤC WINDOWS ====================
  const WIN_RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

  function sanitizeFolderName(rawText, firstLineOnly = true) {
    if (!rawText || typeof rawText !== 'string') return 'Anh_Zalo';
    let lines = rawText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0) return 'Anh_Zalo';

    let base = firstLineOnly ? lines[0] : lines.join(' - ');
    // Thay dấu gạch chéo (hay gặp ở mã linh kiện như X550/K550) bằng dấu gạch ngang
    base = base.replace(/[\/\\]+/g, '-');
    // Thay các ký tự cấm của Windows : * ? " < > |
    base = base.replace(/[:*?"<>|\x00-\x1f]+/g, ' - ');
    // Gom khoảng trắng thừa và bỏ dấu chấm / khoảng trắng ở cuối tên thư mục (Windows cấm)
    base = base.replace(/\s+/g, ' ').trim().replace(/[. ]+$/g, '');
    if (!base) base = 'Anh_Zalo';
    if (WIN_RESERVED.test(base)) base = `${base}_folder`;
    if (base.length > 110) base = base.slice(0, 110).trim().replace(/[. ]+$/g, '');
    return base || 'Anh_Zalo';
  }

  // ==================== CẦU NỐI GIAO TIẾP VỚI PAGE_BRIDGE (MAIN WORLD) ====================
  let bridgeReqSeq = 1;
  const pendingBridgeReqs = new Map();

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || typeof e.data !== 'object') return;

    if (e.data.__zft_channel === 'ZFT_BRIDGE_RES') {
      const { reqId, response } = e.data;
      if (reqId && pendingBridgeReqs.has(reqId)) {
        const { resolve, timer } = pendingBridgeReqs.get(reqId);
        clearTimeout(timer);
        pendingBridgeReqs.delete(reqId);
        resolve(response);
      }
    } else if (e.data.__zft_channel === 'ZFT_SCROLL_PROGRESS') {
      const d = e.data.detail || {};
      if (d.phase === 'up') {
        setStatus(`⬆️ Đang cuộn ngược lấy tin nhắn cũ (${d.current}/${d.total})...`, Math.round((d.current / d.total) * 45));
      } else if (d.phase === 'down') {
        setStatus(`🔍 Đang quét từ trên xuống & ghép tên thư mục (${d.collectedEvents} tin)...`, 75);
      }
    }
  });

  function callPageBridge(action, payload = {}, timeoutMs = 45000) {
    return new Promise((resolve) => {
      const reqId = `req_${Date.now()}_${bridgeReqSeq++}`;
      const timer = setTimeout(() => {
        pendingBridgeReqs.delete(reqId);
        resolve({ ok: false, error: 'Quá thời gian chờ phản hồi từ trang Zalo' });
      }, timeoutMs);
      pendingBridgeReqs.set(reqId, { resolve, timer });
      window.postMessage(
        {
          __zft_channel: 'ZFT_BRIDGE_REQ',
          reqId,
          action,
          payload
        },
        '*'
      );
    });
  }

  function sendBgMessage(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
          } else {
            resolve(res || { ok: false, error: 'Không có phản hồi từ background' });
          }
        });
      } catch (err) {
        resolve({ ok: false, error: String(err) });
      }
    });
  }

  // ==================== LƯU / ĐỌC CÀI ĐẶT & LỊCH SỬ ĐÃ TẢI ====================
  async function loadPersistedState() {
    state.rootDirHandle = await loadRootDirHandle();
    return new Promise((resolve) => {
      chrome.storage.local.get(['zft_settings', 'zft_downloaded'], (res) => {
        if (res && res.zft_settings) {
          state.settings = { ...state.settings, ...res.zft_settings };
        }
        if (res && res.zft_downloaded) {
          state.downloadedMap = res.zft_downloaded;
        }
        resolve();
      });
    });
  }

  function persistSettings() {
    chrome.storage.local.set({ zft_settings: state.settings });
  }

  function markGroupDownloaded(groupId, folderName, count) {
    state.downloadedMap[groupId] = { folderName, count, at: Date.now() };
    // Giữ tối đa 1500 lịch sử gần nhất cho nhẹ bộ nhớ
    const keys = Object.keys(state.downloadedMap);
    if (keys.length > 1500) {
      keys
        .sort((a, b) => (state.downloadedMap[a].at || 0) - (state.downloadedMap[b].at || 0))
        .slice(0, keys.length - 1500)
        .forEach((k) => delete state.downloadedMap[k]);
    }
    chrome.storage.local.set({ zft_downloaded: state.downloadedMap });
  }

  // ==================== TẢI DỮ LIỆU NHỊ PHÂN ẢNH GỐC HD ====================
  function base64ToUint8Array(base64) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  async function sha256Hex(uint8Bytes) {
    const digest = await crypto.subtle.digest('SHA-256', uint8Bytes);
    const arr = Array.from(new Uint8Array(digest));
    return arr.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  async function downloadSinglePhotoBytes(photo) {
    const isVideo = photo.mediaType === 'video';
    const httpUrls = (photo.urls || []).filter((u) => /^https?:\/\//i.test(u));

    // Nhánh riêng cho Video (.mp4 / .webm)
    if (isVideo) {
      if (httpUrls.length > 0) {
        const bgVid = await sendBgMessage({
          type: 'ZFT_FETCH_HTTP_MEDIA',
          mediaType: 'video',
          urls: httpUrls
        });
        if (bgVid && bgVid.ok && bgVid.base64) {
          return {
            ok: true,
            bytes: base64ToUint8Array(bgVid.base64),
            base64: bgVid.base64,
            ext: bgVid.ext || 'mp4',
            mime: bgVid.mime || 'video/mp4',
            isVideo: true
          };
        }
      }

      // Nếu video chưa có link HTTP sẵn trong React Fiber, mở trình phát Zalo lấy link/blob video thật
      const vidPageRes = await callPageBridge(
        'GRAB_PAGE_IMAGE',
        {
          photoUid: photo.photoUid,
          urls: photo.urls || [],
          forceViewerHd: true,
          mediaType: 'video'
        },
        30000
      );

      if (vidPageRes && vidPageRes.ok) {
        if (vidPageRes.httpUrlFromViewer) {
          const bgFromVid = await sendBgMessage({
            type: 'ZFT_FETCH_HTTP_MEDIA',
            mediaType: 'video',
            urls: [vidPageRes.httpUrlFromViewer, ...httpUrls]
          });
          if (bgFromVid && bgFromVid.ok && bgFromVid.base64) {
            return {
              ok: true,
              bytes: base64ToUint8Array(bgFromVid.base64),
              base64: bgFromVid.base64,
              ext: bgFromVid.ext || 'mp4',
              mime: bgFromVid.mime || 'video/mp4',
              isVideo: true
            };
          }
        } else if (vidPageRes.base64) {
          return {
            ok: true,
            bytes: base64ToUint8Array(vidPageRes.base64),
            base64: vidPageRes.base64,
            ext: vidPageRes.ext || 'mp4',
            mime: vidPageRes.mime || 'video/mp4',
            isVideo: true
          };
        }
      }

      return { ok: false, error: 'Không thể tải dữ liệu video' };
    }

    // 1. Nếu đã có sẵn link HTTP gốc/HD từ React Fiber, tải thẳng qua Background Worker (xuyên CORS, tốc độ tức thì)
    if (httpUrls.length > 0 && (photo.hasDirectHdHttp || !state.settings.preferFullHd || !photo.hasHdBadge)) {
      const bgRes = await sendBgMessage({ type: 'ZFT_FETCH_HTTP_MEDIA', mediaType: 'image', urls: httpUrls });
      if (bgRes && bgRes.ok && bgRes.base64) {
        return {
          ok: true,
          bytes: base64ToUint8Array(bgRes.base64),
          base64: bgRes.base64,
          ext: bgRes.ext || 'jpg',
          mime: bgRes.mime || 'image/jpeg',
          isVideo: false
        };
      }
    }

    // 2. KHÔNG tự mở Lightbox toàn màn hình khi tải ảnh (tránh nháy đen màn hình);
    // ảnh HD được bóc âm thầm trực tiếp từ React Fiber (oriUrl / hdUrl / params) hoặc blob trong trang!
    if (httpUrls.length > 0) {
      const bgRes2 = await sendBgMessage({ type: 'ZFT_FETCH_HTTP_MEDIA', mediaType: 'image', urls: httpUrls });
      if (bgRes2 && bgRes2.ok && bgRes2.base64) {
        return {
          ok: true,
          bytes: base64ToUint8Array(bgRes2.base64),
          base64: bgRes2.base64,
          ext: bgRes2.ext || 'jpg',
          mime: bgRes2.mime || 'image/jpeg',
          isVideo: false
        };
      }
    }

    // 4. Bóc từ blob: trong trang hoặc Canvas fallback
    const pageBlobRes = await callPageBridge(
      'GRAB_PAGE_IMAGE',
      {
        photoUid: photo.photoUid,
        urls: [photo.previewSrc, ...(photo.urls || [])].filter(Boolean),
        forceViewerHd: false
      },
      10000
    );

    if (pageBlobRes && pageBlobRes.ok && pageBlobRes.base64) {
      return {
        ok: true,
        bytes: base64ToUint8Array(pageBlobRes.base64),
        base64: pageBlobRes.base64,
        ext: pageBlobRes.ext || 'jpg',
        mime: pageBlobRes.mime || 'image/jpeg'
      };
    }

    return { ok: false, error: 'Không thể tải dữ liệu ảnh' };
  }

  // ==================== CHỌN & XÁC THỰC QUYỀN GHI THƯ MỤC ====================
  async function pickRootDirectory() {
    if (typeof window.showDirectoryPicker !== 'function') {
      state.settings.saveMode = 'downloads';
      persistSettings();
      renderFolderBar();
      alert('Trình duyệt hiện tại không hỗ trợ chọn thư mục tùy ý. Tool đã chuyển sang lưu tự động vào thư mục Downloads\\Zalo_Anh.');
      return null;
    }
    try {
      const handle = await window.showDirectoryPicker({
        id: 'zalo_photo_root',
        mode: 'readwrite'
      });
      if (handle) {
        state.rootDirHandle = handle;
        state.settings.saveMode = 'picker';
        persistSettings();
        await saveRootDirHandle(handle);
        renderFolderBar();
        return handle;
      }
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        console.warn('[ZFT] Lỗi chọn thư mục:', err);
      }
    }
    return null;
  }

  async function ensureWritableRootDir() {
    if (state.settings.saveMode === 'downloads') {
      return { mode: 'downloads', handle: null };
    }

    if (!state.rootDirHandle) {
      const picked = await pickRootDirectory();
      if (!picked) return null;
    }

    try {
      let perm = await state.rootDirHandle.queryPermission({ mode: 'readwrite' });
      if (perm !== 'granted') {
        perm = await state.rootDirHandle.requestPermission({ mode: 'readwrite' });
      }
      if (perm === 'granted') {
        return { mode: 'picker', handle: state.rootDirHandle };
      }
    } catch (_) {
      const repicked = await pickRootDirectory();
      if (repicked) return { mode: 'picker', handle: repicked };
    }
    return null;
  }

  // ==================== GHI CỤM ẢNH VÀO ĐÚNG THƯ MỤC ====================
  async function resolveTargetSubfolder(parentDirHandle, desiredFolderName) {
    if (state.settings.duplicateFolderMode === 'merge') {
      const sub = await parentDirHandle.getDirectoryHandle(desiredFolderName, { create: true });
      return { subDir: sub, finalFolderName: desiredFolderName };
    }

    // Chế độ tạo thư mục mới nếu đã tồn tại (VD: 330-14 (2))
    let candidate = desiredFolderName;
    let suffix = 2;
    while (suffix < 200) {
      try {
        await parentDirHandle.getDirectoryHandle(candidate, { create: false });
        candidate = `${desiredFolderName} (${suffix++})`;
      } catch (_) {
        // Thư mục chưa tồn tại -> tạo mới
        const sub = await parentDirHandle.getDirectoryHandle(candidate, { create: true });
        return { subDir: sub, finalFolderName: candidate };
      }
    }
    const fallback = await parentDirHandle.getDirectoryHandle(candidate, { create: true });
    return { subDir: fallback, finalFolderName: candidate };
  }

  function getActiveMediaItems(group) {
    return (group.photos || []).filter((p) => {
      if (group.removedPhotoKeys && group.removedPhotoKeys.has(p.stableKey)) return false;
      if (!state.settings.includeVideos && p.mediaType === 'video') return false;
      return true;
    });
  }

  function formatMediaSummary(items) {
    let imgCount = 0;
    let vidCount = 0;
    for (const it of items) {
      if (it.mediaType === 'video') vidCount++;
      else imgCount++;
    }
    if (imgCount > 0 && vidCount > 0) return `${imgCount} ảnh + ${vidCount} video`;
    if (vidCount > 0) return `${vidCount} video`;
    return `${imgCount} ảnh`;
  }

  async function saveGroupImages(group, rootTarget, onPhotoProgress) {
    const cleanFolder = sanitizeFolderName(group.folderName || group.rawText, false);
    const cleanSender = sanitizeFolderName(state.chatName || 'Zalo_Chat', true);
    const activePhotos = getActiveMediaItems(group);

    if (activePhotos.length === 0) {
      return { ok: false, saved: 0, skipped: 0, folderName: cleanFolder, error: 'Không có ảnh/video nào trong mục này' };
    }

    // Chế độ 1: Ghi trực tiếp vào ổ đĩa bất kỳ đã chọn (File System Access API — không hộp thoại hỏi lưu, chống trùng SHA-256)
    if (rootTarget.mode === 'picker' && rootTarget.handle) {
      let baseDir = rootTarget.handle;
      if (state.settings.groupBySender && cleanSender) {
        baseDir = await baseDir.getDirectoryHandle(cleanSender, { create: true });
      }

      const { subDir, finalFolderName } = await resolveTargetSubfolder(baseDir, cleanFolder);

      // Đọc danh sách file & mã SHA-256 sẵn có trong thư mục để chống tải trùng và đánh số nối tiếp mượt mà
      const existingNames = new Set();
      const existingHashes = new Set();
      try {
        for await (const [entryName, entryHandle] of subDir.entries()) {
          if (entryHandle.kind === 'file') {
            existingNames.add(entryName.toLowerCase());
            try {
              const f = await entryHandle.getFile();
              if (f.size > 0 && f.size < 80 * 1024 * 1024) {
                const h = await sha256Hex(new Uint8Array(await f.arrayBuffer()));
                existingHashes.add(h);
              }
            } catch (_) {}
          }
        }
      } catch (_) {}

      let saved = 0;
      let skipped = 0;
      let nextImgSeq = 1;
      let nextVidSeq = 1;

      for (let i = 0; i < activePhotos.length; i++) {
        const mediaItem = activePhotos[i];
        if (onPhotoProgress) onPhotoProgress(i + 1, activePhotos.length, finalFolderName);
        const dl = await downloadSinglePhotoBytes(mediaItem);
        if (!dl.ok || !dl.bytes) continue;

        const hash = await sha256Hex(dl.bytes);
        if (existingHashes.has(hash)) {
          skipped++;
          continue;
        }

        const isVid = Boolean(dl.isVideo || mediaItem.mediaType === 'video');
        const ext = dl.ext || (isVid ? 'mp4' : 'jpg');
        let fileName = '';
        if (isVid) {
          while (nextVidSeq < 9999) {
            const numStr = String(nextVidSeq).padStart(2, '0');
            const candidateName = `${finalFolderName}_video_${numStr}.${ext}`;
            nextVidSeq++;
            if (!existingNames.has(candidateName.toLowerCase())) {
              fileName = candidateName;
              break;
            }
          }
        } else {
          while (nextImgSeq < 9999) {
            const numStr = String(nextImgSeq).padStart(2, '0');
            const candidateName = `${finalFolderName}_${numStr}.${ext}`;
            nextImgSeq++;
            if (!existingNames.has(candidateName.toLowerCase())) {
              fileName = candidateName;
              break;
            }
          }
        }
        if (!fileName) fileName = `${finalFolderName}_${Date.now()}.${ext}`;

        const fileHandle = await subDir.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(dl.bytes);
        await writable.close();

        existingNames.add(fileName.toLowerCase());
        existingHashes.add(hash);
        saved++;
      }

      markGroupDownloaded(group.groupId, finalFolderName, saved + skipped);
      return { ok: true, saved, skipped, folderName: finalFolderName };
    }

    // Chế độ 2: Lưu qua chrome.downloads vào Downloads\Zalo_Anh\<Tên_Thư_Mục>\
    let saved = 0;
    let imgSeq = 1;
    let vidSeq = 1;
    for (let i = 0; i < activePhotos.length; i++) {
      const mediaItem = activePhotos[i];
      if (onPhotoProgress) onPhotoProgress(i + 1, activePhotos.length, cleanFolder);
      const dl = await downloadSinglePhotoBytes(mediaItem);
      if (!dl.ok || !dl.base64) continue;

      const isVid = Boolean(dl.isVideo || mediaItem.mediaType === 'video');
      const ext = dl.ext || (isVid ? 'mp4' : 'jpg');
      const baseFile = isVid
        ? `${cleanFolder}_video_${String(vidSeq++).padStart(2, '0')}.${ext}`
        : `${cleanFolder}_${String(imgSeq++).padStart(2, '0')}.${ext}`;
      const relParts = ['Zalo_Anh'];
      if (state.settings.groupBySender && cleanSender) relParts.push(cleanSender);
      relParts.push(cleanFolder, baseFile);
      const filename = relParts.join('/');
      const dataUrl = `data:${dl.mime || (isVid ? 'video/mp4' : 'image/jpeg')};base64,${dl.base64}`;

      const res = await sendBgMessage({
        type: 'ZFT_CHROME_DOWNLOAD',
        url: dataUrl,
        filename
      });
      if (res && res.ok) saved++;
    }

    markGroupDownloaded(group.groupId, cleanFolder, saved);
    return { ok: saved > 0, saved, skipped: 0, folderName: cleanFolder };
  }

  // ==================== QUÉT & ĐỒNG BỘ DANH SÁCH NHÓM ====================
  function isUserEditingInDrawer() {
    const el = document.activeElement;
    if (!el || !(el instanceof HTMLElement)) return false;
    return Boolean(el.closest('#zft-root-container') && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT'));
  }

  function computeGroupsSignature(groups, unpaired) {
    const gSig = (groups || [])
      .map((g) => `${g.groupId}:${(g.photos || []).length}`)
      .join('|');
    const uSig = (unpaired || []).map((p) => p.stableKey).join(',');
    return `${state.chatName}##${gSig}##${uSig}`;
  }

  function mergeScannedData(scanData, isSilentAutoScan = false) {
    if (!scanData) return;
    // Tuyệt đối không vẽ lại danh sách khi người dùng đang gõ sửa tên thư mục!
    if (isSilentAutoScan && isUserEditingInDrawer()) return;

    state.chatName = scanData.chatName || 'Zalo_Chat';

    // Giữ lại tên thư mục người dùng vừa chỉnh tay hoặc trạng thái tick chọn nếu groupId trùng
    const prevById = new Map(state.groups.map((g) => [g.groupId, g]));

    state.groups = (scanData.groups || []).map((g) => {
      const prev = prevById.get(g.groupId);
      const customSaved = state.customNamesByGroupId.get(g.groupId);
      const defaultCleanName = sanitizeFolderName(g.rawText, state.settings.firstLineOnly);
      const alreadyDone = Boolean(state.downloadedMap[g.groupId]);
      return {
        groupId: g.groupId,
        rawText: g.rawText,
        folderName: customSaved || (prev && prev.userEditedName ? prev.folderName : defaultCleanName),
        userEditedName: Boolean(customSaved || (prev && prev.userEditedName)),
        labelUid: g.labelUid,
        photos: g.photos || [],
        removedPhotoKeys: prev ? prev.removedPhotoKeys : new Set(),
        selected: prev ? prev.selected : !alreadyDone
      };
    });

    state.unpairedBottomPhotos = scanData.unpairedBottomPhotos || [];

    updateFabBadge();
    injectInlineButtonsInChat();

    if (state.isOpen) {
      const nextSig = computeGroupsSignature(state.groups, state.unpairedBottomPhotos);
      if (!isSilentAutoScan || nextSig !== state.lastRenderedListSig) {
        state.lastRenderedListSig = nextSig;
        renderDrawerContent();
      }
    }
  }

  async function scanVisibleMessages(silent = false) {
    if (state.isBusy) return;
    if (silent && isUserEditingInDrawer()) return;
    if (!silent) setStatus('🔍 Đang quét tin nhắn ảnh & tên thư mục bên dưới...', 40);
    const res = await callPageBridge('SCAN_VISIBLE', {}, 12000);
    if (res && res.ok && res.data) {
      mergeScannedData(res.data, silent);
      if (!silent) {
        hideStatus();
      }
    } else if (!silent) {
      setStatus(`⚠️ Chưa đọc được khung chat: ${(res && res.error) || 'Hãy mở 1 cuộc trò chuyện Zalo'}`, 0);
    }
  }

  async function runAutoScrollHistoryScan() {
    if (state.isBusy) return;
    state.isBusy = true;
    renderToolbarState();
    setStatus('⬆️ Đang tự động cuộn lên nạp tin nhắn cũ...', 10);

    try {
      const pagesUp = Number(state.settings.scrollPages) || 10;
      const res = await callPageBridge('AUTO_SCROLL_SCAN', { pagesUp }, 180000);
      if (res && res.ok && res.data) {
        mergeScannedData(res.data);
        setStatus(`✅ Đã gom xong ${state.groups.length} thư mục ảnh từ lịch sử trò chuyện!`, 100);
        setTimeout(() => {
          if (!state.isBusy) hideStatus();
        }, 3500);
      } else {
        setStatus(`⚠️ Lỗi quét lịch sử: ${(res && res.error) || 'Không xác định'}`, 0);
      }
    } finally {
      state.isBusy = false;
      renderToolbarState();
      renderDrawerContent();
    }
  }

  // ==================== NÚT TẢI NHANH 1 CHẠM NGAY TRÊN BONG BÓNG CHAT ZALO ====================
  function injectInlineButtonsInChat() {
    // Xóa nút cũ không còn khớp
    const activeLabelUids = new Set(state.groups.map((g) => g.labelUid).filter(Boolean));
    document.querySelectorAll('.zft-inline-wrap[data-for-label]').forEach((el) => {
      const uid = el.getAttribute('data-for-label');
      if (!activeLabelUids.has(uid)) el.remove();
    });

    for (const group of state.groups) {
      if (!group.labelUid) continue;
      const rowEl = document.querySelector(`[data-zft-lbl="${group.labelUid}"]`);
      if (!rowEl) continue;

      const hostCard = rowEl.querySelector('.card') || rowEl.closest('.card') || rowEl;
      let wrap = hostCard.querySelector(`.zft-inline-wrap[data-for-label="${group.labelUid}"]`);
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.className = 'zft-inline-wrap';
        wrap.setAttribute('data-zft-ui', '1');
        wrap.setAttribute('data-for-label', group.labelUid);
        hostCard.appendChild(wrap);
      }

      const activeItems = getActiveMediaItems(group);
      const summaryText = formatMediaSummary(activeItems);
      const isDone = Boolean(state.downloadedMap[group.groupId]);

      let btn = wrap.querySelector('.zft-inline-btn');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'zft-inline-btn';
        btn.setAttribute('data-zft-ui', '1');
        wrap.appendChild(btn);
      }

      btn.classList.toggle('is-done', isDone);
      const labelText = isDone
        ? `✅ Đã lưu "${group.folderName}" (${summaryText})`
        : `📁 Tải vào "${group.folderName}" (${summaryText})`;
      if (btn.textContent !== labelText && !btn.classList.contains('is-busy')) {
        btn.textContent = labelText;
      }

      btn.onclick = async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (state.isBusy || btn.classList.contains('is-busy')) return;

        const rootTarget = await ensureWritableRootDir();
        if (!rootTarget) return;

        btn.classList.add('is-busy');
        btn.textContent = `⏳ Đang lưu "${group.folderName}"...`;
        try {
          const res = await saveGroupImages(group, rootTarget, (cur, total) => {
            btn.textContent = `⏳ Đang tải ${cur}/${total} ảnh -> "${group.folderName}"...`;
          });
          if (res.ok) {
            group.selected = false;
            btn.classList.remove('is-busy');
            btn.classList.add('is-done');
            const detailNote =
              res.skipped > 0 ? `${res.saved} mới, bỏ qua ${res.skipped} trùng` : `${res.saved} ảnh`;
            btn.textContent = `✅ Đã lưu "${res.folderName}" (${detailNote})`;
            if (state.isOpen) renderDrawerContent();
          } else {
            btn.classList.remove('is-busy');
            btn.textContent = `⚠️ Lỗi tải "${group.folderName}" — Bấm thử lại`;
          }
        } catch (err) {
          btn.classList.remove('is-busy');
          btn.textContent = `⚠️ Lỗi: ${err && err.message ? err.message : 'Thử lại'}`;
        }
      };
    }
  }

  // ==================== TẢI HÀNG LOẠT TẤT CẢ MỤC ĐÃ CHỌN ====================
  async function downloadAllSelectedGroups() {
    if (state.isBusy) return;
    const selectedGroups = state.groups.filter(
      (g) =>
        g.selected &&
        g.photos.some((p) => !(g.removedPhotoKeys && g.removedPhotoKeys.has(p.stableKey)))
    );
    if (selectedGroups.length === 0) {
      alert('Chưa có thư mục nào được tích chọn để tải!');
      return;
    }

    const rootTarget = await ensureWritableRootDir();
    if (!rootTarget) return;

    state.isBusy = true;
    renderToolbarState();

    const totalPhotos = selectedGroups.reduce(
      (sum, g) =>
        sum + g.photos.filter((p) => !(g.removedPhotoKeys && g.removedPhotoKeys.has(p.stableKey))).length,
      0
    );
    let processedPhotos = 0;
    let totalSaved = 0;
    let totalSkipped = 0;
    let doneFolders = 0;

    try {
      for (let gi = 0; gi < selectedGroups.length; gi++) {
        const group = selectedGroups[gi];
        const res = await saveGroupImages(group, rootTarget, (curInGroup, totalInGroup, folderLabel) => {
          const pct = Math.min(99, Math.round(((processedPhotos + curInGroup) / Math.max(1, totalPhotos)) * 100));
          setStatus(
            `⬇️ Thư mục [${gi + 1}/${selectedGroups.length}] "${folderLabel}" — Ảnh ${curInGroup}/${totalInGroup}`,
            pct
          );
        });

        const groupPhotoCount = group.photos.filter(
          (p) => !(gHasRemoved(group, p.stableKey))
        ).length;
        processedPhotos += groupPhotoCount;

        if (res.ok) {
          doneFolders++;
          totalSaved += res.saved;
          totalSkipped += res.skipped;
          group.selected = false;
        }
        injectInlineButtonsInChat();
        renderListOnly();
      }

      const skipMsg = totalSkipped > 0 ? ` (bỏ qua ${totalSkipped} ảnh đã có sẵn)` : '';
      setStatus(
        `🎉 Hoàn tất! Đã lưu ${totalSaved} ảnh HD vào ${doneFolders} thư mục${skipMsg}.`,
        100
      );
    } catch (err) {
      setStatus(`⚠️ Có lỗi khi tải: ${err && err.message ? err.message : String(err)}`, 0);
    } finally {
      state.isBusy = false;
      renderToolbarState();
      renderDrawerContent();
    }
  }

  function gHasRemoved(group, key) {
    return Boolean(group.removedPhotoKeys && group.removedPhotoKeys.has(key));
  }

  // ==================== XÂY DỰNG GIAO DIỆN DRAWER & NÚT NỔI ====================
  let fabEl = null;
  let drawerEl = null;
  let optionsOpen = false;

  function buildUi() {
    if (document.getElementById('zft-root-container')) return;

    const container = document.createElement('div');
    container.id = 'zft-root-container';
    container.setAttribute('data-zft-ui', '1');
    container.setAttribute('data-zft-theme', state.settings.theme || 'zalo-blue');

    // Nút nổi mở nhanh
    fabEl = document.createElement('button');
    fabEl.type = 'button';
    fabEl.className = 'zft-fab';
    fabEl.setAttribute('data-zft-ui', '1');
    fabEl.title = 'Mở công cụ Tải ảnh Zalo & Tự xếp vào thư mục theo tên bên dưới ảnh';
    fabEl.innerHTML = `
      <span>🗂️ Tải Ảnh Xếp Thư Mục</span>
      <span class="zft-fab__badge" id="zft-fab-count">0</span>
    `;
    fabEl.addEventListener('click', () => toggleDrawer());

    // Bảng điều khiển trượt
    drawerEl = document.createElement('div');
    drawerEl.className = 'zft-drawer is-hidden';
    drawerEl.setAttribute('data-zft-ui', '1');
    const appVer = (chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version) || '1.3.0';
    drawerEl.innerHTML = `
      <canvas class="zft-snow-canvas" id="zft-snow-canvas"></canvas>
      <div class="zft-header">
        <div class="zft-header__title">
          <span class="zft-header__dev">Người phát triển tool: Thế Long • v${appVer}</span>
          <strong>🗂️ Tải Ảnh Zalo Xếp Thư Mục</strong>
          <span class="zft-header__sub" id="zft-chat-subtitle">Tự lấy tên viết ngay dưới cụm ảnh làm tên thư mục</span>
        </div>
        <div class="zft-header__actions">
          <button type="button" class="zft-close-btn is-snow-on" id="zft-btn-snow" title="Bật / Tắt hiệu ứng tuyết rơi 3D">❄️</button>
          <button type="button" class="zft-close-btn" id="zft-btn-update" title="Kiểm tra cập nhật từ GitHub & Nạp lại tool">
            🔄<span class="zft-update-dot" id="zft-update-dot"></span>
          </button>
          <button type="button" class="zft-close-btn" id="zft-btn-theme" title="Thay đổi giao diện 3D màu sắc">🎨</button>
          <button type="button" class="zft-close-btn" id="zft-btn-close" title="Thu gọn">✕</button>
        </div>
      </div>

      <div class="zft-vip-greeting" id="zft-vip-greeting">
        <span>☕</span>
        <span>Chúc Anh Trường đẹp trai một ngày làm việc vui vẻ</span>
        <span>✨</span>
      </div>

      <div class="zft-update-bar is-hidden" id="zft-update-bar">
        <div class="zft-update-bar__row">
          <strong id="zft-update-title">Đang kiểm tra bản mới từ GitHub...</strong>
          <button type="button" class="zft-btn" id="zft-btn-update-hide" style="padding:2px 7px;font-size:11px;">Ẩn</button>
        </div>
        <div class="zft-update-bar__note" id="zft-update-note"></div>
        <div class="zft-update-bar__actions">
          <button type="button" class="zft-btn zft-btn--primary" id="zft-btn-do-update" style="display:none;">⬇️ Tải bản mới (GitHub)</button>
          <button type="button" class="zft-btn zft-btn--success" id="zft-btn-reload-ext" title="Nạp lại Extension ngay không cần mở chrome://extensions">↻ Nạp lại Tool ngay</button>
        </div>
      </div>

      <div class="zft-theme-bar is-hidden" id="zft-theme-bar">
        <span>🎨 Giao diện 3D:</span>
        <div class="zft-theme-swatches">
          <button type="button" class="zft-swatch" data-theme="vip-cafe" title="☕ VIP Cafe Sang Trọng (Anh Trường)" style="background:linear-gradient(135deg,#3b2316,#d4a359);"></button>
          <button type="button" class="zft-swatch" data-theme="winter-3d" title="Mùa Đông 3D Cực Quang (Winter 3D)" style="background:linear-gradient(135deg,#0b1d3a,#0ea5e9);"></button>
          <button type="button" class="zft-swatch" data-theme="zalo-blue" title="Xanh Zalo 3D (Sáng)" style="background:linear-gradient(135deg,#0068ff,#004fc4);"></button>
          <button type="button" class="zft-swatch" data-theme="dark-pro" title="Chế độ Tối 3D (Dark Mode)" style="background:linear-gradient(135deg,#0f172a,#334155);"></button>
          <button type="button" class="zft-swatch" data-theme="emerald" title="Xanh Ngọc 3D (Emerald)" style="background:linear-gradient(135deg,#10b981,#047857);"></button>
          <button type="button" class="zft-swatch" data-theme="purple" title="Tím Hiện Đại 3D (Royal)" style="background:linear-gradient(135deg,#7c3aed,#4c1d95);"></button>
          <button type="button" class="zft-swatch" data-theme="sunset" title="Cam Năng Động 3D (Sunset)" style="background:linear-gradient(135deg,#f97316,#c2410c);"></button>
        </div>
      </div>

      <div class="zft-config">
        <div class="zft-folder-bar">
          <div class="zft-folder-info">
            <div class="zft-folder-label">Nơi tự tạo thư mục & lưu ảnh:</div>
            <div class="zft-folder-name" id="zft-root-folder-label">Chưa chọn (Bấm Chọn thư mục ổ C:, D:...)</div>
          </div>
          <button type="button" class="zft-btn zft-btn--primary" id="zft-btn-pick-dir">📂 Chọn thư mục</button>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span class="zft-options-toggle" id="zft-toggle-options">⚙️ Tùy chọn nâng cao ▾</span>
          <div style="display:flex;align-items:center;gap:10px;">
            <label class="zft-check-row" style="font-size:11.5px;" title="Tải kèm các video MP4 gửi chung với cụm ảnh vào cùng thư mục">
              <input type="checkbox" id="zft-opt-video" checked />
              <span>Kèm Video</span>
            </label>
            <label class="zft-check-row" style="font-size:11.5px;" title="Tự bóc link gốc oriUrl/hdUrl hoặc mở ảnh HD thật để chữ trên tem linh kiện rõ nét nhất">
              <input type="checkbox" id="zft-opt-hd" checked />
              <span>Ảnh HD</span>
            </label>
          </div>
        </div>

        <div class="zft-options-grid is-hidden" id="zft-options-box">
          <label class="zft-check-row">
            <input type="checkbox" id="zft-opt-firstline" checked />
            <span>Chỉ lấy dòng đầu làm tên thư mục (nếu tin nhắn có nhiều dòng)</span>
          </label>
          <label class="zft-check-row">
            <input type="checkbox" id="zft-opt-sender" />
            <span>Tạo thêm thư mục cha theo tên người gửi (VD: A Trường 24h\\330-14)</span>
          </label>
          <div class="zft-select-row">
            <span>Khi trùng tên thư mục đã có:</span>
            <select class="zft-select" id="zft-opt-dup">
              <option value="merge">Gộp vào & chống trùng ảnh cũ</option>
              <option value="new_index">Tạo thư mục mới (330-14 (2))</option>
            </select>
          </div>
          <div class="zft-select-row">
            <span>Giao diện 3D màu sắc:</span>
            <select class="zft-select" id="zft-opt-theme">
              <option value="vip-cafe">☕ VIP Cafe Sang Trọng (Anh Trường)</option>
              <option value="winter-3d">❄️ Mùa Đông 3D Cực Quang</option>
              <option value="zalo-blue">Xanh Zalo 3D (Sáng)</option>
              <option value="dark-pro">Tối Chuyên Nghiệp 3D</option>
              <option value="emerald">Xanh Ngọc 3D (Emerald)</option>
              <option value="purple">Tím Hiện Đại 3D (Royal)</option>
              <option value="sunset">Cam Năng Động 3D (Sunset)</option>
            </select>
          </div>
          <div class="zft-select-row">
            <span>Chế độ lưu file:</span>
            <select class="zft-select" id="zft-opt-savemode">
              <option value="picker">Thư mục tự chọn (ổ C:, D:, E:...)</option>
              <option value="downloads">Thư mục Downloads\\Zalo_Anh</option>
            </select>
          </div>
        </div>
      </div>

      <div class="zft-toolbar">
        <div class="zft-toolbar__left">
          <button type="button" class="zft-btn" id="zft-btn-scan" title="Quét các tin nhắn đang hiển thị">🔄 Quét hiện tại</button>
          <button type="button" class="zft-btn" id="zft-btn-scroll-scan" title="Tự cuộn ngược lên để gom nhiều cụm ảnh cũ rồi quét từ trên xuống">⬆️ Cuộn gom tin cũ</button>
          <select class="zft-select" id="zft-opt-pages" title="Số màn hình cuộn ngược lên">
            <option value="5">5 trang</option>
            <option value="10" selected>10 trang</option>
            <option value="25">25 trang</option>
            <option value="50">50 trang</option>
          </select>
        </div>
      </div>

      <div class="zft-status is-hidden" id="zft-status-box">
        <div id="zft-status-text">Sẵn sàng</div>
        <div class="zft-progress-track"><div class="zft-progress-bar" id="zft-progress-bar"></div></div>
      </div>

      <div class="zft-list" id="zft-group-list"></div>

      <div class="zft-footer">
        <button type="button" class="zft-btn" id="zft-btn-select-all" title="Chọn hoặc bỏ chọn tất cả">☑️ Chọn tất</button>
        <button type="button" class="zft-btn zft-btn--success zft-footer__main-btn" id="zft-btn-download-all">
          ⬇️ Tải & Tự Tạo Thư Mục (0)
        </button>
      </div>
    `;

    container.appendChild(fabEl);
    container.appendChild(drawerEl);
    document.body.appendChild(container);

    bindDrawerEvents();
    syncInputsWithSettings();
    renderFolderBar();
  }

  // ==================== ENGINE TUYẾT RƠI 3D ĐA TẦNG CHIỀU SÂU ====================
  let snowRafId = null;
  let snowFlakes = [];

  function initSnowflakes(w, h) {
    const count = 46;
    snowFlakes = [];
    for (let i = 0; i < count; i++) {
      // z: 0.35 (xa, nhỏ, chậm) -> 1.0 (gần, to, sáng, nhanh hơn)
      const z = 0.35 + Math.random() * 0.65;
      snowFlakes.push({
        x: Math.random() * w,
        y: Math.random() * h,
        z,
        r: 1.2 + z * 2.4,
        speedY: 0.35 + z * 0.95,
        swayAmp: 0.25 + z * 0.55,
        swayPhase: Math.random() * Math.PI * 2,
        swayFreq: 0.012 + Math.random() * 0.015,
        opacity: 0.35 + z * 0.55
      });
    }
  }

  function stopSnowAnimation() {
    if (snowRafId) {
      cancelAnimationFrame(snowRafId);
      snowRafId = null;
    }
  }

  function startSnowAnimation() {
    stopSnowAnimation();
    const canvas = document.getElementById('zft-snow-canvas');
    if (!canvas || !state.isOpen || state.settings.snowEnabled === false) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    function syncSize() {
      const rect = drawerEl ? drawerEl.getBoundingClientRect() : { width: 420, height: 680 };
      const w = Math.max(300, Math.floor(rect.width));
      const h = Math.max(400, Math.floor(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        initSnowflakes(w, h);
      }
    }

    syncSize();
    if (snowFlakes.length === 0) initSnowflakes(canvas.width, canvas.height);

    function frame() {
      if (!state.isOpen || state.settings.snowEnabled === false) {
        stopSnowAnimation();
        return;
      }
      if (document.hidden) {
        snowRafId = requestAnimationFrame(frame);
        return;
      }
      syncSize();
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const isVipCafe = state.settings.theme === 'vip-cafe';
      const isDarkTheme = state.settings.theme === 'dark-pro' || state.settings.theme === 'winter-3d';

      for (let i = 0; i < snowFlakes.length; i++) {
        const f = snowFlakes[i];
        f.y += f.speedY;
        f.swayPhase += f.swayFreq;
        f.x += Math.sin(f.swayPhase) * f.swayAmp;

        if (f.y > h + 8) {
          f.y = -8;
          f.x = Math.random() * w;
        }
        if (f.x > w + 8) f.x = -8;
        if (f.x < -8) f.x = w + 8;

        ctx.save();
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        if (isVipCafe) {
          // Hạt tuyết ánh kem vàng champagne lung linh cực sang trọng trên nền Cafe
          ctx.fillStyle = `rgba(255, 244, 214, ${f.opacity.toFixed(2)})`;
          ctx.shadowColor = 'rgba(212, 163, 89, 0.9)';
          ctx.shadowBlur = f.r * 2.6;
        } else if (isDarkTheme) {
          ctx.fillStyle = `rgba(255, 255, 255, ${f.opacity.toFixed(2)})`;
          ctx.shadowColor = 'rgba(186, 230, 253, 0.85)';
          ctx.shadowBlur = f.r * 2.4;
        } else {
          // Trên nền sáng: tuyết trắng viền ánh xanh băng dịu để vẫn nổi lung linh 3D
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.95, f.opacity + 0.15).toFixed(2)})`;
          ctx.shadowColor = 'rgba(56, 189, 248, 0.72)';
          ctx.shadowBlur = f.r * 2.6;
        }
        ctx.fill();
        ctx.restore();
      }

      snowRafId = requestAnimationFrame(frame);
    }

    snowRafId = requestAnimationFrame(frame);
  }

  function applySnowSetting(enabled) {
    state.settings.snowEnabled = Boolean(enabled);
    const canvas = document.getElementById('zft-snow-canvas');
    const btn = document.getElementById('zft-btn-snow');
    if (canvas) canvas.classList.toggle('is-hidden', !state.settings.snowEnabled);
    if (btn) btn.classList.toggle('is-snow-on', state.settings.snowEnabled);
    if (state.settings.snowEnabled && state.isOpen) {
      startSnowAnimation();
    } else {
      stopSnowAnimation();
    }
  }

  function applyTheme(themeId) {
    const valid = ['vip-cafe', 'winter-3d', 'zalo-blue', 'dark-pro', 'emerald', 'purple', 'sunset'];
    const chosen = valid.includes(themeId) ? themeId : 'vip-cafe';
    state.settings.theme = chosen;
    const root = document.getElementById('zft-root-container');
    if (root) root.setAttribute('data-zft-theme', chosen);
    const sel = document.getElementById('zft-opt-theme');
    if (sel) sel.value = chosen;
    document.querySelectorAll('.zft-swatch').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-theme') === chosen);
    });
  }

  let lastUpdateInfo = null;
  let checkedUpdateOnce = false;

  async function runGithubUpdateCheck(showPanel = true) {
    const bar = document.getElementById('zft-update-bar');
    const titleEl = document.getElementById('zft-update-title');
    const noteEl = document.getElementById('zft-update-note');
    const dlBtn = document.getElementById('zft-btn-do-update');
    const dot = document.getElementById('zft-update-dot');
    if (!bar || !titleEl || !noteEl || !dlBtn) return;

    if (showPanel) {
      bar.classList.remove('is-hidden');
      titleEl.textContent = '⏳ Đang kiểm tra bản mới trên GitHub...';
      noteEl.textContent = 'Kho: thelong1721-stack/zalo-photo-folder-tool';
      dlBtn.style.display = 'none';
    }

    const res = await sendBgMessage({ type: 'ZFT_CHECK_GITHUB_UPDATE' });
    lastUpdateInfo = res;

    if (!res || !res.ok) {
      if (showPanel) {
        titleEl.textContent = '⚠️ Chưa kiểm tra được GitHub';
        noteEl.textContent = `Chi tiết: ${(res && res.error) || 'Mất kết nối mạng'}. Anh vẫn có thể bấm "Nạp lại Tool ngay" nếu đã cập nhật file trên máy.`;
      }
      return;
    }

    if (res.hasUpdate) {
      if (dot) dot.classList.add('is-visible');
      bar.classList.remove('is-hidden');
      titleEl.textContent = `🆕 Có bản cập nhật mới: v${res.remoteVersion} (hiện tại v${res.currentVersion})`;
      noteEl.textContent = res.changelog || 'Bấm "Tải bản mới (GitHub)" để tải gói cập nhật về máy.';
      dlBtn.style.display = 'inline-flex';
      dlBtn.textContent = `⬇️ Tải bản v${res.remoteVersion} (GitHub)`;
    } else {
      if (dot) dot.classList.remove('is-visible');
      if (showPanel) {
        titleEl.textContent = `✅ Đang dùng phiên bản mới nhất (v${res.currentVersion})`;
        noteEl.textContent = 'Nếu anh vừa cập nhật file mới trên máy, bấm "Nạp lại Tool ngay" để áp dụng tức thì mà không cần vào chrome://extensions.';
        dlBtn.style.display = 'none';
      }
    }
  }

  function bindDrawerEvents() {
    document.getElementById('zft-btn-close').addEventListener('click', () => toggleDrawer(false));
    document.getElementById('zft-btn-snow').addEventListener('click', () => {
      applySnowSetting(!state.settings.snowEnabled);
      persistSettings();
    });
    document.getElementById('zft-btn-update').addEventListener('click', () => runGithubUpdateCheck(true));
    document.getElementById('zft-btn-update-hide').addEventListener('click', () => {
      const bar = document.getElementById('zft-update-bar');
      if (bar) bar.classList.add('is-hidden');
    });
    document.getElementById('zft-btn-do-update').addEventListener('click', async () => {
      const zipUrl = (lastUpdateInfo && lastUpdateInfo.zipUrl) || 'https://github.com/thelong1721-stack/zalo-photo-folder-tool/archive/refs/heads/main.zip';
      const ver = (lastUpdateInfo && lastUpdateInfo.remoteVersion) || 'moi';
      const noteEl = document.getElementById('zft-update-note');
      if (noteEl) noteEl.textContent = `⬇️ Đang tải gói v${ver} từ GitHub vào thư mục Downloads... Sau khi tải xong, giải nén và chạy CAI_DAT_1_CHAM.bat (hoặc chạy CAP_NHAT_GITHUB.bat).`;
      await sendBgMessage({
        type: 'ZFT_CHROME_DOWNLOAD',
        url: zipUrl,
        filename: `Zalo_Tai_Anh_v${ver}.zip`
      });
    });
    document.getElementById('zft-btn-reload-ext').addEventListener('click', async () => {
      const titleEl = document.getElementById('zft-update-title');
      if (titleEl) titleEl.textContent = '🔄 Đang nạp lại Extension & tải lại Zalo...';
      await sendBgMessage({ type: 'ZFT_RELOAD_EXTENSION' });
      setTimeout(() => {
        window.location.reload();
      }, 950);
    });
    document.getElementById('zft-btn-theme').addEventListener('click', () => {
      const bar = document.getElementById('zft-theme-bar');
      if (bar) bar.classList.toggle('is-hidden');
    });
    document.querySelectorAll('.zft-swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyTheme(btn.getAttribute('data-theme'));
        persistSettings();
      });
    });
    document.getElementById('zft-opt-theme').addEventListener('change', (e) => {
      applyTheme(e.target.value);
      persistSettings();
    });
    document.getElementById('zft-btn-pick-dir').addEventListener('click', () => pickRootDirectory());

    document.getElementById('zft-toggle-options').addEventListener('click', () => {
      optionsOpen = !optionsOpen;
      document.getElementById('zft-options-box').classList.toggle('is-hidden', !optionsOpen);
      document.getElementById('zft-toggle-options').textContent = optionsOpen
        ? '⚙️ Ẩn tùy chọn nâng cao ▴'
        : '⚙️ Tùy chọn nâng cao ▾';
    });

    document.getElementById('zft-opt-video').addEventListener('change', (e) => {
      state.settings.includeVideos = e.target.checked;
      persistSettings();
      injectInlineButtonsInChat();
      renderDrawerContent();
    });

    document.getElementById('zft-opt-hd').addEventListener('change', (e) => {
      state.settings.preferFullHd = e.target.checked;
      persistSettings();
    });

    document.getElementById('zft-opt-firstline').addEventListener('change', (e) => {
      state.settings.firstLineOnly = e.target.checked;
      persistSettings();
      // Cập nhật lại các tên thư mục chưa bị sửa tay
      state.groups.forEach((g) => {
        if (!g.userEditedName) {
          g.folderName = sanitizeFolderName(g.rawText, state.settings.firstLineOnly);
        }
      });
      injectInlineButtonsInChat();
      renderDrawerContent();
    });

    document.getElementById('zft-opt-sender').addEventListener('change', (e) => {
      state.settings.groupBySender = e.target.checked;
      persistSettings();
    });

    document.getElementById('zft-opt-dup').addEventListener('change', (e) => {
      state.settings.duplicateFolderMode = e.target.value;
      persistSettings();
    });

    document.getElementById('zft-opt-savemode').addEventListener('change', (e) => {
      state.settings.saveMode = e.target.value;
      persistSettings();
      renderFolderBar();
    });

    document.getElementById('zft-opt-pages').addEventListener('change', (e) => {
      state.settings.scrollPages = Number(e.target.value) || 10;
      persistSettings();
    });

    document.getElementById('zft-btn-scan').addEventListener('click', () => scanVisibleMessages(false));
    document.getElementById('zft-btn-scroll-scan').addEventListener('click', () => runAutoScrollHistoryScan());

    document.getElementById('zft-btn-select-all').addEventListener('click', () => {
      const anyUnselected = state.groups.some((g) => !g.selected);
      state.groups.forEach((g) => {
        g.selected = anyUnselected;
      });
      renderDrawerContent();
    });

    document.getElementById('zft-btn-download-all').addEventListener('click', () => downloadAllSelectedGroups());
  }

  function syncInputsWithSettings() {
    const vd = document.getElementById('zft-opt-video');
    const hd = document.getElementById('zft-opt-hd');
    const fl = document.getElementById('zft-opt-firstline');
    const sd = document.getElementById('zft-opt-sender');
    const dp = document.getElementById('zft-opt-dup');
    const sm = document.getElementById('zft-opt-savemode');
    const pg = document.getElementById('zft-opt-pages');
    if (vd) vd.checked = state.settings.includeVideos !== false;
    if (hd) hd.checked = Boolean(state.settings.preferFullHd);
    if (fl) fl.checked = Boolean(state.settings.firstLineOnly);
    if (sd) sd.checked = Boolean(state.settings.groupBySender);
    if (dp) dp.value = state.settings.duplicateFolderMode || 'merge';
    if (sm) sm.value = state.settings.saveMode || 'picker';
    if (pg) pg.value = String(state.settings.scrollPages || 10);
    applyTheme(state.settings.theme || 'winter-3d');
    applySnowSetting(state.settings.snowEnabled !== false);
  }

  function renderFolderBar() {
    const labelEl = document.getElementById('zft-root-folder-label');
    const pickBtn = document.getElementById('zft-btn-pick-dir');
    if (!labelEl || !pickBtn) return;

    if (state.settings.saveMode === 'downloads') {
      labelEl.textContent = 'Downloads\\Zalo_Anh\\<Tên dưới ảnh>';
      pickBtn.textContent = '📂 Đổi sang ổ C:, D:';
    } else if (state.rootDirHandle) {
      labelEl.textContent = `📁 ${state.rootDirHandle.name}\\<Tên dưới ảnh>`;
      pickBtn.textContent = '📂 Đổi thư mục';
    } else {
      labelEl.textContent = 'Chưa chọn (Bấm Chọn thư mục ổ C:, D:...)';
      pickBtn.textContent = '📂 Chọn thư mục';
    }
  }

  function renderToolbarState() {
    const ids = ['zft-btn-scan', 'zft-btn-scroll-scan', 'zft-btn-download-all', 'zft-btn-pick-dir'];
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.disabled = state.isBusy;
    });
  }

  function setStatus(text, percent = 0) {
    const box = document.getElementById('zft-status-box');
    const txt = document.getElementById('zft-status-text');
    const bar = document.getElementById('zft-progress-bar');
    if (!box || !txt || !bar) return;
    box.classList.remove('is-hidden');
    txt.textContent = text;
    bar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  }

  function hideStatus() {
    const box = document.getElementById('zft-status-box');
    if (box) box.classList.add('is-hidden');
  }

  function updateFabBadge() {
    const badge = document.getElementById('zft-fab-count');
    if (badge) {
      badge.textContent = String(state.groups.length);
    }
  }

  function toggleDrawer(forceState) {
    buildUi();
    state.isOpen = typeof forceState === 'boolean' ? forceState : !state.isOpen;
    drawerEl.classList.toggle('is-hidden', !state.isOpen);
    if (state.isOpen) {
      scanVisibleMessages(false);
      renderDrawerContent();
      if (state.settings.snowEnabled !== false) startSnowAnimation();
      if (!checkedUpdateOnce) {
        checkedUpdateOnce = true;
        runGithubUpdateCheck(false);
      }
    } else {
      stopSnowAnimation();
    }
  }

  function renderDrawerContent() {
    const sub = document.getElementById('zft-chat-subtitle');
    if (sub) {
      sub.textContent = `Đang xem: ${state.chatName} • Tìm thấy ${state.groups.length} thư mục ảnh`;
    }
    renderFolderBar();
    renderListOnly();
  }

  function renderListOnly() {
    const listEl = document.getElementById('zft-group-list');
    const dlAllBtn = document.getElementById('zft-btn-download-all');
    if (!listEl || !dlAllBtn) return;

    const selectedGroups = state.groups.filter(
      (g) => g.selected && g.photos.some((p) => !gHasRemoved(g, p.stableKey))
    );
    const selectedPhotoTotal = selectedGroups.reduce(
      (acc, g) => acc + g.photos.filter((p) => !gHasRemoved(g, p.stableKey)).length,
      0
    );
    dlAllBtn.textContent = `⬇️ Tải & Tự Tạo Thư Mục (${selectedGroups.length} mục • ${selectedPhotoTotal} ảnh)`;
    dlAllBtn.disabled = state.isBusy || selectedGroups.length === 0;

    listEl.innerHTML = '';

    if (state.groups.length === 0 && state.unpairedBottomPhotos.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'zft-empty';
      empty.innerHTML = `
        <div style="font-size:28px;margin-bottom:6px;">📭</div>
        <div><strong>Chưa thấy cặp [Cụm ảnh + Tên bên dưới] trên màn hình</strong></div>
        <div style="margin-top:4px;font-size:12px;">Hãy mở cuộc trò chuyện có gửi ảnh kèm tên bên dưới, hoặc bấm <b>⬆️ Cuộn gom tin cũ</b> để quét lịch sử.</div>
      `;
      listEl.appendChild(empty);
      return;
    }

    // Hiển thị các nhóm đã ghép [Ảnh/Video + Tên ngay dưới]
    state.groups.forEach((group) => {
      const activePhotos = getActiveMediaItems(group);
      const doneInfo = state.downloadedMap[group.groupId];

      const card = document.createElement('div');
      card.className = `zft-card ${group.selected ? 'is-selected' : ''} ${doneInfo ? 'is-downloaded' : ''}`;

      const topRow = document.createElement('div');
      topRow.className = 'zft-card__top';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = Boolean(group.selected);
      cb.style.accentColor = '#0068ff';
      cb.style.width = '15px';
      cb.style.height = '15px';
      cb.style.cursor = 'pointer';
      cb.addEventListener('change', () => {
        group.selected = cb.checked;
        renderListOnly();
      });

      const folderIcon = document.createElement('span');
      folderIcon.textContent = '📁';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'zft-folder-input';
      nameInput.value = group.folderName;
      nameInput.title = 'Tên thư mục sẽ được tự tạo (có thể sửa trực tiếp)';
      nameInput.addEventListener('input', () => {
        const clean = sanitizeFolderName(nameInput.value, false);
        group.folderName = clean;
        group.userEditedName = true;
        state.customNamesByGroupId.set(group.groupId, clean);
        injectInlineButtonsInChat();
      });
      nameInput.addEventListener('blur', () => {
        nameInput.value = group.folderName;
      });

      const countPill = document.createElement('span');
      countPill.className = 'zft-count-pill';
      countPill.textContent = formatMediaSummary(activePhotos);

      topRow.append(cb, folderIcon, nameInput, countPill);

      // Dải ảnh thu nhỏ
      const thumbsRow = document.createElement('div');
      thumbsRow.className = 'zft-thumbs';

      activePhotos.forEach((photo, idx) => {
        const t = document.createElement('div');
        t.className = 'zft-thumb';

        const img = document.createElement('img');
        img.src = photo.previewSrc || photo.urls[0] || '';
        img.alt = `${group.folderName}_${idx + 1}`;
        t.appendChild(img);

        if (photo.mediaType === 'video') {
          const vBadge = document.createElement('span');
          vBadge.className = 'zft-thumb__video';
          vBadge.textContent = `▶ ${photo.durationText || 'VIDEO'}`;
          t.appendChild(vBadge);
        } else if (photo.hasHdBadge || photo.hasDirectHdHttp) {
          const hd = document.createElement('span');
          hd.className = 'zft-thumb__hd';
          hd.textContent = 'HD';
          t.appendChild(hd);
        }

        if (activePhotos.length > 1) {
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'zft-thumb__remove';
          rm.title = 'Bỏ ảnh này khỏi thư mục';
          rm.textContent = '×';
          rm.addEventListener('click', () => {
            if (!group.removedPhotoKeys) group.removedPhotoKeys = new Set();
            group.removedPhotoKeys.add(photo.stableKey);
            injectInlineButtonsInChat();
            renderListOnly();
          });
          t.appendChild(rm);
        }

        thumbsRow.appendChild(t);
      });

      // Dòng chân thẻ: Trạng thái + nút tải lẻ ngay trong thẻ
      const footRow = document.createElement('div');
      footRow.className = 'zft-card__foot';

      const statusSpan = document.createElement('span');
      if (doneInfo) {
        statusSpan.className = 'zft-tag-done';
        statusSpan.textContent = `✅ Đã lưu vào "${doneInfo.folderName}"`;
      } else {
        statusSpan.textContent = `Gốc: "${group.rawText.replace(/\s+/g, ' ').slice(0, 34)}"`;
      }

      const singleDlBtn = document.createElement('button');
      singleDlBtn.type = 'button';
      singleDlBtn.className = 'zft-btn';
      singleDlBtn.style.padding = '3px 9px';
      singleDlBtn.style.fontSize = '11.5px';
      singleDlBtn.textContent = doneInfo ? '↻ Tải lại' : '⬇️ Tải mục này';
      singleDlBtn.disabled = state.isBusy || activePhotos.length === 0;
      singleDlBtn.addEventListener('click', async () => {
        if (state.isBusy) return;
        const rootTarget = await ensureWritableRootDir();
        if (!rootTarget) return;

        singleDlBtn.disabled = true;
        singleDlBtn.textContent = '⏳ Đang lưu...';
        const res = await saveGroupImages(group, rootTarget, (c, tot) => {
          singleDlBtn.textContent = `⏳ ${c}/${tot}...`;
        });
        if (res.ok) {
          group.selected = false;
        }
        injectInlineButtonsInChat();
        renderListOnly();
      });

      footRow.append(statusSpan, singleDlBtn);
      card.append(topRow, thumbsRow, footRow);
      listEl.appendChild(card);
    });

    // Hiển thị cụm ảnh cuối khung chat nếu chưa có dòng tên bên dưới (ví dụ đang cuộn dở như ảnh thứ 2 trong screenshot)
    if (state.unpairedBottomPhotos.length > 0) {
      const uCard = document.createElement('div');
      uCard.className = 'zft-card zft-card--unpaired';

      const title = document.createElement('div');
      title.style.fontSize = '12px';
      title.style.fontWeight = '700';
      title.style.color = '#b05a00';
      title.textContent = `⏳ ${state.unpairedBottomPhotos.length} ảnh ở cuối màn hình chưa thấy tên bên dưới (cuộn xuống thêm hoặc tự đặt tên):`;

      const thumbsRow = document.createElement('div');
      thumbsRow.className = 'zft-thumbs';
      state.unpairedBottomPhotos.forEach((p) => {
        const t = document.createElement('div');
        t.className = 'zft-thumb';
        const img = document.createElement('img');
        img.src = p.previewSrc || p.urls[0] || '';
        t.appendChild(img);
        thumbsRow.appendChild(t);
      });

      const manualRow = document.createElement('div');
      manualRow.className = 'zft-card__top';

      const manualInput = document.createElement('input');
      manualInput.type = 'text';
      manualInput.className = 'zft-folder-input';
      manualInput.placeholder = 'Nhập tên thư mục cho cụm ảnh này...';
      manualInput.value = state.manualUnpairedName;
      manualInput.addEventListener('input', () => {
        state.manualUnpairedName = manualInput.value;
      });

      const manualSaveBtn = document.createElement('button');
      manualSaveBtn.type = 'button';
      manualSaveBtn.className = 'zft-btn zft-btn--primary';
      manualSaveBtn.textContent = '⬇️ Lưu';
      manualSaveBtn.addEventListener('click', async () => {
        const typed = sanitizeFolderName(manualInput.value.trim(), false);
        if (!manualInput.value.trim()) {
          alert('Anh vui lòng nhập tên thư mục hoặc cuộn khung chat Zalo xuống để lộ tin nhắn tên bên dưới ảnh!');
          manualInput.focus();
          return;
        }
        const rootTarget = await ensureWritableRootDir();
        if (!rootTarget) return;

        manualSaveBtn.disabled = true;
        manualSaveBtn.textContent = '⏳...';
        const tempGroup = {
          groupId: `manual_${typed}_${state.unpairedBottomPhotos.map((p) => p.stableKey).join(',')}`,
          rawText: typed,
          folderName: typed,
          photos: state.unpairedBottomPhotos
        };
        await saveGroupImages(tempGroup, rootTarget);
        state.manualUnpairedName = '';
        manualSaveBtn.disabled = false;
        manualSaveBtn.textContent = '✅ Đã lưu';
      });

      manualRow.append(manualInput, manualSaveBtn);
      uCard.append(title, thumbsRow, manualRow);
      listEl.appendChild(uCard);
    }
  }

  // ==================== TỰ ĐỘNG QUÉT ĐỊNH KỲ SIÊU NHẸ (KHÔNG DÙNG MUTATIONOBSERVER NẶNG) ====================
  let pollTimer = null;
  function startAutoObserver() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (state.isBusy || document.hidden || isUserEditingInDrawer()) return;
      scanVisibleMessages(true);
    }, 2200);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'ZFT_TOGGLE_PANEL') {
      toggleDrawer();
    }
  });

  // ==================== KHỞI ĐỘNG ====================
  async function init() {
    await loadPersistedState();
    buildUi();
    setTimeout(() => {
      scanVisibleMessages(true);
      startAutoObserver();
    }, 1200);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
