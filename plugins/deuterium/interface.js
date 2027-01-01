// Local unified Deuterium interface client. Uses DOM APIs and textContent only;
// all server values are treated as untrusted text. No external resources.
const $ = id => document.getElementById(id);
const SETTING_FIELDS = ['asset', 'opacity', 'scale', 'captureIntervalMs', 'monitor', 'x', 'y'];
const sessionToken = document.querySelector('meta[name="deuterium-session"]')?.content ?? '';
let status = null;
let busy = false;
let settingsDirty = false;

function setMessage(text, tone = '') {
  const el = $('message');
  el.textContent = text;
  el.className = 'message' + (tone ? ' ' + tone : '');
}

async function api(path, body) {
  const init = body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Deuterium-Session': sessionToken },
    body: JSON.stringify(body),
  };
  const response = await fetch(path, init);
  let data = null;
  try { data = await response.json(); } catch { /* non-JSON error body */ }
  if (!response.ok) {
    throw new Error(data && typeof data.error === 'string' ? data.error : 'Request failed (' + response.status + ')');
  }
  return data;
}

function optionalInteger(id, label) {
  const raw = $(id).value.trim();
  if (raw === '') return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new Error(label + ' must be a whole number or blank');
  return value;
}

function requiredNumber(id, label) {
  const raw = $(id).value.trim();
  const value = Number(raw);
  if (raw === '' || !Number.isFinite(value)) throw new Error(label + ' must be a number');
  return value;
}

function readSettingsForm() {
  const asset = $('asset').value.trim();
  return {
    asset: asset === '' ? null : asset,
    opacity: requiredNumber('opacity', 'Opacity'),
    scale: requiredNumber('scale', 'Scale'),
    captureIntervalMs: requiredNumber('captureIntervalMs', 'Capture interval'),
    monitor: optionalInteger('monitor', 'Monitor'),
    x: optionalInteger('x', 'Overlay X'),
    y: optionalInteger('y', 'Overlay Y'),
  };
}

function fillSettings(settings) {
  if (!settings || settingsDirty) return;
  $('asset').value = settings.asset ?? '';
  $('opacity').value = String(settings.opacity);
  $('scale').value = String(settings.scale);
  $('captureIntervalMs').value = String(settings.captureIntervalMs);
  $('monitor').value = settings.monitor === null ? '' : String(settings.monitor);
  $('x').value = settings.x === null ? '' : String(settings.x);
  $('y').value = settings.y === null ? '' : String(settings.y);
}

function formatRegion(region) {
  return 'x ' + region.x + ', y ' + region.y + ', ' + region.width + ' × ' + region.height + ' px';
}

function recognitionText(recognition) {
  if (!recognition || recognition.status === 'missing') return 'Recognition: not run';
  if (recognition.status === 'invalid') return 'Recognition: invalid — ' + recognition.detail;
  const summary = recognition.summary || {};
  const recognized = summary.recognizedFrames ?? '?';
  const uncertain = summary.uncertainFrames ?? '?';
  return 'Recognition: available — ' + recognized + ' recognized, ' + uncertain + ' uncertain frames';
}

function reconstructionText(reconstruction) {
  if (!reconstruction || reconstruction.status === 'missing') return 'Reconstruction: not run';
  if (reconstruction.status === 'invalid') return 'Reconstruction: invalid — ' + reconstruction.detail;
  if (reconstruction.reviewEligible) {
    const completion = reconstruction.completion || {};
    return 'Reconstruction: verified-complete — ' + completion.reason + ' (' + completion.result + '), '
      + (reconstruction.plyCount ?? '?') + ' plies. Review unlocked.';
  }
  return 'Reconstruction: unverified — review remains locked until an automatic terminal is proven.';
}

function renderReviewLinks(container, reviews) {
  if (!reviews || !reviews.length) return;
  const list = document.createElement('ul');
  list.className = 'reviewLinks';
  for (const review of reviews) {
    const item = document.createElement('li');
    if (review.error) {
      item.textContent = 'Review ' + review.reviewId + ': ' + review.error;
      item.className = 'errorText';
    } else {
      const historical = review.historical === true;
      const personal = review.personalization?.mode === 'profile-history'
        ? ' Personalized with ' + review.personalization.historyGames + ' prior games.'
        : ' Unpersonalized.';
      item.textContent = 'Review ' + review.reviewId + ' — side ' + (review.side ?? '?')
        + ', depth ' + (review.depth ?? '?') + ', engine ' + (review.engineName ?? 'unknown') + '. '
        + personal
        + (historical
          ? 'Historical review recorded against earlier capture evidence; current reconstruction is invalid or has changed. '
          : '');
      if (historical) item.className = 'historicalReview';
      if (review.htmlAvailable) {
        const link = document.createElement('a');
        link.href = review.htmlUrl;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = historical ? 'Open historical review' : 'Open review';
        item.appendChild(link);
      } else {
        item.appendChild(document.createTextNode('HTML missing.'));
      }
    }
    list.appendChild(item);
  }
  container.appendChild(list);
}

function reviewOptionLabel(review) {
  const personal = review.personalization?.mode === 'profile-history'
    ? 'personalized/' + review.personalization.historyGames + ' prior'
    : 'unpersonalized';
  return review.reviewId.slice(0, 8) + ' · ' + (review.side ?? '?') + ' d' + (review.depth ?? '?')
    + ' · ' + personal + (review.historical ? ' · historical' : '');
}

function lessonBrief(lesson) {
  if (!lesson) return 'none';
  const parts = [];
  if (lesson.kind) parts.push(lesson.kind);
  if (lesson.topic) parts.push(lesson.topic);
  if (lesson.line?.length) parts.push('line ' + lesson.line.join(' '));
  if (lesson.exercise) parts.push('exercise: ' + lesson.exercise);
  if (lesson.prior) parts.push('prior ' + lesson.prior.games + ' games, ' + lesson.prior.hint);
  return parts.join(' | ');
}

function renderReviewDiff(container, diff) {
  container.replaceChildren();
  const head = document.createElement('p');
  head.className = 'meta';
  head.textContent = 'Changed fields: ' + (diff.changed.length ? diff.changed.join(', ') : 'none')
    + '. Read-only comparison of saved reviews; no new engine analysis ran.';
  container.appendChild(head);
  for (const field of diff.changed) {
    const values = diff.details?.[field];
    if (!values) continue;
    const row = document.createElement('p');
    row.className = 'diffRow';
    const strong = document.createElement('strong');
    strong.textContent = field + ': ';
    row.append(strong, document.createTextNode(JSON.stringify(values.left) + ' → ' + JSON.stringify(values.right)));
    container.appendChild(row);
  }
  const lessons = diff.lessons ?? {};
  const counts = document.createElement('p');
  counts.className = 'meta';
  counts.textContent = 'Lessons: ' + (lessons.added?.length ?? 0) + ' added, '
    + (lessons.removed?.length ?? 0) + ' removed, ' + (lessons.changed?.length ?? 0) + ' changed.';
  container.appendChild(counts);
  for (const [title, rows] of [
    ['Added', lessons.added ?? []],
    ['Removed', lessons.removed ?? []],
    ['Changed', lessons.changed ?? []],
  ]) {
    for (const item of rows) {
      const row = document.createElement('p');
      row.className = 'diffRow';
      if (title === 'Changed') {
        row.textContent = title + ' ply ' + item.ply + ' ' + (item.played ?? '') + ': '
          + lessonBrief(item.before) + ' → ' + lessonBrief(item.after);
      } else {
        row.textContent = title + ' ply ' + item.ply + ' ' + (item.played ?? '') + ': ' + lessonBrief(item);
      }
      container.appendChild(row);
    }
  }
}

function appendReviewCompare(container, captureId, reviews) {
  const details = document.createElement('details');
  details.className = 'compareBox';
  const summary = document.createElement('summary');
  summary.textContent = 'Compare saved reviews (' + reviews.length + ')';
  details.appendChild(summary);
  const grid = document.createElement('div');
  grid.className = 'grid';
  function makeSelect(labelText, ariaLabel, defaultIndex) {
    const label = document.createElement('label');
    label.textContent = labelText;
    const select = document.createElement('select');
    select.setAttribute('aria-label', ariaLabel);
    for (const review of reviews) {
      const option = document.createElement('option');
      option.value = review.reviewId;
      option.textContent = reviewOptionLabel(review);
      select.appendChild(option);
    }
    select.selectedIndex = defaultIndex;
    label.appendChild(select);
    return { label, select };
  }
  const left = makeSelect('Left review (older)', 'Left review for ' + captureId, 0);
  const right = makeSelect('Right review (newer)', 'Right review for ' + captureId, reviews.length - 1);
  grid.append(left.label, right.label);
  details.appendChild(grid);
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Compare saved reviews';
  const result = document.createElement('div');
  result.className = 'compareResult';
  result.setAttribute('role', 'status');
  result.setAttribute('aria-live', 'polite');
  button.addEventListener('click', () => runAction(async () => {
    if (left.select.value === right.select.value)
      throw new Error('Choose two different saved reviews to compare.');
    const diff = await api('/api/captures/' + encodeURIComponent(captureId)
      + '/reviews/compare?left=' + encodeURIComponent(left.select.value)
      + '&right=' + encodeURIComponent(right.select.value));
    renderReviewDiff(result, diff);
    setMessage('Compared saved reviews without running new engine analysis.', 'ok');
  }, { reload: false }));
  details.append(button, result);
  container.appendChild(details);
}

function captureCard(capture) {
  const article = document.createElement('article');
  article.className = 'capture';
  article.dataset.captureId = capture.id;
  article.setAttribute('aria-label', 'Capture session ' + capture.id);

  const head = document.createElement('div');
  head.className = 'captureHead';
  const title = document.createElement('h3');
  title.textContent = capture.id;
  const badge = document.createElement('span');
  const state = capture.status;
  badge.className = 'badge ' + (state === 'complete' ? 'ok' : state === 'recording' ? 'warn' : 'error');
  badge.textContent = state === 'complete' ? 'Recording stopped' : state;
  head.append(title, badge);
  article.appendChild(head);

  const meta = document.createElement('p');
  meta.className = 'meta';
  meta.textContent = 'Started ' + new Date(capture.startedAtUtc).toLocaleString()
    + ' · region ' + formatRegion(capture.region)
    + ' · ' + capture.frameCount + ' frames / ' + capture.sampleCount + ' samples'
    + ' · interval ' + capture.intervalMs + ' ms';
  article.appendChild(meta);

  const derived = document.createElement('div');
  derived.className = 'derived';
  const recLine = document.createElement('div');
  recLine.textContent = recognitionText(capture.derived?.recognition);
  const reLine = document.createElement('div');
  reLine.textContent = reconstructionText(capture.derived?.reconstruction);
  derived.append(recLine, reLine);
  const reviews = capture.derived?.reviews ?? [];
  renderReviewLinks(derived, reviews);
  const comparable = reviews.filter(review => !review.error);
  if (comparable.length >= 2) appendReviewCompare(derived, capture.id, comparable);
  article.appendChild(derived);

  const derivedRecognition = capture.derived?.recognition;
  const derivedReconstruction = capture.derived?.reconstruction;

  const actions = document.createElement('div');
  actions.className = 'actions';

  const orientationLabel = document.createElement('label');
  orientationLabel.className = 'check';
  orientationLabel.textContent = 'Orientation';
  const orientation = document.createElement('select');
  orientation.setAttribute('aria-label', 'Recognition orientation for ' + capture.id);
  for (const [value, label] of [['auto', 'Auto'], ['w', 'White at bottom'], ['b', 'Black at bottom']]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    orientation.appendChild(option);
  }
  orientationLabel.appendChild(orientation);

  const recognizeButton = document.createElement('button');
  recognizeButton.type = 'button';
  recognizeButton.textContent = 'Recognize';
  recognizeButton.disabled = capture.status !== 'complete';
  recognizeButton.addEventListener('click', () => runAction(async () => {
    setMessage('Recognizing ' + capture.id + '…');
    await api('/api/captures', { action: 'recognize', id: capture.id, orientation: orientation.value });
    setMessage('Recognition complete for ' + capture.id + '.', 'ok');
  }));

  const reconstructButton = document.createElement('button');
  reconstructButton.type = 'button';
  reconstructButton.textContent = 'Reconstruct';
  reconstructButton.disabled = derivedRecognition?.status !== 'available';
  reconstructButton.addEventListener('click', () => runAction(async () => {
    setMessage('Reconstructing ' + capture.id + '…');
    const result = await api('/api/captures', { action: 'reconstruct', id: capture.id });
    setMessage(result.reviewEligible
      ? 'Reconstruction verified: ' + result.completion.reason + ' (' + result.completion.result + '). Review unlocked.'
      : 'Reconstruction unverified; review remains locked.', result.reviewEligible ? 'ok' : '');
  }));

  const deleteButton = document.createElement('button');
  deleteButton.type = 'button';
  deleteButton.className = 'danger';
  deleteButton.textContent = 'Delete capture';
  deleteButton.disabled = capture.status === 'recording';
  deleteButton.title = capture.status === 'recording'
    ? 'Stop the recording in the overlay before deleting this capture session.'
    : '';
  deleteButton.addEventListener('click', () => runAction(async () => {
    if (!confirm('Permanently delete capture ' + capture.id + ' and all of its derived files?')) return;
    await api('/api/captures', { action: 'delete', id: capture.id, confirm: true });
    setMessage('Deleted capture ' + capture.id + '.', 'ok');
  }));

  actions.append(orientationLabel, recognizeButton, reconstructButton, deleteButton);
  article.appendChild(actions);

  const reviewBox = document.createElement('fieldset');
  reviewBox.className = 'reviewBox';
  const legend = document.createElement('legend');
  legend.textContent = 'Completed-game review';
  reviewBox.appendChild(legend);
  const unlocked = derivedReconstruction?.status === 'available' && derivedReconstruction.reviewEligible;
  const engineReady = Boolean(status.engineConfigured);
  const canReview = unlocked && engineReady;
  if (!unlocked) {
    const locked = document.createElement('p');
    locked.className = 'locked';
    locked.textContent = 'Locked: reconstruction must independently prove checkmate, stalemate or insufficient material before review can connect an engine.';
    reviewBox.appendChild(locked);
  }
  const engineNote = document.createElement('p');
  engineNote.className = 'meta';
  engineNote.textContent = engineReady
    ? 'Review uses the trusted local engine configured when this interface was started.'
    : 'Review engine not configured. Restart the interface with --engine PATH to enable review.';
  reviewBox.appendChild(engineNote);
  const reviewGrid = document.createElement('div');
  reviewGrid.className = 'grid';

  const sideLabel = document.createElement('label');
  sideLabel.textContent = 'Side to review';
  const sideSelect = document.createElement('select');
  for (const [value, label] of [['w', 'White'], ['b', 'Black']]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    sideSelect.appendChild(option);
  }
  sideSelect.disabled = !canReview;
  sideLabel.appendChild(sideSelect);

  const depthLabel = document.createElement('label');
  depthLabel.textContent = 'Depth (4–10)';
  const depthInput = document.createElement('input');
  depthInput.type = 'number';
  depthInput.min = '4';
  depthInput.max = '10';
  depthInput.step = '1';
  depthInput.value = '6';
  depthInput.disabled = !canReview;
  depthLabel.appendChild(depthInput);

  const profileLabel = document.createElement('label');
  profileLabel.textContent = 'Player alias (optional)';
  const profileInput = document.createElement('input');
  profileInput.type = 'text';
  profileInput.autocomplete = 'off';
  profileInput.disabled = !canReview;
  profileLabel.appendChild(profileInput);

  reviewGrid.append(sideLabel, depthLabel, profileLabel);
  reviewBox.appendChild(reviewGrid);

  const fullLabel = document.createElement('label');
  fullLabel.className = 'check';
  const fullInput = document.createElement('input');
  fullInput.type = 'checkbox';
  fullInput.disabled = !canReview;
  fullLabel.append(fullInput, document.createTextNode('Expanded lesson detail and unshortened lines'));
  const consentLabel = document.createElement('label');
  consentLabel.className = 'check';
  const consentInput = document.createElement('input');
  consentInput.type = 'checkbox';
  consentInput.disabled = !canReview;
  consentLabel.append(consentInput, document.createTextNode('Consent to update this local player profile (requires alias)'));

  const reviewButton = document.createElement('button');
  reviewButton.type = 'button';
  reviewButton.className = 'primary';
  reviewButton.textContent = 'Review game';
  reviewButton.disabled = !canReview;
  reviewButton.addEventListener('click', () => runAction(async () => {
    const depth = Number(depthInput.value);
    if (!Number.isInteger(depth) || depth < 4 || depth > 10)
      throw new Error('Review depth must be a whole number from 4 to 10.');
    const payload = {
      action: 'review', id: capture.id, side: sideSelect.value, depth, full: fullInput.checked,
    };
    const alias = profileInput.value.trim();
    if (alias) {
      payload.profile = alias;
      payload.consent = consentInput.checked;
    }
    setMessage('Reviewing completed capture ' + capture.id + '…');
    const result = await api('/api/captures', payload);
    setMessage('Review saved: ' + result.review.reviewId + '.', 'ok');
  }));

  const reviewActions = document.createElement('div');
  reviewActions.className = 'actions';
  reviewActions.append(fullLabel, consentLabel, reviewButton);
  reviewBox.appendChild(reviewActions);
  article.appendChild(reviewBox);
  return article;
}

function renderCaptures() {
  const list = $('captureList');
  list.replaceChildren();
  const captures = status.captures ?? [];
  $('captureCount').textContent = String(captures.length);
  if (status.capturesError) {
    const p = document.createElement('p');
    p.className = 'errorText';
    p.textContent = 'Capture sessions unavailable: ' + status.capturesError;
    list.appendChild(p);
    return;
  }
  if (!captures.length) {
    const p = document.createElement('p');
    p.className = 'meta';
    p.textContent = 'No capture sessions yet. Start recording from the companion overlay.';
    list.appendChild(p);
    return;
  }
  for (const capture of captures) list.appendChild(captureCard(capture));
}

function render() {
  if (!status) return;
  const settings = status.settings;
  const enabled = !!settings?.enabled;
  $('enabledState').textContent = enabled ? 'Enabled' : 'Disabled';
  $('enabledState').className = 'badge ' + (enabled ? 'ok' : 'muted');
  const notes = [];
  if (status.settingsError) notes.push('Settings error: ' + status.settingsError);
  if (!status.overlayBuilt) notes.push('Overlay executable not found in the plugin desktop folder.');
  if (status.platform !== 'win32') notes.push('Desktop capture is currently Windows-only on this host.');
  if (!status.engineConfigured) notes.push('Review engine not configured; restart with --engine PATH to review games.');
  $('companionSummary').textContent = notes.join(' ') || 'Companion overlay executable found.';
  fillSettings(settings);
  $('regionState').textContent = settings
    ? (settings.captureRect
      ? 'Capture region: ' + formatRegion(settings.captureRect) + '.'
      : 'Capture region: not selected. Use Select capture region before recording.')
    : 'Settings unavailable.';
  $('disableButton').disabled = !enabled;
  $('runOverlay').disabled = !enabled;
  renderCaptures();
}

async function load() {
  try {
    status = await api('/api/status');
    render();
    $('connectionState').textContent = 'Local only';
    $('connectionState').className = 'badge ok';
  } catch (error) {
    $('connectionState').textContent = 'Unavailable';
    $('connectionState').className = 'badge error';
    setMessage(error.message, 'error');
  }
}

async function runAction(task, { reload = true } = {}) {
  if (busy) return;
  busy = true;
  document.body.setAttribute('aria-busy', 'true');
  try {
    await task();
    if (reload) await load();
  } catch (error) {
    setMessage(error.message, 'error');
  } finally {
    busy = false;
    document.body.removeAttribute('aria-busy');
  }
}

function bind() {
  for (const id of SETTING_FIELDS)
    $(id).addEventListener('input', () => { settingsDirty = true; });
  $('enableButton').addEventListener('click', () => runAction(async () => {
    if (!confirm('Enable the Deuterium companion? Capture stays off until you start it from the overlay, and all captures stay on this device.')) return;
    const patch = readSettingsForm();
    await api('/api/settings', { action: 'enable', consent: true, ...patch });
    settingsDirty = false;
    setMessage('Companion enabled. Use Run overlay to show it.', 'ok');
  }));
  $('disableButton').addEventListener('click', () => runAction(async () => {
    await api('/api/settings', { action: 'disable' });
    settingsDirty = false;
    setMessage('Companion disabled for future launches. Exit a running overlay from its right-click menu.', 'ok');
  }));
  $('saveSettings').addEventListener('click', () => runAction(async () => {
    const patch = readSettingsForm();
    await api('/api/settings', { action: 'update', ...patch });
    settingsDirty = false;
    setMessage('Settings saved.', 'ok');
  }));
  $('selectRegion').addEventListener('click', () => runAction(async () => {
    setMessage('Select the capture region on screen…');
    await api('/api/settings', { action: 'select-region' });
    settingsDirty = false;
    setMessage('Capture region selected.', 'ok');
  }));
  $('clearRegion').addEventListener('click', () => runAction(async () => {
    await api('/api/settings', { action: 'clear-region' });
    settingsDirty = false;
    setMessage('Capture region cleared.', 'ok');
  }));
  $('runOverlay').addEventListener('click', () => runAction(async () => {
    const result = await api('/api/settings', { action: 'run' });
    setMessage('Overlay started (pid ' + result.pid + '). Right-click it and choose Exit overlay to stop it.', 'ok');
  }));
}

bind();
load();
