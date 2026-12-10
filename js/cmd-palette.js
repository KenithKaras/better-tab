// Command palette (Ctrl+K / Cmd+K) — opt-in via Settings → Search → Command palette.
// Supports switching modes, opening settings sections, adding widgets, and quick toggles.

export function createCommandPalette({ isEnabled, getCommands }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'cmd-dlg';
  dlg.setAttribute('aria-label', 'Command palette');

  const top = document.createElement('div');
  top.className = 'cmd-top';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'cmd-input';
  input.placeholder = 'Type a command…';
  input.setAttribute('aria-label', 'Type a command');
  input.autocomplete = 'off';
  input.spellcheck = false;
  top.append(input);

  const list = document.createElement('div');
  list.className = 'cmd-list';
  list.setAttribute('role', 'listbox');

  dlg.append(top, list);
  document.body.append(dlg);

  let all = [];
  let filtered = [];
  let sel = 0;

  function render() {
    const q = input.value.trim().toLowerCase();
    const words = q ? q.split(/\s+/) : [];
    filtered = words.length
      ? all.filter((c) => {
        const hay = `${c.group || ''} ${c.label} ${c.keywords || ''}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      : all;

    if (sel >= filtered.length) sel = Math.max(0, filtered.length - 1);
    list.innerHTML = '';

    if (!filtered.length) {
      const em = document.createElement('div');
      em.className = 'cmd-empty';
      em.textContent = 'No matching commands';
      list.append(em);
      return;
    }

    filtered.forEach((c, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmd-row' + (i === sel ? ' sel' : '');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(i === sel));

      if (c.group) {
        const grp = document.createElement('span');
        grp.className = 'cmd-grp';
        grp.textContent = c.group;
        btn.append(grp);
      }

      const lbl = document.createElement('span');
      lbl.className = 'cmd-lbl';
      lbl.textContent = c.label;
      btn.append(lbl);

      btn.addEventListener('pointerenter', () => {
        if (sel === i) return;
        sel = i;
        list.querySelectorAll('.cmd-row').forEach((el, idx) => {
          el.classList.toggle('sel', idx === sel);
          el.setAttribute('aria-selected', String(idx === sel));
        });
      });
      btn.addEventListener('click', () => run(c));
      list.append(btn);
    });
  }

  function run(cmd) {
    if (!cmd) return;
    dlg.close();
    cmd.run?.();
  }

  function open() {
    if (dlg.open) { dlg.close(); return; }
    all = getCommands();
    input.value = '';
    sel = 0;
    render();
    dlg.showModal();
    input.focus();
  }

  input.addEventListener('input', () => { sel = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!filtered.length) return;
      sel = (sel + 1) % filtered.length;
      render();
      list.querySelector('.cmd-row.sel')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!filtered.length) return;
      sel = (sel - 1 + filtered.length) % filtered.length;
      render();
      list.querySelector('.cmd-row.sel')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(filtered[sel]);
    }
  });

  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      if (!isEnabled()) return;
      e.preventDefault();
      open();
    }
  });

  return { open, close: () => { if (dlg.open) dlg.close(); } };
}
