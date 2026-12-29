const socket = io();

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
 * 2. REACTION SYSTEM (Floating Menu)
 */
function showReactionMenu(e, msgElement) {
    e.stopPropagation();
    document.querySelectorAll('.reaction-menu').forEach(menu => menu.remove());

    const menu = document.createElement('div');
    menu.className = 'reaction-menu';
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', 'React to message');
    const reactionEmojis = ['❤️', '🔥', '😂', '👍', '✨', '😮'];

    reactionEmojis.forEach(emoji => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'reaction-option';
        button.textContent = emoji;
        button.setAttribute('aria-label', `React with ${emoji}`);
        button.onclick = (ev) => {
            ev.stopPropagation();
            applyReaction(msgElement, emoji, false);
            socket.emit('send-reaction', { emoji, messageId: msgElement.id });
            menu.remove();
        };
        menu.appendChild(button);
    });

    document.body.appendChild(menu);
    const rect = msgElement.getBoundingClientRect();
    const menuWidth = menu.offsetWidth;
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - menuWidth / 2, window.innerWidth - menuWidth - 8));
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(8, rect.top - menu.offsetHeight - 10)}px`;

    const closeHandler = (event) => {
        if (!menu.contains(event.target)) {
            menu.remove();
            window.removeEventListener('pointerdown', closeHandler);
        }
    };
    setTimeout(() => window.addEventListener('pointerdown', closeHandler), 0);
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
    let badge = container.querySelector(`.${reactorClass}`);
    if (!badge) {
        badge = document.createElement('span');
        badge.className = `reaction-badge ${reactorClass}`;
        container.appendChild(badge);
    }
    badge.textContent = emoji;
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
        const img = document.createElement('img');
        if (typeof data.text === 'string' &&
            /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(data.text)) {
            img.src = data.text;
            img.alt = 'Shared image';
            img.style.maxWidth = '100%';
            img.style.borderRadius = '12px';
            img.style.display = 'block';
            msgDiv.appendChild(img);
            appendChatHistory(`${data.sender} [${timeStr}]: (Image)`);
        } else {
            msgDiv.textContent = '[Unsupported image]';
            appendChatHistory(`${data.sender} [${timeStr}]: (Unsupported image)`);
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

    // Unread Count logic
    if (!isFocused && side === 'stranger') {
        unreadCount++;
        document.title = `(${unreadCount}) New Message!`;
    }

    // Keep message reactions available to pointer and keyboard users.
    msgDiv.tabIndex = 0;
    msgDiv.setAttribute('role', 'group');
    msgDiv.setAttribute('aria-label', `Message from ${data.sender || 'Stranger'}. Press Enter or Space to react.`);
    msgDiv.onclick = (e) => showReactionMenu(e, msgDiv);
    msgDiv.onkeydown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            showReactionMenu(event, msgDiv);
        }
    };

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

document.getElementById('image-input').onchange = (event) => {
    const input = event.target;
    const file = input.files[0];
    if (!file) return;

    const allowedTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
        alert('Choose a PNG, JPEG, GIF, or WebP image.');
        input.value = '';
        return;
    }
    // Base64 expands the file by roughly one third; stay below the server's 8 MB data-URL limit.
    if (file.size > 5_500_000) {
        alert('Images must be 5.5 MB or smaller.');
        input.value = '';
        return;
    }
    if (imageUploadInFlight) {
        alert('An image is still being prepared. Please wait a moment.');
        input.value = '';
        return;
    }
    imageUploadInFlight = true;

    const reader = new FileReader();
    reader.onload = () => {
        if (typeof reader.result !== 'string' || reader.result.length > 8_000_000) {
            imageUploadInFlight = false;
            alert('This image is too large to send.');
            return;
        }
        const imageWaitMs = 2000 - (Date.now() - lastImageUploadAt);
        if (imageWaitMs > 0) {
            imageUploadInFlight = false;
            alert(`Please wait ${Math.ceil(imageWaitMs / 1000)} second(s) before sending another image.`);
            return;
        }
        lastImageUploadAt = Date.now();
        socket.emit('send-message', { type: 'image', text: reader.result });
        imageUploadInFlight = false;
    };
    reader.onerror = () => {
        imageUploadInFlight = false;
        alert('Could not read that image. Please try another file.');
    };
    reader.readAsDataURL(file);
    input.value = '';
};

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
        const attemptId = ++callAttemptId;
        overlay.style.display = 'flex';
        remotePlaceholder.hidden = false;
        remoteVid.srcObject = null;
        callConnectionTimeout = setTimeout(() => {
            if (callAttemptId === attemptId && callStatus !== 'idle') {
                endCall(true, 'Camera setup or network connection timed out. Please try again.');
            }
        }, 45_000);

        localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        if (callAttemptId !== attemptId) {
            localStream.getTracks().forEach(track => track.stop());
            localStream = null;
            return;
        }
        localVid.srcObject = localStream;
        localVid.play?.().catch(() => {});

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
            await activeConnection.setLocalDescription(offer);
            rtcSignalQueue.signalLocalDescription(activeConnection.localDescription, signal => socket.emit('call-signal', signal));
        }
    } catch (error) {
        const message = error.name === 'NotAllowedError'
            ? 'Camera or microphone permission was denied. Check your browser permissions and try again.'
            : (error.message || 'Could not start the video call. Please try again.');
        endCall(true, message);
    } finally {
        isStartingCall = false;
    }
}

async function applyRtcSignal(data, connection) {
    if (!connection || connection !== peerConnection) return;
    if (data.sdp) {
        await connection.setRemoteDescription(data.sdp);
        if (data.sdp.type === 'offer') {
            const answer = await connection.createAnswer();
            await connection.setLocalDescription(answer);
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
                    socket.emit('send-voice', { blob: reader.result });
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
    setCallUiState('idle');

    if (notifyPartner && wasActive) socket.emit('end-call');
    activeCallRequestId = null;
    if (message) alert(message);
}

// Button listener
document.getElementById('end-call-btn').onclick = () => endCall(true);

// Socket listener for when the partner hangs up
socket.on('end-call', () => {
    endCall(false);
    alert('The other person ended the call.');
});

/**
 * 5. CHAT ACTIONS (Save, Leave, Report)
 */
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

document.getElementById('leave-btn').onclick = () => {
    if (confirm("Are you sure you want to disconnect? The chat history will be lost unless saved.")) {
        location.reload();
    }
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
    setCallUiState('requesting', 'Waiting for the other person to accept…');
    callRequestTimeout = setTimeout(() => {
        if (callStatus === 'requesting') {
            if (activeCallRequestId) socket.emit('cancel-call', { requestId: activeCallRequestId });
            endCall(false);
            alert('No answer yet. You can try calling again.');
        }
    }, 30_000);
    socket.emit('call-request', {}, (result) => {
        if (!result?.ok) {
            clearTimeout(callRequestTimeout);
            callRequestTimeout = null;
            endCall(false);
            alert(result?.reason === 'busy'
                ? 'A call is already in progress. Try again in a moment.'
                : 'Could not send the call request. Please try again.');
            return;
        }
        if (callStatus !== 'requesting') {
            socket.emit('cancel-call', { requestId: result.requestId });
            return;
        }
        activeCallRequestId = result.requestId;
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
        socket.emit('send-message', { type: 'text', text });
        msgInput.value = '';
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

socket.on('receive-message', (data) => {
    addMessage(data);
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
    alert("The stranger has disconnected.");
    location.reload();
});

socket.on('report-chat-ended', () => {
    location.reload();
});

socket.on('call-request', (data) => {
    if (!data?.requestId) return;
    if (callStatus !== 'idle') {
        socket.emit('call-response', { requestId: data.requestId, accepted: false });
        return;
    }
    activeCallRequestId = data.requestId;
    setCallUiState('ringing', 'Incoming video call');
    const accept = confirm(`${data.from} wants to start a video call. Accept?`);
    if (accept) {
        setCallUiState('connecting', 'Preparing your camera and microphone…');
        socket.emit('call-response', { requestId: data.requestId, accepted: true }, (result) => {
            if (!result?.ok || !result.accepted) {
                endCall(false);
                alert('That call request has expired. Ask the other person to call again.');
                return;
            }
            startVideoCall(false);
        });
    } else {
        setCallUiState('idle');
        activeCallRequestId = null;
        socket.emit('call-response', { requestId: data.requestId, accepted: false });
    }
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
const savedTheme = localStorage.getItem('Promptly-theme');
if (savedTheme === 'light' || savedTheme === 'dark') {
    document.body.setAttribute('data-theme', savedTheme);
}
themeToggle.innerText = document.body.getAttribute('data-theme') === 'light' ? '🌙' : '☀️';
themeToggle.onclick = () => {
    const body = document.body;
    const newTheme = body.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    body.setAttribute('data-theme', newTheme);
    localStorage.setItem('Promptly-theme', newTheme);
    themeToggle.innerText = newTheme === 'light' ? '🌙' : '☀️';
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