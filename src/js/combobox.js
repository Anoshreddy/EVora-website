// ============================================================
// EVora — searchable combobox primitive
// A small, framework-free combobox that layers on top of a plain
// text <input>. It supports:
//  - filtering a catalog list as the user types
//  - selecting a catalog entry with mouse or keyboard (both drive
//    the same "active row" highlight, so hover and arrow keys stay
//    in sync)
//  - committing free-typed text as a custom value when nothing in
//    the catalog matches
// It knows nothing about vehicles specifically — add-vehicle.js
// wires it up to brand/model/year/variant.
// ============================================================

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/**
 * @param {object} cfg
 * @param {HTMLInputElement} cfg.input
 * @param {HTMLElement} cfg.listbox
 * @param {HTMLElement} cfg.wrap
 * @param {HTMLButtonElement} [cfg.clearBtn]
 * @param {(result:{value:string,label:string,custom:boolean}|null)=>void} cfg.onCommit
 *        Fired whenever the field's value changes (selection, custom entry, or clear).
 * @param {(result:{value:string,label:string,custom:boolean}|null)=>void} [cfg.onBlurSettle]
 *        Fired specifically after a blur resolves the field (used to decide
 *        whether to surface a "required" error for a touched-then-empty field).
 * @param {()=>void} [cfg.onFocus]
 * @param {string} [cfg.customNoun] word used in the "Use “x”" row, e.g. "brand"
 */
export function createCombobox({ input, listbox, wrap, clearBtn, onCommit, onBlurSettle, onFocus, customNoun = 'value' }) {
  let options = []; // {value, label}[]
  let rows = [];    // [{type:'option', option} | {type:'custom', text}]
  let activeIndex = -1;
  let committed = null;
  let disabled = false;
  let suppressBlurCommit = false;

  function normalize(str) { return (str || '').trim().toLowerCase(); }

  function exactOption(text) {
    const q = normalize(text);
    if (!q) return null;
    return options.find((o) => o.label.toLowerCase() === q) || null;
  }

  function isOpen() { return listbox.classList.contains('is-open'); }

  function open() {
    if (disabled || !rows.length) return;
    listbox.classList.add('is-open');
    listbox.setAttribute('aria-hidden', 'false');
    input.setAttribute('aria-expanded', 'true');
    wrap.classList.add('is-open');
  }

  function close() {
    listbox.classList.remove('is-open');
    listbox.setAttribute('aria-hidden', 'true');
    input.setAttribute('aria-expanded', 'false');
    wrap.classList.remove('is-open');
    activeIndex = -1;
  }

  function buildRows(query) {
    const q = normalize(query);
    const filteredOptions = q
      ? options.filter((o) => o.label.toLowerCase().includes(q))
      : options.slice();

    rows = filteredOptions.map((option) => ({ type: 'option', option }));

    const trimmed = (query || '').trim();
    if (trimmed && !exactOption(trimmed)) {
      rows.push({ type: 'custom', text: trimmed });
    }

    renderRows();
  }

  function renderRows() {
    if (!rows.length) {
      listbox.innerHTML = `<li class="combo-empty">No matches — keep typing to add your own</li>`;
      activeIndex = -1;
      return;
    }
    listbox.innerHTML = rows.map((row, i) => {
      if (row.type === 'custom') {
        return `<li role="option" class="combo-option combo-option-custom" id="${input.id}-opt-${i}" data-index="${i}" aria-selected="false">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
          <span>Use “${escapeHtml(row.text)}” as your ${customNoun}</span>
        </li>`;
      }
      const isSelected = committed && !committed.custom && committed.value === row.option.value;
      return `<li role="option" class="combo-option${isSelected ? ' is-selected' : ''}" id="${input.id}-opt-${i}" data-index="${i}" aria-selected="${isSelected}">${escapeHtml(row.option.label)}</li>`;
    }).join('');
    // land the active row on the current selection if it's in view, else the top row
    const selectedIndex = rows.findIndex((r) => r.type === 'option' && committed && !committed.custom && committed.value === r.option.value);
    activeIndex = selectedIndex > -1 ? selectedIndex : 0;
    highlightActive();
  }

  function highlightActive() {
    const items = listbox.querySelectorAll('.combo-option');
    items.forEach((el, i) => {
      el.classList.toggle('is-active', i === activeIndex);
      if (i === activeIndex) {
        input.setAttribute('aria-activedescendant', el.id);
        el.scrollIntoView({ block: 'nearest' });
      }
    });
    if (activeIndex === -1) input.removeAttribute('aria-activedescendant');
  }

  function moveActive(delta) {
    if (!isOpen()) {
      open();
      if (rows.length && activeIndex === -1) { activeIndex = 0; highlightActive(); }
      return;
    }
    if (!rows.length) return;
    activeIndex = (activeIndex + delta + rows.length) % rows.length;
    highlightActive();
  }

  function commitOption(option) {
    committed = { value: option.value, label: option.label, custom: false };
    input.value = option.label;
    close();
    updateClearVisibility();
    onCommit && onCommit(committed);
  }

  function commitCustomText(text) {
    const trimmed = text.trim();
    if (!trimmed) { commitEmpty(); return; }
    committed = { value: trimmed, label: trimmed, custom: true };
    input.value = trimmed;
    close();
    updateClearVisibility();
    onCommit && onCommit(committed);
  }

  function commitEmpty() {
    committed = null;
    input.value = '';
    close();
    updateClearVisibility();
    onCommit && onCommit(null);
  }

  function selectRowAt(index) {
    const row = rows[index];
    if (!row) return;
    if (row.type === 'custom') commitCustomText(row.text);
    else commitOption(row.option);
  }

  function resolveFromCurrentText() {
    const text = input.value;
    if (!text.trim()) { commitEmpty(); return; }
    const exact = exactOption(text);
    if (exact) commitOption(exact);
    else commitCustomText(text);
  }

  function updateClearVisibility() {
    if (!clearBtn) return;
    clearBtn.classList.toggle('is-shown', !disabled && !!input.value);
  }

  // ---------- event wiring ----------
  input.addEventListener('focus', () => {
    if (disabled) return;
    onFocus && onFocus();
    buildRows(input.value);
    open();
  });

  input.addEventListener('input', () => {
    if (disabled) return;
    buildRows(input.value);
    open();
    updateClearVisibility();
  });

  input.addEventListener('keydown', (e) => {
    if (disabled) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        moveActive(1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        moveActive(-1);
        break;
      case 'Enter':
        e.preventDefault();
        if (isOpen() && activeIndex > -1) selectRowAt(activeIndex);
        else resolveFromCurrentText();
        break;
      case 'Escape':
        if (isOpen()) {
          e.preventDefault();
          e.stopPropagation();
          input.value = committed ? committed.label : '';
          close();
        }
        break;
      default:
        break;
    }
  });

  input.addEventListener('blur', () => {
    if (disabled || suppressBlurCommit) { suppressBlurCommit = false; return; }
    resolveFromCurrentText();
    onBlurSettle && onBlurSettle(committed);
  });

  if (clearBtn) {
    clearBtn.addEventListener('mousedown', (e) => e.preventDefault());
    clearBtn.addEventListener('click', () => {
      if (disabled) return;
      commitEmpty();
      input.focus();
      buildRows('');
      open();
    });
  }

  listbox.addEventListener('mousedown', (e) => {
    // prevent the input from blurring before the click handler runs
    e.preventDefault();
  });
  listbox.addEventListener('mousemove', (e) => {
    const li = e.target.closest('.combo-option');
    if (!li || li.classList.contains('combo-empty')) return;
    const index = Number(li.dataset.index);
    if (index !== activeIndex) { activeIndex = index; highlightActive(); }
  });
  listbox.addEventListener('click', (e) => {
    const li = e.target.closest('.combo-option');
    if (!li) return;
    const index = Number(li.dataset.index);
    selectRowAt(index);
    input.focus();
  });

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) close();
  });

  return {
    input,
    setOptions(newOptions) {
      options = newOptions.slice();
      rows = [];
    },
    setPlaceholder(text) { input.placeholder = text; },
    setLoading(isLoading) {
      wrap.classList.toggle('is-loading', isLoading);
      input.disabled = isLoading || disabled;
    },
    disable(placeholderText) {
      disabled = true;
      committed = null;
      options = [];
      rows = [];
      close();
      input.value = '';
      input.disabled = true;
      if (placeholderText) input.placeholder = placeholderText;
      updateClearVisibility();
    },
    enable() {
      disabled = false;
      input.disabled = false;
      updateClearVisibility();
    },
    isDisabled() { return disabled; },
    getValue() { return committed; },
    setValue(result) {
      suppressBlurCommit = true;
      if (!result) { input.value = ''; committed = null; }
      else { input.value = result.label; committed = result; }
      updateClearVisibility();
    },
    focus() { input.focus(); },
  };
}
