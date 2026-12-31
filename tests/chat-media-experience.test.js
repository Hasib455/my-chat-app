const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('local emoji catalogue includes thousands of emoji and skin-tone variants', () => {
    const catalogue = JSON.parse(read('public/emoji-data.json'));
    assert.ok(catalogue.length > 3000, 'catalogue should include the full emoji set and variants');
    assert.ok(catalogue.every((item) => Array.isArray(item) && item.length === 4 && item.every((value) => typeof value === 'string')));
    assert.ok(catalogue.some((item) => item[0] === '😂'));
    assert.ok(catalogue.some((item) => item[1].includes('light skin tone')));
    assert.ok(catalogue.some((item) => item[2] === 'Flags'));
    assert.ok(catalogue.some((item) => item[2] === 'Food & Drink'));
});

test('message actions open by click or long-press and provide reply, react and copy', () => {
    const client = read('public/client.js');
    const html = read('public/index.html');
    const server = read('server.js');
    assert.match(client, /function showMessageActionMenu\(event, msgElement\)/);
    assert.match(client, /addAction\('Reply'/);
    assert.match(client, /setReplyTarget\(msgElement\)/);
    assert.match(client, /replyTo: activeReply/);
    assert.match(server, /buildVerifiedReply\(data\.replyTo, messageDetails\)/);
    assert.match(html, /id="reply-preview"/);
    assert.match(client, /message-reply-quote/);
    assert.match(client, /addAction\('React'/);
    assert.match(client, /addAction\('Copy'/);
    assert.match(client, /showMessageActionMenu\(\{/);
    assert.match(client, /className = 'message-actions-trigger'/);
    assert.match(client, /actionTrigger\.onclick = \(clickEvent\) => showMessageActionMenu/);
    assert.match(client, /addEventListener\('touchstart'/);
    assert.match(client, /addEventListener\('touchmove'/);
    assert.match(client, /pointerEvent\.pointerType !== 'mouse'/);
    assert.match(client, /chatSurface\.classList\.add\('has-wallpaper'\)/);
    assert.doesNotMatch(client, /document\.body\.classList\.add\('has-wallpaper'\)/);
    assert.match(client, /showMessageActionMenu\(contextEvent, msgDiv\)/);
    assert.doesNotMatch(client, /reactionFace\.textContent/);
    assert.doesNotMatch(client, /reactionTrigger\.className/);
    assert.match(html, /id="emoji-picker-dialog"/);
    assert.match(html, /id="emoji-picker-search"/);
    assert.match(client, /openEmojiPicker\('reaction', msgElement\)/);
    assert.match(read('server.js'), /ALLOWED_REACTION_EMOJIS = new Set\(require\('\.\/public\/emoji-data\.json'\)/);
});

test('shared images render as compact previews and open in a full-screen viewer', () => {
    const client = read('public/client.js');
    const html = read('public/index.html');
    const css = read('public/style.css');
    assert.match(client, /className = 'message-image-open'/);
    assert.match(client, /openImageViewer\(data\.text/);
    assert.match(html, /id="image-viewer-dialog"/);
    assert.match(html, /id="image-viewer-download"/);
    assert.match(html, /id="image-viewer-copy"/);
    assert.match(html, /aria-label="Download image"[^>]*title="Download image"/);
    assert.match(html, /aria-label="Copy image"[^>]*title="Copy image"/);
    assert.match(html, /image-viewer-download[\s\S]*?<svg/);
    assert.match(client, /image-viewer-download/);
    assert.match(client, /image-viewer-copy/);
    assert.match(css, /\.message-image-thumb\s*\{[^}]*max-height:\s*230px/s);
    assert.match(css, /\.image-viewer-dialog\[open\]\s*\{\s*display:\s*grid/s);
    assert.match(css, /#image-viewer-content\s*\{[^}]*object-fit:\s*contain/s);
});

test('wallpapers show through the chat shell and message glass colours persist locally', () => {
    const client = read('public/client.js');
    const html = read('public/index.html');
    const css = read('public/style.css');
    assert.match(css, /#chat-container\.has-wallpaper\s*\{/);
    assert.match(client, /function deriveWallpaperAccent\(imageUrl\)/);
    assert.match(css, /--wallpaper-accent-rgb/);
    assert.match(client, /wallpaper-portrait-source/);
    assert.match(css, /wallpaper-portrait-source::after[\s\S]*?background-size:\s*contain/);
        assert.match(css, /#chat-container\.has-wallpaper #messages\s*\{\s*background:\s*transparent/);
    assert.doesNotMatch(css, /body\.has-wallpaper/);
    assert.match(css, /background-size:\s*100% 100%, cover/);
    assert.match(css, /background-attachment:\s*scroll, scroll/);
    assert.match(css, /\.message-actions-trigger\s*\{/);
    assert.match(html, /data-bubble-color="#b99b63"/);
    assert.match(html, /id="bubble-custom-colour"/);
    assert.match(client, /function applyMessageBubbleColor\(hex\)/);
    assert.match(client, /localStorage\.setItem\('Promptly-bubble-color'/);
    assert.match(client, /localStorage\.getItem\('Promptly-wallpaper'/);
    assert.match(client, /2560 \/ image\.width/);
    assert.match(client, /'image\/webp', 0\.88/);
    assert.match(html, /data-bubble-color="#e0a45f"/);
    assert.match(html, /data-bubble-color="#5eafc4"/);
});


test('image uploads wait for server acknowledgement and explain rejection', () => {
    const client = read('public/client.js');
    const server = read('server.js');
    assert.match(client, /socket\.timeout\(15_000\)\.emit\('send-message'/);
    assert.match(client, /Promptly did not confirm the image upload/);
    assert.match(client, /result\.ok !== true/);
    assert.match(server, /socket\.on\('send-message', async \(data, acknowledge\)/);
    assert.match(server, /rejectMedia\('This image was rejected/);
    assert.match(server, /if \(messageType === 'image' \|\| messageType === 'gif'\) ack\?\.\(\{ ok: true, messageId: message\.id \}\)/);
});

test('mobile wallpaper storage, seen receipts and room exit are resilient', () => {
    const client = read('public/client.js');
    const server = read('server.js');
    const css = read('public/style.css');
    const html = read('public/index.html');
    assert.match(client, /indexedDB\.open\('PromptlyLocalMedia', 1\)/);
    assert.match(client, /saveWallpaperBlob\(blob\)/);
    assert.match(css, /#chat-container\.has-wallpaper::before/);
    assert.match(client, /navigator\.clipboard\.write/);
    assert.match(client, /socket\.emit\('message-seen'/);
    assert.match(client, /status\.textContent = 'Seen'/);
    assert.match(server, /socket\.on\('message-seen'/);
    assert.match(server, /socket\.on\('leave-chat'/);
    assert.doesNotMatch(client, /alert\("The stranger has disconnected\."\)/);
    assert.match(css, /right:\s*-7px;\s*bottom:\s*-7px/);
    assert.match(css, /\.image-viewer-actions\s*\{[^}]*top:\s*max\(14px/s);
    assert.match(html, /style\.css\?v=promptly-wallpaper-glass-4/);
    assert.match(html, /client\.js\?v=promptly-wallpaper-glass-4/);
    assert.match(html, /<button id="leave-btn"[^>]*><svg/);
});


test('image copying never falls back to copying an image URL as text', () => {
    const client = read('public/client.js');
    const copyStart = client.indexOf("document.getElementById('image-viewer-copy').onclick");
    const copyEnd = client.indexOf("\n\nfunction addMessage(data)", copyStart);
    const copyHandler = client.slice(copyStart, copyEnd);
    assert.match(copyHandler, /new ClipboardItem\(\{ 'image\/png': pngBlobPromise \}\)/);
    assert.match(copyHandler, /navigator\.clipboard\.write\(\[item\]\)/);
    assert.doesNotMatch(copyHandler, /writeText\(/);
    assert.match(copyHandler, /Could not copy this image in your browser/);
    assert.match(client, /function imageElementToPngBlob\(imageElement\)/);
});

test('desktop chat layout is user-selectable and chat exit is immediate', () => {
    const client = read('public/client.js');
    const html = read('public/index.html');
    const css = read('public/style.css');
    assert.match(html, /id="layout-toggle"/);
    assert.match(client, /Promptly-chat-layout/);
    assert.match(client, /applyChatLayout\(localStorage\.getItem\('Promptly-chat-layout'\) \|\| 'wide'\)/);
    assert.match(css, /#chat-container\.is-phone-layout/);
    assert.match(css, /#chat-container\.is-phone-layout \.msg:has\(\.message-image-open\)[\s\S]*?padding:0!important/);
    assert.match(css, /width: min\(calc\(100% - 36px\), 1120px\)/);
    assert.match(css, /width: min\(calc\(100% - 36px\), 440px\)/);
    assert.match(client, /function returnToSetup\(\)/);
    assert.match(client, /if \(socket\.connected\) socket\.emit\('leave-chat'\);\s*returnToSetup\(\);/);
    assert.match(client, /socket\.on\('partner-left', \(\) => \{\s*returnToSetup\(\);/);
    assert.match(client, /window\.addEventListener\('pagehide'/);
    assert.match(client, /navigator\.sendBeacon\('\/api\/session-close'/);
    assert.match(read('server.js'), /app\.post\('\/api\/session-close'/);
    assert.match(read('server.js'), /activeSocket\.disconnect\(true\)/);
    assert.match(css, /\.message-actions-trigger\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent/s);
    assert.match(html, /id="image-viewer-status"[^>]*aria-live="polite"/);
});


test('pasting copied images into the composer sends them through the existing image transport', () => {
    const client = read('public/client.js');
    assert.match(client, /function sendImageFile\(file\)/);
    assert.match(client, /msgInput\.addEventListener\('paste'/);
    assert.match(client, /clipboard\.items \|\| \[\]/);
    assert.match(client, /item\.kind === 'file'/);
    assert.match(client, /item\?\.getAsFile\(\)/);
    assert.match(client, /event\.preventDefault\(\);[\s\S]*?if \(file\) sendImageFile\(file\)/);
    assert.match(client, /socket\.timeout\(15_000\)\.emit\('send-message', \{ type: 'image', text: reader\.result \}/);
    assert.match(client, /Preserve ordinary text paste|Keep ordinary text paste untouched/);
});

test('desktop layout is constrained to a 16:9 canvas and header utilities are grouped', () => {
    const css = read('public/style.css');
    const html = read('public/index.html');
    assert.match(css, /#chat-container:not\(\.is-phone-layout\)[\s\S]*?aspect-ratio:\s*16\s*\/\s*9/);
    assert.match(css, /#messages\s*\{\s*padding:\s*22px 18px 30px/);
    assert.match(css, /\.msg:has\(\.message-image-open\)\s*\{\s*padding:\s*3px 3px 5px/);
    assert.match(html, /id="header-tools-menu"[^>]*popover="auto"[\s\S]*?id="save-btn"[\s\S]*?id="call-btn"[\s\S]*?id="report-btn"/);
    assert.match(html, /id="leave-btn"/);
    assert.match(html, /client\.js\?v=promptly-wallpaper-glass-4/);
    assert.match(html, /style\.css\?v=promptly-wallpaper-glass-4/);
});


test('header actions stay above chat content, animate smoothly and import copied image URLs', () => {
    const client = read('public/client.js');
    const html = read('public/index.html');
    const css = read('public/style.css');
    assert.match(client, /async function imageFileFromClipboard\(clipboard\)/);
    assert.match(client, /clipboard\.getData\?\.\('text\/html'\)/);
    assert.match(client, /new URL\(candidate\)/);
    assert.match(client, /credentials: 'same-origin'/);
    assert.match(client, /fetch\('\/api\/import-image'/);
    assert.match(client, /sendImageFile\(file\)/);
    assert.match(css, /#chat-header\s*\{[^}]*z-index:\s*20/s);
    assert.match(html, /id="header-tools-toggle"/);
    assert.match(html, /id="header-tools-toggle" class="input-icon-btn"/);
    assert.match(css, /#header-tools-toggle\.input-icon-btn[\s\S]*?backdrop-filter:\s*blur\(14px\)/);
    assert.match(client, /headerToolsMenu\.showPopover\(\)/);
    assert.match(client, /headerToolsMenu\.hidePopover\(\)/);
    assert.match(css, /blur\(36px\) saturate\(165%\)/);
    assert.match(css, /transition:opacity \.18s ease,transform \.22s/);
    assert.match(css, /#header-tools-menu > #save-btn[\s\S]*?106,201,187/);
    assert.match(css, /#header-tools-menu > #call-btn[\s\S]*?76,150,92/);
    assert.match(css, /#header-tools-menu\.header-tools-menu\s*\{[\s\S]*?backdrop-filter:\s*blur\(30px\)/);
    assert.match(html, /client\.js\?v=promptly-wallpaper-glass-4/);
    assert.match(html, /style\.css\?v=promptly-wallpaper-glass-4/);
});


test('wide portrait wallpapers use a blurred full-bleed colour field behind the sharp contained image', () => {
    const css = read('public/style.css');
    const js = read('public/client.js');
    const backdropRule = css.slice(css.lastIndexOf('#chat-container.has-wallpaper > #wallpaper-backdrop'));
    assert.ok(backdropRule.includes('background-size: cover'));
    assert.match(js, /window\.addEventListener\('pagehide', notifySessionClosing\)/);
    assert.match(js, /window\.addEventListener\('beforeunload', notifySessionClosing\)/);
});

test('attachment menu uses consistent scalable SVG icons instead of the photo rectangle glyph', () => {
    const html = read('public/index.html');
    assert.match(html, /id="image-btn"[\s\S]*?class="attachment-icon"[\s\S]*?<svg/);
    assert.match(html, /id="record-btn"[\s\S]*?class="attachment-icon"[\s\S]*?<svg/);
    assert.match(html, /id="sticker-btn"[\s\S]*?class="attachment-icon"[\s\S]*?<svg/);
    assert.match(html, /id="emoji-toggle"[\s\S]*?class="attachment-icon"[\s\S]*?<svg/);
});


test('socket server detects abruptly closed mobile clients promptly', () => {
    const server = read('server.js');
    assert.match(server, /pingInterval:\s*5000/);
    assert.match(server, /pingTimeout:\s*5000/);
    assert.match(server, /activeSocket\.disconnect\(true\)/);
});


test('wide wallpaper uses a dedicated full-bleed blurred DOM layer, independent of legacy pseudo rules', () => {
    const client = read('public/client.js');
    const css = read('public/style.css');
    assert.match(client, /wallpaperBackdrop = document\.createElement\('div'\)/);
    assert.match(client, /wallpaperBackdrop\.id = 'wallpaper-backdrop'/);
    assert.match(css, /#chat-container\.has-wallpaper > #wallpaper-backdrop\s*\{[^}]*background-size:\s*cover/s);
    assert.match(css, /filter:\s*blur\(34px\) saturate\(1\.5\) brightness\(\.92\)/);
    assert.match(css, /#chat-container\.has-wallpaper::before\s*\{\s*content:\s*none !important/s);
    assert.match(css, /wallpaper-portrait-source::after\s*\{\s*background-size:\s*contain/s);
});

test('Safari close sends beacon and keepalive request, with native unload close plus heartbeat fallback', () => {
    const client = read('public/client.js');
    const server = read('server.js');
    assert.match(client, /navigator\.sendBeacon\('\/api\/session-close'/);
    assert.match(client, /keepalive:\s*true/);
    assert.match(client, /io\(\{\s*closeOnBeforeunload:\s*true\s*\}\)/);
    assert.match(server, /pingInterval:\s*5000/);
    assert.match(server, /pingTimeout:\s*5000/);
});


test('GIF and voice-note sends wait for server acknowledgement and expose failures', () => {
    const client = read('public/client.js');
    const server = read('server.js');
    assert.match(client, /socket\.timeout\(15_000\)\.emit\('send-voice'/);
    assert.match(client, /Promptly did not confirm the voice note/);
    assert.match(client, /socket\.timeout\(15_000\)\.emit\('send-message', \{ type: 'gif', text: result\.url \}/);
    assert.match(client, /Sending GIF…/);
    assert.match(client, /Promptly did not confirm the GIF/);
    assert.match(server, /socket\.on\('send-voice', \(data, acknowledge\)/);
    assert.match(server, /reply\(\{ ok: true, messageId: message\.id \}\)/);
    assert.match(server, /rejectMedia\('This GIF link is not supported/);
    assert.match(server, /messageType === 'image' \|\| messageType === 'gif'\) ack\?\.\(\{ ok: true/);
});


test('image picker preflights decoded megapixels and explains the 32 MP limit', () => {
    const client = read('public/client.js');
    assert.match(client, /async function sendImageFile\(file\)/);
    assert.match(client, /createImageBitmap\(file\)/);
    assert.match(client, /bitmap\.width \* bitmap\.height/);
    assert.match(client, /currently supports up to 32 megapixels per image/);
    assert.match(client, /bitmap\?\.close\?\.\(\)/);
    assert.match(client, /if \(typeof createImageBitmap === 'function'\)/);
});
