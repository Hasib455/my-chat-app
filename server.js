require('dotenv').config(); // MUST BE LINE 1
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const { randomUUID, timingSafeEqual } = require('crypto');
const { GoogleGenAI } = require("@google/genai");

// Debugging check: this will print 'true' if the key loaded correctly
console.log("API Key loaded:", !!process.env.GOOGLE_API_KEY);

const ai = new GoogleGenAI({ 
    apiKey: process.env.GOOGLE_API_KEY // Ensure this variable name matches your .env file
});
const app = express();
const server = http.createServer(app);

/** 
 * Initialize Socket.io with a 10MB buffer. 
 * This is CRITICAL for the image-sharing feature to work without disconnecting.
 */
const io = new Server(server, { 
    maxHttpBufferSize: 1e7 
});

app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html') || filePath.endsWith('client.js')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        }
    }
}));

// State management for matchmaking
let waitingUsers = [];
let rooms = {}; 
let users = {};
const roomHistory = new Map();
const roomAiUsage = new Map();
const AI_REQUEST_COOLDOWN_MS = 8_000;
const AI_ROOM_LIMIT = 12;
const AI_PROMPT_MAX_LENGTH = 1_200;
const AI_UNLOCK_CODE = process.env.PROMPTLY_AI_UNLOCK_CODE || '';

io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    /**
     * FEATURE: Interest-Based Matching
     */
    socket.on('find-partner', (data) => {
        // Store user display name
        users[socket.id] = data.name || "Stranger";
        
        // Parse interests into a clean array
        const userInterests = data.interests 
            ? data.interests.toLowerCase().split(',').map(i => i.trim()).filter(i => i !== "") 
            : [];

        // Look for a partner with at least one matching interest
        let partnerIndex = waitingUsers.findIndex(u => 
            u.id !== socket.id && u.interests.some(i => userInterests.includes(i))
        );
        
        // Fallback: If no interest match, pick the person who has been waiting the longest
        if (partnerIndex === -1 && waitingUsers.length > 0) {
            partnerIndex = waitingUsers.findIndex(u => u.id !== socket.id);
        }

        if (partnerIndex !== -1) {
            // Match found! Remove them from the waiting queue
            const partner = waitingUsers.splice(partnerIndex, 1)[0];
            const roomId = `room-${socket.id}-${partner.id}`;
            
            socket.join(roomId);
            partner.socket.join(roomId);
            
            // Map both users to this room
            rooms[socket.id] = roomId;
            rooms[partner.id] = roomId;
            roomHistory.set(roomId, []);
            roomAiUsage.set(roomId, { count: 0, inFlight: false, bypassEnabled: false });

            // NEW FUNCTION: Calculate shared interests to mention them in chat
            const shared = userInterests.filter(i => partner.interests.includes(i));
            
            // Notify both clients that the chat has started (Including shared interests)
            io.to(socket.id).emit('chat-started', { 
                name: users[partner.id], 
                sharedInterests: shared 
            });
            io.to(partner.id).emit('chat-started', { 
                name: users[socket.id], 
                sharedInterests: shared 
            });
            
            console.log(`Matched: ${users[socket.id]} and ${users[partner.id]}`);
        } else {
            // No match yet, add to queue
            const alreadyWaiting = waitingUsers.find(u => u.id === socket.id);
            if (!alreadyWaiting) {
                waitingUsers.push({ 
                    id: socket.id, 
                    socket: socket, 
                    interests: userInterests 
                });
            }
        }
    });

    // Secret, server-validated room unlock. The code is never broadcast as a chat message.
    socket.on('unlock-ai-limits', (data) => {
        const roomId = rooms[socket.id];
        const supplied = typeof data?.code === 'string' ? data.code : '';
        if (!roomId || !AI_UNLOCK_CODE || supplied.length > 256) return;
        const expectedBuffer = Buffer.from(AI_UNLOCK_CODE);
        const suppliedBuffer = Buffer.from(supplied);
        const valid = expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
        if (!valid) {
            socket.emit('ai-unlock-result', { ok: false, message: 'That unlock code is not valid.' });
            return;
        }
        const usage = roomAiUsage.get(roomId);
        if (!usage) return;
        usage.bypassEnabled = true;
        roomAiUsage.set(roomId, usage);
        io.to(roomId).emit('ai-unlock-result', { ok: true, message: 'Private AI mode enabled for this chat. The room question cap and cooldown are lifted.' });
    });

    /**
     * FEATURE: Messaging (Text & Images)
     */
    socket.on('send-message', async (data) => {
        const roomId = rooms[socket.id];
        if (!roomId || !data || typeof data.text !== 'string') return;

        const messageType = data.type === 'image' ? 'image' : 'text';
        const message = { id: randomUUID(), type: messageType, text: data.text };
        socket.emit('receive-message', { ...message, sender: 'Me' });
        socket.to(roomId).emit('receive-message', { ...message, sender: users[socket.id] });

        if (messageType === 'text') {
            const history = roomHistory.get(roomId) || [];
            history.push({ sender: users[socket.id] || 'Stranger', text: data.text.slice(0, 4000) });
            if (history.length > 16) history.splice(0, history.length - 16);
            roomHistory.set(roomId, history);
        }

        // Mention @ai or @Promptly anywhere in a text message to summon the shared assistant.
        const mention = messageType === 'text' ? data.text.match(/(^|\s)@(promptly|ai)\b/i) : null;
        if (!mention) return;
        const userQuery = data.text.replace(mention[0], ' ').trim();
        const usage = roomAiUsage.get(roomId) || { count: 0, inFlight: false };
        const sendAiNotice = (text) => io.to(roomId).emit('receive-message', {
            id: randomUUID(), sender: 'Promptly ✨', type: 'text', text
        });

        if (!userQuery) {
            io.to(roomId).emit('receive-message', {
                id: randomUUID(), sender: 'Promptly ✨', type: 'text',
                text: 'I’m here! Add a question after @ai and I’ll jump in.'
            });
            return;
        }
        if (userQuery.length > AI_PROMPT_MAX_LENGTH) {
            sendAiNotice(`That prompt is a bit long. Keep AI requests under ${AI_PROMPT_MAX_LENGTH.toLocaleString()} characters.`);
            return;
        }
        if (usage.inFlight) {
            sendAiNotice('I’m already answering a question in this chat — give me a moment. 😊');
            return;
        }
        if (!usage.bypassEnabled && usage.count >= AI_ROOM_LIMIT) {
            sendAiNotice(`This chat has reached its ${AI_ROOM_LIMIT}-question AI limit. Start a new chat to continue.`);
            return;
        }
        const now = Date.now();
        const waitMs = AI_REQUEST_COOLDOWN_MS - (now - (socket.data.aiLastRequestAt || 0));
        if (!usage.bypassEnabled && waitMs > 0) {
            sendAiNotice(`One sec! You can ask me again in ${Math.ceil(waitMs / 1000)} seconds.`);
            return;
        }

        usage.count += 1;
        usage.inFlight = true;
        usage.lastRequestAt = now;
        roomAiUsage.set(roomId, usage);
        socket.data.aiLastRequestAt = now;

        io.to(roomId).emit('ai-thinking');
        try {
            if (!process.env.GOOGLE_API_KEY) throw new Error('Gemini is not configured on the server.');
            const historyText = (roomHistory.get(roomId) || []).slice(-12)
                .map(item => `${item.sender}: ${item.text}`).join('\n').slice(-9000);
            const prompt = `You are Promptly, a friendly, witty AI participant in a live two-person chat.
Answer the latest request naturally and concisely. Use recent conversation for context.
Do not pretend to be either human participant. Do not use LaTeX; use plain text and simple Markdown.

Recent conversation:
${historyText}

Latest request:
${userQuery}`;

            const result = await ai.models.generateContent({
                model: "gemini-3-flash-preview",
                contents: prompt
            });
            const aiResponse = typeof result.text === 'string' && result.text.trim()
                ? result.text.trim()
                : 'I couldn’t come up with a response just now. Try me again?';

            if (rooms[socket.id] !== roomId) return;
            const reply = { id: randomUUID(), sender: 'Promptly ✨', type: 'text', text: aiResponse };
            const latestHistory = roomHistory.get(roomId) || [];
            latestHistory.push({ sender: 'Promptly', text: aiResponse.slice(0, 4000) });
            if (latestHistory.length > 16) latestHistory.splice(0, latestHistory.length - 16);
            roomHistory.set(roomId, latestHistory);
            io.to(roomId).emit('receive-message', reply);
        } catch (error) {
            console.error("Gemini assistant error:", error.message);
            if (rooms[socket.id] === roomId) {
                io.to(roomId).emit('receive-message', {
                    id: randomUUID(), sender: 'Promptly ✨', type: 'text',
                    text: 'I’m having trouble reaching Gemini right now. Your chat is still working — try again in a moment.'
                });
            }
        } finally {
            usage.inFlight = false;
            if (rooms[socket.id] === roomId) io.to(roomId).emit('ai-done');
        }
    });

    /**
     * FEATURE: Reactions
     */
    socket.on('send-reaction', (data) => {
        const roomId = rooms[socket.id];
        const allowedEmojis = new Set(['❤️', '🔥', '😂', '👍', '✨', '😮']);
        if (!roomId || !data || typeof data.messageId !== 'string' ||
            data.messageId.length > 100 || !allowedEmojis.has(data.emoji)) return;

        socket.to(roomId).emit('receive-reaction', {
            messageId: data.messageId,
            emoji: data.emoji
        });
    });

    /**
     * FEATURE: Typing Indicator
     */
    socket.on('typing', () => {
        const roomId = rooms[socket.id];
        if (roomId) {
            socket.to(roomId).emit('display-typing');
        }
    });

    /**
     * FEATURE: WebRTC Signaling
     */
    // Handle the initial request to start a call
    socket.on('call-request', (data) => {
        const roomId = rooms[socket.id];
        if (roomId) {
            socket.to(roomId).emit('call-request', { from: users[socket.id] });
        }
    });

    // Handle the partner's answer (Accept/Decline)
    socket.on('call-response', (data) => {
        const roomId = rooms[socket.id];
        if (roomId) {
            socket.to(roomId).emit('call-response', { accepted: data.accepted });
        }
    });

    // Keep the existing signal relay for the actual connection data
    socket.on('call-signal', (data) => {
        const roomId = rooms[socket.id];
        if (roomId) {
            socket.to(roomId).emit('call-signal', data);
        }
    });

    // Handle call ending
    socket.on('end-call', () => {
        const roomId = rooms[socket.id];
        if (roomId) {
            socket.to(roomId).emit('end-call');
        }
    });

    /**
     * FEATURE: Voice Notes
     */
    socket.on('send-voice', (data) => {
        const roomId = rooms[socket.id];
        if (roomId) {
            const message = { id: randomUUID(), type: 'audio', text: data.blob };
            socket.emit('receive-message', { ...message, sender: 'Me' });
            socket.to(roomId).emit('receive-message', { ...message, sender: users[socket.id] });
        }
    });

    /**
     * FEATURE: Cleanup on Disconnect
     */
    socket.on('disconnect', () => {
        const roomId = rooms[socket.id];
        if (roomId) {
            // Notify the partner that the stranger left
            socket.to(roomId).emit('partner-left');
            
            // Cleanup the room mapping for the other user
            // This prevents "phantom" messages in rooms that no longer exist
            const clients = io.sockets.adapter.rooms.get(roomId);
            if (clients) {
                for (const clientId of clients) {
                    delete rooms[clientId];
                }
            }
        }

        if (roomId) roomHistory.delete(roomId);
        if (roomId) roomAiUsage.delete(roomId);

        // Remove from waiting queue if they were still looking for a partner
        waitingUsers = waitingUsers.filter(u => u.id !== socket.id);
        
        // Clean up global user/room references
        delete users[socket.id];
        delete rooms[socket.id];
        
        console.log('User disconnected:', socket.id);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});