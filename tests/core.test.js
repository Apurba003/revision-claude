const test = require('node:test');
const assert = require('node:assert');
const YS = require('../core.js');

test('YouTube link formats', () => {
  const id = 'dQw4w9WgXcQ';
  for (const u of [`https://www.youtube.com/watch?v=${id}&t=5s`, `https://youtu.be/${id}?si=x`, `youtube.com/shorts/${id}`, `https://m.youtube.com/live/${id}`, `https://www.youtube.com/embed/${id}`]) {
    assert.strictEqual(YS.youtubeId(u), id, u);
  }
  for (const u of ['', 'hello', 'https://vimeo.com/123', `https://evilyoutube.com/watch?v=${id}`, 'https://youtube.com/watch?v=short', 'https://youtube.com/@channel']) {
    assert.strictEqual(YS.youtubeId(u), null, u);
  }
});

test('request shape', () => {
  const r = YS.buildRequest({ source: 'youtube', value: 'https://youtu.be/dQw4w9WgXcQ', subject: 'Auto detect', exam: 'SBI PO', depth: 'full', lowRes: true });
  assert.strictEqual(r.contents[0].parts[0].file_data.file_uri, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.strictEqual(r.generationConfig.mediaResolution, 'MEDIA_RESOLUTION_LOW');
  const t = YS.buildRequest({ source: 'topic', value: 'NPA', subject: 'Auto detect', exam: 'SBI PO', depth: 'quick', lowRes: true });
  assert.strictEqual(t.contents[0].parts.length, 1);
  assert.ok(!t.generationConfig.mediaResolution);
});

test('bad model output is rejected or cleaned', () => {
  assert.throws(() => YS.parseNotes('not json'));
  assert.throws(() => YS.parseNotes('{}'));
  const n = YS.parseNotes('```json\n{"sections":[{"heading":"A","points":"oops","diagram":{"type":"flow","items":[{"label":"x"}]}}],"quiz":[{"question":"q","options":["a","b"],"answerIndex":7}]}\n```');
  assert.strictEqual(n.sections[0].diagram.type, 'none');
  assert.deepStrictEqual(n.sections[0].points, []);
  assert.strictEqual(n.quiz.length, 0);
});

test('cut-off and blocked replies', () => {
  assert.throws(() => YS.replyText({ candidates: [{ finishReason: 'MAX_TOKENS' }] }), /Quick revision/);
  assert.throws(() => YS.replyText({ promptFeedback: { blockReason: 'SAFETY' } }), /SAFETY/);
});

test('error messages', () => {
  assert.match(YS.friendlyError(400, 'API key not valid'), /key galat/);
  assert.match(YS.friendlyError(429, 'quota'), /limit/);
});

test('sample data is valid', () => {
  const n = YS.cleanNotes(require('../sample.json'));
  assert.strictEqual(n.sections.length, 4);
  assert.strictEqual(n.quiz.length, 3);
});
