/* js/app.js — Main application controller */
'use strict';

(async () => {
  /* ── State ──────────────────────────────────────────────── */
  const state = {
    currentDiagramId: null,
    currentDiagram:   null,
  };

  /* ── Tree expand/collapse (must be before renderTree) ───── */
  const _treeState = { open: new Set() };

  /* ── Undo / Redo ─────────────────────────────────────────
   *  Each entry: { undo: fn, redo: fn }
   *  pushUndo() always clears redoStack (new action invalidates future).
   *  Max 50 steps; stack cleared on diagram switch.
   * ─────────────────────────────────────────────────────── */
  const undoStack = [];
  const redoStack = [];
  const MAX_UNDO  = 50;

  // Property-edit session tracking: capture before-state on first edit,
  // push one undo step when the user moves to a different element.
  let _propsBefore = null; // { id, name, data }
  let _connBefore  = null; // { id, type, label, data }

  function pushUndo(cmd) {
    undoStack.push(cmd);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack.length = 0;
    _updateUndoUI();
  }

  function undo() {
    if (!undoStack.length) return;
    const cmd = undoStack.pop();
    cmd.undo();
    redoStack.push(cmd);
    _updateUndoUI();
  }

  function redo() {
    if (!redoStack.length) return;
    const cmd = redoStack.pop();
    cmd.redo();
    undoStack.push(cmd);
    _updateUndoUI();
  }

  function _clearUndoHistory() {
    undoStack.length = 0;
    redoStack.length = 0;
    _propsBefore = null;
    _connBefore  = null;
    _updateUndoUI();
  }

  function _updateUndoUI() {
    const btnU = document.getElementById('btn-undo');
    const btnR = document.getElementById('btn-redo');
    if (btnU) btnU.disabled = undoStack.length === 0;
    if (btnR) btnR.disabled = redoStack.length === 0;
  }

  // Sync a single element from DB → canvas
  function syncEl(id) {
    const el = DB.getElement(id);
    if (el) canvasInst.refreshElement(el);
    else canvasInst.removeElement(id);
  }

  // Sync a single connection from DB → canvas
  function syncCn(id) {
    const cn = DB.getConnection(id);
    if (cn) canvasInst.refreshConnection(cn);
    else canvasInst.removeConnection(id);
  }

  /* ── Property-edit session helpers ─────────────────────── */
  // Called from onSelectionChanged to commit an in-progress property edit.
  function _commitPropsEditUndo(nextEl) {
    if (!_propsBefore) return;
    if (nextEl && nextEl.id === _propsBefore.id) return; // same element still active
    const before  = _propsBefore;
    _propsBefore  = null;
    const current = canvasInst.elements.find(e => e.id === before.id);
    if (!current) return;
    if (current.name === before.name && current.data === before.data) return;
    const after = { id: current.id, name: current.name, data: current.data };
    pushUndo({
      undo: () => { DB.updateElement(before.id, { name: before.name, data: before.data }); syncEl(before.id); },
      redo: () => { DB.updateElement(after.id,  { name: after.name,  data: after.data  }); syncEl(after.id);  },
    });
  }

  function _commitConnEditUndo(nextCn) {
    if (!_connBefore) return;
    if (nextCn && nextCn.id === _connBefore.id) return;
    const before  = _connBefore;
    _connBefore   = null;
    const current = canvasInst.connections.find(c => c.id === before.id);
    if (!current) return;
    if (current.type === before.type && current.label === before.label && current.data === before.data) return;
    const after = { id: current.id, type: current.type, label: current.label, data: current.data };
    pushUndo({
      undo: () => { DB.updateConnection(before.id, { type: before.type, label: before.label, data: before.data }); syncCn(before.id); },
      redo: () => { DB.updateConnection(after.id,  { type: after.type,  label: after.label,  data: after.data  }); syncCn(after.id);  },
    });
  }

  /* ── Bootstrap ───────────────────────────────────────────── */
  await DB.init();

  const canvasInst = new Canvas(document.getElementById('main-canvas'));
  Toolbar.init(canvasInst);
  Properties.init(onElementChange, onConnectionChange);

  _bindToolbarButtons();
  _hideLoading();
  renderTree();
  _updateUndoUI();

  // Global Ctrl+Z / Ctrl+Y
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.ctrlKey && !e.shiftKey && e.key === 'z') { e.preventDefault(); undo(); }
    if (e.ctrlKey && (e.key === 'y' || (e.shiftKey && e.key === 'Z'))) { e.preventDefault(); redo(); }
  });

  /* ── Project tree rendering ──────────────────────────────── */
  function renderTree() {
    const tree     = document.getElementById('project-tree');
    const projects = DB.getProjects();
    tree.innerHTML = '';

    if (projects.length === 0) {
      tree.innerHTML = '<div style="padding:10px 14px;color:#55556a;font-size:11px;">No projects yet. Click + to create one.</div>';
      return;
    }

    projects.forEach(proj => {
      const diagrams = DB.getDiagrams(proj.id);
      const isOpen   = _treeState.open.has(proj.id);
      const projEl   = document.createElement('div');
      projEl.className = 'project-item';
      projEl.innerHTML = `
        <div class="project-header" data-pid="${proj.id}">
          <span class="project-arrow ${isOpen ? 'open' : ''}">▶</span>
          <span class="project-name">${_esc(proj.name)}</span>
          <div class="project-actions">
            <button class="tree-btn btn-rename-proj" data-pid="${proj.id}" title="Rename">✎</button>
            <button class="tree-btn btn-del-proj"    data-pid="${proj.id}" title="Delete">✕</button>
          </div>
        </div>
        <div class="diagram-list ${isOpen ? 'visible' : ''}" id="diag-list-${proj.id}">
          ${diagrams.map(d => _diagramItem(d)).join('')}
          ${_addDiagramSection(proj.id)}
        </div>
      `;
      tree.appendChild(projEl);
    });

    _bindTreeEvents();
  }

  function _diagramItem(d) {
    const icons  = { class: '📐', er: '🗃️', sequence: '📋' };
    const active = d.id === state.currentDiagramId ? 'active' : '';
    return `
      <div class="diagram-item ${active}" data-did="${d.id}">
        <span class="diagram-icon">${icons[d.type] || '📄'}</span>
        <span class="diagram-name">${_esc(d.name)}</span>
        <span style="font-size:9px;color:#555577;flex-shrink:0">${d.type}</span>
        <div class="diagram-item-actions">
          <button class="tree-btn btn-rename-diag" data-did="${d.id}" title="Rename">✎</button>
          <button class="tree-btn btn-del-diag"    data-did="${d.id}" title="Delete">✕</button>
        </div>
      </div>
    `;
  }

  function _addDiagramSection(pid) {
    return `
      <div class="add-diagram-btn" data-pid="${pid}">
        <span>+</span> New diagram
        <div class="new-diag-picker" id="new-diag-${pid}" style="display:none">
          <div class="new-diag-option" data-pid="${pid}" data-type="class">📐 Class diagram</div>
          <div class="new-diag-option" data-pid="${pid}" data-type="er">🗃️ ER diagram</div>
          <div class="new-diag-option" data-pid="${pid}" data-type="sequence">📋 Sequence diagram</div>
        </div>
      </div>
    `;
  }

  /* ── Tree events ─────────────────────────────────────────── */
  function _bindTreeEvents() {
    document.querySelectorAll('.project-header').forEach(hdr => {
      hdr.addEventListener('click', e => {
        if (e.target.closest('.project-actions')) return;
        const pid  = parseInt(hdr.dataset.pid, 10);
        const diag = document.getElementById(`diag-list-${pid}`);
        const arr  = hdr.querySelector('.project-arrow');
        if (_treeState.open.has(pid)) {
          _treeState.open.delete(pid);
          diag?.classList.remove('visible');
          arr?.classList.remove('open');
        } else {
          _treeState.open.add(pid);
          diag?.classList.add('visible');
          arr?.classList.add('open');
        }
      });
    });

    document.querySelectorAll('.btn-rename-proj').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const pid  = parseInt(btn.dataset.pid, 10);
        const proj = DB.getProjects().find(p => p.id === pid);
        if (!proj) return;
        const name = await promptInput('Rename project', proj.name);
        if (name && name.trim()) { DB.updateProject(pid, name.trim()); renderTree(); }
      });
    });

    document.querySelectorAll('.btn-del-proj').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const pid = parseInt(btn.dataset.pid, 10);
        if (!confirm('Delete this project and all its diagrams?')) return;
        if (state.currentDiagramId) {
          const d = DB.getDiagram(state.currentDiagramId);
          if (d && d.project_id === pid) _clearDiagram();
        }
        DB.deleteProject(pid);
        _treeState.open.delete(pid);
        renderTree();
      });
    });

    document.querySelectorAll('.diagram-item').forEach(item => {
      item.addEventListener('click', e => {
        if (e.target.closest('.diagram-item-actions')) return;
        openDiagram(parseInt(item.dataset.did, 10));
      });
    });

    document.querySelectorAll('.btn-rename-diag').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const did  = parseInt(btn.dataset.did, 10);
        const diag = DB.getDiagram(did);
        if (!diag) return;
        const name = await promptInput('Rename diagram', diag.name);
        if (name && name.trim()) { DB.updateDiagram(did, name.trim()); renderTree(); }
      });
    });

    document.querySelectorAll('.btn-del-diag').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const did = parseInt(btn.dataset.did, 10);
        if (!confirm('Delete this diagram?')) return;
        if (state.currentDiagramId === did) _clearDiagram();
        DB.deleteDiagram(did);
        renderTree();
      });
    });

    document.querySelectorAll('.add-diagram-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        if (e.target.closest('.new-diag-picker, .new-diag-option')) return;
        e.stopPropagation();
        const pid    = parseInt(btn.dataset.pid, 10);
        const picker = document.getElementById(`new-diag-${pid}`);
        if (!picker) return;
        const visible = picker.style.display !== 'none';
        picker.style.display = visible ? 'none' : 'flex';
        picker.style.flexDirection = 'column';
      });
    });

    document.querySelectorAll('.new-diag-option').forEach(opt => {
      opt.addEventListener('click', async e => {
        e.stopPropagation();
        const pid  = parseInt(opt.dataset.pid, 10);
        const type = opt.dataset.type;
        const labels = { class: 'Class Diagram', er: 'ER Diagram', sequence: 'Sequence Diagram' };
        const name = await promptInput('Diagram name', labels[type] || 'New Diagram');
        if (!name || !name.trim()) return;
        const diag = DB.createDiagram(pid, name.trim(), type);
        if (!diag) { console.error('createDiagram returned null'); renderTree(); return; }
        _treeState.open.add(pid);
        renderTree();
        openDiagram(diag.id);
      });
    });
  }

  /* ── Open / close diagram ────────────────────────────────── */
  function openDiagram(id) {
    const diagram = DB.getDiagram(id);
    if (!diagram) return;

    // Commit any pending property edit before leaving old diagram
    _commitPropsEditUndo(null);
    _commitConnEditUndo(null);
    _clearUndoHistory();

    state.currentDiagramId = id;
    state.currentDiagram   = diagram;

    const elements    = DB.getElements(id);
    const connections = DB.getConnections(id);
    canvasInst.load(diagram, elements, connections);

    Toolbar.setDiagramType(diagram.type);
    Properties.clear();
    document.getElementById('canvas-empty').style.display = 'none';
    renderTree();
  }

  function _clearDiagram() {
    _commitPropsEditUndo(null);
    _commitConnEditUndo(null);
    _clearUndoHistory();
    state.currentDiagramId = null;
    state.currentDiagram   = null;
    canvasInst.clearDiagram();
    Properties.clear();
    document.getElementById('canvas-empty').style.display = 'flex';
  }

  /* ── Canvas callbacks ────────────────────────────────────── */

  // Element added
  canvasInst.onElementAdded = async (type, wx, wy) => {
    if (!state.currentDiagram) return;
    const def  = _defaultElement(state.currentDiagram.type, type);
    const y    = state.currentDiagram.type === 'sequence' ? SeqDiagram.BOX_Y : wy - 20;
    const el   = DB.createElement(
      state.currentDiagramId, def.type, def.name,
      wx - def.width / 2, y, def.width, 120, def.data
    );
    if (!el) { openDiagram(state.currentDiagramId); return; }

    canvasInst.refreshElement(el);
    canvasInst.selectElement(el.id);
    Properties.show(el, null, state.currentDiagram.type);

    let currentId  = el.id;
    const snapData = el.data;
    pushUndo({
      undo: () => {
        DB.deleteElement(currentId);
        canvasInst.removeElement(currentId);
      },
      redo: () => {
        const parsedData = snapData ? JSON.parse(snapData) : null;
        const newEl = DB.createElement(
          state.currentDiagramId, el.type, el.name,
          el.x, el.y, el.width, 120, parsedData
        );
        if (newEl) { currentId = newEl.id; canvasInst.refreshElement(newEl); }
      },
    });
  };

  // Element moved (single)
  canvasInst.onElementMoved = (el, newX, newY, oldX, oldY) => {
    DB.updateElement(el.id, { x: newX, y: newY });
    pushUndo({
      undo: () => {
        DB.updateElement(el.id, { x: oldX, y: oldY });
        const fresh = canvasInst.elements.find(e => e.id === el.id);
        if (fresh) { fresh.x = oldX; fresh.y = oldY; }
        canvasInst.render();
      },
      redo: () => {
        DB.updateElement(el.id, { x: newX, y: newY });
        const fresh = canvasInst.elements.find(e => e.id === el.id);
        if (fresh) { fresh.x = newX; fresh.y = newY; }
        canvasInst.render();
      },
    });
  };

  // Elements moved (group)
  canvasInst.onElementsGroupMoved = (moves) => {
    moves.forEach(m => DB.updateElement(m.id, { x: m.x, y: m.y }));
    pushUndo({
      undo: () => {
        moves.forEach(m => {
          DB.updateElement(m.id, { x: m.oldX, y: m.oldY });
          const fresh = canvasInst.elements.find(e => e.id === m.id);
          if (fresh) { fresh.x = m.oldX; fresh.y = m.oldY; }
        });
        canvasInst.render();
      },
      redo: () => {
        moves.forEach(m => {
          DB.updateElement(m.id, { x: m.x, y: m.y });
          const fresh = canvasInst.elements.find(e => e.id === m.id);
          if (fresh) { fresh.x = m.x; fresh.y = m.y; }
        });
        canvasInst.render();
      },
    });
  };

  // Element resized
  canvasInst.onElementResized = (el, oldWidth) => {
    const newWidth = el.width;
    DB.updateElement(el.id, { width: newWidth });
    pushUndo({
      undo: () => {
        DB.updateElement(el.id, { width: oldWidth });
        const fresh = canvasInst.elements.find(e => e.id === el.id);
        if (fresh) fresh.width = oldWidth;
        canvasInst.render();
      },
      redo: () => {
        DB.updateElement(el.id, { width: newWidth });
        const fresh = canvasInst.elements.find(e => e.id === el.id);
        if (fresh) fresh.width = newWidth;
        canvasInst.render();
      },
    });
  };

  // Element(s) deleted — always receives an array
  canvasInst.onElementDeleted = (elements) => {
    if (!elements.length) return;
    const snapshots = elements.map(el => ({
      ...el,
      _parsedData: el.data ? JSON.parse(el.data) : null,
    }));

    elements.forEach(el => {
      DB.deleteElement(el.id);
      canvasInst.removeElement(el.id);
    });
    Properties.clear();

    // currentIds mutated by undo/redo so redo always uses latest ids
    let currentIds = elements.map(e => e.id);
    pushUndo({
      undo: () => {
        const newEls = snapshots.map(s =>
          DB.createElement(state.currentDiagramId, s.type, s.name, s.x, s.y, s.width, 120, s._parsedData)
        ).filter(Boolean);
        newEls.forEach(e => canvasInst.refreshElement(e));
        currentIds = newEls.map(e => e.id);
      },
      redo: () => {
        currentIds.forEach(id => {
          DB.deleteElement(id);
          canvasInst.removeElement(id);
        });
      },
    });
  };

  // Connection added
  canvasInst.onConnectionAdded = async (src, tgt) => {
    if (!state.currentDiagram) return;
    const result = await _pickConnectionType(state.currentDiagram.type, src, tgt);
    if (!result) return;
    const { type, label, data } = result;
    const cn = DB.createConnection(state.currentDiagramId, src.id, tgt.id, type, label, data);
    if (!cn) return;
    canvasInst.refreshConnection(cn);

    let currentId = cn.id;
    pushUndo({
      undo: () => {
        DB.deleteConnection(currentId);
        canvasInst.removeConnection(currentId);
      },
      redo: () => {
        const newCn = DB.createConnection(state.currentDiagramId, src.id, tgt.id, type, label, data);
        if (newCn) { currentId = newCn.id; canvasInst.refreshConnection(newCn); }
      },
    });
  };

  // Connection deleted
  canvasInst.onConnectionDeleted = (cn) => {
    const snap       = { ...cn };
    const parsedData = cn.data ? JSON.parse(cn.data) : null;
    DB.deleteConnection(cn.id);
    canvasInst.removeConnection(cn.id);
    Properties.clear();

    let currentId = cn.id;
    pushUndo({
      undo: () => {
        const restored = DB.createConnection(
          state.currentDiagramId, snap.source_id, snap.target_id,
          snap.type, snap.label, parsedData
        );
        if (restored) { currentId = restored.id; canvasInst.refreshConnection(restored); }
      },
      redo: () => {
        DB.deleteConnection(currentId);
        canvasInst.removeConnection(currentId);
      },
    });
  };

  // Selection changed — commit any pending property edit session
  canvasInst.onSelectionChanged = (el, cn) => {
    if (!state.currentDiagram) return;
    _commitPropsEditUndo(el);
    _commitConnEditUndo(cn);
    const count = canvasInst.selectedIds.size;
    if (count > 1) {
      Properties.showMulti(count);
    } else {
      Properties.show(el, cn, state.currentDiagram.type);
    }
  };

  canvasInst.onElementDblClick = (el) => {
    if (!state.currentDiagram) return;
    Properties.show(el, null, state.currentDiagram.type);
  };

  /* ── Properties callbacks ────────────────────────────────── */

  // Live updates — undo pushed when selection changes (_commitPropsEditUndo)
  function onElementChange(fields) {
    if (!fields || !fields.id) return;
    const current = canvasInst.elements.find(e => e.id === fields.id);

    // Capture before-state at the start of this edit session
    if (!_propsBefore || _propsBefore.id !== fields.id) {
      _propsBefore = current
        ? { id: current.id, name: current.name, data: current.data }
        : null;
    }

    DB.updateElement(fields.id, fields);
    if (current) Object.assign(current, fields);
    canvasInst.render();
  }

  function onConnectionChange(fields) {
    if (!fields || !fields.id) return;
    const current = canvasInst.connections.find(c => c.id === fields.id);

    if (!_connBefore || _connBefore.id !== fields.id) {
      _connBefore = current
        ? { id: current.id, type: current.type, label: current.label, data: current.data }
        : null;
    }

    DB.updateConnection(fields.id, fields);
    if (current) Object.assign(current, fields);
    canvasInst.render();
  }

  /* ── Element factory ─────────────────────────────────────── */
  function _defaultElement(diagramType, elType) {
    switch (diagramType) {
      case 'class':    return ClassDiagram.defaultElement(elType || 'class');
      case 'er':       return ERDiagram.defaultElement(elType || 'entity');
      case 'sequence': return SeqDiagram.defaultElement();
    }
    return { type: elType, name: 'Element', width: 160, data: {} };
  }

  /* ── Connection-type modal ───────────────────────────────── */
  function _pickConnectionType(diagType, src, tgt) {
    return new Promise(resolve => {
      const overlay   = document.getElementById('conn-modal-overlay');
      const title     = document.getElementById('conn-modal-title');
      const body      = document.getElementById('conn-modal-body');
      const okBtn     = document.getElementById('conn-modal-ok');
      const cancelBtn = document.getElementById('conn-modal-cancel');

      let resolveVal = null;

      if (diagType === 'class') {
        title.textContent = 'Connection type';
        body.innerHTML = `<div class="conn-type-grid">
          ${ClassDiagram.CONNECTION_TYPES.map((t, i) => `
            <label class="conn-type-option">
              <input type="radio" name="ctype" value="${t.value}" ${i === 0 ? 'checked' : ''}>
              <span>${t.hint}</span><span>${t.label}</span>
            </label>`).join('')}
        </div>
        <div style="margin-top:10px">
          <div class="prop-label" style="margin-bottom:4px">Label (optional)</div>
          <input class="modal-input" id="conn-label-inp" type="text" placeholder="e.g. uses" style="margin-bottom:0">
        </div>`;
        resolveVal = () => ({
          type:  body.querySelector('input[name="ctype"]:checked')?.value || 'association',
          label: document.getElementById('conn-label-inp')?.value || '',
          data:  null,
        });
      }

      else if (diagType === 'er') {
        title.textContent = 'Relationship cardinality';
        const endOpts = (name, defIdx = 0) => ERDiagram.CARD_OPTIONS.map((opt, i) =>
          `<label><input type="radio" name="${name}" value="${opt.cardinality}_${opt.participation}" ${i === defIdx ? 'checked' : ''}> ${opt.label}</label>`
        ).join('');
        body.innerHTML = `
          <div class="er-modal-grid">
            <div class="er-end-group"><div class="er-end-title">Source end</div>${endOpts('src-end', 0)}</div>
            <div class="er-end-group"><div class="er-end-title">Target end</div>${endOpts('tgt-end', 3)}</div>
          </div>
          <div>
            <div class="prop-label" style="margin-bottom:4px">Label (optional)</div>
            <input class="modal-input" id="conn-label-inp" type="text" placeholder="e.g. has, belongs to" style="margin-bottom:0">
          </div>`;
        resolveVal = () => {
          const parseEnd = v => { const [c, p] = v.split('_'); return { cardinality: c, participation: p }; };
          return {
            type:  'relationship',
            label: document.getElementById('conn-label-inp')?.value || '',
            data:  {
              sourceEnd: parseEnd(body.querySelector('input[name="src-end"]:checked')?.value || 'one_mandatory'),
              targetEnd: parseEnd(body.querySelector('input[name="tgt-end"]:checked')?.value || 'many_optional'),
            },
          };
        };
      }

      else if (diagType === 'sequence') {
        title.textContent = 'Message type';
        const maxOrder = canvasInst.connections.reduce((m, c) => {
          const d = c.data ? JSON.parse(c.data) : {};
          return Math.max(m, d.order || 0);
        }, 0);
        body.innerHTML = `<div class="seq-modal">
          ${SeqDiagram.MESSAGE_TYPES.map((t, i) => `
            <label>
              <input type="radio" name="mtype" value="${t.value}" ${i === 0 ? 'checked' : ''}>
              ${t.hint}&nbsp;&nbsp;${t.label}
            </label>`).join('')}
          <div class="seq-label-row">
            <span>Label / operation</span>
            <input class="modal-input" id="conn-label-inp" type="text" placeholder="e.g. login(user, pwd)" style="margin-bottom:0">
          </div>
        </div>`;
        resolveVal = () => ({
          type:  body.querySelector('input[name="mtype"]:checked')?.value || 'message_sync',
          label: document.getElementById('conn-label-inp')?.value || '',
          data:  { order: maxOrder + 1 },
        });
      }

      overlay.style.display = 'flex';
      const cleanup  = () => {
        overlay.style.display = 'none';
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
      };
      const onOk     = () => { cleanup(); resolve(resolveVal ? resolveVal() : null); };
      const onCancel = () => { cleanup(); resolve(null); };
      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
    });
  }

  /* ── Generic input prompt ────────────────────────────────── */
  function promptInput(title, defaultVal = '') {
    return new Promise(resolve => {
      const overlay   = document.getElementById('input-modal-overlay');
      const titleEl   = document.getElementById('input-modal-title');
      const field     = document.getElementById('input-modal-field');
      const okBtn     = document.getElementById('input-modal-ok');
      const cancelBtn = document.getElementById('input-modal-cancel');

      titleEl.textContent = title;
      field.value = defaultVal;
      overlay.style.display = 'flex';
      setTimeout(() => { field.focus(); field.select(); }, 50);

      const cleanup  = () => {
        overlay.style.display = 'none';
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        field.removeEventListener('keydown', onKey);
      };
      const onOk     = () => { cleanup(); resolve(field.value); };
      const onCancel = () => { cleanup(); resolve(null); };
      const onKey    = (e) => {
        if (e.key === 'Enter') onOk();
        if (e.key === 'Escape') onCancel();
      };
      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      field.addEventListener('keydown', onKey);
    });
  }

  /* ── Toolbar button bindings ─────────────────────────────── */
  function _bindToolbarButtons() {
    document.getElementById('btn-new-project').addEventListener('click', async () => {
      const name = await promptInput('New project name', 'My Project');
      if (!name || !name.trim()) return;
      const proj = DB.createProject(name.trim());
      _treeState.open.add(proj.id);
      renderTree();
    });

    document.getElementById('btn-undo').addEventListener('click', () => undo());
    document.getElementById('btn-redo').addEventListener('click', () => redo());

    document.getElementById('btn-export-png').addEventListener('click', () => {
      if (!state.currentDiagram) return alert('No diagram open.');
      Exporter.exportPNG(document.getElementById('main-canvas'), state.currentDiagram.name);
    });

    document.getElementById('btn-export-svg').addEventListener('click', () => {
      if (!state.currentDiagram) return alert('No diagram open.');
      Exporter.exportSVG(
        state.currentDiagram,
        canvasInst.elements,
        canvasInst.connections,
        state.currentDiagram.name
      );
    });

    document.getElementById('btn-save-db').addEventListener('click', () => DB.exportFile());

    document.getElementById('btn-load-db').addEventListener('click', () =>
      document.getElementById('file-input').click()
    );

    document.getElementById('file-input').addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      const buf = await file.arrayBuffer();
      await DB.importFile(buf);
      _clearDiagram();
      renderTree();
      e.target.value = '';
    });
  }

  /* ── Helpers ─────────────────────────────────────────────── */
  function _hideLoading() {
    const ov = document.getElementById('loading-overlay');
    ov.classList.add('hidden');
    setTimeout(() => ov.remove(), 400);
  }

  function _esc(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  document.getElementById('canvas-empty').style.display = 'flex';

})();
