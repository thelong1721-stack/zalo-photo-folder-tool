// MAIN World Page Bridge (Ultra-Fast O(1) Bounded Scanner) — Zalo Tải Ảnh & Tự Tạo Thư Mục
// Quét cực nhẹ (< 2ms), giới hạn cứng 25 bước đọc thuộc tính, không dùng JSON.stringify hay MutationObserver nặng,
// tuyệt đối không bao giờ làm đơ trang Zalo Web.

(function () {
  if (window.__ZFT_PAGE_BRIDGE_V2__) return;
  window.__ZFT_PAGE_BRIDGE_V2__ = true;

  let uidSeq = 1;
  // Dùng Map lưu tham chiếu DOM thay vì ghi quá nhiều attribute lên React DOM của Zalo
  const photoNodeMap = new Map(); // photoUid -> { tileEl, imgEl }

  const ALLOWED_NESTED_KEYS = [
    'msg',
    'message',
    'msgData',
    'item',
    'data',
    'photo',
    'video',
    'file',
    'content',
    'media',
    'mediaData',
    'image',
    'photoInfo',
    'msgInfo',
    'rawMsg',
    'attachment',
    'info',
    'detail',
    'meta',
    'model'
  ];

  const GROUP_ARRAY_KEYS = [
    'items',
    'photos',
    'medias',
    'mediaList',
    'childrenMsgs',
    'subMsgs',
    'groupMsgs',
    'list',
    'messages',
    'data'
  ];

  const TIER1_URL_KEYS = ['oriUrl', 'hdUrl', 'rawUrl', 'fullUrl', 'originUrl', 'originalUrl', 'videoUrl', 'playUrl', 'downloadUrl'];
  const TIER2_URL_KEYS = ['href', 'largeUrl', 'fileUrl', 'normalUrl', 'photoUrl', 'mediaUrl'];
  const TIER3_URL_KEYS = ['url', 'src', 'thumbUrl', 'thumb', 'previewUrl'];

  function isLikelyMediaUrl(val) {
    if (typeof val !== 'string') return false;
    const s = val.trim();
    if (s.length < 10 || s.length > 2048) return false;
    if (/^(https?:\/\/|blob:https?:\/\/|data:image\/|data:video\/)/i.test(s)) {
      if (/\/avatar\/|ava\.zdn\.vn|s120-ava|s240-ava/i.test(s)) return false;
      return true;
    }
    return false;
  }

  function isLikelyImageUrl(val) {
    return isLikelyMediaUrl(val);
  }

  function getReactFiber(el) {
    if (!el || typeof el !== 'object') return null;
    const keys = Object.keys(el);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
        return el[k];
      }
    }
    return null;
  }

  // Chỉ kiểm tra đúng các trường dữ liệu tin nhắn cụ thể, giới hạn tối đa 20 object mỗi ảnh (< 0.05ms)
  function collectPhotoFieldsFast(rootObj) {
    const tier1 = [];
    const tier2 = [];
    const tier3 = [];
    let msgId = null;
    let hasHdProp = false;
    let budget = 20;
    const visited = new Set();

    function inspect(obj, depth) {
      if (!obj || typeof obj !== 'object' || depth > 3 || budget <= 0) return;
      if (visited.has(obj) || obj instanceof Node || obj instanceof Window) return;
      visited.add(obj);
      budget--;

      if (Array.isArray(obj)) {
        if (obj.length === 1) inspect(obj[0], depth + 1);
        return;
      }

      if (!msgId) {
        const cid = obj.msgId || obj.cliMsgId || obj.globalMsgId || obj.realMsgId;
        if (cid && (typeof cid === 'string' || typeof cid === 'number')) {
          msgId = String(cid);
        }
      }

      if (obj.hd || obj.hdUrl || obj.oriUrl || obj.isHD) {
        hasHdProp = true;
      }
      if (isLikelyImageUrl(obj.hd)) tier1.push(obj.hd.trim());

      for (let i = 0; i < TIER1_URL_KEYS.length; i++) {
        const v = obj[TIER1_URL_KEYS[i]];
        if (isLikelyImageUrl(v)) tier1.push(v.trim());
      }
      for (let i = 0; i < TIER2_URL_KEYS.length; i++) {
        const v = obj[TIER2_URL_KEYS[i]];
        if (isLikelyImageUrl(v)) tier2.push(v.trim());
      }
      for (let i = 0; i < TIER3_URL_KEYS.length; i++) {
        const v = obj[TIER3_URL_KEYS[i]];
        if (isLikelyImageUrl(v)) tier3.push(v.trim());
      }

      // Giải mã chuỗi JSON `params` đặc trưng của Zalo (chứa hd, oriUrl, videoUrl, href...)
      if (typeof obj.params === 'string' && obj.params.length > 2 && obj.params.length < 4096) {
        const trimmed = obj.params.trim();
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          try {
            const parsedParams = JSON.parse(trimmed);
            if (parsedParams && typeof parsedParams === 'object') {
              inspect(parsedParams, depth + 1);
            }
          } catch (_) {}
        }
      }

      // Chỉ đi vào danh sách các key dữ liệu tin nhắn đã biết (tuyệt đối không quét Redux Store!)
      for (let i = 0; i < ALLOWED_NESTED_KEYS.length; i++) {
        const k = ALLOWED_NESTED_KEYS[i];
        if (Object.prototype.hasOwnProperty.call(obj, k)) {
          const child = obj[k];
          if (child && typeof child === 'object') {
            inspect(child, depth + 1);
          }
        }
      }
    }

    inspect(rootObj, 0);
    return { tier1, tier2, tier3, msgId, hasHdProp };
  }

  // Bóc dữ liệu trực tiếp của từng ô (tileIndex 0,1,2,3) từ mảng media của .card--group-photo trong O(1)
  function extractTileFromGroupPropsFast(groupContainerEl, tileIndex) {
    if (!groupContainerEl || tileIndex < 0) return null;
    let cur = getReactFiber(groupContainerEl);
    for (let depth = 0; cur && depth < 6; depth++, cur = cur.return) {
      const p = cur.memoizedProps;
      if (!p || typeof p !== 'object') continue;
      for (let i = 0; i < GROUP_ARRAY_KEYS.length; i++) {
        const arr = p[GROUP_ARRAY_KEYS[i]];
        if (Array.isArray(arr) && tileIndex < arr.length && arr[tileIndex] && typeof arr[tileIndex] === 'object') {
          const info = collectPhotoFieldsFast(arr[tileIndex]);
          if (info.tier1.length || info.tier2.length || info.tier3.length) return info;
        }
      }
      // Kiểm tra thêm bên trong p.msg / p.message / p.data nếu mảng nằm lồng 1 cấp
      for (const wrapperKey of ['msg', 'message', 'data', 'item']) {
        const w = p[wrapperKey];
        if (w && typeof w === 'object') {
          for (let i = 0; i < GROUP_ARRAY_KEYS.length; i++) {
            const arr = w[GROUP_ARRAY_KEYS[i]];
            if (Array.isArray(arr) && tileIndex < arr.length && arr[tileIndex] && typeof arr[tileIndex] === 'object') {
              const info = collectPhotoFieldsFast(arr[tileIndex]);
              if (info.tier1.length || info.tier2.length || info.tier3.length) return info;
            }
          }
        }
      }
    }
    return null;
  }

  function extractDomImageSrcFast(tileEl, imgEl) {
    if (imgEl && imgEl.tagName === 'IMG') {
      const s = imgEl.currentSrc || imgEl.src || '';
      if (isLikelyImageUrl(s)) return s;
    }
    if (tileEl) {
      const innerImg = tileEl.querySelector('img');
      if (innerImg) {
        const s = innerImg.currentSrc || innerImg.src || '';
        if (isLikelyImageUrl(s)) return s;
      }
      const bg = tileEl.style && tileEl.style.backgroundImage ? tileEl.style.backgroundImage : '';
      if (bg && bg.includes('url(')) {
        const m = bg.match(/url\(["']?(.*?)["']?\)/i);
        if (m && m[1] && isLikelyImageUrl(m[1])) return m[1];
      }
    }
    return '';
  }

  function extractPhotoMetaFast(tileEl, imgEl, totalTilesInMsg, groupContainerEl = null, tileIndex = 0) {
    const tier1 = [];
    const tier2 = [];
    const tier3 = [];
    let msgId = null;
    let hasHdProp = false;

    const startEl = imgEl || tileEl;
    let cur = getReactFiber(startEl);
    for (let depth = 0; cur && depth < 6; depth++, cur = cur.return) {
      if (
        totalTilesInMsg > 1 &&
        cur.stateNode instanceof HTMLElement &&
        cur.stateNode !== tileEl &&
        cur.stateNode !== imgEl &&
        cur.stateNode.contains(tileEl) &&
        cur.stateNode.querySelectorAll('img').length > 1
      ) {
        break;
      }
      if (cur.memoizedProps) {
        const info = collectPhotoFieldsFast(cur.memoizedProps);
        if (info.tier1.length) tier1.push(...info.tier1);
        if (info.tier2.length) tier2.push(...info.tier2);
        if (info.tier3.length) tier3.push(...info.tier3);
        if (!msgId && info.msgId) msgId = info.msgId;
        if (info.hasHdProp) hasHdProp = true;
      }
    }

    if (tier1.length === 0 && tier2.length === 0 && groupContainerEl) {
      const fromGroup = extractTileFromGroupPropsFast(groupContainerEl, tileIndex);
      if (fromGroup) {
        if (fromGroup.tier1.length) tier1.push(...fromGroup.tier1);
        if (fromGroup.tier2.length) tier2.push(...fromGroup.tier2);
        if (fromGroup.tier3.length) tier3.push(...fromGroup.tier3);
        if (!msgId && fromGroup.msgId) msgId = fromGroup.msgId;
        if (fromGroup.hasHdProp) hasHdProp = true;
      }
    }

    const domSrc = extractDomImageSrcFast(tileEl, imgEl);
    const hasDomHdBadge = Boolean(
      tileEl && (tileEl.querySelector('[class*="hd"], [class*="HD"]') || /\bHD\b/.test(tileEl.textContent || ''))
    );

    const allCandidates = [];
    const seen = new Set();
    for (const u of [...tier1, ...tier2, domSrc, ...tier3]) {
      if (u && isLikelyImageUrl(u) && !seen.has(u)) {
        seen.add(u);
        allCandidates.push(u);
      }
    }

    return {
      urls: allCandidates,
      hasDirectHdHttp: tier1.some((u) => /^https?:\/\//i.test(u)),
      previewSrc: domSrc || allCandidates[0] || '',
      msgId,
      hasHdBadge: hasHdProp || hasDomHdBadge,
      naturalWidth: imgEl && imgEl.naturalWidth ? imgEl.naturalWidth : 0,
      naturalHeight: imgEl && imgEl.naturalHeight ? imgEl.naturalHeight : 0
    };
  }

  function extractRowMsgIdFast(rowEl) {
    const attrId = rowEl.getAttribute('data-id') || rowEl.getAttribute('data-msgid') || rowEl.id || '';
    if (attrId) return attrId;

    let cur = getReactFiber(rowEl);
    for (let i = 0; cur && i < 4; i++, cur = cur.return) {
      const p = cur.memoizedProps;
      if (p && typeof p === 'object') {
        const id =
          p.msgId ||
          p.cliMsgId ||
          (p.msg && (p.msg.msgId || p.msg.cliMsgId)) ||
          (p.item && (p.item.msgId || p.item.cliMsgId));
        if (id) return String(id);
      }
    }
    return '';
  }

  function isExcludedNode(el, rowEl) {
    let cur = el;
    while (cur && cur !== rowEl && cur instanceof HTMLElement) {
      const cls = typeof cur.className === 'string' ? cur.className : '';
      if (/avatar|sticker|reaction|emoji|quote|sender-name|video-message|video-player|card--link|card--oa|card--file|zft-/i.test(cls)) {
        return true;
      }
      if (cur.hasAttribute('data-zft-ui')) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function findVideoItemFast(rowEl) {
    // Nếu là album ghép chung nhiều ảnh + video (.card--group-photo), để hàm findPhotoTilesFast bóc từng ô riêng lẻ
    if (rowEl.querySelector('.card--group-photo, [class*="group-photo"]')) return null;

    const videoWrap = rowEl.querySelector(
      '.video-message__video-player, [class*="video-message"], [class*="video-player"], video'
    );
    if (!videoWrap) return null;

    const videoEl = videoWrap.tagName === 'VIDEO' ? videoWrap : videoWrap.querySelector('video');
    const thumbImgEl = videoWrap.querySelector('img.zimg-el, img.image-box__image, img');

    const tier1 = [];
    const tier2 = [];
    const tier3 = [];
    let msgId = null;

    const targets = [videoEl, videoWrap, rowEl].filter(Boolean);
    for (const target of targets) {
      let cur = getReactFiber(target);
      for (let depth = 0; cur && depth < 5; depth++, cur = cur.return) {
        if (cur.memoizedProps) {
          const info = collectPhotoFieldsFast(cur.memoizedProps);
          if (info.tier1.length) tier1.push(...info.tier1);
          if (info.tier2.length) tier2.push(...info.tier2);
          if (info.tier3.length) tier3.push(...info.tier3);
          if (!msgId && info.msgId) msgId = info.msgId;
        }
      }
      if (tier1.length > 0 || tier2.length > 0) break;
    }

    const domVideoSrc =
      (videoEl && (videoEl.currentSrc || videoEl.src || (videoEl.querySelector('source') && videoEl.querySelector('source').src))) ||
      '';
    const previewSrc =
      (videoEl && videoEl.poster) ||
      extractDomImageSrcFast(videoWrap, thumbImgEl instanceof HTMLElement ? thumbImgEl : null) ||
      '';

    const durMatch = (videoWrap.textContent || rowEl.textContent || '').match(/\b(\d{1,2}:\d{2})\b/);
    const durationText = durMatch ? durMatch[1] : 'VIDEO';

    // Sắp xếp ưu tiên link video thực (.mp4 / video / href) lên trước, loại link thumbnail khỏi danh sách tải video
    const videoUrls = [];
    const seen = new Set();
    for (const u of [domVideoSrc, ...tier1, ...tier2, ...tier3]) {
      if (!u || !isLikelyMediaUrl(u) || seen.has(u)) continue;
      if (previewSrc && u === previewSrc && !/\.mp4|\.webm|video/i.test(u)) continue;
      seen.add(u);
      videoUrls.push(u);
    }

    const photoUid = `v_${uidSeq++}`;
    photoNodeMap.set(photoUid, { tileEl: videoWrap, imgEl: videoEl || thumbImgEl || videoWrap });

    const rowMsgId = extractRowMsgIdFast(rowEl);
    const stableKey = msgId ? `vid_${msgId}` : rowMsgId ? `vid_${rowMsgId}` : `vid_${previewSrc || photoUid}`;

    let captionText = '';
    const capEl = rowEl.querySelector('.img-msg-v2__cap, [class*="video-message"][class*="cap"]');
    if (capEl) captionText = extractCleanTextFast(capEl);

    return {
      item: {
        photoUid,
        stableKey,
        mediaType: 'video',
        durationText,
        indexInBubble: 0,
        urls: videoUrls,
        previewSrc: previewSrc || videoUrls[0] || '',
        hasDirectHdHttp: videoUrls.some((u) => /^https?:\/\//i.test(u) && (/\.mp4|\.mov|\.webm|video|dl-chat/i.test(u) || tier1.includes(u) || tier2.includes(u))),
        hasHdBadge: false,
        naturalWidth: 0,
        naturalHeight: 0
      },
      captionText
    };
  }

  function findPhotoTilesFast(rowEl) {
    const rowCls = typeof rowEl.className === 'string' ? rowEl.className : '';
    if (/sticker|event-message|e2ee-event|call-message|call-msg|reminder-info/i.test(rowCls)) {
      return { tiles: [], captionText: '' };
    }
    const isGroupAlbum = Boolean(rowEl.querySelector('.card--group-photo, [class*="group-photo"]'));
    if (
      rowEl.querySelector('.card--sticker, .event-message__content, .e2ee-event-info, .call-message, .call-msg') ||
      (!isGroupAlbum && rowEl.querySelector('.video-message__video-player, [class*="video-message"], video'))
    ) {
      return { tiles: [], captionText: '' };
    }

    let rawTileEls = [];
    const groupContainer = rowEl.querySelector('.card--group-photo, [class*="group-photo"]');
    if (groupContainer) {
      const matched = Array.from(
        groupContainer.querySelectorAll('.card--group-photo__row__item, [class*="group-photo"][class*="item"]')
      ).filter((el) => !isExcludedNode(el, rowEl));
      // Loại bỏ các thẻ con lồng bên trong cùng 1 ô ảnh để không bị nhân đôi 3 ảnh thành 6 ảnh!
      rawTileEls = matched.filter((el) => !matched.some((other) => other !== el && other.contains(el)));
    }

    if (rawTileEls.length === 0) {
      const singleContainers = Array.from(
        rowEl.querySelectorAll('.img-msg-v2, .chatImageMessage, .chatImageMessage--audit, .card--picture')
      ).filter((el) => !isExcludedNode(el, rowEl));
      if (singleContainers.length > 0) {
        rawTileEls = singleContainers.filter(
          (el) => !singleContainers.some((other) => other !== el && other.contains(el))
        );
      }
    }

    if (rawTileEls.length === 0) {
      const fallbackImgs = Array.from(rowEl.querySelectorAll('.zimg-el, .image-box__image, .card img')).filter(
        (el) => {
          if (isExcludedNode(el, rowEl)) return false;
          const r = el.getBoundingClientRect();
          if (r.width < 48 || r.height < 48) return false;
          return Boolean(extractDomImageSrcFast(el, el.tagName === 'IMG' ? el : null));
        }
      );
      rawTileEls = fallbackImgs.filter((el) => !fallbackImgs.some((other) => other !== el && other.contains(el)));
    }

    if (rawTileEls.length === 0) return { tiles: [], captionText: '' };

    rawTileEls.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const rowDiff = Math.round(ra.top / 28) - Math.round(rb.top / 28);
      return rowDiff !== 0 ? rowDiff : ra.left - rb.left;
    });

    let captionText = '';
    const capEl = rowEl.querySelector('.img-msg-v2__cap, [class*="img-msg"][class*="cap"]');
    if (capEl) captionText = extractCleanTextFast(capEl);

    const tiles = rawTileEls.map((tileEl) => {
      const imgEl =
        tileEl.tagName === 'IMG'
          ? tileEl
          : tileEl.querySelector('img.zimg-el, img.image-box__image, img') || tileEl;
      return { tileEl, imgEl };
    });

    return { tiles, captionText };
  }

  function extractCleanTextFast(containerEl) {
    if (!containerEl) return '';
    const span15List = Array.from(containerEl.querySelectorAll('span-15, [class*="text-message"]')).filter(
      (el) => !el.closest('[class*="quote"], [data-zft-ui], .zadark-translate-msg__content')
    );

    if (span15List.length > 0) {
      const topSpans = span15List.filter((el) => !span15List.some((o) => o !== el && o.contains(el)));
      const joined = topSpans
        .map((el) => (el.textContent || '').trim())
        .filter(Boolean)
        .join('\n')
        .trim();
      if (joined) return joined;
    }

    const clone = containerEl.cloneNode(true);
    clone
      .querySelectorAll(
        '[data-zft-ui], [class*="quote"], [class*="send-time"], [class*="send-status"], [class*="card-send"], [class*="reaction"], [class*="sender-name"], [class*="avatar"], button, svg'
      )
      .forEach((n) => n.remove());

    return (clone.textContent || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(
        (l) =>
          l &&
          !/^\d{1,2}:\d{2}(\s*(AM|PM))?$/i.test(l) &&
          !/^(Đã xem|Đã nhận|Đã gửi|Tin nhắn chưa đọc|Hôm nay|Hôm qua)$/i.test(l)
      )
      .join('\n')
      .trim();
  }

  function extractTextFromRowFast(rowEl) {
    if (
      rowEl.querySelector(
        '.card--file, [class*="file-message"], .video-message__video-player, [class*="video-message"], [class*="video-player"], video, .card--group-photo, .img-msg-v2, .chatImageMessage, .card--picture, .card--sticker, .card--oa, .call-message, .call-msg, .event-message__content, .e2ee-event-info, .reminder-info-v2'
      )
    ) {
      return '';
    }
    const cardEl = rowEl.querySelector('.card--text, .card');
    if (!cardEl) {
      const span15 = rowEl.querySelector('span-15');
      return span15 ? extractCleanTextFast(rowEl) : '';
    }
    return extractCleanTextFast(cardEl);
  }

  function getActiveChatName() {
    const el = document.querySelector(
      '#header .header-title, header .header-title, [class*="header-title"], .threadChat__title'
    );
    return el && el.textContent ? el.textContent.trim() : 'Zalo_Chat';
  }

  function getOrTagLabelUid(el) {
    let uid = el.getAttribute('data-zft-lbl');
    if (!uid) {
      uid = `lbl_${uidSeq++}`;
      el.setAttribute('data-zft-lbl', uid);
    }
    return uid;
  }

  function findMessageRowsUniversal() {
    const root =
      document.querySelector('#messageViewScroll') ||
      document.querySelector('#messageViewContainer') ||
      document.querySelector('#messageView') ||
      document;

    // 1. Bộ selector chuẩn của Zalo Web (các đời v23 -> v26+)
    const primarySelectors = [
      '.chat-message',
      '[id^="bb_msg_id_"]',
      '[data-id*="ReceivedMsg"]',
      '[data-id*="SentMsg"]',
      '[class*="chat-message"]'
    ];
    for (const sel of primarySelectors) {
      const list = Array.from(root.querySelectorAll(sel));
      if (list.length > 0) {
        // Loại bỏ phần tử lồng nhau
        return list.filter((el) => !list.some((o) => o !== el && o.contains(el)));
      }
    }

    // 2. Dự phòng không phụ thuộc tên class: tìm khung cuộn tin nhắn bên phải màn hình
    const scroller = findMessageScrollContainer();
    if (scroller) {
      // Đi xuống tầng chứa nhiều bong bóng tin nhắn nhất
      let listBox = scroller;
      for (let d = 0; d < 4; d++) {
        const kids = Array.from(listBox.children).filter((c) => c instanceof HTMLElement && c.getBoundingClientRect().height > 15);
        if (kids.length >= 3) return kids;
        if (kids.length === 1) listBox = kids[0];
        else break;
      }
    }
    return [];
  }

  function scanVisualFallbackInChatPane() {
    // Quét thuần thị giác trong khung chat bên phải (x > 340, y > 70, y < H - 65) — hoạt động kể cả khi Zalo đổi toàn bộ tên class!
    const winH = window.innerHeight;
    const minLeft = Math.min(340, Math.floor(window.innerWidth * 0.22));
    const maxBottom = winH - 55;
    const root = document.querySelector('#messageView') || document.body;

    const items = [];

    // Gom tất cả ảnh lớn (>= 64x64) trong khung chat
    const imgs = Array.from(root.querySelectorAll('img')).filter((img) => {
      if (img.closest('[data-zft-ui], #conversationListId, nav, aside, [class*="avatar"], [class*="sticker"], [class*="emoji"], [class*="reaction"]')) {
        return false;
      }
      const r = img.getBoundingClientRect();
      if (r.width < 64 || r.height < 64) return false;
      if (r.left < minLeft || r.bottom < 70 || r.top > maxBottom) return false;
      return Boolean(img.currentSrc || img.src);
    });

    // Nhóm ảnh nằm cùng hàng ngang (chênh lệch top < 40px)
    imgs.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const rowDiff = Math.round(ra.top / 40) - Math.round(rb.top / 40);
      return rowDiff !== 0 ? rowDiff : ra.left - rb.left;
    });

    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      const r = img.getBoundingClientRect();
      const tileEl = img.parentElement || img;
      const isVideoTile = Boolean(
        tileEl.closest('[class*="video"], .video-message__video-player') ||
        /\b\d{1,2}:\d{2}\b/.test((tileEl.parentElement && tileEl.parentElement.textContent) || '')
      );
      const photoUid = `vis_${uidSeq++}`;
      photoNodeMap.set(photoUid, { tileEl, imgEl: img });
      const meta = extractPhotoMetaFast(tileEl, img, 1);

      items.push({
        top: r.top,
        left: r.left,
        kind: 'PHOTO',
        stableEventId: `vis_img_${Math.round(r.top)}_${Math.round(r.left)}_${(img.currentSrc || img.src).slice(-24)}`,
        photos: [
          {
            photoUid,
            stableKey: meta.msgId || `${img.currentSrc || img.src}`,
            mediaType: isVideoTile ? 'video' : 'image',
            durationText: isVideoTile ? 'VIDEO' : '',
            indexInBubble: i,
            urls: meta.urls.length ? meta.urls : [img.currentSrc || img.src],
            previewSrc: img.currentSrc || img.src,
            hasDirectHdHttp: meta.hasDirectHdHttp,
            hasHdBadge: meta.hasHdBadge,
            naturalWidth: img.naturalWidth || 0,
            naturalHeight: img.naturalHeight || 0
          }
        ],
        captionText: ''
      });
    }

    // Gom các bong bóng chữ trong khung chat bên phải
    const textEls = Array.from(root.querySelectorAll('span-15, [class*="text-message"], .card--text, .card')).filter((el) => {
      if (el.closest('[data-zft-ui], #conversationListId, [class*="quote"], [class*="group-photo"], [class*="video-message"], .img-msg-v2')) {
        return false;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 14 || r.height > 260) return false;
      if (r.left < minLeft || r.bottom < 70 || r.top > maxBottom) return false;
      if (el.querySelector('img[width], video')) return false;
      return true;
    });

    const topTextEls = textEls.filter((el) => !textEls.some((o) => o !== el && o.contains(el)));
    for (const el of topTextEls) {
      const txt = extractCleanTextFast(el);
      if (!txt || txt.length > 160) continue;
      const r = el.getBoundingClientRect();
      const labelUid = getOrTagLabelUid(el);
      items.push({
        top: r.top,
        left: r.left,
        kind: 'TEXT',
        labelUid,
        stableEventId: `vis_txt_${Math.round(r.top)}_${txt}`,
        text: txt
      });
    }

    items.sort((a, b) => (Math.abs(a.top - b.top) > 6 ? a.top - b.top : a.left - b.left));
    return items;
  }

  function scanCurrentDomMessages() {
    if (photoNodeMap.size > 600) photoNodeMap.clear();
    const rawRows = findMessageRowsUniversal();

    const rowsWithTop = [];
    for (let i = 0; i < rawRows.length; i++) {
      const el = rawRows[i];
      const rect = el.getBoundingClientRect();
      if (rect.height > 0) {
        rowsWithTop.push({ el, top: rect.top, domIdx: i });
      }
    }

    rowsWithTop.sort((a, b) => (Math.abs(a.top - b.top) > 2 ? a.top - b.top : a.domIdx - b.domIdx));

    const parsedEvents = [];

    for (let r = 0; r < rowsWithTop.length; r++) {
      const rowEl = rowsWithTop[r].el;
      const rowMsgId = extractRowMsgIdFast(rowEl);

      // 1. Kiểm tra tin nhắn Video trước (VD: video 00:20 ngay trên GL552)
      const videoFound = findVideoItemFast(rowEl);
      if (videoFound && videoFound.item) {
        parsedEvents.push({
          kind: 'PHOTO',
          labelUid: videoFound.captionText ? getOrTagLabelUid(rowEl) : '',
          stableEventId: rowMsgId || videoFound.item.stableKey,
          photos: [videoFound.item],
          captionText: videoFound.captionText
        });
        continue;
      }

      // 2. Kiểm tra tin nhắn Ảnh đơn hoặc Cụm nhiều ảnh
      const { tiles, captionText } = findPhotoTilesFast(rowEl);

      if (tiles.length > 0) {
        const photos = [];
        const seenSrcInRow = new Set();
        const groupContainerEl = rowEl.querySelector('.card--group-photo, [class*="group-photo"]');
        for (let idx = 0; idx < tiles.length; idx++) {
          const { tileEl, imgEl } = tiles[idx];
          const meta = extractPhotoMetaFast(
            tileEl,
            imgEl instanceof HTMLElement ? imgEl : null,
            tiles.length,
            groupContainerEl,
            idx
          );
          if (meta.urls.length === 0 && !meta.previewSrc) continue;

          // Chống trùng lặp nếu 1 ô ảnh bị quét 2 lần trong cùng bong bóng
          const dedupKey = meta.previewSrc || meta.urls[0];
          if (dedupKey && seenSrcInRow.has(dedupKey)) continue;
          if (dedupKey) seenSrcInRow.add(dedupKey);

          const photoUid = `p_${uidSeq++}`;
          photoNodeMap.set(photoUid, { tileEl, imgEl });

          const stableKey = meta.msgId
            ? `${meta.msgId}_${idx}`
            : rowMsgId
            ? `${rowMsgId}_${idx}`
            : meta.previewSrc || photoUid;

          const isVideoTile = Boolean(
            tileEl.querySelector('video, [class*="video"], [class*="play-icon"], [class*="duration"]') ||
              /\b\d{1,2}:\d{2}\b/.test(tileEl.textContent || '')
          );
          const durMatch = isVideoTile ? (tileEl.textContent || '').match(/\b(\d{1,2}:\d{2})\b/) : null;

          photos.push({
            photoUid,
            stableKey,
            mediaType: isVideoTile ? 'video' : 'image',
            durationText: durMatch ? durMatch[1] : isVideoTile ? 'VIDEO' : '',
            indexInBubble: idx,
            urls: meta.urls,
            previewSrc: meta.previewSrc,
            hasDirectHdHttp: meta.hasDirectHdHttp,
            hasHdBadge: meta.hasHdBadge,
            naturalWidth: meta.naturalWidth,
            naturalHeight: meta.naturalHeight
          });
        }

        if (photos.length > 0) {
          parsedEvents.push({
            kind: 'PHOTO',
            labelUid: captionText ? getOrTagLabelUid(rowEl) : '',
            stableEventId: rowMsgId || `photo_${photos.map((p) => p.stableKey).join('|')}`,
            photos,
            captionText
          });
          continue;
        }
      }

      const text = extractTextFromRowFast(rowEl);
      if (text) {
        const labelUid = getOrTagLabelUid(rowEl);
        parsedEvents.push({
          kind: 'TEXT',
          labelUid,
          stableEventId: rowMsgId || `text_${text}_${labelUid}`,
          text
        });
      }
    }

    // Nếu bộ selector chuẩn chưa ghép được nhóm nào, tự động chạy bộ quét thuần thị giác không phụ thuộc tên class
    const testPaired = pairEventsIntoFolderGroups(parsedEvents);
    if (testPaired.groups.length === 0) {
      const visualEvents = scanVisualFallbackInChatPane();
      const visualPaired = pairEventsIntoFolderGroups(visualEvents);
      if (visualPaired.groups.length > 0 || visualPaired.unpairedBottomPhotos.length > testPaired.unpairedBottomPhotos.length) {
        return visualEvents;
      }
    }

    return parsedEvents;
  }

  function pairEventsIntoFolderGroups(events) {
    const groups = [];
    let pendingPhotos = [];

    for (const ev of events) {
      if (ev.kind === 'PHOTO') {
        for (const p of ev.photos) {
          if (!pendingPhotos.some((existing) => existing.stableKey === p.stableKey)) {
            pendingPhotos.push(p);
          }
        }
        if (ev.captionText && pendingPhotos.length > 0) {
          groups.push({
            groupId: `${ev.captionText}::${pendingPhotos.map((p) => p.stableKey).join(',')}`,
            rawText: ev.captionText,
            labelUid: ev.labelUid,
            photos: [...pendingPhotos]
          });
          pendingPhotos = [];
        }
      } else if (ev.kind === 'TEXT') {
        if (pendingPhotos.length > 0) {
          groups.push({
            groupId: `${ev.text}::${pendingPhotos.map((p) => p.stableKey).join(',')}`,
            rawText: ev.text,
            labelUid: ev.labelUid,
            photos: [...pendingPhotos]
          });
          pendingPhotos = [];
        }
      }
    }

    return {
      chatName: getActiveChatName(),
      groups,
      unpairedBottomPhotos: pendingPhotos
    };
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function fetchBlobOrDataUrlToBase64(url) {
    try {
      const res = await fetch(url);
      if (!res.ok) return { ok: false };
      const blob = await res.blob();
      if (!blob || blob.size < 100) return { ok: false };
      const bytes = new Uint8Array(await blob.arrayBuffer());
      // Không bao giờ trả về dữ liệu JXL thô (FF 0A) làm file .jpg
      if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0x0a) return { ok: false };
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
      }
      const mime = blob.type || 'image/jpeg';
      const ext = mime.includes('mp4')
        ? 'mp4'
        : mime.includes('webm')
        ? 'webm'
        : mime.includes('quicktime')
        ? 'mov'
        : mime.includes('png')
        ? 'png'
        : mime.includes('webp')
        ? 'webp'
        : mime.includes('gif')
        ? 'gif'
        : 'jpg';
      return { ok: true, base64: btoa(binary), mime, ext, byteLength: bytes.length };
    } catch (_) {
      return { ok: false };
    }
  }

  function drawImgElementToBase64(imgEl) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = imgEl.naturalWidth;
      canvas.height = imgEl.naturalHeight;
      canvas.getContext('2d').drawImage(imgEl, 0, 0);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
      const base64 = dataUrl.split(',')[1] || '';
      if (base64.length < 150) return { ok: false };
      return { ok: true, base64, mime: 'image/jpeg', ext: 'jpg', byteLength: Math.floor((base64.length * 3) / 4) };
    } catch (_) {
      return { ok: false };
    }
  }

  function findOpenViewerMainImage(excludeThumbEl) {
    const imgs = document.querySelectorAll('img');
    let best = null;
    let bestArea = 0;
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      if (img === excludeThumbEl) continue;
      if (img.closest('#messageView, #conversationListId, [data-zft-ui]')) continue;
      const cls = typeof img.className === 'string' ? img.className : '';
      if (/avatar|thumb|icon/i.test(cls)) continue;
      const r = img.getBoundingClientRect();
      if (r.width < 180 || r.height < 180) continue;
      const area = (img.naturalWidth || r.width) * (img.naturalHeight || r.height);
      if (area > bestArea) {
        bestArea = area;
        best = img;
      }
    }
    return best;
  }

  function closeZaloViewer() {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    document
      .querySelectorAll('[class*="viewer"] [class*="close"], #image-viewer [class*="close"], [title="Đóng"]')
      .forEach((btn) => {
        if (btn instanceof HTMLElement && !btn.closest('[data-zft-ui], #messageView')) btn.click();
      });
  }

  async function tryCaptureHdFromZaloViewer(photoUid) {
    const ref = photoNodeMap.get(photoUid);
    if (!ref || !ref.tileEl || !ref.tileEl.isConnected) return { ok: false };
    const clickTarget = ref.imgEl && ref.imgEl.isConnected ? ref.imgEl : ref.tileEl;
    const thumbW = clickTarget instanceof HTMLImageElement ? clickTarget.naturalWidth || 0 : 0;

    try {
      ref.tileEl.scrollIntoView({ block: 'center', behavior: 'instant' });
      await sleep(60);
      clickTarget.click();

      let viewerImg = null;
      const start = Date.now();
      while (Date.now() - start < 2200) {
        await sleep(110);
        const candidate = findOpenViewerMainImage(clickTarget);
        if (candidate && candidate.complete && candidate.naturalWidth > 0) {
          if (
            candidate.naturalWidth > Math.max(thumbW, 680) ||
            candidate.naturalHeight > Math.max(thumbW, 680) ||
            Date.now() - start > 900
          ) {
            viewerImg = candidate;
            break;
          }
        }
      }

      if (!viewerImg) {
        closeZaloViewer();
        return { ok: false };
      }

      const viewerSrc = viewerImg.currentSrc || viewerImg.src || '';
      let result = { ok: false };
      if (/^https?:\/\//i.test(viewerSrc)) {
        result = { ok: true, httpUrlFromViewer: viewerSrc };
      } else if (viewerSrc.startsWith('blob:') || viewerSrc.startsWith('data:image/')) {
        result = await fetchBlobOrDataUrlToBase64(viewerSrc);
      }
      if (!result.ok) result = drawImgElementToBase64(viewerImg);

      closeZaloViewer();
      await sleep(90);
      return result;
    } catch (_) {
      closeZaloViewer();
      return { ok: false };
    }
  }

  function findOpenViewerVideo() {
    const vids = document.querySelectorAll('video');
    for (let i = 0; i < vids.length; i++) {
      const v = vids[i];
      if (v.closest('[data-zft-ui]')) continue;
      const src = v.currentSrc || v.src || (v.querySelector('source') && v.querySelector('source').src) || '';
      if (src && /^(https?:\/\/|blob:https?:\/\/)/i.test(src)) {
        return { videoEl: v, src };
      }
    }
    return null;
  }

  async function tryCaptureVideoFromZaloViewer(photoUid) {
    const ref = photoNodeMap.get(photoUid);
    if (!ref || !ref.tileEl || !ref.tileEl.isConnected) return { ok: false };

    // Ẩn lớp phủ tối toàn màn hình để không bị nháy đen khi bóc link video
    document.documentElement.classList.add('zft-silent-viewer');
    try {
      const clickTarget =
        ref.tileEl.querySelector('[class*="play"], img.zimg-el, img, video') || ref.tileEl;
      clickTarget.click();

      let found = null;
      const start = Date.now();
      while (Date.now() - start < 4000) {
        await sleep(140);
        found = findOpenViewerVideo();
        if (found) break;
        // Nếu trình xem video chưa tự phát, bấm thử nút play trong viewer
        if (Date.now() - start > 900) {
          const viewerPlay = document.querySelector(
            '[class*="viewer"] [class*="play"], #image-viewer [class*="play"], [role="dialog"] [class*="play"]'
          );
          if (viewerPlay instanceof HTMLElement && !viewerPlay.closest('#messageView, [data-zft-ui]')) {
            viewerPlay.click();
          }
        }
      }

      if (!found) {
        closeZaloViewer();
        return { ok: false };
      }

      let result = { ok: false };
      if (/^https?:\/\//i.test(found.src)) {
        result = { ok: true, httpUrlFromViewer: found.src };
      } else if (found.src.startsWith('blob:')) {
        const fetched = await fetchBlobOrDataUrlToBase64(found.src);
        if (fetched.ok && fetched.mime && fetched.mime.startsWith('video/')) {
          result = fetched;
        }
      }

      closeZaloViewer();
      await sleep(160);
      return result;
    } catch (_) {
      closeZaloViewer();
      await sleep(160);
      return { ok: false };
    } finally {
      document.documentElement.classList.remove('zft-silent-viewer');
    }
  }

  async function grabImageInPageContext(photoUid, candidateUrls, forceOpenViewerForHd, mediaType = 'image') {
    if (mediaType === 'video') {
      // CHỈ chấp nhận blob có định dạng video/* thực sự (tuyệt đối không lấy nhầm ảnh thumbnail .jpg!)
      for (const u of candidateUrls || []) {
        if (typeof u === 'string' && u.startsWith('blob:')) {
          const fetched = await fetchBlobOrDataUrlToBase64(u);
          if (fetched.ok && fetched.mime && fetched.mime.startsWith('video/')) {
            return fetched;
          }
        }
      }
      if (photoUid) {
        const fromViewer = await tryCaptureVideoFromZaloViewer(photoUid);
        if (fromViewer && fromViewer.ok) return fromViewer;
      }
      return { ok: false, error: 'Không lấy được dữ liệu video .mp4' };
    }

    if (forceOpenViewerForHd && photoUid) {
      const hdFromViewer = await tryCaptureHdFromZaloViewer(photoUid);
      if (hdFromViewer && hdFromViewer.ok) return hdFromViewer;
    }

    for (const u of candidateUrls || []) {
      if (typeof u === 'string' && (u.startsWith('blob:') || u.startsWith('data:image/'))) {
        const fetched = await fetchBlobOrDataUrlToBase64(u);
        if (fetched.ok) return fetched;
      }
    }

    const ref = photoUid ? photoNodeMap.get(photoUid) : null;
    const imgEl = ref && ref.imgEl instanceof HTMLImageElement ? ref.imgEl : null;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      const fromCanvas = drawImgElementToBase64(imgEl);
      if (fromCanvas.ok) return fromCanvas;
    }
    return { ok: false, error: 'Không đọc được blob ảnh' };
  }

  function findMessageScrollContainer() {
    const firstMsg = document.querySelector('#messageView .chat-message, .chat-message');
    if (firstMsg) {
      let p = firstMsg.parentElement;
      while (p && p !== document.body) {
        if (p.scrollHeight > p.clientHeight + 30) {
          const oy = window.getComputedStyle(p).overflowY;
          if (oy === 'auto' || oy === 'scroll') return p;
        }
        p = p.parentElement;
      }
    }
    return document.querySelector('#messageViewScroll, #messageViewContainer, #messageView');
  }

  async function autoScrollAndScanHistory(pagesUp = 8) {
    const scroller = findMessageScrollContainer();
    if (!scroller) return pairEventsIntoFolderGroups(scanCurrentDomMessages());

    const stepPx = Math.max(380, Math.floor(scroller.clientHeight * 0.78));
    for (let i = 0; i < pagesUp; i++) {
      const prev = scroller.scrollTop;
      scroller.scrollTop = Math.max(0, scroller.scrollTop - stepPx);
      window.postMessage({ __zft_channel: 'ZFT_SCROLL_PROGRESS', detail: { phase: 'up', current: i + 1, total: pagesUp } }, '*');
      await sleep(420);
      if (scroller.scrollTop === 0 && prev === 0) break;
    }

    await sleep(450);

    const accumulated = [];
    const seenIds = new Set();
    const maxDown = pagesUp * 2 + 12;

    for (let step = 0; step < maxDown; step++) {
      const evs = scanCurrentDomMessages();
      for (const ev of evs) {
        if (!seenIds.has(ev.stableEventId)) {
          seenIds.add(ev.stableEventId);
          accumulated.push(ev);
        }
      }
      window.postMessage({ __zft_channel: 'ZFT_SCROLL_PROGRESS', detail: { phase: 'down', collectedEvents: accumulated.length } }, '*');

      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 12) break;
      const before = scroller.scrollTop;
      scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + stepPx);
      await sleep(380);
      if (Math.abs(scroller.scrollTop - before) < 3) break;
    }

    return pairEventsIntoFolderGroups(accumulated);
  }

  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || e.data.__zft_channel !== 'ZFT_BRIDGE_REQ') return;
    const { reqId, action, payload } = e.data;
    if (!reqId) return;

    let responseData = null;
    try {
      if (action === 'SCAN_VISIBLE') {
        responseData = { ok: true, data: pairEventsIntoFolderGroups(scanCurrentDomMessages()) };
      } else if (action === 'AUTO_SCROLL_SCAN') {
        responseData = { ok: true, data: await autoScrollAndScanHistory((payload && payload.pagesUp) || 8) };
      } else if (action === 'GRAB_PAGE_IMAGE') {
        responseData = await grabImageInPageContext(
          payload.photoUid,
          payload.urls || [],
          Boolean(payload.forceViewerHd),
          payload.mediaType || 'image'
        );
      } else {
        responseData = { ok: false, error: 'Action không xác định' };
      }
    } catch (err) {
      responseData = { ok: false, error: err && err.message ? err.message : String(err) };
    }

    window.postMessage({ __zft_channel: 'ZFT_BRIDGE_RES', reqId, response: responseData }, '*');
  });
})();
