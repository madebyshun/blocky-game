// What each wallet may do with a task on the in-game board (src/task-board.js).
import assert from 'node:assert/strict';
import { taskView, timeLeft } from '../src/task-board.js';
const NOW = 1_800_000_000_000, H = 3600e3, DAY = 24 * H;
const poster = '0x' + '1'.repeat(40), worker = '0x' + '2'.repeat(40), other = '0x' + '3'.repeat(40);
const t = { requester: poster, status: 'open', escrowVerified: true, escrowTaskId: 5, expiryTime: NOW + DAY, escrowDeadline: NOW + DAY, submissions: [] };
const can = (task, me, now = NOW) => { const v = taskView(task, me, now); return ['canSubmit', 'canPay', 'canClose', 'canSettle'].filter((k) => v[k]).join(); };
const done = { ...t, submissions: [{ id: 's', worker }] };
assert.equal(can(t, other), 'canSubmit'); assert.equal(can(t, ''), 'canSubmit', 'visitors see the form and are asked to connect');
assert.equal(can(t, poster), 'canClose'); assert.equal(can(done, poster), 'canPay', 'once work is in, the poster can pay but not take the money back');
assert.equal(can(done, worker), '', 'one submission per wallet'); assert.equal(can(done, other), 'canSubmit');
const late = { ...done, status: 'expired' };
assert.equal(can(late, poster, NOW + 2 * DAY), 'canPay', 'the poster can still pay after the deadline');
assert.equal(can(late, worker, NOW + 2 * DAY), ''); assert.equal(can(late, worker, NOW + 4 * DAY + 1), 'canSettle');
assert.equal(can({ ...t, status: 'expired' }, poster, NOW + 2 * DAY), 'canClose'); assert.equal(can({ ...t, status: 'expired' }, other, NOW + 2 * DAY), '');
assert.equal(taskView({ ...t, escrowVerified: false }, other, NOW).listed, false, 'no locked reward, not listed');
for (const status of ['paid', 'cancelled']) assert.equal(can({ ...done, status }, poster, NOW + 9 * DAY), '');
assert.equal(timeLeft(30 * 60e3), '30m left'); assert.equal(timeLeft(5 * H), '5h left'); assert.equal(timeLeft(50 * H), '2d 2h left');
console.log('task board ok');
