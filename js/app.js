/* js/app.js — Main application controller */
'use strict';

(async () => {
  /* ── State ─────────────────────────────────────────────── */
  const state = {
    currentDiagramId: null,
    currentDiagram:   null,
  };

  /* ── Tree expand/collapse state (must be before renderTree) ─ */
  const _treeState = { open: new Set() };

  /* ── Bootstrap ──────────────────────────────────────────── */
  await DB.init();

  const canvasInst = new Canvas(document.getElementById('main-canvas'));
  Toolbar.init(canvasInst);
  Properties.init(onElementChange, onConnectionChange);

  _bindToolbarButtons();
  _bindProjectTree();
  _hideLoading();
  renderTree();

  /* ── Project tree rendering ──────────────────────────────── */
  function renderTree() {
    const tree      = document.getElementById('project-tree');
    const projects  = DB.getProjects();
    tree.innerHTML  = '';

    if (projects.length === 0) {
      tree.innerHTML = '<div style="padding:10px 14px;color:#55556a;font-size:11px;">No projects yet. Click + to create one.</div>';
      return;
    }

    projects.forEach(proj => {
      const diagrams = DB.getDiagrams(proj.id);
      const isOpen   = _treeState.open.has(proj.id);

      const projEl = document.createElement('div');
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
    const icons = { class: '📐', er: '🗃️', sequence: '📋' };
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

  function _bindTreeEvents() {
    // Project header click: toggle expand
    document.querySelectorAll('.project-header').forEach(hdr => {
      hdr.addEventListener('click', e => {
        if (e.target.closest('.project-actions')) return;
        const pid = parseInt(hdr.dataset.pid, 10);
        const diag = document.getElementById(`diag-list-${pid}`);
        const arrow = hdr.querySelector('.project-arrow');
        if (_treeState.open.has(pid)) {
          _treeState.open.delete(pid);
          diag && diag.classList.remove('visible');
          arrow && arrow.classList.remove('open');
        } else {
          _treeState.open.add(pid);
          diag && diag.classList.add('visible');
          arrow && arrow.classList.add('open');
        }
      });
    });

    // Rename project
    document.querySelectorAll('.btn-rename-proj').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const pid  = parseInt(btn.dataset.pid, 10);
        const proj = DB.getProjects().find(p => p.id === pid);
        if (!proj) return;
        const name = await promptInput('Rename project', proj.name);
        if (name && name.trim()) {
          DB.updateProject(pid, name.trim());
          renderTree();
        }
      });
    });

    // Delete project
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

    // Diagram item click: open diagram
    document.querySelectorAll('.diagram-item').forEach(item => {
      item.addEventListener('click', e => {
        if (e.target.closest('.diagram-item-actions')) return;
        const did = parseInt(item.dataset.did, 10);
        openDiagram(did);
      });
    });

    // Rename diagram
    document.querySelectorAll('.btn-rename-diag').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const did  = parseInt(btn.dataset.did, 10);
        const diag = DB.getDiagram(did);
        if (!diag) return;
        const name = await promptInput('Rename diagram', diag.name);
        if (name && name.trim()) {
          DB.updateDiagram(did, name.trim());
          renderTree();
        }
      });
    });

    // Delete diagram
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

    // "New diagram" button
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

    // New diagram type picker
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
    state.currentDiagramId = null;
    state.currentDiagram   = null;
    canvasInst.clearDiagram();
    Properties.clear();
    document.getElementById('canvas-empty').style.display = 'flex';
  }

  /* ── Canvas callbacks ────────────────────────────────────── */
  canvasInst.onElementMoved = (el, newX, newY) => {
    DB.updateElement(el.id, { x: newX, y: newY });
  };

  canvasInst.onElementAdded = async (type, wx, wy) => {
    if (!state.currentDiagram) return;
    const def = _defaultElement(state.currentDiagram.type, type);
    // For sequence diagrams, snap Y to fixed position
    const y = state.currentDiagram.type === 'sequence' ? SeqDiagram.BOX_Y : wy - 20;
    const el = DB.createElement(
      state.currentDiagramId, def.type, def.name,
      wx - def.width / 2, y,
      def.width, 120,
      def.data
    );
    if (!el) {
      // Fallback: reload from DB (element was saved but return value was lost)
      openDiagram(state.currentDiagramId);
      return;
    }
    canvasInst.refreshElement(el);
    canvasInst.selectElement(el.id);
    Properties.show(el, null, state.currentDiagram.type);
  };

  canvasInst.onElementDeleted = (el) => {
    DB.deleteElement(el.id);
    canvasInst.removeElement(el.id);
    Properties.clear();
  };

  canvasInst.onConnectionAdded = async (src, tgt) => {
    if (!state.currentDiagram) return;
    const result = await _pickConnectionType(state.currentDiagram.type, src, tgt);
    if (!result) return;
    const { type, label, data } = result;
    const cn = DB.createConnection(state.currentDiagramId, src.id, tgt.id, type, label, data);
    canvasInst.refreshConnection(cn);
  };

  canvasInst.onConnectionDeleted = (cn) => {
    DB.deleteConnection(cn.id);
    canvasInst.removeConnection(cn.id);
    Properties.clear();
  };

  canvasInst.onSelectionChanged = (el, cn) => {
    if (!state.currentDiagram) return;
    Properties.show(el, cn, state.currentDiagram.type);
  };

  canvasInst.onElementDblClick = (el) => {
    if (!state.currentDiagram) return;
    Properties.show(el, null, state.currentDiagram.type);
  };

  /* ── Properties callbacks ────────────────────────────────── */
  function onElementChange(fields) {
    if (!fields || !fields.id) return;
    DB.updateElement(fields.id, fields);
    const fresh = canvasInst.elements.find(e => e.id === fields.id);
    if (fresh) {
      Object.assign(fresh, fields);
      canvasInst.render();
    }
  }

  function onConnectionChange(fields) {
    if (!fields || !fields.id) return;
    DB.updateConnection(fields.id, fields);
    const fresh = canvasInst.connections.find(c => c.id === fields.id);
    if (fresh) {
      Object.assign(fresh, fields);
      canvasInst.render();
    }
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
      const overlay = document.getElementById('conn-modal-overlay');
      const title   = document.getElementById('conn-modal-title');
      const body    = document.getElementById('conn-modal-body');
      const okBtn   = document.getElementById('conn-modal-ok');
      const cancelBtn = document.getElementById('conn-modal-cancel');

      let resolveVal = null;

      if (diagType === 'class') {
        title.textContent = 'Connection type';
        body.innerHTML = `<div class="conn-type-grid">
          ${ClassDiagram.CONNECTION_TYPES.map((t, i) => `
            <label class="conn-type-option">
              <input type="radio" name="ctype" value="${t.value}" ${i === 0 ? 'checked' : ''}>
              <span>${t.hint}</span>
              <span>${t.label}</span>
            </label>
          `).join('')}
        </div>
        <div style="margin-top:10px">
          <div class="prop-label" style="margin-bottom:4px">Label (optional)</div>
          <input class="modal-input" id="conn-label-inp" type="text" placeholder="e.g. uses" style="margin-bottom:0">
        </div>`;
        resolveVal = () => {
          const type  = body.querySelector('input[name="ctype"]:checked')?.value || 'association';
          const label = document.getElementById('conn-label-inp')?.value || '';
          return { type, label, data: null };
        };
      }

      else if (diagType === 'er') {
        title.textContent = 'Relationship cardinality';
        const endOpts = (name, defaultIdx = 0) => ERDiagram.CARD_OPTIONS.map((opt, i) =>
          `<label><input type="radio" name="${name}" value="${opt.cardinality}_${opt.participation}" ${i === defaultIdx ? 'checked' : ''}> ${opt.label}</label>`
        ).join('');
        body.innerHTML = `
          <div class="er-modal-grid">
            <div class="er-end-group">
              <div class="er-end-title">Source end</div>
              ${endOpts('src-end', 0)}
            </div>
            <div class="er-end-group">
              <div class="er-end-title">Target end</div>
              ${endOpts('tgt-end', 3)}
            </div>
          </div>
          <div>
            <div class="prop-label" style="margin-bottom:4px">Label (optional)</div>
            <input class="modal-input" id="conn-label-inp" type="text" placeholder="e.g. has, belongs to" style="margin-bottom:0">
          </div>`;
        resolveVal = () => {
          const parseEnd = v => { const [c,p] = v.split('_'); return { cardinality: c, participation: p }; };
          const srcVal   = body.querySelector('input[name="src-end"]:checked')?.value || 'one_mandatory';
          const tgtVal   = body.querySelector('input[name="tgt-end"]:checked')?.value || 'many_optional';
          const label    = document.getElementById('conn-label-inp')?.value || '';
          return {
            type:  'relationship',
            label,
            data:  { sourceEnd: parseEnd(srcVal), targetEnd: parseEnd(tgtVal) }
          };
        };
      }

      else if (diagType === 'sequence') {
        title.textContent = 'Message type';
        // Compute next order number
        const maxOrder = canvasInst.connections.reduce((m, c) => {
          const d = c.data ? JSON.parse(c.data) : {};
          return Math.max(m, d.order || 0);
        }, 0);
        const isSelf = src.id === tgt.id;
        body.innerHTML = `<div class="seq-modal">
          ${SeqDiagram.MESSAGE_TYPES.map((t, i) => `
            <label>
              <input type="radio" name="mtype" value="${t.value}" ${i === 0 ? 'checked' : ''}>
              ${t.hint}  ${t.label}
            </label>
          `).join('')}
          <div class="seq-label-row">
            <span>Label / operation</span>
            <input class="modal-input" id="conn-label-inp" type="text" placeholder="e.g. login(user, pwd)" style="margin-bottom:0">
          </div>
        </div>`;
        resolveVal = () => {
          const type  = body.querySelector('input[name="mtype"]:checked')?.value || 'message_sync';
          const label = document.getElementById('conn-label-inp')?.value || '';
          return { type, label, data: { order: maxOrder + 1 } };
        };
      }

      overlay.style.display = 'flex';

      const cleanup = () => {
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
      const overlay  = document.getElementById('input-modal-overlay');
      const titleEl  = document.getElementById('input-modal-title');
      const field    = document.getElementById('input-modal-field');
      const okBtn    = document.getElementById('input-modal-ok');
      const cancelBtn= document.getElementById('input-modal-cancel');

      titleEl.textContent = title;
      field.value = defaultVal;
      overlay.style.display = 'flex';
      setTimeout(() => { field.focus(); field.select(); }, 50);

      const cleanup = () => {
        overlay.style.display = 'none';
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        field.removeEventListener('keydown', onKey);
      };
      const onOk     = () => { cleanup(); resolve(field.value); };
      const onCancel = () => { cleanup(); resolve(null); };
      const onKey    = (e) => { if (e.key === 'Enter') onOk(); if (e.key === 'Escape') onCancel(); };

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

    document.getElementById('btn-save-db').addEventListener('click', () => {
      DB.exportFile();
    });

    document.getElementById('btn-load-db').addEventListener('click', () => {
      document.getElementById('file-input').click();
    });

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

  /* ── Project tree binding ────────────────────────────────── */
  function _bindProjectTree() {
    // Tree events are re-bound after every renderTree() call via _bindTreeEvents()
  }

  /* ── Helpers ─────────────────────────────────────────────── */
  function _hideLoading() {
    const ov = document.getElementById('loading-overlay');
    ov.classList.add('hidden');
    setTimeout(() => ov.remove(), 400);
  }

  function _esc(s) {
    return String(s)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;')
      .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  // Show canvas-empty message if no diagram selected
  document.getElementById('canvas-empty').style.display = 'flex';

})();
