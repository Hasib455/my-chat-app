const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const publicDir = path.join(__dirname, '..', 'public');

test('video calls use an accessible in-app incoming call prompt and local media controls', () => {
    const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
    const client = fs.readFileSync(path.join(publicDir, 'client.js'), 'utf8');
    const css = fs.readFileSync(path.join(publicDir, 'style.css'), 'utf8');
    assert.match(html, /id="incoming-call-dialog"/);
    assert.match(html, /id="accept-call-btn"/);
    assert.match(html, /id="decline-call-btn"/);
    assert.match(html, /id="toggle-mic-btn"/);
    assert.match(html, /id="toggle-camera-btn"/);
    assert.match(client, /function syncCallMediaControls\(\)/);
    assert.match(client, /function toggleLocalMedia\(kind\)/);
    assert.match(client, /getAudioTracks\(\)/);
    assert.match(client, /getVideoTracks\(\)/);
    const requestHandler = client.slice(client.indexOf("socket.on('call-request'"), client.indexOf("socket.on('call-cancelled'"));
    assert.ok(!requestHandler.includes('confirm('), 'incoming call should not use a blocking browser confirm');
    assert.match(css, /\.incoming-call-dialog/);
    assert.match(css, /\.call-control-btn/);
});


test('late media permission and SDP promises cannot overwrite a newer call attempt', () => {
    const client = fs.readFileSync(path.join(publicDir, 'client.js'), 'utf8');
    assert.match(client, /const acquiredStream = await navigator\.mediaDevices\.getUserMedia/);
    assert.match(client, /if \(callAttemptId !== attemptId\) \{\s*acquiredStream\.getTracks\(\)\.forEach\(track => track\.stop\(\)\);\s*return;/);
    assert.match(client, /const offer = await activeConnection\.createOffer\(\);\s*if \(callAttemptId !== attemptId \|\| peerConnection !== activeConnection\) return;/);
    assert.match(client, /await activeConnection\.setLocalDescription\(offer\);\s*if \(callAttemptId !== attemptId \|\| peerConnection !== activeConnection\) return;/);
    assert.match(client, /finally \{\s*if \(callAttemptId === attemptId\) isStartingCall = false;/);
    assert.match(client, /if \(callAttemptId !== attemptId\) return;\s*const message = error\.name/);
});
