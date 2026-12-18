// Preview panel script. Runs inside the webview; all data arrives via postMessage and is
// written with textContent/value only (never innerHTML).
(function () {
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);
  const MODIFIED = 'modified';
  const LEVEL_NOTES = {
    none: 'Format only: selectors, values and rules are not changed.',
    conservative: 'Removes optional whitespace, empty rules and duplicate @charset only.',
    standard: 'Adds safe value optimizations: colors, numbers, units, quotes, fonts, selectors and @media parameters.',
    advanced: 'Maximum safe: adds calc() reduction, shorthand merging, duplicate removal and rule merging. Cascade order and specificity are preserved.',
    aggressive: '⚠ Risky: renames @keyframes and counters, rebases z-index, removes at-rules that look unused and rewrites custom property values. This can break CSS that other files or scripts depend on. Review the result before applying.',
  };

  let presets = [];
  let toggles = [];
  let state;
  let timer;
  let fileName = '';

  function send() {
    clearTimeout(timer);
    $('notice').textContent = 'Updating…';
    timer = setTimeout(() => vscode.postMessage({ type: 'update', state }), 150);
  }

  function option(value, label) {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    return o;
  }

  function renderPresets() {
    const select = $('preset');
    select.textContent = '';
    for (const p of presets) select.appendChild(option(p.presetId, p.label));
    if (!presets.some((p) => p.presetId === state.presetId)) select.appendChild(option(MODIFIED, 'Modified (unsaved)'));
  }

  function renderState() {
    renderPresets();
    $('preset').value = presets.some((p) => p.presetId === state.presetId) ? state.presetId : MODIFIED;
    $('mode').value = state.mode;
    $('level').value = state.level;
    $('comments').value = state.comments;
    const note = $('levelNote');
    const preset = presets.find((p) => p.presetId === state.presetId);
    note.textContent = (preset ? preset.description + ' — ' : '') + (LEVEL_NOTES[state.level] || '');
    note.classList.toggle('warning', state.level === 'aggressive');
  }

  function markModified() {
    state.presetId = MODIFIED;
    renderState();
    send();
  }

  function buildToggles() {
    const container = $('toggles');
    container.textContent = '';
    const groups = [...new Set(toggles.map((t) => t.group))];
    for (const group of groups) {
      const fieldset = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = group === 'Risky' ? 'Risky (aggressive)' : group;
      fieldset.appendChild(legend);
      for (const t of toggles.filter((x) => x.group === group)) {
        const label = document.createElement('label');
        label.className = 'toggle';
        label.title = t.detail;
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.id = 'toggle-' + t.id;
        box.addEventListener('change', () => {
          state.overrides[t.id] = box.checked;
          markModified();
        });
        const text = document.createElement('span');
        text.textContent = t.label + (t.risky ? ' ⚠' : '');
        const detail = document.createElement('small');
        detail.textContent = t.detail;
        label.append(box, text, detail);
        fieldset.appendChild(label);
      }
      container.appendChild(fieldset);
    }
  }

  function renderToggles(effective) {
    const disabled = state.level === 'none';
    for (const t of toggles) {
      const box = $('toggle-' + t.id);
      if (!box) continue;
      box.checked = Boolean(effective && effective[t.id]);
      box.disabled = disabled;
    }
    $('advanced').classList.toggle('disabled', disabled);
  }

  function format(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  }

  function renderResult(m) {
    $('original').value = m.original || '';
    $('output').value = m.output || '';
    const error = $('error');
    error.hidden = !m.error;
    error.textContent = m.error || '';
    $('apply').disabled = Boolean(m.error);
    $('copy').disabled = Boolean(m.error);
    if (m.error) {
      ['statOutput', 'statSaved', 'statPercent'].forEach((id) => ($(id).textContent = '–'));
    } else {
      const saved = m.originalBytes - m.outputBytes;
      const pct = m.originalBytes ? (saved / m.originalBytes) * 100 : 0;
      $('statOriginal').textContent = format(m.originalBytes);
      $('statOutput').textContent = format(m.outputBytes);
      $('statSaved').textContent = (saved >= 0 ? '' : '+') + format(Math.abs(saved));
      $('statPercent').textContent = (saved >= 0 ? '−' : '+') + Math.abs(pct).toFixed(1) + '%';
    }
    const notes = [];
    if (m.truncated) notes.push('Large file: the panes show the first 200,000 characters. Apply and Copy use the full result.');
    for (const w of m.warnings || []) notes.push(w);
    $('notice').textContent = notes.join(' ');
    renderToggles(m.toggles);
  }

  $('preset').addEventListener('change', () => {
    const p = presets.find((x) => x.presetId === $('preset').value);
    if (!p) return;
    state = { presetId: p.presetId, mode: p.mode, level: p.level, comments: p.comments, overrides: { ...p.overrides } };
    renderState();
    send();
  });
  for (const id of ['mode', 'level', 'comments']) {
    $(id).addEventListener('change', () => {
      state[id] = $(id).value;
      markModified();
    });
  }
  for (const id of ['apply', 'cancel', 'copy', 'reset']) {
    $(id).addEventListener('click', () => vscode.postMessage({ type: id }));
  }
  $('save').addEventListener('click', () => vscode.postMessage({ type: 'savePreset' }));
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !$('apply').disabled) {
      e.preventDefault();
      vscode.postMessage({ type: 'apply' });
    }
  });

  window.addEventListener('message', (event) => {
    const m = event.data;
    switch (m && m.type) {
      case 'init':
        presets = m.presets;
        toggles = m.toggles;
        state = m.state;
        fileName = m.file + (m.isSelection ? ' (selection)' : '');
        $('file').textContent = fileName;
        buildToggles();
        renderState();
        break;
      case 'presets':
        presets = m.presets;
        state = m.state;
        renderState();
        break;
      case 'state':
        state = m.state;
        renderState();
        break;
      case 'result':
        renderResult(m);
        break;
      case 'notice':
        $('notice').textContent = m.text;
        break;
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
