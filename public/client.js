const socket = io();

// State management
let localStream;
let peerConnection;
let mediaRecorder;
let audioChunks = [];
const rtcConfig = { 
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' }
    ] 
};
let chatHistory = []; 
let isFocused = true;
let unreadCount = 0;
let typingTimeout;
let isSearching = false;
const searchStatus = document.getElementById('search-status');
const cancelSearchBtn = document.getElementById('cancel-search-btn');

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
/**
 * 3. MESSAGE RENDERING & SMART SCROLL
 */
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
            chatHistory.push(`${data.sender} [${timeStr}]: (Image)`);
        } else {
            msgDiv.textContent = '[Unsupported image]';
            chatHistory.push(`${data.sender} [${timeStr}]: (Unsupported image)`);
        }
    } else if (data.type === 'audio') {
        const audio = document.createElement('audio');
        if (typeof data.text === 'string' &&
            /^data:audio\/(?:ogg|webm|mpeg|wav|mp4)(?:;[^,]*)?;base64,/i.test(data.text)) {
            audio.controls = true;
            audio.src = data.text;
            msgDiv.appendChild(audio);
            chatHistory.push(`${data.sender} [${timeStr}]: (Voice Note)`);
        } else {
            msgDiv.textContent = '[Unsupported voice note]';
            chatHistory.push(`${data.sender} [${timeStr}]: (Unsupported voice note)`);
        }
    } else {
        const messageText = document.createElement('div');
        messageText.textContent = typeof data.text === 'string' ? data.text : '';
        msgDiv.appendChild(messageText);
        chatHistory.push(`${data.sender} [${timeStr}]: ${messageText.textContent}`);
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

    // Attach reaction click event
    msgDiv.onclick = (e) => showReactionMenu(e, msgDiv);

    // Smart Auto-Scroll Calculation
    const threshold = 100; 
    const isAtBottom = (messagesDiv.scrollHeight - messagesDiv.clientHeight) <= (messagesDiv.scrollTop + threshold);

    messagesDiv.appendChild(msgDiv);

    if (isAtBottom) {
        messagesDiv.scrollTop = messagesDiv.scrollHeight;
    }
}

/**
 * 4. MEDIA & FILE HANDLING
 */
document.getElementById('image-input').onchange = (e) => {
    const file = e.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = (ev) => {
            socket.emit('send-message', { 
                type: 'image', 
                text: ev.target.result 
            });
        };
        reader.readAsDataURL(file);
    }
};

/**
 * 4.5 VIDEO CALLING
 */
async function startVideoCall(isOfferer) {
    try {
        const overlay = document.getElementById('video-overlay');
        const localVid = document.getElementById('local-video');
        const remoteVid = document.getElementById('remote-video');
        
        localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        
        overlay.style.display = 'flex'; // Show the UI
        localVid.srcObject = localStream;

        peerConnection = new RTCPeerConnection(rtcConfig);
        
        // Add tracks
        localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));

        peerConnection.onicecandidate = (e) => {
            if (e.candidate) socket.emit('call-signal', { candidate: e.candidate });
        };

        peerConnection.ontrack = (e) => {
            remoteVid.srcObject = e.streams[0];
        };

        if (isOfferer) {
            const offer = await peerConnection.createOffer();
            await peerConnection.setLocalDescription(offer);
            socket.emit('call-signal', { sdp: offer });
        }
    } catch (err) {
        alert("Camera access denied.");
    }
}

const recordBtn = document.getElementById('record-btn'); // Create this in HTML

recordBtn.onclick = async () => {
    if (!mediaRecorder || mediaRecorder.state === "inactive") {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        audioChunks = [];
        
        mediaRecorder.ondataavailable = (e) => audioChunks.push(e.data);
        mediaRecorder.onstop = () => {
            const blob = new Blob(audioChunks, { type: 'audio/ogg; codecs=opus' });
            const reader = new FileReader();
            reader.onload = (ev) => socket.emit('send-voice', { blob: ev.target.result });
            reader.readAsDataURL(blob);
        };

        mediaRecorder.start();
        recordBtn.innerText = "🛑 Stop";
    } else {
        mediaRecorder.stop();
        recordBtn.innerText = "🎤 Record";
    }
};

/**
 * 4.6 END CALL FUNCTION
 */
function endCall(notifyPartner = true) {
    const overlay = document.getElementById('video-overlay');
    
    // Stop all camera/mic tracks
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
    }
    
    // Close Peer Connection
    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }

    overlay.style.display = 'none'; // Hide UI
    
    if (notifyPartner) {
        socket.emit('end-call');
    }
}

// Button listener
document.getElementById('end-call-btn').onclick = () => endCall(true);

// Socket listener for when the partner hangs up
socket.on('end-call', () => {
    alert("Partner ended the call.");
    endCall(false);
});

/**
 * 5. CHAT ACTIONS (Save, Leave, Report)
 */
document.getElementById('save-btn').onclick = () => {
    if (chatHistory.length === 0) return alert("No messages to save yet.");
    const logContent = chatHistory.join('\n');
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

document.getElementById('report-btn').onclick = () => {
    if (confirm("Report this user for inappropriate behavior? This will end the chat.")) {
        alert("User reported. Thank you for keeping Promptly safe.");
        location.reload();
    }
};

document.getElementById('call-btn').onclick = () => {
    alert("Call request sent. Waiting for partner...");
    socket.emit('call-request');
};

/**
 * 6. CORE CHAT CONTROLS
 */
startBtn.onclick = () => {
    if (isSearching) return;
    const name = document.getElementById('name-input').value.trim();
    const interests = document.getElementById('interests-input').value.trim();
    
    if (!name) return alert("Please enter your name first!");
    
    // PERSISTENCE: Save name for next refresh
    localStorage.setItem('Promptly-name', name);
    
    socket.emit('find-partner', { name, interests });
    
    isSearching = true;
    startBtn.innerText = "Searching…";
    startBtn.disabled = true;
    cancelSearchBtn.hidden = false;
    searchStatus.textContent = 'Finding someone for you…';
};

cancelSearchBtn.onclick = () => {
    if (!isSearching) return;
    socket.emit('cancel-search');
    cancelSearchBtn.disabled = true;
    searchStatus.textContent = 'Cancelling search…';
};

// Typing indicator emission
msgInput.oninput = () => {
    socket.emit('typing');
};

const attemptSendMessage = () => {
    const text = msgInput.value.trim();
    if (text) {
        socket.emit('send-message', { type: 'text', text });
        msgInput.value = '';
    }
};

document.getElementById('send-btn').onclick = attemptSendMessage;
msgInput.onkeypress = (e) => { if (e.key === 'Enter') attemptSendMessage(); };

/**
 * 7. SOCKET LISTENERS
 */
socket.on('searching', (data) => {
    if (isSearching) searchStatus.textContent = data.message;
});

socket.on('search-cancelled', () => {
    isSearching = false;
    startBtn.disabled = false;
    startBtn.innerHTML = 'Find a stranger <span aria-hidden="true">→</span>';
    cancelSearchBtn.hidden = true;
    cancelSearchBtn.disabled = false;
    searchStatus.textContent = 'Search cancelled. You can try again whenever you’re ready.';
});

socket.on('search-error', (data) => {
    isSearching = false;
    startBtn.disabled = false;
    startBtn.innerHTML = 'Find a stranger <span aria-hidden="true">→</span>';
    cancelSearchBtn.hidden = true;
    searchStatus.textContent = data.message || 'Something went wrong. Please try again.';
});

socket.on('chat-started', (data) => {
    isSearching = false;
    searchStatus.textContent = '';
    cancelSearchBtn.hidden = true;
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

socket.on('display-typing', () => {
    const partner = partnerNameDisplay.innerText;
    typingDiv.innerText = `${partner} is typing...`;
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
        typingDiv.innerText = '';
    }, 2000);
});

socket.on('partner-left', () => {
    endCall(false);
    alert("The stranger has disconnected.");
    location.reload();
});

socket.on('connect', () => {
    if (isSearching) {
        isSearching = false;
        startBtn.disabled = false;
        startBtn.innerHTML = 'Find a stranger <span aria-hidden="true">→</span>';
        cancelSearchBtn.hidden = true;
        searchStatus.textContent = 'Connection restored. Start a new search when you’re ready.';
    }
});

socket.on('call-request', (data) => {
    const accept = confirm(`${data.from} wants to start a video call. Accept?`);
    if (accept) {
        socket.emit('call-response', { accepted: true });
        startVideoCall(false); // Start as the 'answerer'
    } else {
        socket.emit('call-response', { accepted: false });
    }
});

socket.on('call-response', (data) => {
    if (data.accepted) {
        startVideoCall(true); // Start as the 'offerer'
    } else {
        alert("Partner declined the call.");
    }
});

socket.on('call-signal', async (data) => {
    if (data.sdp) {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(data.sdp));
        if (data.sdp.type === 'offer') {
            const answer = await peerConnection.createAnswer();
            await peerConnection.setLocalDescription(answer);
            socket.emit('call-signal', { sdp: answer });
        }
    } else if (data.candidate) {
        await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
    }
});

/**
 * 8. THEME & INITIALIZATION
 */
document.getElementById('theme-toggle').onclick = () => {
    const body = document.body;
    const currentTheme = body.getAttribute('data-theme');
    const newTheme = currentTheme === 'light' ? 'dark' : 'light';
    body.setAttribute('data-theme', newTheme);
    document.getElementById('theme-toggle').innerText = newTheme === 'light' ? '☀️' : '🌙';
};

window.onload = () => {
    const nameInput = document.getElementById('name-input');
    const savedName = localStorage.getItem('Promptly-name');

    // Only restore saved name if the input is currently empty
    if (savedName && nameInput.value === "") {
        nameInput.value = savedName;
    }
};

// Emoji Bar functionality
document.querySelectorAll('#emoji-bar span').forEach(emojiSpan => {
    emojiSpan.onclick = () => {
        msgInput.value += emojiSpan.innerText;
        msgInput.focus();
    };
});