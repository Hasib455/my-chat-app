const test = require('node:test');
const assert = require('node:assert/strict');
const RtcSignalQueue = require('../public/rtc-signaling');

test('RTC signals received before media permission are queued and replayed in order', async () => {
    const queue = new RtcSignalQueue();
    const applied = [];
    queue.setApplySignal(async (signal) => {
        await Promise.resolve();
        applied.push(signal.type);
    });

    queue.receive({ type: 'offer' });
    queue.receive({ type: 'candidate-1' });
    queue.receive({ type: 'candidate-2' });
    assert.deepEqual(applied, []);

    queue.attach({ id: 'peer-connection' });
    await queue.chain;
    assert.deepEqual(applied, ['offer', 'candidate-1', 'candidate-2']);
});

test('RTC signal queue is bounded and reset clears stale call state', async () => {
    const queue = new RtcSignalQueue();
    for (let i = 0; i < 70; i++) queue.receive({ type: String(i) });
    assert.equal(queue.pending.length, 64);
    assert.equal(queue.pending[0].type, '6');

    queue.reset();
    assert.equal(queue.pending.length, 0);
    assert.equal(queue.connection, null);
});

test('local SDP is sent before any queued ICE candidates', () => {
    const queue = new RtcSignalQueue();
    const sent = [];
    const send = (signal) => sent.push(signal);

    queue.sendLocalCandidate({ candidate: 'candidate-1' }, send);
    queue.sendLocalCandidate({ candidate: 'candidate-2' }, send);
    assert.deepEqual(sent, []);

    queue.signalLocalDescription({ type: 'offer', sdp: 'v=0' }, send);
    assert.deepEqual(sent.map((signal) => signal.sdp ? 'sdp' : signal.candidate.candidate), [
        'sdp', 'candidate-1', 'candidate-2'
    ]);

    queue.sendLocalCandidate({ candidate: 'candidate-3' }, send);
    assert.equal(sent[3].candidate.candidate, 'candidate-3');
});


test('incoming RTC signals are applied sequentially when handlers are asynchronous', async () => {
    const queue = new RtcSignalQueue();
    const applied = [];
    queue.setApplySignal(async (signal) => {
        await new Promise(resolve => setTimeout(resolve, signal.delay));
        applied.push(signal.type);
    });
    queue.attach({ id: 'peer-connection' });
    queue.receive({ type: 'offer', delay: 10 });
    queue.receive({ type: 'candidate', delay: 0 });
    await queue.chain;
    assert.deepEqual(applied, ['offer', 'candidate']);
});


test('reset invalidates in-flight and queued signals from the previous call generation', async () => {
    const queue = new RtcSignalQueue();
    const oldConnection = { id: 'old-call' };
    const applied = [];
    let releaseFirst;
    queue.setApplySignal(async (signal, connection, generation) => {
        if (signal.type === 'offer') {
            await new Promise(resolve => { releaseFirst = resolve; });
        }
        if (queue.isCurrent(connection, generation)) applied.push(signal.type);
    });

    queue.attach(oldConnection);
    const oldWork = queue.receive({ type: 'offer' });
    queue.receive({ type: 'candidate' });
    await Promise.resolve();
    assert.equal(typeof releaseFirst, 'function');

    queue.reset();
    releaseFirst();
    await oldWork;
    assert.deepEqual(applied, []);

    const newConnection = { id: 'new-call' };
    queue.attach(newConnection);
    queue.receive({ type: 'new-offer' });
    await queue.chain;
    assert.deepEqual(applied, ['new-offer']);
});
