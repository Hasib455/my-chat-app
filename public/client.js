const socket = io({ closeOnBeforeunload: true });

// A page-close beacon lets the server end the room immediately even when Safari freezes the tab before Socket.IO's heartbeat expires.
let sessionCloseRequested = false;
function notifySessionClosing() {
    if (!socket.id || sessionCloseRequested) return;
    sessionCloseRequested = true;
    const body = JSON.stringify({ socketId: socket.id });
    try {
        if (navigator.sendBeacon) {
            navigator.sendBeacon('/api/session-close', new Blob([body], { type: 'application/json' }));
        }
    } catch (error) {
        console.warn('Could not queue session-close beacon:', error.message);
    }
    // Send a keepalive request as well: Safari can queue a beacon but delay its delivery
    // while tearing down the page. The endpoint is idempotent for this socket id.
    fetch('/api/session-close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        credentials: 'same-origin',
        keepalive: true
    }).catch(() => {});
}
window.addEventListener('pagehide', notifySessionClosing);
window.addEventListener('beforeunload', notifySessionClosing);

// State management
let localStream;
let peerConnection;
let isStartingCall = false;
let callStatus = 'idle';
let callAttemptId = 0;
let activeCallRequestId = null;
let callRequestTimeout = null;
let callConnectionTimeout = null;
let callDisconnectTimeout = null;
const rtcSignalQueue = new window.PromptlyRtcSignalQueue();
let mediaRecorder;
let audioChunks = [];
let recordingStream;
let recordingTimeout;
let lastImageUploadAt = 0;
let imageUploadInFlight = false;
const fallbackRtcConfig = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ]
};

async function loadRtcConfig() {
    try {
        const response = await fetch('/api/rtc-config', { cache: 'no-store' });
        if (!response.ok) throw new Error('RTC configuration unavailable');
        const config = await response.json();
        if (Array.isArray(config.iceServers) && config.iceServers.length) return config;
    } catch (error) {
        console.warn('Using fallback STUN configuration:', error.message);
    }
    return fallbackRtcConfig;
}
let chatHistory = [];
let chatHistoryTrimmed = false;
const MAX_VISIBLE_MESSAGES = 500;
const MAX_SAVED_CHAT_ENTRIES = 1000;
const MAX_RETAINED_MEDIA_PREVIEWS = 20; 
let isFocused = true;
let unreadCount = 0;
let typingTimeout;
let hadSocketDisconnect = false;

// DOM Elements
const setupDiv = document.getElementById('setup');
const chatContainer = document.getElementById('chat-container');
const msgInput = document.getElementById('msg-input');
const messagesDiv = document.getElementById('messages');
const startBtn = document.getElementById('start-btn');
const partnerNameDisplay = document.getElementById('partner-name');
let activeReply = null;
const replyPreview = document.getElementById('reply-preview');
const replyPreviewSender = document.getElementById('reply-preview-sender');
const replyPreviewText = document.getElementById('reply-preview-text');

function setReplyTarget(msgElement) {
    const messageContent = msgElement.querySelector('.message-content');
    const image = msgElement.querySelector('.message-image-thumb');
    const audio = msgElement.querySelector('audio');
    const sender = msgElement.dataset.sender === 'Me' ? 'You' : (msgElement.dataset.sender || 'Them');
    const text = messageContent?.textContent?.trim() || (image ? '[Image]' : audio ? '[Voice note]' : '[Message]');
    activeReply = { id: msgElement.id.slice(0, 80), sender: sender.slice(0, 40), text: text.replace(/\s+/g, ' ').slice(0, 180) };
    replyPreviewSender.textContent = sender;
    replyPreviewText.textContent = activeReply.text;
    replyPreview.hidden = false;
    msgInput.focus();
}

function clearReplyTarget() {
    activeReply = null;
    replyPreview.hidden = true;
    replyPreviewSender.textContent = '';
    replyPreviewText.textContent = '';
}

document.getElementById('reply-preview-cancel').onclick = clearReplyTarget;

// Create and inject the Typing Indicator element below the messages
const typingDiv = document.createElement('div');
typingDiv.id = 'typing-indicator';
typingDiv.style.cssText = "padding: 5px 20px; font-size: 0.85rem; font-style: italic; opacity: 0.7; height: 20px;";
typingDiv.setAttribute('role', 'status');
typingDiv.setAttribute('aria-live', 'polite');
messagesDiv.parentNode.insertBefore(typingDiv, messagesDiv.nextSibling);

/**
 * 1. WINDOW FOCUS & NOTIFICATIONS
 */
window.onfocus = () => {
    isFocused = true;
    unreadCount = 0;
    document.title = "Promptly";
};

window.onblur = () => {
    isFocused = false;
};

/**
 * 2. MESSAGE ACTIONS
 * Long-press (or right-click) a message for Reply, React and Copy.
 */
let closeActiveReactionMenu = null;

function showMessageActionMenu(event, msgElement) {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    if (!msgElement?.isConnected) return;
    closeActiveReactionMenu?.();
    const menu = document.createElement('div');
    menu.className = 'message-action-menu';
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', 'Message actions');
    const addAction = (label, icon, action) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'message-action-item';
        const iconNode = document.createElement('span');
        const labelNode = document.createElement('span');
        iconNode.setAttribute('aria-hidden', 'true');
        iconNode.innerHTML = icon;
        labelNode.textContent = label;
        button.append(iconNode, labelNode);
        button.setAttribute('aria-label', label);
        button.onclick = async (clickEvent) => {
            clickEvent.preventDefault();
            clickEvent.stopPropagation();
            closeMenu();
            await action(clickEvent);
        };
        menu.appendChild(button);
    };
    const messageContent = msgElement.querySelector('.message-content');
    const image = msgElement.querySelector('.message-image-thumb');
    const audio = msgElement.querySelector('audio');
    const content = messageContent?.textContent?.trim() || (image ? '[Image]' : audio ? '[Voice note]' : '[Message]');
    const sender = msgElement.dataset.sender === 'Me' ? 'You' : (msgElement.dataset.sender || 'Them');
    addAction('Reply', '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5M4 9h9a7 7 0 0 1 7 7v3"/></svg>', () => setReplyTarget(msgElement));
    addAction('React', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg>', (clickEvent) => showReactionMenu(clickEvent, msgElement));
    addAction('Copy', '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>', async () => {
        const copyText = messageContent?.textContent || (image ? image.alt : audio ? 'Voice note' : '');
        if (!copyText) return;
        try { await navigator.clipboard.writeText(copyText); }
        catch {
            const fallback = document.createElement('textarea');
            fallback.value = copyText;
            fallback.setAttribute('readonly', '');
            fallback.style.position = 'fixed';
            fallback.style.opacity = '0';
            document.body.appendChild(fallback);
            fallback.select();
            document.execCommand('copy');
            fallback.remove();
        }
    });
    document.body.appendChild(menu);
    const rect = msgElement.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const anchorX = Number.isFinite(event?.clientX) && event.clientX ? event.clientX : rect.left + rect.width / 2;
    const anchorY = Number.isFinite(event?.clientY) && event.clientY ? event.clientY : rect.top;
    const left = Math.max(8, Math.min(anchorX - menuRect.width / 2, window.innerWidth - menuRect.width - 8));
    const above = anchorY - menuRect.height - 10;
    menu.style.left = left + 'px';
    menu.style.top = Math.max(8, above >= 8 ? above : Math.min(anchorY + 10, window.innerHeight - menuRect.height - 8)) + 'px';
    const closeMenu = () => {
        menu.remove();
        window.removeEventListener('pointerdown', closeHandler);
        document.removeEventListener('keydown', keyHandler);
        if (closeActiveReactionMenu === closeMenu) closeActiveReactionMenu = null;
    };
    closeActiveReactionMenu = closeMenu;
    const closeHandler = (pointerEvent) => { if (!menu.contains(pointerEvent.target)) closeMenu(); };
    const keyHandler = (keyEvent) => { if (keyEvent.key === 'Escape') closeMenu(); };
    setTimeout(() => window.addEventListener('pointerdown', closeHandler), 0);
    document.addEventListener('keydown', keyHandler);
}

function sendReaction(msgElement, emoji) {
    if (!msgElement?.isConnected || typeof emoji !== 'string') return;
    const container = msgElement.querySelector('.reaction-container');
    const previousBadge = container?.querySelector('.res-me');
    const previousEmoji = previousBadge?.textContent || null;
    const attempt = Number(msgElement.dataset.reactionAttempt || 0) + 1;
    msgElement.dataset.reactionAttempt = String(attempt);
    applyReaction(msgElement, emoji, false);
    socket.timeout(5000).emit('send-reaction', { emoji, messageId: msgElement.id }, (error, result) => {
        if (!error && result?.ok === true) return;
        // Ignore an older acknowledgement if the user has already chosen another reaction.
        if (msgElement.dataset.reactionAttempt !== String(attempt)) return;
        const currentContainer = msgElement.querySelector('.reaction-container');
        const currentBadge = currentContainer?.querySelector('.res-me');
        if (!currentBadge || currentBadge.textContent !== emoji) return;
        if (previousEmoji) {
            currentBadge.textContent = previousEmoji;
            currentBadge.setAttribute('aria-label', 'Your reaction: ' + previousEmoji);
        } else {
            currentBadge.remove();
            if (currentContainer && currentContainer.children.length === 0) currentContainer.remove();
        }
    });
}

function showReactionMenu(event, msgElement) {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    if (!msgElement?.isConnected) return;
    closeActiveReactionMenu?.();

    const menu = document.createElement('div');
    menu.className = 'reaction-menu';
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', 'React to message');
    const reactionEmojis = ['❤️', '🔥', '😂', '👍', '🥹', '✨'];

    reactionEmojis.forEach((emoji) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'reaction-option';
        button.textContent = emoji;
        button.setAttribute('aria-label', 'React with ' + emoji);
        button.onclick = (clickEvent) => {
            clickEvent.stopPropagation();
            sendReaction(msgElement, emoji);
            menu.remove();
        };
        menu.appendChild(button);
    });

    const moreButton = document.createElement('button');
    moreButton.type = 'button';
    moreButton.className = 'reaction-option reaction-more-option';
    moreButton.textContent = '+';
    moreButton.setAttribute('aria-label', 'More emoji reactions');
    moreButton.title = 'Choose any emoji';
    moreButton.onclick = (clickEvent) => {
        clickEvent.stopPropagation();
        menu.remove();
        openEmojiPicker('reaction', msgElement);
    };
    menu.appendChild(moreButton);

    document.body.appendChild(menu);
    const rect = msgElement.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - menuRect.width / 2, window.innerWidth - menuRect.width - 8));
    const above = rect.top - menuRect.height - 10;
    menu.style.left = left + 'px';
    menu.style.top = Math.max(8, above >= 8 ? above : Math.min(rect.bottom + 10, window.innerHeight - menuRect.height - 8)) + 'px';

    const closeMenu = () => {
        menu.remove();
        window.removeEventListener('pointerdown', closeHandler);
        document.removeEventListener('keydown', keyHandler);
        if (closeActiveReactionMenu === closeMenu) closeActiveReactionMenu = null;
    };
    closeActiveReactionMenu = closeMenu;
    const closeHandler = (pointerEvent) => {
        if (!menu.contains(pointerEvent.target)) closeMenu();
    };
    const keyHandler = (keyEvent) => {
        if (keyEvent.key === 'Escape') closeMenu();
    };
    menu.querySelectorAll('button').forEach((button) => {
        const originalClick = button.onclick;
        button.onclick = (clickEvent) => {
            originalClick?.(clickEvent);
            closeMenu();
        };
    });
    setTimeout(() => window.addEventListener('pointerdown', closeHandler), 0);
    document.addEventListener('keydown', keyHandler);
}

function applyReaction(el, emoji, fromPartner) {
    if (!el || !el.isConnected) return;
    let container = el.querySelector('.reaction-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'reaction-container';
        container.setAttribute('aria-label', 'Message reactions');
        el.appendChild(container);
    }

    const reactorClass = fromPartner ? 'res-partner' : 'res-me';
    let badge = container.querySelector('.' + reactorClass);
    if (!badge) {
        badge = document.createElement('span');
        badge.className = 'reaction-badge ' + reactorClass;
        container.appendChild(badge);
    }
    badge.textContent = emoji;
    badge.setAttribute('aria-label', (fromPartner ? 'Their' : 'Your') + ' reaction: ' + emoji);
}

/** Render a small, safe Markdown subset. Raw HTML is never interpreted. */
function appendInlineMarkdown(parent, source) {
    const pattern = /(\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
    let cursor = 0;
    for (const match of source.matchAll(pattern)) {
        if (match.index > cursor) parent.appendChild(document.createTextNode(source.slice(cursor, match.index)));
        const token = match[0];
        let node;
        if (token.startsWith('**')) { node = document.createElement('strong'); node.textContent = token.slice(2, -2); }
        else if (token.startsWith('~~')) { node = document.createElement('del'); node.textContent = token.slice(2, -2); }
        else if (token.startsWith('*')) { node = document.createElement('em'); node.textContent = token.slice(1, -1); }
        else if (token.startsWith('`')) { node = document.createElement('code'); node.textContent = token.slice(1, -1); }
        else {
            const parts = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
            node = document.createElement('a');
            node.textContent = parts[1];
            node.href = parts[2];
            node.target = '_blank';
            node.rel = 'noopener noreferrer';
        }
        parent.appendChild(node);
        cursor = match.index + token.length;
    }
    if (cursor < source.length) parent.appendChild(document.createTextNode(source.slice(cursor)));
}
function renderMarkdown(container, source) {
    const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    let paragraph = [];
    let list = null;
    let codeLines = [];
    let inCode = false;
    const flushParagraph = () => {
        if (!paragraph.length) return;
        const p = document.createElement('p');
        paragraph.forEach((line, i) => { if (i) p.appendChild(document.createElement('br')); appendInlineMarkdown(p, line); });
        container.appendChild(p); paragraph = [];
    };
    const closeList = () => { if (list) { container.appendChild(list); list = null; } };
    for (const line of lines) {
        if (line.trim().startsWith('```')) {
            flushParagraph(); closeList();
            if (inCode) {
                const pre = document.createElement('pre'); const code = document.createElement('code');
                code.textContent = codeLines.join('\n'); pre.appendChild(code); container.appendChild(pre);
                codeLines = []; inCode = false;
            } else inCode = true;
            continue;
        }
        if (inCode) { codeLines.push(line); continue; }
        const heading = line.match(/^(#{1,3})\s+(.+)$/);
        const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
        const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
        if (!line.trim()) { flushParagraph(); closeList(); continue; }
        if (heading) {
            flushParagraph(); closeList();
            const h = document.createElement('h' + heading[1].length); appendInlineMarkdown(h, heading[2]); container.appendChild(h);
        } else if (bullet || numbered) {
            flushParagraph();
            const type = bullet ? 'ul' : 'ol';
            if (!list || list.tagName.toLowerCase() !== type) { closeList(); list = document.createElement(type); }
            const li = document.createElement('li'); appendInlineMarkdown(li, (bullet || numbered)[1]); list.appendChild(li);
        } else {
            closeList(); paragraph.push(line);
        }
    }
    if (inCode) {
        const pre = document.createElement('pre'); const code = document.createElement('code');
        code.textContent = codeLines.join('\n'); pre.appendChild(code); container.appendChild(pre);
    }
    flushParagraph(); closeList();
}

/**
 * 3. MESSAGE RENDERING & SMART SCROLL
 */
function appendChatHistory(entry) {
    chatHistory.push(entry);
    if (chatHistory.length > MAX_SAVED_CHAT_ENTRIES) {
        chatHistory.splice(0, chatHistory.length - MAX_SAVED_CHAT_ENTRIES);
        chatHistoryTrimmed = true;
    }
}

function trimRenderedMedia() {
    const mediaNodes = messagesDiv.querySelectorAll('img, audio');
    const overflow = Math.max(0, mediaNodes.length - MAX_RETAINED_MEDIA_PREVIEWS);
    for (let index = 0; index < overflow; index += 1) {
        const media = mediaNodes[index];
        const kind = media.tagName === 'IMG' ? 'image' : 'voice note';
        if (media.tagName === 'AUDIO') {
            media.pause();
            media.removeAttribute('src');
            media.load();
        } else {
            media.removeAttribute('src');
        }
        const placeholder = document.createElement('span');
        placeholder.className = 'media-memory-placeholder';
        placeholder.textContent = `[${kind} preview cleared to save memory]`;
        media.replaceWith(placeholder);
    }
}

/** Validate GIPHY media URLs before rendering untrusted chat messages. */
function isSafeGiphyMediaUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return false;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' &&
            /^media\d*\.giphy\.com$/i.test(url.hostname) &&
            url.port === '' &&
            url.username === '' &&
            url.password === '' &&
            url.pathname.toLowerCase().endsWith('.gif');
    } catch {
        return false;
    }
}

const imageViewerDialog = document.getElementById('image-viewer-dialog');
const imageViewerContent = document.getElementById('image-viewer-content');

function openImageViewer(src, alt = 'Shared image') {
    if (typeof src !== 'string' || !src) return;
    // Keep remote GIFs displayable even when their host does not grant canvas CORS access.
    imageViewerContent.removeAttribute('crossorigin');
    imageViewerContent.src = src;
    imageViewerContent.alt = alt;
    imageViewerDialog.dataset.source = src;
    document.getElementById('image-viewer-status').textContent = '';
    if (!imageViewerDialog.open) imageViewerDialog.showModal();
}

document.getElementById('image-viewer-download').onclick = async () => {
    const src = imageViewerDialog.dataset.source;
    if (!src) return;
    try {
        const response = await fetch(src);
        if (!response.ok) throw new Error('Image download unavailable');
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = 'promptly-image.' + ((blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg'));
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch {
        if (src.startsWith('data:image/')) {
            const link = document.createElement('a');
            link.href = src;
            link.download = 'promptly-image.png';
            document.body.appendChild(link);
            link.click();
            link.remove();
        } else window.open(src, '_blank', 'noopener,noreferrer');
    }
};
function imageElementToPngBlob(imageElement) {
    return new Promise((resolve, reject) => {
        if (!imageElement?.complete || !imageElement.naturalWidth || !imageElement.naturalHeight) {
            reject(new Error('Wait for the image to finish loading, then try again.'));
            return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = imageElement.naturalWidth;
        canvas.height = imageElement.naturalHeight;
        const context = canvas.getContext('2d');
        if (!context) { reject(new Error('Image copying is unavailable in this browser.')); return; }
        try {
            context.drawImage(imageElement, 0, 0);
            canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The image could not be prepared for copying.')), 'image/png');
        } catch {
            reject(new Error('This image cannot be copied by the browser. Try Download instead.'));
        }
    });
}
document.getElementById('image-viewer-copy').onclick = () => {
    const status = document.getElementById('image-viewer-status');
    const copyButton = document.getElementById('image-viewer-copy');
    status.textContent = '';
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        status.textContent = 'This browser does not support copying images. Use Download instead.';
        return;
    }
    try {
        // Keep clipboard.write inside the original tap. Safari requires the
        // asynchronous PNG conversion to be a Promise inside ClipboardItem.
        const pngBlobPromise = imageElementToPngBlob(imageViewerContent);
        const item = new ClipboardItem({ 'image/png': pngBlobPromise });
        const writePromise = navigator.clipboard.write([item]);
        status.textContent = 'Copying image…';
        writePromise.then(() => {
            status.textContent = 'Image copied. You can paste it now.';
            copyButton.title = 'Image copied';
        }).catch((error) => {
            status.textContent = error?.name === 'NotAllowedError'
                ? 'Allow clipboard access for Promptly, then try again. Use Download if needed.'
                : 'Could not copy this image in your browser. Use Download instead.';
            console.warn('Promptly image clipboard write failed:', error?.name || 'unknown');
        });
    } catch (error) {
        status.textContent = 'Could not start image copying. Use Download instead.';
        console.warn('Promptly image clipboard setup failed:', error?.name || 'unknown');
    }
};

function addMessage(data) {
    const side = data.sender === 'Me' ? 'me' : 'stranger';
    const msgDiv = document.createElement('div');
    msgDiv.className = `msg ${side}`;
    msgDiv.dataset.sender = data.sender || '';
    msgDiv.id = data.id || `message-${Date.now()}-${Math.random().toString(36).slice(2)}`; // Stable across both clients when supplied by the server
    
    // Generate Current Timestamp
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // Never parse chat content as HTML. Messages are untrusted user input.
    if (data.type === 'image') {
        if (typeof data.text === 'string' &&
            /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(data.text)) {
            const openButton = document.createElement('button');
            openButton.type = 'button';
            openButton.className = 'message-image-open';
            openButton.setAttribute('aria-label', 'Open shared image full screen');
            const img = document.createElement('img');
            img.src = data.text;
            img.alt = 'Shared image — select to view full screen';
            img.className = 'message-image-thumb';
            img.loading = 'lazy';
            openButton.appendChild(img);
            openButton.onclick = (clickEvent) => {
                clickEvent.stopPropagation();
                openImageViewer(data.text, 'Shared image from ' + (data.sender || 'chat'));
            };
            msgDiv.appendChild(openButton);
            appendChatHistory(`${data.sender} [${timeStr}]: (Image)`);
        } else {
            msgDiv.textContent = '[Unsupported image]';
            appendChatHistory(`${data.sender} [${timeStr}]: (Unsupported image)`);
        }
    } else if (data.type === 'gif') {
        if (isSafeGiphyMediaUrl(data.text)) {
            const openButton = document.createElement('button');
            openButton.type = 'button';
            openButton.className = 'message-image-open gif-image-open';
            openButton.setAttribute('aria-label', 'Open shared GIF full screen');
            const img = document.createElement('img');
            img.src = data.text;
            img.alt = 'GIF shared in chat — select to view full screen';
            img.loading = 'lazy';
            img.referrerPolicy = 'no-referrer';
            img.className = 'message-image-thumb';
            openButton.appendChild(img);
            openButton.onclick = (clickEvent) => {
                clickEvent.stopPropagation();
                openImageViewer(data.text, 'GIF shared by ' + (data.sender || 'chat'));
            };
            msgDiv.classList.add('gif-message');
            msgDiv.appendChild(openButton);
            appendChatHistory(`${data.sender} [${timeStr}]: (GIF)`);
        } else {
            msgDiv.textContent = '[Unsupported GIF]';
            appendChatHistory(`${data.sender} [${timeStr}]: (Unsupported GIF)`);
        }
    } else if (data.type === 'audio') {
        const audio = document.createElement('audio');
        if (typeof data.text === 'string' &&
            /^data:audio\/(?:ogg|webm|mpeg|wav|mp4)(?:;[^,]*)?;base64,/i.test(data.text)) {
            audio.controls = true;
            audio.setAttribute('aria-label', 'Voice note shared by ' + (data.sender || 'Stranger'));
            audio.src = data.text;
            msgDiv.appendChild(audio);
            appendChatHistory(`${data.sender} [${timeStr}]: (Voice Note)`);
        } else {
            msgDiv.textContent = '[Unsupported voice note]';
            appendChatHistory(`${data.sender} [${timeStr}]: (Unsupported voice note)`);
        }
    } else {
        if (data.replyTo && typeof data.replyTo === 'object' && typeof data.replyTo.text === 'string') {
            const quote = document.createElement('div');
            quote.className = 'message-reply-quote';
            const quoteSender = document.createElement('strong');
            quoteSender.textContent = String(data.replyTo.sender || 'Reply').slice(0, 40);
            const quoteText = document.createElement('span');
            quoteText.textContent = data.replyTo.text.slice(0, 180);
            quote.append(quoteSender, quoteText);
            msgDiv.appendChild(quote);
        }
        const messageText = document.createElement('div');
        renderMarkdown(messageText, typeof data.text === 'string' ? data.text : '');
        messageText.className = 'message-content';
        msgDiv.appendChild(messageText);
        appendChatHistory(`${data.sender} [${timeStr}]: ${messageText.textContent}`);
    }

    const timestamp = document.createElement('span');
    timestamp.className = 'timestamp';
    timestamp.style.display = 'block';
    timestamp.style.fontSize = '0.7rem';
    timestamp.style.marginTop = '5px';
    timestamp.style.opacity = '0.6';
    timestamp.textContent = timeStr;
    msgDiv.appendChild(timestamp);
    if (side === 'me' && data.type !== 'image' && data.type !== 'gif' && data.type !== 'audio') {
        const deliveryStatus = document.createElement('span');
        deliveryStatus.className = 'message-status';
        deliveryStatus.textContent = 'Sent';
        deliveryStatus.setAttribute('aria-label', 'Message sent');
        msgDiv.appendChild(deliveryStatus);
    }

    // Unread Count logic
    if (!isFocused && side === 'stranger') {
        unreadCount++;
        document.title = `(${unreadCount}) New Message!`;
    }

    // Explicit action affordance works with a normal click/tap on every device.
    const actionTrigger = document.createElement('button');
    actionTrigger.type = 'button';
    actionTrigger.className = 'message-actions-trigger';
    actionTrigger.setAttribute('aria-label', 'Message actions');
    actionTrigger.title = 'Message actions';
    actionTrigger.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"></path></svg>';
    actionTrigger.onclick = (clickEvent) => showMessageActionMenu(clickEvent, msgDiv);
    msgDiv.appendChild(actionTrigger);

    let longPressTimer = null;
    let touchOrigin = null;
    const cancelLongPress = () => {
        if (longPressTimer !== null) clearTimeout(longPressTimer);
        longPressTimer = null;
        msgDiv.classList.remove('is-pressing');
    };
    const openAfterHold = (x, y) => {
        longPressTimer = setTimeout(() => {
            longPressTimer = null;
            showMessageActionMenu({
                clientX: x, clientY: y,
                preventDefault() {}, stopPropagation() {}
            }, msgDiv);
            msgDiv.classList.remove('is-pressing');
        }, 520);
    };
    // Touch events are handled explicitly: Safari may cancel pointer events as
    // it starts native text selection / callout, which used to swallow the hold.
    msgDiv.addEventListener('touchstart', (touchEvent) => {
        if (touchEvent.target.closest('button, a, input, audio')) return;
        const touch = touchEvent.touches[0];
        if (!touch) return;
        touchOrigin = { x: touch.clientX, y: touch.clientY };
        msgDiv.classList.add('is-pressing');
        openAfterHold(touch.clientX, touch.clientY);
    }, { passive: true });
    msgDiv.addEventListener('touchmove', (touchEvent) => {
        if (!touchOrigin || longPressTimer === null) return;
        const touch = touchEvent.touches[0];
        if (touch && (Math.abs(touch.clientX - touchOrigin.x) > 12 || Math.abs(touch.clientY - touchOrigin.y) > 12)) {
            cancelLongPress();
            touchOrigin = null;
        }
    }, { passive: true });
    ['touchend', 'touchcancel'].forEach((eventName) => msgDiv.addEventListener(eventName, () => {
        cancelLongPress();
        touchOrigin = null;
    }, { passive: true }));
    msgDiv.addEventListener('pointerdown', (pointerEvent) => {
        if (pointerEvent.pointerType !== 'mouse' || pointerEvent.button !== 0 ||
            pointerEvent.target.closest('button, a, input, audio')) return;
        msgDiv.classList.add('is-pressing');
        openAfterHold(pointerEvent.clientX, pointerEvent.clientY);
    });
    ['pointerup', 'pointercancel'].forEach((eventName) => msgDiv.addEventListener(eventName, cancelLongPress));
    msgDiv.addEventListener('contextmenu', (contextEvent) => {
        if (contextEvent.target.closest('button, a, input, audio')) return;
        contextEvent.preventDefault();
        cancelLongPress();
        showMessageActionMenu(contextEvent, msgDiv);
    });

    // Smart Auto-Scroll Calculation
    const threshold = 100; 
    const isAtBottom = (messagesDiv.scrollHeight - messagesDiv.clientHeight) <= (messagesDiv.scrollTop + threshold);

    messagesDiv.appendChild(msgDiv);
    trimRenderedMedia();
    while (messagesDiv.children.length > MAX_VISIBLE_MESSAGES) {
        messagesDiv.firstElementChild?.remove();
    }

    if (isAtBottom) {
        messagesDiv.scrollTop = messagesDiv.scrollHeight;
    }
}

/**
 * 4. MEDIA & FILE HANDLING
 */
document.getElementById('image-btn').onclick = () => document.getElementById('image-input').click();

async function sendImageFile(file) {
    if (!file) return;
    const allowedTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
        alert('Choose a PNG, JPEG, GIF, or WebP image.');
        return;
    }
    // Base64 expands the file by roughly one third; the transport allows an 8 MB source image.
    if (file.size > 8_000_000) {
        alert('Images must be 8 MB or smaller.');
        return;
    }
    if (imageUploadInFlight) {
        alert('An image is still being prepared. Please wait a moment.');
        return;
    }
    imageUploadInFlight = true;
    // Preflight decoded dimensions in the browser so high-resolution phone photos
    // are rejected with a useful reason before sending a large Socket.IO payload.
    if (typeof createImageBitmap === 'function') {
        let bitmap;
        try {
            bitmap = await createImageBitmap(file);
            const megapixels = bitmap.width * bitmap.height;
            if (megapixels > 32_000_000) {
                imageUploadInFlight = false;
                alert(`This image is ${(megapixels / 1_000_000).toFixed(1)} megapixels. Promptly currently supports up to 32 megapixels per image.`);
                return;
            }
        } catch {
            // Let the server perform authoritative validation if browser decoding is unavailable.
        } finally {
            bitmap?.close?.();
        }
    }
    if (!socket.connected) {
        imageUploadInFlight = false;
        alert('Your chat is reconnecting. Wait until it is connected, then paste the image again.');
        return;
    }
    const imageWaitMs = 2000 - (Date.now() - lastImageUploadAt);
    if (imageWaitMs > 0) {
        imageUploadInFlight = false;
        alert(`Please wait ${Math.ceil(imageWaitMs / 1000)} second(s) before sending another image.`);
        return;
    }
    const reader = new FileReader();
    reader.onload = () => {
        if (typeof reader.result !== 'string' || reader.result.length > 11_000_000) {
            imageUploadInFlight = false;
            alert('This image is too large to send.');
            return;
        }
        lastImageUploadAt = Date.now();
        // Wait for an explicit server acknowledgement so rejected uploads never fail silently.
        socket.timeout(15_000).emit('send-message', { type: 'image', text: reader.result }, (error, result) => {
            imageUploadInFlight = false;
            if (error) {
                alert('Promptly did not confirm the image upload. The connection or upload limit may have interrupted it. Try a smaller image and send again.');
                return;
            }
            if (!result || result.ok !== true) {
                alert(typeof result?.message === 'string'
                    ? result.message
                    : 'The server could not accept this image. Please try another image.');
            }
        });
    };
    reader.onerror = () => {
        imageUploadInFlight = false;
        alert('Could not read that image. Please try another file.');
    };
    reader.readAsDataURL(file);
}

document.getElementById('image-input').onchange = (event) => {
    sendImageFile(event.target.files?.[0]);
    event.target.value = '';
};

// Paste actual clipboard image data, copied HTML images, or direct HTTPS image URLs.
async function imageFileFromClipboard(clipboard) {
    const allowed = /^image\/(?:png|jpeg|gif|webp)$/i;
    const item = Array.from(clipboard.items || []).find((entry) =>
        entry.kind === 'file' && allowed.test(entry.type)
    );
    const directFile = item?.getAsFile() || Array.from(clipboard.files || []).find((entry) => allowed.test(entry.type));
    if (directFile) return directFile;

    let candidate = '';
    const html = clipboard.getData?.('text/html') || '';
    if (html) {
        try {
            const parsed = new DOMParser().parseFromString(html, 'text/html');
            candidate = parsed.querySelector('img[src]')?.getAttribute('src') || '';
        } catch { /* Fall back to the plain-text clipboard representation. */ }
    }
    if (!candidate) candidate = (clipboard.getData?.('text/plain') || '').trim();
    if (!candidate || candidate.length > 4096) return null;

    let url;
    try { url = new URL(candidate); } catch { return null; }
    if (url.protocol !== 'https:' || url.username || url.password ||
        !url.hostname.includes('.') || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(url.hostname) ||
        !/\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname)) return null;

    const response = await fetch('/api/import-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.href }),
        credentials: 'same-origin'
    });
    if (!response.ok) {
        let message = 'The image could not be imported from that source.';
        try { message = (await response.json()).error || message; } catch { /* Keep fallback copy. */ }
        throw new Error(message);
    }
    const blob = await response.blob();
    if (!allowed.test(blob.type) || blob.size > 8_000_000) {
        throw new Error('This copied image is unsupported or larger than 8 MB.');
    }
    return new File([blob], 'pasted-image.' + blob.type.split('/')[1].replace('jpeg', 'jpg'), { type: blob.type });
}

msgInput.addEventListener('paste', async (event) => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const hasImageFile = Array.from(clipboard.items || []).some((item) =>
        item.kind === 'file' && /^image\/(?:png|jpeg|gif|webp)$/i.test(item.type)
    ) || Array.from(clipboard.files || []).some((file) => /^image\/(?:png|jpeg|gif|webp)$/i.test(file.type));
    const html = clipboard.getData?.('text/html') || '';
    const plain = (clipboard.getData?.('text/plain') || '').trim();
    const hasImageMarkup = /<img\b/i.test(html);
    const looksLikeImageUrl = /^https:\/\//i.test(plain) && /\.(?:png|jpe?g|gif|webp)(?:[?#]|$)/i.test(plain);
    if (!hasImageFile && !hasImageMarkup && !looksLikeImageUrl) return; // Keep ordinary text paste untouched.

    event.preventDefault();
    try {
        const file = await imageFileFromClipboard(clipboard);
        if (file) sendImageFile(file);
        else if (looksLikeImageUrl || hasImageMarkup) {
            msgInput.value = plain || 'This image could not be imported from the clipboard. Try Copy Image rather than Copy Link.';
        }
    } catch (error) {
        msgInput.value = plain || '';
        msgInput.focus();
        alert(error?.message || 'Could not import that copied image. Try another image.');
    }
});

/**
 * 4.5 VIDEO CALLING
 */
function setCallUiState(state, message = '') {
    callStatus = state;
    const button = document.getElementById('call-btn');
    const label = button.querySelector('span');
    const labels = {
        idle: 'Video',
        requesting: 'Cancel',
        ringing: 'Incoming…',
        connecting: 'Connecting…',
        connected: 'In call'
    };
    button.disabled = state !== 'idle' && state !== 'requesting';
    label.textContent = labels[state] || 'Video';
    button.title = state === 'idle' ? 'Start a video call'
        : (state === 'requesting' ? 'Cancel video call request' : (message || labels[state]));
    button.setAttribute('aria-label', button.title);

    const status = document.getElementById('call-status');
    if (message) status.textContent = message;
}

function syncCallMediaControls() {
    const audioTracks = localStream?.getAudioTracks() || [];
    const videoTracks = localStream?.getVideoTracks() || [];
    const micButton = document.getElementById('toggle-mic-btn');
    const cameraButton = document.getElementById('toggle-camera-btn');
    const micEnabled = audioTracks.some((track) => track.enabled);
    const cameraEnabled = videoTracks.some((track) => track.enabled);

    micButton.disabled = audioTracks.length === 0;
    micButton.textContent = micEnabled ? 'Mic on' : 'Mic off';
    micButton.setAttribute('aria-pressed', String(micEnabled));
    micButton.setAttribute('aria-label', micEnabled ? 'Mute microphone' : 'Unmute microphone');
    micButton.title = micEnabled ? 'Mute microphone' : 'Unmute microphone';

    cameraButton.disabled = videoTracks.length === 0;
    cameraButton.textContent = cameraEnabled ? 'Camera on' : 'Camera off';
    cameraButton.setAttribute('aria-pressed', String(cameraEnabled));
    cameraButton.setAttribute('aria-label', cameraEnabled ? 'Turn camera off' : 'Turn camera on');
    cameraButton.title = cameraEnabled ? 'Turn camera off' : 'Turn camera on';
}

function toggleLocalMedia(kind) {
    const tracks = kind === 'audio' ? localStream?.getAudioTracks() : localStream?.getVideoTracks();
    if (!tracks?.length) return;
    const enable = !tracks.some((track) => track.enabled);
    tracks.forEach((track) => { track.enabled = enable; });
    syncCallMediaControls();
}

function clearCallTimers() {
    clearTimeout(callRequestTimeout);
    clearTimeout(callConnectionTimeout);
    clearTimeout(callDisconnectTimeout);
    callRequestTimeout = null;
    callConnectionTimeout = null;
    callDisconnectTimeout = null;
}

async function startVideoCall(isOfferer) {
    if (isStartingCall || peerConnection) return;
    isStartingCall = true;
    let attemptId = callAttemptId;
    clearTimeout(callRequestTimeout);
    callRequestTimeout = null;
    setCallUiState('connecting', 'Allow camera and microphone access to continue…');
    try {
        if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
            throw new Error('Video calling is not supported here. Open Promptly in a modern browser over HTTPS.');
        }

        const overlay = document.getElementById('video-overlay');
        const localVid = document.getElementById('local-video');
        const remoteVid = document.getElementById('remote-video');
        const remotePlaceholder = document.getElementById('remote-video-placeholder');
        attemptId = ++callAttemptId;
        overlay.style.display = 'flex';
        remotePlaceholder.hidden = false;
        remoteVid.srcObject = null;
        callConnectionTimeout = setTimeout(() => {
            if (callAttemptId === attemptId && callStatus !== 'idle') {
                endCall(true, 'Camera setup or network connection timed out. Please try again.');
            }
        }, 45_000);

        const acquiredStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        if (callAttemptId !== attemptId) {
            acquiredStream.getTracks().forEach(track => track.stop());
            return;
        }
        localStream = acquiredStream;
        localVid.srcObject = localStream;
        localVid.play?.().catch(() => {});
        syncCallMediaControls();

        const connectionConfig = await loadRtcConfig();
        if (callAttemptId !== attemptId) return;
        peerConnection = new RTCPeerConnection(connectionConfig);
        localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));

        const activeConnection = peerConnection;

        activeConnection.onicecandidate = (event) => {
            if (event.candidate && peerConnection === activeConnection) {
                rtcSignalQueue.sendLocalCandidate(event.candidate, signal => socket.emit('call-signal', signal));
            }
        };
        activeConnection.ontrack = (event) => {
            if (peerConnection !== activeConnection) return;
            remoteVid.srcObject = event.streams[0] || new MediaStream([event.track]);
            remotePlaceholder.hidden = true;
            remoteVid.play?.().catch(() => {});
            setCallUiState('connecting', 'Remote video received · establishing connection…');
        };
        activeConnection.onconnectionstatechange = () => {
            if (peerConnection !== activeConnection) return;
            const state = activeConnection.connectionState;
            if (state === 'connected') {
                clearTimeout(callConnectionTimeout);
                clearTimeout(callDisconnectTimeout);
                callConnectionTimeout = null;
                callDisconnectTimeout = null;
                setCallUiState('connected', 'Connected');
            } else if (state === 'disconnected') {
                setCallUiState('connecting', 'Connection interrupted · trying to reconnect…');
                clearTimeout(callDisconnectTimeout);
                callDisconnectTimeout = setTimeout(() => {
                    if (peerConnection === activeConnection && activeConnection.connectionState === 'disconnected') {
                        endCall(true, 'The connection was lost. Please try again.');
                    }
                }, 8_000);
            } else if (state === 'failed' || state === 'closed') {
                endCall(true, 'The video connection failed. Your network may require a TURN relay.');
            } else if (state === 'connecting') {
                setCallUiState('connecting', 'Connecting video and audio…');
            }
        };

        rtcSignalQueue.attach(activeConnection);

        if (isOfferer) {
            const offer = await activeConnection.createOffer();
            if (callAttemptId !== attemptId || peerConnection !== activeConnection) return;
            await activeConnection.setLocalDescription(offer);
            if (callAttemptId !== attemptId || peerConnection !== activeConnection) return;
            rtcSignalQueue.signalLocalDescription(activeConnection.localDescription, signal => socket.emit('call-signal', signal));
        }
    } catch (error) {
        if (callAttemptId !== attemptId) return;
        const message = error.name === 'NotAllowedError'
            ? 'Camera or microphone permission was denied. Check your browser permissions and try again.'
            : (error.message || 'Could not start the video call. Please try again.');
        endCall(true, message);
    } finally {
        if (callAttemptId === attemptId) isStartingCall = false;
    }
}

async function applyRtcSignal(data, connection, generation) {
    if (!connection || !rtcSignalQueue.isCurrent(connection, generation) || connection !== peerConnection) return;
    if (data.sdp) {
        await connection.setRemoteDescription(data.sdp);
        if (!rtcSignalQueue.isCurrent(connection, generation) || connection !== peerConnection) return;
        if (data.sdp.type === 'offer') {
            const answer = await connection.createAnswer();
            if (!rtcSignalQueue.isCurrent(connection, generation) || connection !== peerConnection) return;
            await connection.setLocalDescription(answer);
            if (!rtcSignalQueue.isCurrent(connection, generation) || connection !== peerConnection) return;
            rtcSignalQueue.signalLocalDescription(connection.localDescription, signal => socket.emit('call-signal', signal));
        }
    } else if (data.candidate) {
        await connection.addIceCandidate(data.candidate);
    }
}
rtcSignalQueue.setApplySignal(applyRtcSignal);
rtcSignalQueue.onError = (error) => {
    console.error('WebRTC signaling failed:', error);
    endCall(true, 'The video connection could not be established. Please try calling again.');
};

const emojiPickerDialog = document.getElementById('emoji-picker-dialog');
const emojiPickerSearch = document.getElementById('emoji-picker-search');
const emojiPickerCategories = document.getElementById('emoji-picker-categories');
const emojiPickerGrid = document.getElementById('emoji-picker-grid');
const emojiPickerMore = document.getElementById('emoji-picker-more');
const emojiPickerStatus = document.getElementById('emoji-picker-status');
let emojiCatalogue = null;
let emojiCataloguePromise = null;
let emojiPickerContext = null;
let emojiPickerCategory = 'Smileys & Emotion';
let emojiPickerLimit = 120;
const emojiCategoryNames = [
    'Smileys & Emotion', 'People & Body', 'Animals & Nature', 'Food & Drink',
    'Activities', 'Travel & Places', 'Objects', 'Symbols', 'Flags', 'All'
];
const iosFaceOrder = ['😀','😃','😄','😁','😆','😅','😂','🤣','🥲','☺️','😊','😇','🙂','🙃','😉','😌','😍','🥰','😘','😗','😙','😚','😋','😛','😝','😜','🤪','🤨','🧐','🤓','😎','🥸','🤩','🥳','😏','😒','😞','😔','😟','😕','🙁','☹️','😣','😖','😫','😩','🥺','😢','😭','😤','😠','😡','🤬','🤯','😳','🥵','🥶','😱','😨','😰','😥','😓','🫣','🤗','🫡','🤔','🫢','🤭','🤫','🤥','😶','😐','😑','😬','🫨','🫠','🙄','😯','😦','😧','😮','😲','🥱','😴','🤤','😪','😵','😵‍💫','🫥','🤐','🥴','🤢','🤮','🤧','😷','🤒','🤕','🤑','🤠','😈','👿','👹','👺','🤡','💩','👻','💀','☠️','👽','👾','🤖','🎃'];

async function loadEmojiCatalogue() {
    if (emojiCatalogue) return emojiCatalogue;
    if (!emojiCataloguePromise) {
        emojiCataloguePromise = fetch('/emoji-data.json', { cache: 'force-cache' })
            .then((response) => {
                if (!response.ok) throw new Error('Emoji catalogue could not be loaded.');
                return response.json();
            })
            .then((items) => {
                if (!Array.isArray(items) || items.length < 1000) throw new Error('Emoji catalogue is incomplete.');
                emojiCatalogue = items;
                return items;
            });
    }
    return emojiCataloguePromise;
}

function renderEmojiCategories() {
    emojiPickerCategories.replaceChildren();
    emojiCategoryNames.forEach((category) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'emoji-category' + (category === emojiPickerCategory ? ' is-selected' : '');
        button.textContent = category === 'All' ? 'All' : category;
        button.setAttribute('aria-pressed', String(category === emojiPickerCategory));
        button.onclick = () => {
            emojiPickerCategory = category;
            emojiPickerLimit = 120;
            renderEmojiPicker();
        };
        emojiPickerCategories.appendChild(button);
    });
}

function renderEmojiPicker() {
    if (!emojiCatalogue) return;
    const query = emojiPickerSearch.value.trim().toLowerCase();
    const filtered = emojiCatalogue.filter((item) => {
        const matchesCategory = emojiPickerCategory === 'All' || item[2] === emojiPickerCategory;
        const matchesSearch = !query || item[1].includes(query) || item[3].includes(query);
        return matchesCategory && matchesSearch;
    });
    if (emojiPickerCategory === 'Smileys & Emotion' && !query) {
        const priority = new Map(iosFaceOrder.map((emoji, index) => [emoji, index]));
        filtered.sort((a, b) => (priority.get(a[0]) ?? 10000) - (priority.get(b[0]) ?? 10000));
    }
    emojiPickerGrid.replaceChildren();
    filtered.slice(0, emojiPickerLimit).forEach((item) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'emoji-catalogue-item';
        button.textContent = item[0];
        button.setAttribute('role', 'option');
        button.setAttribute('aria-label', item[1]);
        button.title = item[1];
        button.onclick = () => {
            const context = emojiPickerContext;
            if (context?.mode === 'reaction') {
                sendReaction(context.target, item[0]);
            } else {
                const start = msgInput.selectionStart ?? msgInput.value.length;
                const end = msgInput.selectionEnd ?? start;
                msgInput.setRangeText(item[0], start, end, 'end');
                msgInput.focus();
                msgInput.dispatchEvent(new Event('input', { bubbles: true }));
            }
            emojiPickerDialog.close();
        };
        emojiPickerGrid.appendChild(button);
    });
    emojiPickerMore.hidden = filtered.length <= emojiPickerLimit;
    emojiPickerStatus.textContent = filtered.length
        ? `${filtered.length.toLocaleString()} emoji available`
        : 'No emoji found. Try another search.';
    renderEmojiCategories();
}

async function openEmojiPicker(mode = 'message', target = null) {
    emojiPickerContext = { mode, target };
    emojiPickerCategory = 'Smileys & Emotion';
    emojiPickerLimit = 120;
    emojiPickerSearch.value = '';
    emojiPickerGrid.replaceChildren();
    emojiPickerStatus.textContent = 'Loading the emoji catalogue…';
    renderEmojiCategories();
    if (!emojiPickerDialog.open) emojiPickerDialog.showModal();
    emojiPickerSearch.focus();
    try {
        await loadEmojiCatalogue();
        renderEmojiPicker();
    } catch {
        emojiCataloguePromise = null;
        emojiPickerStatus.textContent = 'The emoji catalogue could not be loaded. Please try again.';
    }
}

emojiPickerSearch.addEventListener('input', () => {
    emojiPickerCategory = 'All';
    emojiPickerLimit = 120;
    renderEmojiPicker();
});
emojiPickerMore.onclick = () => {
    emojiPickerLimit += 120;
    renderEmojiPicker();
};

const attachmentToggle = document.getElementById('attachment-toggle');
const attachmentMenu = document.getElementById('attachment-menu');
const emojiToggle = document.getElementById('emoji-toggle');

function closeAttachmentMenu(returnFocus = false) {
    attachmentMenu.hidden = true;
    attachmentToggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) attachmentToggle.focus();
}

attachmentToggle.onclick = () => {
    const willOpen = attachmentMenu.hidden;
    attachmentMenu.hidden = !willOpen;
    attachmentToggle.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) attachmentMenu.querySelector('[role="menuitem"]')?.focus();
};
attachmentMenu.addEventListener('keydown', (event) => {
    const items = [...attachmentMenu.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement);
    let nextIndex;
    if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % items.length;
    else if (event.key === 'ArrowUp') nextIndex = (currentIndex - 1 + items.length) % items.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    else return;
    event.preventDefault();
    items[nextIndex].focus();
});
attachmentMenu.addEventListener('click', (event) => {
    const menuItem = event.target.closest('[role="menuitem"]');
    if (!menuItem) return;
    if (menuItem.id === 'emoji-toggle') {
        closeAttachmentMenu();
        openEmojiPicker('message');
        return;
    }
    closeAttachmentMenu();
});
document.addEventListener('pointerdown', (event) => {
    if (!attachmentMenu.hidden && !attachmentMenu.contains(event.target) && event.target !== attachmentToggle) {
        closeAttachmentMenu();
    }
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !attachmentMenu.hidden) closeAttachmentMenu(true);
});

const recordBtn = document.getElementById('record-btn'); // Create this in HTML

recordBtn.onclick = async () => {
    if (!mediaRecorder || mediaRecorder.state === 'inactive') {
        try {
            if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
                throw new Error('Voice recording is not supported by this browser.');
            }
            recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const preferredType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus']
                .find(type => MediaRecorder.isTypeSupported(type));
            mediaRecorder = new MediaRecorder(recordingStream, preferredType ? { mimeType: preferredType } : undefined);
            audioChunks = [];

            mediaRecorder.ondataavailable = (event) => {
                if (event.data && event.data.size) audioChunks.push(event.data);
            };
            mediaRecorder.onstop = () => {
                clearTimeout(recordingTimeout);
                const mimeType = mediaRecorder?.mimeType || audioChunks[0]?.type || 'audio/webm';
                const blob = new Blob(audioChunks, { type: mimeType });
                recordingStream?.getTracks().forEach(track => track.stop());
                recordingStream = null;
                recordBtn.innerText = '🎙 Record';
                recordBtn.setAttribute('aria-label', 'Record voice note');
                mediaRecorder = null;
                audioChunks = [];

                if (!blob.size) return;
                const reader = new FileReader();
                reader.onload = () => {
                    if (typeof reader.result !== 'string' || reader.result.length > 8_000_000) {
                        alert('That voice note is too large to send. Try a shorter recording.');
                        return;
                    }
                    socket.timeout(15_000).emit('send-voice', { blob: reader.result }, (error, result) => {
                        if (error) {
                            alert('Promptly did not confirm the voice note. Check your connection and try again.');
                            return;
                        }
                        if (!result || result.ok !== true) {
                            alert(typeof result?.message === 'string'
                                ? result.message
                                : 'The voice note could not be sent. Please try again.');
                        }
                    });
                };
                reader.onerror = () => alert('Could not process that voice note. Please try again.');
                reader.readAsDataURL(blob);
            };

            mediaRecorder.start();
            recordBtn.innerText = '🛑 Stop';
            recordBtn.setAttribute('aria-label', 'Stop recording voice note');
            recordingTimeout = setTimeout(() => {
                if (mediaRecorder?.state === 'recording') mediaRecorder.stop();
            }, 25_000);
        } catch (error) {
            recordingStream?.getTracks().forEach(track => track.stop());
            recordingStream = null;
            mediaRecorder = null;
            recordBtn.innerText = '🎙 Record';
            recordBtn.setAttribute('aria-label', 'Record voice note');
            alert(error.name === 'NotAllowedError'
                ? 'Microphone permission was denied. Check your browser permissions and try again.'
                : (error.message || 'Could not start voice recording.'));
        }
    } else {
        mediaRecorder.stop();
    }
};

/**
 * 4.6 END CALL FUNCTION
 */
function endCall(notifyPartner = true, message = '') {
    const wasActive = callStatus !== 'idle';
    callAttemptId += 1;
    clearCallTimers();
    isStartingCall = false;
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
        localStream = null;
    }
    if (peerConnection) {
        peerConnection.onicecandidate = null;
        peerConnection.ontrack = null;
        peerConnection.onconnectionstatechange = null;
        peerConnection.close();
        peerConnection = null;
    }
    rtcSignalQueue.reset();
    document.getElementById('local-video').srcObject = null;
    document.getElementById('remote-video').srcObject = null;
    document.getElementById('remote-video-placeholder').hidden = false;
    document.getElementById('video-overlay').style.display = 'none';
    const incomingDialog = document.getElementById('incoming-call-dialog');
    if (incomingDialog?.open) incomingDialog.close();
    setCallUiState('idle');
    syncCallMediaControls();

    if (notifyPartner && wasActive) socket.emit('end-call');
    activeCallRequestId = null;
    if (message) alert(message);
}

// In-call controls only toggle local media tracks; they do not renegotiate the peer connection.
document.getElementById('toggle-mic-btn').onclick = () => toggleLocalMedia('audio');
document.getElementById('toggle-camera-btn').onclick = () => toggleLocalMedia('video');
document.getElementById('end-call-btn').onclick = () => endCall(true);

const incomingCallDialog = document.getElementById('incoming-call-dialog');

function declineIncomingCall() {
    if (!activeCallRequestId) {
        if (incomingCallDialog.open) incomingCallDialog.close();
        return;
    }
    const requestId = activeCallRequestId;
    activeCallRequestId = null;
    if (incomingCallDialog.open) incomingCallDialog.close();
    setCallUiState('idle');
    socket.emit('call-response', { requestId, accepted: false });
}

function acceptIncomingCall() {
    const requestId = activeCallRequestId;
    if (!requestId || callStatus !== 'ringing') return;
    // Consume this invitation immediately so a double-click cannot submit two responses.
    activeCallRequestId = null;
    if (incomingCallDialog.open) incomingCallDialog.close();
    setCallUiState('connecting', 'Preparing your camera and microphone…');
    socket.timeout(8000).emit('call-response', { requestId, accepted: true }, (error, result) => {
        // Ignore a late acknowledgement if the user has already left or ended the call.
        if (callStatus !== 'connecting') return;
        if (error) {
            // The server may have accepted even if its acknowledgement was lost.
            // End the room's call state as well as cleaning up the local UI.
            endCall(true, 'The call could not be confirmed. Check your connection and ask the other person to call again.');
            return;
        }
        if (!result?.ok || !result.accepted) {
            endCall(false, 'That call request has expired. Ask the other person to call again.');
            return;
        }
        startVideoCall(false);
    });
}

document.getElementById('decline-call-btn').onclick = declineIncomingCall;
document.getElementById('accept-call-btn').onclick = acceptIncomingCall;
incomingCallDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    declineIncomingCall();
});
incomingCallDialog.addEventListener('click', (event) => {
    if (event.target === incomingCallDialog) declineIncomingCall();
});

// Socket listener for when the partner hangs up
socket.on('end-call', () => {
    endCall(false);
    alert('The other person ended the call.');
});

/**
 * 5. CHAT ACTIONS (Save, Leave, Report)
 */
const headerToolsToggle = document.getElementById('header-tools-toggle');
const headerToolsMenu = document.getElementById('header-tools-menu');
function closeHeaderTools() {
    if (headerToolsMenu.matches(':popover-open')) headerToolsMenu.hidePopover();
    headerToolsToggle.setAttribute('aria-expanded', 'false');
}
headerToolsToggle.addEventListener('click', () => {
    if (headerToolsMenu.matches(':popover-open')) { closeHeaderTools(); return; }
    const anchor = headerToolsToggle.getBoundingClientRect();
    headerToolsMenu.style.position = 'fixed';
    headerToolsMenu.style.top = Math.min(window.innerHeight - 190, anchor.bottom + 9) + 'px';
    headerToolsMenu.style.left = Math.max(12, Math.min(window.innerWidth - 208, anchor.right - 196)) + 'px';
    headerToolsMenu.showPopover();
    headerToolsToggle.setAttribute('aria-expanded', 'true');
});
headerToolsMenu.addEventListener('click', (event) => { if (event.target.closest('button')) closeHeaderTools(); });
headerToolsMenu.addEventListener('toggle', () => headerToolsToggle.setAttribute('aria-expanded', String(headerToolsMenu.matches(':popover-open'))));
window.addEventListener('resize', closeHeaderTools, { passive: true });
window.addEventListener('scroll', closeHeaderTools, { passive: true, capture: true });

document.getElementById('save-btn').onclick = () => {
    if (chatHistory.length === 0) return alert("No messages to save yet.");
    const logContent = [
        ...(chatHistoryTrimmed ? ['[Earlier messages omitted to keep this download lightweight.]'] : []),
        ...chatHistory
    ].join('\n');
    const blob = new Blob([logContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Promptly_History_${Date.now()}.txt`;
    link.click();
    URL.revokeObjectURL(url);
};

function returnToSetup() {
    try { endCall(false); } catch { /* No active call to clean up. */ }
    closeActiveReactionMenu?.();
    clearReplyTarget();
    chatContainer.style.display = 'none';
    setupDiv.style.display = 'flex';
    messagesDiv.replaceChildren();
    chatHistory = [];
    chatHistoryTrimmed = false;
    pendingSeenMessageIds.clear();
    msgInput.value = '';
    document.getElementById('leave-btn').disabled = false;
    document.getElementById('leave-btn').setAttribute('aria-label', 'Leave chat');
    startBtn.disabled = false;
    startBtn.innerHTML = 'Find a stranger <span aria-hidden="true">→</span>';
    document.title = 'Promptly';
    unreadCount = 0;
}
document.getElementById('leave-btn').onclick = () => {
    const leaveButton = document.getElementById('leave-btn');
    leaveButton.disabled = true;
    leaveButton.setAttribute('aria-label', 'Leaving chat');
    if (socket.connected) socket.emit('leave-chat');
    returnToSetup();
};

const reportDialog = document.getElementById('report-dialog');
const reportForm = document.getElementById('report-form');
const reportReason = document.getElementById('report-reason');
const reportExplanation = document.getElementById('report-explanation');
const reportExplanationWrap = document.getElementById('report-explanation-wrap');
const reportError = document.getElementById('report-error');
const reportSubmit = document.getElementById('report-submit');

document.getElementById('report-btn').onclick = () => {
    reportForm.reset();
    reportError.textContent = '';
    reportExplanation.required = false;
    reportExplanationWrap.hidden = true;
    document.getElementById('report-char-count').textContent = '0';
    reportDialog.showModal();
};

document.getElementById('report-cancel').onclick = () => reportDialog.close();
reportReason.onchange = () => {
    const needsExplanation = reportReason.value === 'other';
    reportExplanationWrap.hidden = !needsExplanation;
    reportExplanation.required = needsExplanation;
    if (needsExplanation) reportExplanation.focus();
};
reportExplanation.oninput = () => {
    document.getElementById('report-char-count').textContent = String(reportExplanation.value.length);
};

reportForm.onsubmit = (event) => {
    event.preventDefault();
    reportError.textContent = '';
    const reason = reportReason.value;
    const explanation = reportExplanation.value.trim();
    if (!reason) {
        reportError.textContent = 'Choose a reason before submitting.';
        return;
    }
    if (reason === 'other' && !explanation) {
        reportError.textContent = 'Please explain what happened.';
        reportExplanation.focus();
        return;
    }

    reportSubmit.disabled = true;
    reportSubmit.textContent = 'Submitting…';
    socket.timeout(10000).emit('submit-report', { reason, explanation }, (timeoutError, result) => {
        reportSubmit.disabled = false;
        reportSubmit.textContent = 'Submit report';
        if (timeoutError || !result) {
            reportError.textContent = 'The server did not respond. Please try again.';
            return;
        }
        if (!result.ok) {
            reportError.textContent = result.message || 'Could not submit your report.';
            return;
        }
        reportDialog.close();
        alert(result.message);
        location.reload();
    });
};

document.getElementById('call-btn').onclick = () => {
    if (callStatus === 'requesting') {
        if (activeCallRequestId) socket.emit('cancel-call', { requestId: activeCallRequestId });
        endCall(false);
        return;
    }
    if (callStatus !== 'idle') return;
    let requestId;
    try {
        requestId = window.PromptlyCallRequestId.create();
    } catch {
        alert('Secure call setup is unavailable in this browser. Update your browser and try again.');
        return;
    }
    activeCallRequestId = requestId;
    setCallUiState('requesting', 'Waiting for the other person to accept…');
    callRequestTimeout = setTimeout(() => {
        if (callStatus === 'requesting' && activeCallRequestId === requestId) {
            socket.emit('cancel-call', { requestId });
            endCall(false);
            alert('No answer yet. You can try calling again.');
        }
    }, 30_000);
    socket.timeout(8000).emit('call-request', { requestId }, (error, result) => {
        if (error) {
            if (callStatus !== 'requesting' || activeCallRequestId !== requestId) return;
            socket.emit('cancel-call', { requestId });
            endCall(false);
            alert('The call request could not be confirmed. Check your connection and try again.');
            return;
        }
        if (!result?.ok || result.requestId !== requestId) {
            if (activeCallRequestId !== requestId) return;
            socket.emit('cancel-call', { requestId });
            endCall(false);
            alert(result?.reason === 'busy'
                ? 'A call is already in progress. Try again in a moment.'
                : 'Could not send the call request. Please try again.');
            return;
        }
        if (activeCallRequestId !== requestId) {
            socket.emit('cancel-call', { requestId });
            return;
        }
        // A fast acceptance may already have moved the UI to connecting before this ack arrives.
        if (callStatus !== 'requesting') return;
    });
};

/**
 * 6. CORE CHAT CONTROLS
 */
startBtn.onclick = () => {
    const name = document.getElementById('name-input').value.trim();
    const interests = document.getElementById('interests-input').value.trim();
    const adultConfirmed = document.getElementById('age-confirmation').checked;

    if (!name) return alert('Please enter your name first.');
    if (!adultConfirmed) return alert('Promptly is intended for adults aged 18 and over.');
    if (!socket.connected) return alert('You are offline. Wait for the connection to return, then try again.');

    localStorage.setItem('Promptly-name', name);
    localStorage.setItem('Promptly-interests', interests);

    socket.emit('find-partner', { name, interests, adultConfirmed: true });

    startBtn.innerText = 'Finding a partner…';
    startBtn.disabled = true;
};

// Typing indicator emission
const aiMentionMenu = document.getElementById('ai-mention-menu');
let aiMentionOpen = false;
function hideAiMentionMenu() {
    aiMentionMenu.hidden = true;
    aiMentionOpen = false;
    msgInput.setAttribute('aria-expanded', 'false');
}
function insertAiMention() {
    const value = msgInput.value;
    const match = value.match(/(^|\s)@[^\s]*$/);
    const prefix = match ? value.slice(0, match.index + match[1].length) : value;
    msgInput.value = prefix + '@ai ';
    hideAiMentionMenu();
    msgInput.focus();
    msgInput.setSelectionRange(msgInput.value.length, msgInput.value.length);
}
function updateAiMentionMenu() {
    const match = msgInput.value.match(/(^|\s)@([\w]*)$/);
    const query = match ? match[2].toLowerCase() : null;
    const shouldShow = query !== null && ('ai'.startsWith(query) || 'promptly'.startsWith(query));
    aiMentionMenu.hidden = !shouldShow;
    aiMentionOpen = shouldShow;
    msgInput.setAttribute('aria-expanded', String(shouldShow));
}
aiMentionMenu.addEventListener('click', (event) => {
    if (event.target.closest('[data-ai-mention]')) insertAiMention();
});
document.addEventListener('pointerdown', (event) => {
    if (!aiMentionMenu.contains(event.target) && event.target !== msgInput) hideAiMentionMenu();
});
msgInput.oninput = () => {
    socket.emit('typing');
    updateAiMentionMenu();
};
msgInput.onkeydown = (event) => {
    if (aiMentionOpen && (event.key === 'Enter' || event.key === 'Tab' || event.key === 'ArrowDown')) {
        event.preventDefault();
        insertAiMention();
        return;
    }
    if (event.key === 'Escape' && aiMentionOpen) { hideAiMentionMenu(); return; }
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); attemptSendMessage(); }
};

const attemptSendMessage = () => {
    const text = msgInput.value.trim();
    if (text) {
        const unlockMatch = text.match(/^\/ai-unlock\s+(.+)$/i);
        if (unlockMatch) {
            socket.emit('unlock-ai-limits', { code: unlockMatch[1] });
            msgInput.value = '';
            hideAiMentionMenu();
            return;
        }
        socket.emit('send-message', { type: 'text', text, ...(activeReply ? { replyTo: activeReply } : {}) });
        msgInput.value = '';
        clearReplyTarget();
    }
};

document.getElementById('send-btn').onclick = attemptSendMessage;


/**
 * 7. SOCKET LISTENERS
 */
socket.on('match-error', (data) => {
    startBtn.disabled = false;
    startBtn.innerHTML = 'Find a stranger <span aria-hidden="true">→</span>';
    alert(data?.message || 'Could not start matching. Please try again.');
});

socket.on('chat-started', (data) => {
    pendingSeenMessageIds.clear();
    clearReplyTarget();
    setupDiv.style.display = 'none';
    chatContainer.style.display = 'flex';

    // Explicitly set the name from the server, not localStorage
    partnerNameDisplay.innerText = data.name;
    console.log("Chat started with:", data.name);
    
    let startMsg = `--- Chat started with ${data.name} ---`;

    // Logic for displaying Shared Interests in the chat UI
    if (data.sharedInterests && data.sharedInterests.length > 0) {
        const interestText = data.sharedInterests.join(', ');
        const infoDiv = document.createElement('div');
        infoDiv.style.cssText = "text-align:center; font-size:0.8rem; margin:10px 0; opacity:0.7; color:var(--accent); font-weight:bold;";
        infoDiv.innerText = `You both like: ${interestText}`;
        messagesDiv.appendChild(infoDiv);
        
        // Add to history log string
        startMsg += ` (Shared interests: ${interestText})`;
    }

    chatHistory = [startMsg];
    chatHistoryTrimmed = false;
});

const pendingSeenMessageIds = new window.PromptlyBoundedSet(200);
function markMessageSeen(messageId) {
    if (typeof messageId !== 'string' || !messageId) return;
    socket.emit('message-seen', { messageId });
    pendingSeenMessageIds.delete(messageId);
}
socket.on('receive-message', (data) => {
    addMessage(data);
    if (data?.sender !== 'Me' && data?.sender !== 'Promptly ✨' && data?.type === 'text' && data?.id) {
        if (document.visibilityState === 'visible') markMessageSeen(data.id);
        else pendingSeenMessageIds.add(data.id);
    }
});
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !pendingSeenMessageIds.size) return;
    for (const messageId of pendingSeenMessageIds) markMessageSeen(messageId);
});
socket.on('message-seen', (data) => {
    const message = typeof data?.messageId === 'string' ? document.getElementById(data.messageId) : null;
    const status = message?.querySelector('.message-status');
    if (!status) return;
    status.textContent = 'Seen';
    status.setAttribute('aria-label', 'Message seen');
    message.classList.add('is-seen');
});

socket.on('receive-reaction', (data) => {
    const targetMsg = document.getElementById(data.messageId);
    if (targetMsg) {
        applyReaction(targetMsg, data.emoji, true);
    }
});

socket.on('ai-unlock-result', (result) => {
    addMessage({ id: `ai-unlock-${Date.now()}`, sender: 'Promptly ✨', type: 'text', text: result.message });
});

socket.on('ai-thinking', () => {
    typingDiv.innerText = 'Promptly is thinking…';
    clearTimeout(typingTimeout);
});

socket.on('ai-done', () => {
    typingDiv.innerText = '';
});

socket.on('display-typing', () => {
    const partner = partnerNameDisplay.innerText;
    typingDiv.innerText = `${partner} is typing...`;
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
        typingDiv.innerText = '';
    }, 2000);
});

const connectionBanner = document.getElementById('connection-banner');
const connectionMessage = document.getElementById('connection-message');
const connectionRetry = document.getElementById('connection-retry');

connectionRetry.onclick = () => location.reload();

socket.on('disconnect', (reason) => {
    if (chatContainer.style.display === 'none') {
        startBtn.disabled = false;
        startBtn.innerHTML = 'Find a stranger <span aria-hidden="true">→</span>';
        return;
    }
    hadSocketDisconnect = true;
    connectionBanner.hidden = false;
    connectionMessage.textContent = 'Connection lost. Promptly is trying to reconnect…';
    connectionRetry.hidden = true;
    document.getElementById('input-area').inert = true;
    document.getElementById('header-actions').inert = true;
    endCall(false);
    if (mediaRecorder?.state === 'recording') mediaRecorder.stop();
    recordingStream?.getTracks().forEach(track => track.stop());
    recordingStream = null;
    clearTimeout(recordingTimeout);
    recordBtn.disabled = true;
});

socket.on('connect', () => {
    if (!hadSocketDisconnect) return;
    connectionMessage.textContent = 'Connection restored. Your previous chat has ended. Start a fresh match to continue.';
    connectionRetry.hidden = false;
    connectionRetry.textContent = 'Find a new partner';
    recordBtn.disabled = false;
});

socket.on('connect_error', () => {
    if (chatContainer.style.display !== 'none') {
        connectionBanner.hidden = false;
        connectionMessage.textContent = 'Unable to reach Promptly. Checking your connection…';
    }
});

socket.on('partner-left', () => {
    returnToSetup();
});

socket.on('report-chat-ended', () => {
    returnToSetup();
});

socket.on('call-request', (data) => {
    if (!data?.requestId) return;
    if (callStatus !== 'idle') {
        socket.emit('call-response', { requestId: data.requestId, accepted: false });
        return;
    }
    activeCallRequestId = data.requestId;
    document.getElementById('incoming-call-copy').textContent = `${String(data.from || 'Your match').slice(0, 32)} wants to start a video call.`;
    setCallUiState('ringing', 'Incoming video call');
    incomingCallDialog.showModal();
});

socket.on('call-cancelled', (data) => {
    if (data?.requestId !== activeCallRequestId) return;
    endCall(false);
    alert('The call request was cancelled or timed out.');
});

socket.on('call-response', (data) => {
    if (callStatus !== 'requesting' || data?.requestId !== activeCallRequestId) return;
    clearTimeout(callRequestTimeout);
    callRequestTimeout = null;
    if (data.accepted) {
        setCallUiState('connecting', 'The other person accepted · connecting…');
        startVideoCall(true);
    } else {
        endCall(false);
        alert('The other person declined the call.');
    }
});

socket.on('call-signal', (data) => {
    if (data && (data.sdp || data.candidate)) rtcSignalQueue.receive(data);
});

/**
 * 8. THEME & INITIALIZATION
 */
const themeToggle = document.getElementById('theme-toggle');
const appearanceDialog = document.getElementById('appearance-dialog');
const themeModeToggle = document.getElementById('theme-mode-toggle');
const allowedPalettes = new Set(['atelier', 'midnight', 'aurora', 'rose', 'forest']);
const browserThemeColor = document.querySelector('meta[name="theme-color"]');
const browserThemeColors = {
    atelier: { dark: '#090a0d', light: '#eef1f8' },
    midnight: { dark: '#080e1d', light: '#edf2fc' },
    aurora: { dark: '#071313', light: '#edf6f3' },
    rose: { dark: '#170d17', light: '#f8eff3' },
    forest: { dark: '#0d140e', light: '#f0f4ed' }
};

function syncBrowserThemeColor() {
    const palette = allowedPalettes.has(document.body.dataset.palette) ? document.body.dataset.palette : 'atelier';
    const mode = document.body.dataset.theme === 'light' ? 'light' : 'dark';
    browserThemeColor?.setAttribute('content', browserThemeColors[palette][mode]);
}

function applyThemeMode(mode) {
    const safeMode = mode === 'light' ? 'light' : 'dark';
    document.body.setAttribute('data-theme', safeMode);
    localStorage.setItem('Promptly-theme', safeMode);
    const nextModeLabel = safeMode === 'light' ? 'Switch to dark mode' : 'Switch to light mode';
    const nextModeIcon = safeMode === 'light' ? '☾' : '☀';
    themeModeToggle.innerHTML = '<span aria-hidden="true">' + nextModeIcon + '</span> ' + nextModeLabel;
    themeModeToggle.setAttribute('aria-label', nextModeLabel);
    themeModeToggle.setAttribute('aria-pressed', String(safeMode === 'light'));
    syncBrowserThemeColor();
}

function applyPalette(palette) {
    const safePalette = allowedPalettes.has(palette) ? palette : 'atelier';
    document.body.setAttribute('data-palette', safePalette);
    localStorage.setItem('Promptly-palette', safePalette);
    document.querySelectorAll('[data-palette-choice]').forEach((button) => {
        const selected = button.dataset.paletteChoice === safePalette;
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-pressed', String(selected));
    });
    syncBrowserThemeColor();
}

function applyMessageBubbleColor(hex) {
    const safeHex = typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex) ? hex : '';
    const customInput = document.getElementById('bubble-custom-colour');
    if (customInput) customInput.value = safeHex || '#b99b63';
    document.querySelectorAll('[data-bubble-color]').forEach((button) => {
        const selected = button.dataset.bubbleColor.toLowerCase() === safeHex.toLowerCase();
        button.classList.toggle('is-selected', selected);
        button.setAttribute('aria-pressed', String(selected));
    });
    if (!safeHex) {
        document.body.style.removeProperty('--bubble-me');
        document.body.style.removeProperty('--bubble-me-border');
        document.body.style.removeProperty('--bubble-me-text');
        localStorage.removeItem('Promptly-bubble-color');
        return;
    }
    const red = parseInt(safeHex.slice(1, 3), 16);
    const green = parseInt(safeHex.slice(3, 5), 16);
    const blue = parseInt(safeHex.slice(5, 7), 16);
    const linear = (channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    };
    const luminance = 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    const whiteContrast = 1.05 / (luminance + 0.05);
    const darkContrast = (luminance + 0.05) / 0.056;
    const textColour = whiteContrast >= darkContrast ? '#ffffff' : '#18202a';
    document.body.style.setProperty('--bubble-me', `linear-gradient(135deg,rgba(${red},${green},${blue},.52),rgba(${red},${green},${blue},.28))`);
    document.body.style.setProperty('--bubble-me-border', `rgba(${red},${green},${blue},.68)`);
    document.body.style.setProperty('--bubble-me-text', textColour);
    localStorage.setItem('Promptly-bubble-color', safeHex);
}

let wallpaperObjectUrl = null;
function applyWallpaper(imageUrl) {
    const chatSurface = document.getElementById('chat-container');
    if (!chatSurface) return;
    let wallpaperBackdrop = chatSurface.querySelector('#wallpaper-backdrop');
    if (!wallpaperBackdrop) {
        wallpaperBackdrop = document.createElement('div');
        wallpaperBackdrop.id = 'wallpaper-backdrop';
        wallpaperBackdrop.setAttribute('aria-hidden', 'true');
        chatSurface.prepend(wallpaperBackdrop);
    }
    const validUrl = typeof imageUrl === 'string' &&
        (imageUrl.startsWith('blob:') ||
            (/^data:image\/(?:webp|png|jpeg);base64,[a-z0-9+/]+=*$/i.test(imageUrl) && imageUrl.length <= 12_000_000));
    if (!validUrl) {
        chatSurface.classList.remove('has-wallpaper');
        chatSurface.style.removeProperty('--user-wallpaper');
        chatSurface.style.removeProperty('--wallpaper-accent-rgb');
        return;
    }
    chatSurface.style.setProperty('--user-wallpaper', `url("${imageUrl}")`);
    chatSurface.classList.add('has-wallpaper');
    deriveWallpaperAccent(imageUrl);
}
function deriveWallpaperAccent(imageUrl) {
    const image = new Image();
    image.onload = () => {
        try {
            const canvas = document.createElement('canvas'); canvas.width = 28; canvas.height = 28;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            context.drawImage(image, 0, 0, 28, 28);
            const ratio = image.naturalWidth / Math.max(1, image.naturalHeight);
            chatContainer.classList.toggle('wallpaper-portrait-source', ratio < 1.15);
            const pixels = context.getImageData(0, 0, 28, 28).data;
            let red = 0, green = 0, blue = 0, total = 0;
            for (let i = 0; i < pixels.length; i += 4) {
                const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
                const max = Math.max(r, g, b), min = Math.min(r, g, b);
                const saturation = max ? (max - min) / max : 0;
                const luminance = (r * .2126 + g * .7152 + b * .0722) / 255;
                const weight = (.2 + saturation * 1.8) * (.35 + (1 - Math.abs(luminance - .52)) * .65);
                red += r * weight; green += g * weight; blue += b * weight; total += weight;
            }
            if (!total) return;
            const rgb = [red, green, blue].map(value => Math.round(value / total)).join(' ');
            chatContainer.style.setProperty('--wallpaper-accent-rgb', rgb);
        } catch (error) { console.warn('Could not sample wallpaper accent:', error.message); }
    };
    image.src = imageUrl;
}
function openWallpaperDatabase() {
    return new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) return reject(new Error('Local image storage is unavailable.'));
        const request = indexedDB.open('PromptlyLocalMedia', 1);
        request.onupgradeneeded = () => {
            if (!request.result.objectStoreNames.contains('settings')) request.result.createObjectStore('settings');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Could not open local image storage.'));
        request.onblocked = () => reject(new Error('Local image storage is busy. Close other Promptly tabs and retry.'));
    });
}
async function saveWallpaperBlob(blob) {
    const db = await openWallpaperDatabase();
    try {
        await new Promise((resolve, reject) => {
            const transaction = db.transaction('settings', 'readwrite');
            transaction.objectStore('settings').put(blob, 'wallpaper');
            transaction.oncomplete = resolve;
            transaction.onerror = () => reject(transaction.error || new Error('Could not save the background image.'));
            transaction.onabort = () => reject(transaction.error || new Error('Background image storage was interrupted.'));
        });
    } finally { db.close(); }
}
async function loadWallpaperBlob() {
    const db = await openWallpaperDatabase();
    try {
        return await new Promise((resolve, reject) => {
            const request = db.transaction('settings', 'readonly').objectStore('settings').get('wallpaper');
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error || new Error('Could not read the saved background image.'));
        });
    } finally { db.close(); }
}
async function removeSavedWallpaper() {
    const db = await openWallpaperDatabase();
    try {
        await new Promise((resolve, reject) => {
            const transaction = db.transaction('settings', 'readwrite');
            transaction.objectStore('settings').delete('wallpaper');
            transaction.oncomplete = resolve;
            transaction.onerror = () => reject(transaction.error || new Error('Could not remove the background image.'));
        });
    } finally { db.close(); }
}
async function restoreSavedWallpaper() {
    try {
        const savedBlob = await loadWallpaperBlob();
        if (savedBlob instanceof Blob && savedBlob.type.startsWith('image/')) {
            if (wallpaperObjectUrl) URL.revokeObjectURL(wallpaperObjectUrl);
            wallpaperObjectUrl = URL.createObjectURL(savedBlob);
            applyWallpaper(wallpaperObjectUrl);
            return;
        }
    } catch (error) {
        console.warn('Could not restore Promptly background image:', error.message);
    }
    // Migrate backgrounds saved by older releases out of the small localStorage quota.
    try {
        const legacyDataUrl = localStorage.getItem('Promptly-wallpaper');
        if (legacyDataUrl) {
            applyWallpaper(legacyDataUrl);
            const response = await fetch(legacyDataUrl);
            await saveWallpaperBlob(await response.blob());
            localStorage.removeItem('Promptly-wallpaper');
        }
    } catch (error) {
        console.warn('Legacy Promptly background could not be migrated:', error.message);
    }
}
applyThemeMode(localStorage.getItem('Promptly-theme'));
applyPalette(localStorage.getItem('Promptly-palette') || 'atelier');
applyMessageBubbleColor(localStorage.getItem('Promptly-bubble-color') || '');
restoreSavedWallpaper();

const layoutToggle = document.getElementById('layout-toggle');
function applyChatLayout(mode) {
    const phoneLayout = mode === 'phone';
    chatContainer.classList.toggle('is-phone-layout', phoneLayout);
    layoutToggle.setAttribute('aria-pressed', String(phoneLayout));
    layoutToggle.title = phoneLayout ? 'Switch to wide desktop layout' : 'Switch to phone layout';
    layoutToggle.setAttribute('aria-label', layoutToggle.title);
    layoutToggle.querySelector('span').textContent = phoneLayout ? 'Wide view' : 'Phone view';
}
applyChatLayout(localStorage.getItem('Promptly-chat-layout') || 'wide');
layoutToggle.onclick = () => {
    const nextMode = chatContainer.classList.contains('is-phone-layout') ? 'wide' : 'phone';
    localStorage.setItem('Promptly-chat-layout', nextMode);
    applyChatLayout(nextMode);
};

themeToggle.onclick = () => appearanceDialog.showModal();
themeModeToggle.onclick = () => applyThemeMode(
    document.body.getAttribute('data-theme') === 'light' ? 'dark' : 'light'
);
document.querySelectorAll('[data-palette-choice]').forEach((button) => {
    button.addEventListener('click', () => applyPalette(button.dataset.paletteChoice));
});
document.querySelectorAll('[data-bubble-color]').forEach((button) => {
    button.addEventListener('click', () => applyMessageBubbleColor(button.dataset.bubbleColor));
});
document.getElementById('bubble-custom-colour').addEventListener('input', (event) => {
    applyMessageBubbleColor(event.target.value);
});
document.querySelectorAll('[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => document.getElementById(button.dataset.closeDialog)?.close());
});
[appearanceDialog, emojiPickerDialog, imageViewerDialog, document.getElementById('gif-dialog'), document.getElementById('sticker-dialog')].forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });
});
imageViewerDialog.addEventListener('close', () => {
    imageViewerContent.removeAttribute('src');
    delete imageViewerDialog.dataset.source;
});

const wallpaperInput = document.getElementById('wallpaper-input');
const wallpaperBrowseButton = document.getElementById('wallpaper-browse-button');
const wallpaperStatus = document.getElementById('wallpaper-status');
wallpaperBrowseButton.onclick = () => wallpaperInput.click();

wallpaperInput.onchange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) { wallpaperStatus.textContent = 'No image selected.'; return; }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8_000_000) {
        wallpaperStatus.textContent = 'Choose a JPG, PNG or WebP image under 8 MB.';
        return;
    }
    wallpaperStatus.textContent = 'Preparing your background image…';
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
        try {
            const scale = Math.min(1, 2560 / image.width, 2560 / image.height);
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(image.width * scale));
            canvas.height = Math.max(1, Math.round(image.height * scale));
            const context = canvas.getContext('2d');
            if (!context) throw new Error('Image processing is unavailable in this browser.');
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            canvas.toBlob(async (blob) => {
                URL.revokeObjectURL(objectUrl);
                if (!blob) { wallpaperStatus.textContent = 'Your browser could not optimise that image. Try a JPG or a smaller image.'; return; }
                if (wallpaperObjectUrl) URL.revokeObjectURL(wallpaperObjectUrl);
                wallpaperObjectUrl = URL.createObjectURL(blob);
                applyWallpaper(wallpaperObjectUrl);
                try {
                    await saveWallpaperBlob(blob);
                    wallpaperStatus.textContent = 'Background applied and saved on this device.';
                } catch (error) {
                    wallpaperStatus.textContent = 'Background applied for this session, but this browser could not save it for next time.';
                    console.warn('Promptly background save failed:', error.message);
                }
            }, 'image/webp', 0.88);
        } catch (error) {
            URL.revokeObjectURL(objectUrl);
            wallpaperStatus.textContent = error.message || 'Could not prepare that image. Please try another.';
        }
    };
    image.onerror = () => { URL.revokeObjectURL(objectUrl); wallpaperStatus.textContent = 'Could not open that image. Please try another.'; };
    image.src = objectUrl;
};

document.getElementById('remove-wallpaper').onclick = async () => {
    try { await removeSavedWallpaper(); } catch (error) { console.warn('Promptly background removal failed:', error.message); }
    localStorage.removeItem('Promptly-wallpaper');
    if (wallpaperObjectUrl) URL.revokeObjectURL(wallpaperObjectUrl);
    wallpaperObjectUrl = null;
    applyWallpaper('');
    wallpaperStatus.textContent = 'Background image removed.';
};

const gifDialog = document.getElementById('gif-dialog');
const gifSearchForm = document.getElementById('gif-search-form');
const gifSearchInput = document.getElementById('gif-search-input');
const gifResults = document.getElementById('gif-results');
const gifStatus = document.getElementById('gif-status');
let activeGifSearch = null;

document.getElementById('gif-btn').onclick = () => {
    if (!gifDialog.open) gifDialog.showModal();
    gifSearchInput.focus();
};
gifSearchForm.onsubmit = async (event) => {
    event.preventDefault();
    const query = gifSearchInput.value.trim();
    if (!query) {
        gifStatus.textContent = 'Type something to search for.';
        return;
    }
    activeGifSearch?.abort();
    activeGifSearch = new AbortController();
    gifResults.replaceChildren();
    gifStatus.textContent = 'Finding the right reaction…';
    try {
        const response = await fetch('/api/gifs/search?q=' + encodeURIComponent(query), {
            cache: 'no-store',
            signal: activeGifSearch.signal
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || 'GIF search is unavailable.');
        const results = Array.isArray(payload.results) ? payload.results : [];
        if (!results.length) {
            gifStatus.textContent = 'No GIFs found. Try a different search.';
            return;
        }
        gifStatus.textContent = `${results.length} reactions found · Tap one to send`;
        results.forEach((result) => {
            if (typeof result.url !== 'string' || typeof result.preview !== 'string') return;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'gif-result';
            button.setAttribute('role', 'listitem');
            button.setAttribute('aria-label', 'Send GIF: ' + String(result.description || 'GIF').slice(0, 80));
            const image = document.createElement('img');
            image.src = result.preview;
            image.alt = '';
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
            button.appendChild(image);
            button.onclick = () => {
                button.disabled = true;
                gifStatus.textContent = 'Sending GIF…';
                socket.timeout(15_000).emit('send-message', { type: 'gif', text: result.url }, (error, acknowledgement) => {
                    button.disabled = false;
                    if (error) {
                        gifStatus.textContent = 'Promptly did not confirm the GIF. Check your connection and try again.';
                        return;
                    }
                    if (!acknowledgement || acknowledgement.ok !== true) {
                        gifStatus.textContent = typeof acknowledgement?.message === 'string'
                            ? acknowledgement.message
                            : 'The GIF could not be sent. Please choose another one.';
                        return;
                    }
                    gifDialog.close();
                });
            };
            gifResults.appendChild(button);
        });
    } catch (error) {
        if (error.name !== 'AbortError') gifStatus.textContent = error.message || 'GIF search failed. Try again.';
    }
};

/**
 * 9. LOCAL STICKER STUDIO
 * Stickers are drawn on-device and sent through the existing safe image-message path.
 * No generated image is uploaded until the user explicitly taps Send sticker.
 */
const stickerDialog = document.getElementById('sticker-dialog');
const stickerCanvas = document.getElementById('sticker-canvas');
const stickerPreview = document.getElementById('sticker-preview');
const stickerPlaceholder = document.getElementById('sticker-preview-placeholder');
const stickerCaption = document.getElementById('sticker-caption');
const stickerStatus = document.getElementById('sticker-status');
const stickerSendButton = document.getElementById('sticker-send');
let selectedStickerEmoji = '🥹';
let selectedStickerStyle = 'atelier';
let stickerDataUrl = '';

const stickerStyles = {
    atelier: { dark: '#282116', light: '#d7bd86', text: '#fff5df', accent: '#f4dfb2' },
    rose: { dark: '#3b2035', light: '#e99cbd', text: '#fff0f6', accent: '#ffd7e8' },
    midnight: { dark: '#172344', light: '#91aaff', text: '#f2f5ff', accent: '#cbd8ff' },
    forest: { dark: '#1b3022', light: '#a8d18c', text: '#f3f8e9', accent: '#d8efc5' }
};

function roundedStickerPath(context, x, y, width, height, radius) {
    context.beginPath();
    context.moveTo(x + radius, y);
    context.lineTo(x + width - radius, y);
    context.quadraticCurveTo(x + width, y, x + width, y + radius);
    context.lineTo(x + width, y + height - radius);
    context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    context.lineTo(x + radius, y + height);
    context.quadraticCurveTo(x, y + height, x, y + height - radius);
    context.lineTo(x, y + radius);
    context.quadraticCurveTo(x, y, x + radius, y);
    context.closePath();
}

function drawStickerCaption(context, value, colors) {
    const caption = String(value || '').trim();
    if (!caption) return;
    context.save();
    context.fillStyle = colors.text;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = '700 32px "DM Sans", sans-serif';
    const words = caption.split(/\s+/);
    const lines = [];
    let line = '';
    for (const word of words) {
        const candidate = line ? line + ' ' + word : word;
        if (line && context.measureText(candidate).width > 390) {
            lines.push(line);
            line = word;
        } else {
            line = candidate;
        }
    }
    if (line) lines.push(line);
    if (lines.length > 2) {
        lines[1] = lines.slice(1).join(' ');
        while (context.measureText(lines[1] + '…').width > 390 && lines[1].length > 1) {
            lines[1] = lines[1].slice(0, -1);
        }
        lines[1] = lines[1].trimEnd() + '…';
        lines.length = 2;
    }
    const startY = lines.length === 1 ? 410 : 388;
    lines.forEach((text, index) => context.fillText(text, 256, startY + index * 42, 390));
    context.restore();
}

function renderStickerPreview() {
    const context = stickerCanvas.getContext('2d');
    if (!context) {
        stickerStatus.textContent = 'Sticker drawing is not supported in this browser.';
        return;
    }
    const colors = stickerStyles[selectedStickerStyle] || stickerStyles.atelier;
    context.clearRect(0, 0, stickerCanvas.width, stickerCanvas.height);
    context.save();
    context.shadowColor = 'rgba(0,0,0,.28)';
    context.shadowBlur = 22;
    context.shadowOffsetY = 12;
    roundedStickerPath(context, 28, 28, 456, 456, 84);
    const gradient = context.createLinearGradient(36, 36, 476, 476);
    gradient.addColorStop(0, colors.dark);
    gradient.addColorStop(1, colors.light);
    context.fillStyle = gradient;
    context.fill();
    context.restore();

    context.save();
    roundedStickerPath(context, 28, 28, 456, 456, 84);
    context.clip();
    context.strokeStyle = colors.accent;
    context.globalAlpha = .55;
    context.lineWidth = 3;
    context.stroke();
    context.fillStyle = colors.accent;
    context.globalAlpha = .28;
    [[94,112,8],[420,106,7],[82,390,6],[432,390,9],[384,70,4],[126,438,5]].forEach(([x,y,r]) => {
        context.beginPath();
        context.arc(x, y, r, 0, Math.PI * 2);
        context.fill();
    });
    context.globalAlpha = 1;
    context.fillStyle = colors.text;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = '220px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    context.fillText(selectedStickerEmoji, 256, 222);
    drawStickerCaption(context, stickerCaption.value, colors);
    context.restore();

    try {
        stickerDataUrl = stickerCanvas.toDataURL('image/png');
        stickerPreview.src = stickerDataUrl;
        stickerPreview.hidden = false;
        stickerPlaceholder.hidden = true;
        stickerSendButton.disabled = false;
        stickerStatus.textContent = 'Ready to send · created privately on this device.';
    } catch {
        stickerDataUrl = '';
        stickerSendButton.disabled = true;
        stickerStatus.textContent = 'Could not create that sticker. Try again.';
    }
}

function invalidateStickerPreview() {
    stickerDataUrl = '';
    stickerSendButton.disabled = true;
    stickerPreview.hidden = true;
    stickerPlaceholder.hidden = false;
    stickerStatus.textContent = 'Your changes are ready. Create a new preview.';
}

document.getElementById('sticker-btn').onclick = () => {
    if (!stickerDialog.open) stickerDialog.showModal();
};
document.querySelectorAll('[data-sticker-emoji]').forEach((button) => {
    button.addEventListener('click', () => {
        selectedStickerEmoji = button.dataset.stickerEmoji;
        document.querySelectorAll('[data-sticker-emoji]').forEach((choice) => {
            choice.setAttribute('aria-pressed', String(choice === button));
        });
        invalidateStickerPreview();
    });
});
document.querySelectorAll('[data-sticker-style]').forEach((button) => {
    button.addEventListener('click', () => {
        selectedStickerStyle = button.dataset.stickerStyle;
        document.querySelectorAll('[data-sticker-style]').forEach((choice) => {
            choice.setAttribute('aria-pressed', String(choice === button));
        });
        invalidateStickerPreview();
    });
});
stickerCaption.addEventListener('input', invalidateStickerPreview);
document.getElementById('sticker-create').onclick = renderStickerPreview;
stickerSendButton.onclick = () => {
    if (!stickerDataUrl || imageUploadInFlight) return;
    const waitMs = 2000 - (Date.now() - lastImageUploadAt);
    if (waitMs > 0) {
        stickerStatus.textContent = `Please wait ${Math.ceil(waitMs / 1000)} second(s) before sending another image.`;
        return;
    }
    if (!socket.connected) {
        stickerStatus.textContent = 'Reconnecting… wait until your chat is connected before sending.';
        return;
    }
    imageUploadInFlight = true;
    lastImageUploadAt = Date.now();
    stickerStatus.textContent = 'Sending your sticker…';
    socket.timeout(15_000).emit('send-message', { type: 'image', text: stickerDataUrl }, (error, result) => {
        imageUploadInFlight = false;
        if (error) {
            stickerStatus.textContent = 'Promptly did not confirm the sticker upload. Check your connection and try again.';
            return;
        }
        if (!result || result.ok !== true) {
            stickerStatus.textContent = typeof result?.message === 'string'
                ? result.message
                : 'The server could not accept this sticker. Please try again.';
            return;
        }
        stickerDataUrl = '';
        invalidateStickerPreview();
        stickerDialog.close();
    });
};

window.onload = () => {
    const nameInput = document.getElementById('name-input');
    const savedName = localStorage.getItem('Promptly-name');
    const interestsInput = document.getElementById('interests-input');
    const savedInterests = localStorage.getItem('Promptly-interests');

    // Restore the last-used matching profile after a reconnect or page refresh.
    if (savedName && nameInput.value === "") nameInput.value = savedName;
    if (savedInterests && interestsInput.value === "") interestsInput.value = savedInterests;

    const clearSavedProfileBtn = document.getElementById('clear-saved-profile');
    const savedProfileStatus = document.getElementById('saved-profile-status');
    clearSavedProfileBtn.hidden = !savedName && !savedInterests;
    clearSavedProfileBtn.onclick = () => {
        localStorage.removeItem('Promptly-name');
        localStorage.removeItem('Promptly-interests');
        nameInput.value = '';
        interestsInput.value = '';
        clearSavedProfileBtn.hidden = true;
        savedProfileStatus.textContent = 'Your saved name and interests were cleared from this device.';
    };
};

// Emoji Bar functionality
document.querySelectorAll('#emoji-bar button').forEach(emojiSpan => {
    emojiSpan.onclick = () => {
        msgInput.value += emojiSpan.innerText;
        msgInput.focus();
    };
});