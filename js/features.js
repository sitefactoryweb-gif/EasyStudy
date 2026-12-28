// EasyStudy — Feature views: Flashcards, Mock Test, Study Plan
// These plug into the chat shell from js/app.js. Mock data below is the
// swap point for real AI-generated content later (same shape as MockAI).

var currentView = 'home';
var FEATURE_VIEW_IDS = { flashcards: 'flashcardsView', mocktest: 'mockTestView', studyplan: 'studyPlanView' };

function activateView(name) {
  if (currentView === 'mocktest' && name !== 'mocktest') {
    stopMockTimer();
    resetMockToSetup();
  }
  currentView = name;
  document.querySelectorAll('.nav-btn').forEach(function (b) {
    b.classList.toggle('active', b.dataset.view === name);
  });
  var isHome = name === 'home';
  document.getElementById('chatScroll').classList.toggle('hidden', !isHome);
  document.getElementById('composerWrap').classList.toggle('hidden', !isHome);
  Object.keys(FEATURE_VIEW_IDS).forEach(function (view) {
    document.getElementById(FEATURE_VIEW_IDS[view]).classList.toggle('hidden', view !== name);
  });
  if (isHome) {
    if (window.PredictiveArc) window.PredictiveArc.restore();
    var inp = document.getElementById('input');
    if (inp) inp.focus();
  }
}
window.activateView = activateView;

function esc(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function showFeatureToast(msg) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(showFeatureToast._t);
  showFeatureToast._t = setTimeout(function () { t.classList.add('hidden'); }, 2600);
}

function tryAiJson(system, prompt) {
  if (!window.EasyStudyAI) return Promise.reject(new Error('AI client not loaded'));
  return window.EasyStudyAI.generateJson({ system: system, prompt: prompt, temperature: 0.4, maxOutputTokens: 1800 });
}

function showThought(slotId, label) {
  var slot = document.getElementById(slotId);
  if (!slot || !window.ThoughtLine) return null;
  slot.innerHTML = '';
  slot.classList.remove('hidden');
  return window.ThoughtLine.create(slot, {
    label: label, doneLabel: 'Thought for', fontSize: 14,
    color: '#d7e5ff', glyphColor: '#7cc4ff', collapsible: false,
  });
}
function settleStoredThought(thought) {
  if (!thought) return;
  thought.setWorking(false);
  setTimeout(function () { thought.destroy(); }, 1200);
}

/* ================= Flashcards ================= */

var FLASH_DECKS = {
  biology: { label: 'Biology', cards: [
    { front: 'What is photosynthesis?', back: 'The process by which green plants make glucose from sunlight, water and carbon dioxide, releasing oxygen.' },
    { front: 'Where do the light reactions of photosynthesis occur?', back: 'In the thylakoid membrane of the chloroplast.' },
    { front: 'Where does the Calvin cycle occur?', back: 'In the stroma of the chloroplast.' },
    { front: 'What is ATP?', back: 'The energy currency of the cell — it stores and transfers energy for cellular reactions.' },
    { front: 'Why do leaves appear green?', back: 'Chlorophyll reflects green light instead of absorbing it.' }
  ]},
  physics: { label: 'Physics', cards: [
    { front: "State Newton's first law.", back: 'An object resists change in its state of motion unless acted on by an external force. This is inertia.' },
    { front: "What is Newton's second law, as a formula?", back: 'F = m x a — force equals mass multiplied by acceleration.' },
    { front: 'What is the formula for momentum, and its unit?', back: 'p = m x v, measured in kg m/s.' },
    { front: 'Do action and reaction forces cancel each other out?', back: 'No — they act on different objects, so they never cancel.' },
    { front: 'How do you calculate acceleration?', back: 'a = (final velocity - initial velocity) / time taken.' }
  ]},
  history: { label: 'History', cards: [
    { front: 'What triggered the Revolt of 1857?', back: 'Rumours that the new rifle cartridges were greased with cow and pig fat.' },
    { front: 'When was the Indian National Congress founded?', back: 'In 1885.' },
    { front: 'In which year did the Jallianwala Bagh massacre take place?', back: 'In 1919, in Amritsar.' },
    { front: 'Who led the Dandi March, and in which year?', back: 'Mahatma Gandhi, in 1930 — protesting the salt tax.' },
    { front: 'When did India gain independence?', back: 'On 15 August 1947.' }
  ]}
};

var flashDeckId = 'biology';
var flashQueue = [];
var flashTotal = 0;

var flashCardEl = document.getElementById('flashCard');
var flashFrontEl = document.getElementById('flashFront');
var flashBackEl = document.getElementById('flashBack');
var flashMetaEl = document.getElementById('flashMeta');
var flashProgressEl = document.getElementById('flashProgressBar');
var flashDoneEl = document.getElementById('flashDone');
var flashDoneTextEl = document.getElementById('flashDoneText');
var flashActionsEl = document.getElementById('flashActions');
var flashNavEl = document.querySelector('#flashcardsView .flash-nav');

function resetFlashDeck(deckId) {
  flashDeckId = deckId;
  var deck = FLASH_DECKS[deckId];
  flashQueue = deck.cards.map(function (_, i) { return i; });
  flashTotal = deck.cards.length;
  document.querySelectorAll('#deckTabs .chip-btn').forEach(function (b) {
    b.classList.toggle('active', b.dataset.deck === deckId);
  });
  flashDoneEl.classList.add('hidden');
  flashCardEl.classList.remove('hidden');
  flashActionsEl.classList.remove('hidden');
  if (flashNavEl) flashNavEl.classList.remove('hidden');
  renderFlash();
}

function renderFlash() {
  var deck = FLASH_DECKS[flashDeckId];
  if (!flashQueue.length) {
    flashCardEl.classList.add('hidden');
    flashActionsEl.classList.add('hidden');
    if (flashNavEl) flashNavEl.classList.add('hidden');
    flashDoneEl.classList.remove('hidden');
    flashDoneTextEl.textContent = 'You rated all ' + flashTotal + ' ' + deck.label + ' cards. Cards you marked "Again" repeated until you knew them.';
    flashProgressEl.style.width = '100%';
    flashMetaEl.textContent = flashTotal + ' of ' + flashTotal + ' mastered';
    return;
  }
  var card = deck.cards[flashQueue[0]];
  flashFrontEl.textContent = card.front;
  flashBackEl.textContent = card.back;
  flashCardEl.classList.remove('flipped');
  var mastered = flashTotal - flashQueue.length;
  flashMetaEl.textContent = 'Card ' + (mastered + 1) + ' of ' + flashTotal + ' \u00B7 ' + mastered + ' mastered \u00B7 ' + flashQueue.length + ' remaining';
  flashProgressEl.style.width = (mastered / flashTotal * 100) + '%';
}

function rateFlash(rate) {
  if (!flashQueue.length) return;
  if (rate === 'again') {
    flashQueue.push(flashQueue.shift());
  } else {
    flashQueue.shift();
  }
  renderFlash();
}

flashCardEl.addEventListener('click', function () { flashCardEl.classList.toggle('flipped'); });
flashCardEl.addEventListener('keydown', function (e) {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flashCardEl.classList.toggle('flipped'); }
});
document.querySelectorAll('.rate-btn').forEach(function (b) {
  b.addEventListener('click', function () { rateFlash(b.dataset.rate); });
});
document.querySelectorAll('#deckTabs .chip-btn').forEach(function (b) {
  b.addEventListener('click', function () { resetFlashDeck(b.dataset.deck); });
});
document.getElementById('flashShuffle').addEventListener('click', function () {
  for (var i = flashQueue.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = flashQueue[i]; flashQueue[i] = flashQueue[j]; flashQueue[j] = tmp;
  }
  renderFlash();
});
document.getElementById('flashRestart').addEventListener('click', function () { resetFlashDeck(flashDeckId); });
document.getElementById('flashAgainBtn').addEventListener('click', function () { resetFlashDeck(flashDeckId); });
document.getElementById('flashDoneHome').addEventListener('click', function () { activateView('home'); });

document.getElementById('aiFlashBtn').addEventListener('click', async function () {
  var btn = this;
  var status = document.getElementById('aiFlashStatus');
  var source = document.getElementById('aiFlashInput').value.trim();
  if (!source) {
    showFeatureToast('Paste your notes or type a topic first');
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Generating...';
  status.textContent = 'Creating flashcards with Gemini...';
  var thought = showThought('aiFlashThought', 'Creating flashcards...');
  try {
    var data = await tryAiJson(
      'You are EasyStudy. Create accurate study flashcards. Return ONLY a JSON array.',
      'Create exactly 8 flashcards from the material below. Each item must be an object ' +
      '{"front": "short question or prompt", "back": "clear, concise answer"}. ' +
      'Return ONLY the JSON array, no other text.\n\nMaterial:\n' + source.slice(0, 60000)
    );
    if (!Array.isArray(data)) throw new Error('AI did not return a card list');
    var cards = data.map(function (c) {
      return { front: String((c && c.front) || '').trim(), back: String((c && c.back) || '').trim() };
    }).filter(function (c) { return c.front && c.back; }).slice(0, 8);
    if (!cards.length) throw new Error('AI returned no usable flashcards');
    FLASH_DECKS.custom = { label: 'Your AI deck', cards: cards };
    var chip = document.getElementById('customDeckChip');
    chip.classList.remove('hidden');
    chip.textContent = 'Your AI deck (' + cards.length + ')';
    resetFlashDeck('custom');
    status.textContent = 'Created ' + cards.length + ' flashcards from your material.';
  } catch (e) {
    console.warn('AI flashcards unavailable:', e);
    status.textContent = 'Live AI unavailable — the sample decks below still work.';
    showFeatureToast('Live AI unavailable — check the Cloudflare GEMINI_API_KEY secret');
  } finally {
    settleStoredThought(thought);
    btn.disabled = false;
    btn.textContent = 'Generate flashcards';
  }
});

/* ================= Mock Test ================= */

var QUIZ_BANK = {
  biology: [
    { q: 'Which part of the chloroplast is the site of the Calvin cycle?', options: ['Thylakoid membrane', 'Stroma', 'Mitochondria', 'Cytoplasm'], answer: 1, explain: 'Calvin cycle enzymes are located in the stroma of the chloroplast.' },
    { q: 'Which of the following is produced during the light reactions?', options: ['Glucose', 'Oxygen', 'Starch', 'Carbon dioxide'], answer: 1, explain: 'The light reactions split water, releasing oxygen and producing ATP and NADPH.' },
    { q: 'Why do most leaves appear green?', options: ['Chlorophyll absorbs green light completely', 'Leaves cover themselves with wax', 'Chlorophyll reflects green light', 'Green light destroys the leaf'], answer: 2, explain: 'Chlorophyll absorbs red and blue light and reflects green light, so leaves look green.' },
    { q: 'What is known as the energy currency of the cell?', options: ['DNA', 'ATP', 'Glucose', 'Oxygen'], answer: 1, explain: 'ATP stores and transfers energy for cellular reactions.' },
    { q: 'Which set of inputs does photosynthesis require?', options: ['Sunlight, water and carbon dioxide', 'Oxygen, glucose and sunlight', 'Water, nitrogen and oxygen', 'Carbon dioxide, nitrogen and light'], answer: 0, explain: 'Photosynthesis uses sunlight, water and carbon dioxide to make glucose and oxygen.' }
  ],
  physics: [
    { q: 'A 5 kg mass accelerates at 2 m/s\u00B2. What is the force on it?', options: ['2.5 N', '10 N', '7 N', '35 N'], answer: 1, explain: 'F = m x a = 5 x 2 = 10 N.' },
    { q: 'What is the momentum of a 2 kg object moving at 3 m/s?', options: ['6 kg m/s', '1.5 kg m/s', '5 kg m/s', '24 kg m/s'], answer: 0, explain: 'p = m x v = 2 x 3 = 6 kg m/s.' },
    { q: 'Why do passengers jerk forward when a bus brakes suddenly?', options: ['Gravity pulls them forward', 'Inertia of motion', 'Friction on the seats', 'Air pressure inside the bus'], answer: 1, explain: "Newton's first law: the passengers' bodies resist the change in motion — inertia." },
    { q: 'What is the SI unit of force?', options: ['Joule', 'Watt', 'Newton', 'Pascal'], answer: 2, explain: 'Force is measured in newtons (N), named after Isaac Newton.' },
    { q: 'A car goes from 0 to 10 m/s in 2 seconds. What is its acceleration?', options: ['2 m/s\u00B2', '5 m/s\u00B2', '10 m/s\u00B2', '20 m/s\u00B2'], answer: 1, explain: 'a = (10 - 0) / 2 = 5 m/s\u00B2.' }
  ],
  history: [
    { q: 'The Revolt of 1857 was triggered by:', options: ['The salt tax', 'Greased rifle cartridges', 'The partition of Bengal', 'The Jallianwala Bagh massacre'], answer: 1, explain: 'Sepoys believed the new rifle cartridges were greased with cow and pig fat, sparking the revolt.' },
    { q: 'In which year was the Indian National Congress founded?', options: ['1857', '1885', '1905', '1919'], answer: 1, explain: 'The INC was founded in 1885.' },
    { q: 'The Jallianwala Bagh massacre took place in:', options: ['1919', '1929', '1930', '1942'], answer: 0, explain: 'General Dyer ordered firing on an unarmed crowd in Amritsar in 1919.' },
    { q: 'The Dandi March of 1930 was led by:', options: ['Jawaharlal Nehru', 'Mahatma Gandhi', 'Subhas Chandra Bose', 'Sardar Patel'], answer: 1, explain: 'Gandhi marched to Dandi to protest the British salt tax.' },
    { q: 'Who became the first Prime Minister of independent India?', options: ['Mahatma Gandhi', 'Rajendra Prasad', 'Jawaharlal Nehru', 'Sardar Patel'], answer: 2, explain: 'Jawaharlal Nehru became the first PM on 15 August 1947.' }
  ]
};

function getQuizQuestions(topic) {
  if (topic === 'mixed') {
    return [QUIZ_BANK.biology[0], QUIZ_BANK.physics[0], QUIZ_BANK.history[0], QUIZ_BANK.biology[3], QUIZ_BANK.physics[3]];
  }
  return QUIZ_BANK[topic].slice();
}

var mockTopic = 'mixed';
var mockQuestions = [];
var mockAnswers = [];
var mockIndex = 0;
var mockTimeLeft = 300;
var mockTimerId = null;
var mockActive = false;
var LETTERS = ['A', 'B', 'C', 'D'];

var mockSetupEl = document.getElementById('mockSetup');
var mockQuizEl = document.getElementById('mockQuiz');
var mockResultEl = document.getElementById('mockResult');
var mockNoteEl = document.getElementById('mockSetupNote');

function updateMockSetupNote() {
  var n = getQuizQuestions(mockTopic).length;
  mockNoteEl.textContent = n + ' questions \u00B7 ' + n + ' minute' + (n === 1 ? '' : 's') + ' \u00B7 explanations shown after you submit';
}

function stopMockTimer() {
  if (mockTimerId) { clearInterval(mockTimerId); mockTimerId = null; }
}

function formatTime(s) {
  var m = Math.floor(s / 60), sec = s % 60;
  return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
}

function resetMockToSetup() {
  stopMockTimer();
  mockActive = false;
  mockSetupEl.classList.remove('hidden');
  mockQuizEl.classList.add('hidden');
  mockResultEl.classList.add('hidden');
  updateMockSetupNote();
}

function beginMockWithQuestions(questions) {
  mockQuestions = questions && questions.length ? questions : getQuizQuestions(mockTopic);
  mockAnswers = mockQuestions.map(function () { return null; });
  mockIndex = 0;
  mockTimeLeft = mockQuestions.length * 60;
  mockActive = true;
  mockSetupEl.classList.add('hidden');
  mockResultEl.classList.add('hidden');
  mockQuizEl.classList.remove('hidden');
  stopMockTimer();
  document.getElementById('mockTimer').textContent = formatTime(mockTimeLeft);
  mockTimerId = setInterval(function () {
    mockTimeLeft--;
    document.getElementById('mockTimer').textContent = formatTime(Math.max(mockTimeLeft, 0));
    if (mockTimeLeft <= 0) finishMock(true);
  }, 1000);
  renderMockQuestion();
}


function sanitizeQuestions(data) {
  if (!Array.isArray(data)) return [];
  return data.map(function (item) {
    if (!item || typeof item.q !== 'string') return null;
    var options = Array.isArray(item.options) ? item.options.slice(0, 4).map(String) : [];
    if (options.length < 4) return null;
    var ans = item.answer;
    if (typeof ans === 'string') {
      ans = /^[A-D]$/i.test(ans.trim()) ? 'ABCD'.indexOf(ans.trim().toUpperCase()) : parseInt(ans, 10);
    }
    if (typeof ans !== 'number' || !isFinite(ans)) ans = 0;
    ans = Math.min(3, Math.max(0, Math.round(ans)));
    return { q: String(item.q), options: options, answer: ans, explain: String(item.explain || '') };
  }).filter(Boolean);
}

async function startMockFromUI(btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Generating questions...'; }
  try {
    var topicLabels = { mixed: 'mixed topics (Biology, Physics and History)', biology: 'Biology', physics: 'Physics', history: 'History' };
    var sourceEl = document.getElementById('aiMockInput');
    var source = sourceEl ? sourceEl.value.trim() : '';
    var data = await tryAiJson(
      'You are EasyStudy. Write accurate exam-style multiple-choice questions. Return ONLY a JSON array.',
      'Create exactly 5 multiple-choice questions on: ' + topicLabels[mockTopic] + '. ' +
      (source ? 'Base the questions on this material:\n' + source.slice(0, 60000) : 'Cover the most exam-relevant points of this topic.') +
      ' Each item must be {"q": "...", "options": ["...", "...", "...", "..."], "answer": <index 0-3 of the correct option>, "explain": "one-sentence explanation"}. ' +
      'Vary the position of the correct answer. Return ONLY the JSON array.'
    );
    var questions = sanitizeQuestions(data).slice(0, 5);
    if (questions.length < 3) throw new Error('AI returned too few valid questions');
    beginMockWithQuestions(questions);
  } catch (e) {
    console.warn('AI mock questions unavailable, using samples:', e);
    showFeatureToast('Live AI unavailable — using sample questions');
    beginMockWithQuestions(getQuizQuestions(mockTopic));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = btn.id === 'mockRetake' ? 'Retake test' : 'Start test'; }
  }
}

function renderMockQuestion() {
  var total = mockQuestions.length;
  var answered = mockAnswers.filter(function (a) { return a !== null; }).length;
  document.getElementById('mockProgressText').textContent = 'Question ' + (mockIndex + 1) + ' of ' + total;
  document.getElementById('mockAnsweredText').textContent = answered + ' answered';
  document.getElementById('mockProgressBar').style.width = (answered / total * 100) + '%';
  var item = mockQuestions[mockIndex];
  document.getElementById('mockQuestion').textContent = item.q;
  var wrap = document.getElementById('mockOptions');
  wrap.innerHTML = '';
  item.options.forEach(function (opt, i) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quiz-option' + (mockAnswers[mockIndex] === i ? ' selected' : '');
    var letter = document.createElement('span');
    letter.className = 'option-letter';
    letter.textContent = LETTERS[i];
    var text = document.createElement('span');
    text.textContent = opt;
    btn.appendChild(letter);
    btn.appendChild(text);
    btn.addEventListener('click', function () {
      mockAnswers[mockIndex] = i;
      renderMockQuestion();
    });
    wrap.appendChild(btn);
  });
  document.getElementById('mockPrev').disabled = mockIndex === 0;
  document.getElementById('mockNext').disabled = mockIndex === total - 1;
}

function finishMock(auto) {
  if (!mockActive) return;
  mockActive = false;
  stopMockTimer();
  var correct = 0;
  mockQuestions.forEach(function (item, i) { if (mockAnswers[i] === item.answer) correct++; });
  var total = mockQuestions.length;
  var pct = Math.round(correct / total * 100);
  document.getElementById('mockScoreBig').textContent = pct + '%';
  document.getElementById('mockScoreTitle').textContent = pct === 100 ? 'Perfect score' : pct >= 60 ? 'Good work' : 'Keep practicing';
  document.getElementById('mockScoreText').textContent =
    correct + ' of ' + total + ' correct' + (auto ? ' \u00B7 time expired, test auto-submitted' : '');

  var list = document.getElementById('mockReviewList');
  list.innerHTML = '';
  mockQuestions.forEach(function (item, i) {
    var yours = mockAnswers[i];
    var isCorrect = yours === item.answer;
    var div = document.createElement('div');
    div.className = 'panel glass-panel review-item ' + (isCorrect ? 'correct' : 'wrong');
    var yoursText = yours === null ? 'Not answered' : LETTERS[yours] + '. ' + item.options[yours];
    div.innerHTML =
      '<p class="review-q">' + (i + 1) + '. ' + esc(item.q) + '</p>' +
      '<p class="review-line">Your answer: <strong class="' + (isCorrect ? 'ok' : 'bad') + '">' + esc(yoursText) + '</strong></p>' +
      '<p class="review-line">Correct answer: <strong>' + esc(LETTERS[item.answer] + '. ' + item.options[item.answer]) + '</strong></p>' +
      '<p class="review-line">' + esc(item.explain) + '</p>';
    list.appendChild(div);
  });

  mockQuizEl.classList.add('hidden');
  mockResultEl.classList.remove('hidden');
}

document.querySelectorAll('#mockTopicTabs .chip-btn').forEach(function (b) {
  b.addEventListener('click', function () {
    mockTopic = b.dataset.topic;
    document.querySelectorAll('#mockTopicTabs .chip-btn').forEach(function (x) {
      x.classList.toggle('active', x === b);
    });
    updateMockSetupNote();
  });
});
document.getElementById('startMockBtn').addEventListener('click', function () { startMockFromUI(this); });
document.getElementById('mockPrev').addEventListener('click', function () {
  if (mockIndex > 0) { mockIndex--; renderMockQuestion(); }
});
document.getElementById('mockNext').addEventListener('click', function () {
  if (mockIndex < mockQuestions.length - 1) { mockIndex++; renderMockQuestion(); }
});
document.getElementById('mockSubmit').addEventListener('click', function () {
  var firstUnanswered = mockAnswers.indexOf(null);
  if (firstUnanswered !== -1) {
    mockIndex = firstUnanswered;
    renderMockQuestion();
    var left = mockAnswers.filter(function (a) { return a === null; }).length;
    showFeatureToast(left + ' question' + (left === 1 ? '' : 's') + ' still unanswered');
    return;
  }
  finishMock(false);
});
document.getElementById('mockRetake').addEventListener('click', function () { startMockFromUI(this); });
document.getElementById('mockHomeBtn').addEventListener('click', function () { activateView('home'); });

/* ================= Study Plan ================= */

var planSubject = 'Biology';
var planDateStr = '';
var planEntries = [];
var PLAN_KEY = 'easystudy_plan_v1';

function isoDate(d) {
  var m = String(d.getMonth() + 1).padStart(2, '0');
  var day = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + day;
}
function parseISODate(s) {
  var parts = s.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2]);
}
function addDays(d, n) {
  var x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function fmtDate(s) {
  return parseISODate(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

function buildPlan(subject, dateStr) {
  if (!dateStr) return null;
  var exam = parseISODate(dateStr);
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var days = Math.round((exam - today) / 86400000);
  if (days < 0) return null;
  if (days === 0) {
    return [{ date: dateStr, label: 'Exam day \u2014 ' + subject, mins: 0, exam: true, done: false }];
  }
  var entries = [];
  // Cap the plan to a focused final window so far-off exams stay usable
  // (max 14 study days + exam day) instead of generating hundreds of rows.
  var firstOffset = days > 15 ? days - 14 : 1;
  for (var offset = firstOffset; offset <= days; offset++) {
    var ds = isoDate(addDays(today, offset));
    if (offset === days) {
      entries.push({ date: ds, label: 'Exam day \u2014 ' + subject, mins: 0, exam: true, done: false });
      break;
    }
    var label, mins;
    if (offset === days - 1) { label = 'Light revision and rest before the exam'; mins = 20; }
    else if (offset === firstOffset) { label = 'Learn core concepts from your notes'; mins = 45; }
    else if (offset === 2) { label = 'Flashcards \u2014 key terms and definitions'; mins = 30; }
    else if (offset === 3) { label = 'Mock quiz, then review every mistake'; mins = 35; }
    else if (offset === 4) { label = 'Revise weak topics only'; mins = 40; }
    else if (offset === 5) { label = 'Full revision \u2014 formulas, dates and key points'; mins = 45; }
    else if (offset % 2 === 0) { label = 'Flashcards + weak topics revision'; mins = 35; }
    else { label = 'Full revision \u2014 formulas, dates and key points'; mins = 45; }
    entries.push({ date: ds, label: label, mins: mins, exam: false, done: false });
  }
  return entries;
}

function savePlan() {
  try {
    localStorage.setItem(PLAN_KEY, JSON.stringify({ subject: planSubject, date: planDateStr, entries: planEntries }));
  } catch (e) { /* storage unavailable (e.g. sandboxed preview) — plan still works in-memory */ }
}

function renderPlan() {
  var list = document.getElementById('planList');
  var summary = document.getElementById('planSummary');
  var bar = document.getElementById('planProgressBar');
  list.innerHTML = '';
  if (!planEntries.length) {
    summary.textContent = 'Choose a future exam date to generate your plan.';
    bar.style.width = '0%';
    return;
  }
  var study = planEntries.filter(function (e) { return !e.exam; });
  var doneCount = study.filter(function (e) { return e.done; }).length;
  summary.textContent = planSubject + ' exam on ' + fmtDate(planDateStr) + ' \u00B7 ' +
    doneCount + ' of ' + study.length + ' tasks completed';
  bar.style.width = (study.length ? doneCount / study.length * 100 : 100) + '%';

  var todayStr = isoDate(new Date());
  planEntries.forEach(function (entry, i) {
    var row = document.createElement('div');
    row.className = 'plan-row' + (entry.done ? ' done' : '') + (entry.date === todayStr && !entry.exam ? ' today' : '') + (entry.exam ? ' exam' : '');
    var badges = '';
    if (entry.exam) badges += '<span class="badge">Exam</span>';
    else if (entry.date === todayStr) badges += '<span class="badge">Today</span>';
    row.innerHTML =
      '<input type="checkbox" data-plan-idx="' + i + '"' + (entry.done ? ' checked' : '') + (entry.exam ? ' disabled' : '') + ' aria-label="Mark task complete"/>' +
      '<div class="plan-row-main">' +
        '<div class="plan-row-label">' + esc(entry.label) + '</div>' +
        '<div class="plan-row-sub">' + (entry.exam ? 'Exam day' : entry.mins + ' min study') + '</div>' +
      '</div>' +
      '<div class="plan-row-side"><span class="plan-date">' + esc(fmtDate(entry.date)) + '</span>' + badges + '</div>';
    list.appendChild(row);
  });
}

function loadPlan() {
  var todayStr = isoDate(new Date());
  try {
    var saved = JSON.parse(localStorage.getItem(PLAN_KEY) || 'null');
    if (saved && Array.isArray(saved.entries) && saved.entries.length && saved.date >= todayStr) {
      planSubject = saved.subject || 'Your exam';
      planDateStr = saved.date;
      planEntries = saved.entries;
      document.getElementById('planSubject').value = planSubject;
      document.getElementById('planDate').value = planDateStr;
      renderPlan();
      return;
    }
  } catch (e) { /* fall through to default plan */ }
  planSubject = 'Biology';
  planDateStr = isoDate(addDays(new Date(), 7));
  planEntries = buildPlan(planSubject, planDateStr) || [];
  document.getElementById('planSubject').value = planSubject;
  document.getElementById('planDate').value = planDateStr;
  renderPlan();
  savePlan();
}

document.getElementById('planForm').addEventListener('submit', async function (e) {
  e.preventDefault();
  var submitBtn = this.querySelector('button[type="submit"]');
  planSubject = document.getElementById('planSubject').value.trim() || 'Your exam';
  planDateStr = document.getElementById('planDate').value;
  var ruleEntries = buildPlan(planSubject, planDateStr);
  if (!ruleEntries || !ruleEntries.length) {
    planEntries = [];
    renderPlan();
    showFeatureToast('Pick a date that is today or in the future');
    return;
  }
  var studyCount = ruleEntries.filter(function (x) { return !x.exam; }).length;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Generating...';
  var thought = showThought('aiPlanThought', 'Building your study plan...');
  try {
    if (!studyCount) throw new Error('No study days to plan');
    var data = await tryAiJson(
      'You are EasyStudy, a study-planning tutor. Return ONLY a JSON array.',
      'Create a focused ' + studyCount + '-day study plan for the exam "' + planSubject + '" (exam in ' + studyCount + ' study days). ' +
      'Return ONLY a JSON array with exactly ' + studyCount + ' objects in order: {"label": "short task for that day", "mins": <10-90>}. ' +
      'Start by learning core concepts, mix flashcards, practice tests and weak-topic revision in the middle days, ' +
      'and make the final day light revision and rest. Keep labels under 12 words.'
    );
    if (!Array.isArray(data) || data.length !== studyCount) throw new Error('AI returned an unusable plan');
    planEntries = ruleEntries.map(function (entry, i) {
      if (entry.exam) return entry;
      var item = data[i] || {};
      var mins = Math.round(Number(item.mins));
      if (!isFinite(mins)) mins = entry.mins;
      return {
        date: entry.date,
        label: String(item.label || entry.label).slice(0, 140),
        mins: Math.min(90, Math.max(10, mins)),
        exam: false,
        done: false,
      };
    });
  } catch (err) {
    console.warn('AI study plan unavailable, using standard plan:', err);
    planEntries = ruleEntries;
    if (studyCount) showFeatureToast('Live AI unavailable — standard plan generated');
  } finally {
    settleStoredThought(thought);
    submitBtn.disabled = false;
    submitBtn.textContent = 'Generate plan';
  }
  renderPlan();
  savePlan();
});
document.getElementById('planList').addEventListener('change', function (e) {
  var idx = e.target && e.target.dataset ? e.target.dataset.planIdx : undefined;
  if (idx === undefined || !planEntries[idx]) return;
  planEntries[idx].done = e.target.checked;
  savePlan();
  renderPlan();
});

/* ================= Sidebar wiring + init ================= */

document.getElementById('flashcardsBtn').addEventListener('click', function () { activateView('flashcards'); });
document.getElementById('mockTestBtn').addEventListener('click', function () { activateView('mocktest'); });
document.getElementById('studyPlanBtn').addEventListener('click', function () { activateView('studyplan'); });

resetFlashDeck('biology');
updateMockSetupNote();
loadPlan();

/* ============ APIs used by chat study-action buttons ============ */

function resolveSampleTopic(text) {
  var t = String(text || '').toLowerCase();
  if (/photo|cell|bio|plant/.test(t)) return 'biology';
  if (/newton|phys|force|motion/.test(t)) return 'physics';
  if (/india|histor|gandhi|1857/.test(t)) return 'history';
  return 'biology';
}
function sampleFlashcardsFor(text) {
  var deck = FLASH_DECKS[resolveSampleTopic(text)] || FLASH_DECKS.biology;
  return deck.cards.map(function (c) { return { front: c.front, back: c.back }; });
}
function sampleMockQuestionsFor(text) {
  return getQuizQuestions(resolveSampleTopic(text));
}
function openFlashcardDeck(cards, label) {
  if (!Array.isArray(cards) || !cards.length) return false;
  var clean = cards.map(function (c) {
    return { front: String((c && c.front) || ''), back: String((c && c.back) || '') };
  }).filter(function (c) { return c.front && c.back; });
  if (!clean.length) return false;
  FLASH_DECKS.custom = { label: label || 'Your AI deck', cards: clean };
  var chip = document.getElementById('customDeckChip');
  if (chip) {
    chip.classList.remove('hidden');
    chip.textContent = (label || 'Your AI deck') + ' (' + clean.length + ')';
  }
  activateView('flashcards');
  resetFlashDeck('custom');
  return true;
}
function openMockTest(questions) {
  if (!Array.isArray(questions) || !questions.length) return false;
  activateView('mocktest');
  beginMockWithQuestions(questions);
  return true;
}
function openStudyPlanView(result) {
  if (!result || !Array.isArray(result.entries) || !result.entries.length) return false;
  planSubject = result.subject || 'Your exam';
  planDateStr = result.dateStr || planDateStr;
  planEntries = result.entries;
  var subjectEl = document.getElementById('planSubject');
  var dateEl = document.getElementById('planDate');
  if (subjectEl) subjectEl.value = planSubject;
  if (dateEl) dateEl.value = planDateStr;
  renderPlan();
  savePlan();
  activateView('studyplan');
  return true;
}
window.EasyStudyFeatures = {
  openFlashcardDeck: openFlashcardDeck,
  openMockTest: openMockTest,
  openStudyPlan: openStudyPlanView,
  sampleFlashcardsFor: sampleFlashcardsFor,
  sampleMockQuestionsFor: sampleMockQuestionsFor,
  buildRulePlanEntries: function (subject, dateStr) { return buildPlan(subject, dateStr); }
};
