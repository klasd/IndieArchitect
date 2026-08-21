/* js/properties.js — Right-panel property editor */
'use strict';

const Properties = (() => {
  let _onElementChange    = null;
  let _onConnectionChange = null;
  let _currentEl          = null;
  let _currentCn          = null;
  let _debounceTimer      = null;

  function init(onElementChange, onConnectionChange) {
    _onElementChange    = onElementChange;
    _onConnectionChange = onConnectionChange;
  }

  function show(el, cn, diagramType) {
    _currentEl = el;
    _currentCn = cn;
    const pane = document.getElementById('properties-content');

    if (!el && !cn) {
      pane.innerHTML = '<div class="no-selection">No element selected</div>';
      return;
    }

    if (cn) {
      _renderConnectionProps(pane, cn, diagramType);
      return;
    }

    switch (diagramType) {
      case 'class':    _renderClassProps(pane, el);    break;
      case 'er':       _renderERProps(pane, el);       break;
      case 'sequence': _renderSeqProps(pane, el);      break;
      default:         pane.innerHTML = '<div class="no-selection">Unknown diagram type</div>';
    }
  }

  function clear() {
    _currentEl = null;
    _currentCn = null;
    const pane = document.getElementById('properties-content');
    pane.innerHTML = '<div class="no-selection">No element selected</div>';
  }

  /* ── Debounced save ─────────────────────────────────────── */
  function _changed(el) {
    clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => {
      if (_onElementChange) _onElementChange(el);
    }, 300);
  }

  function _changedConn(cn) {
    clearTimeout(_debounceTimer);
    _debounceTimer = setTimeout(() => {
      if (_onConnectionChange) _onConnectionChange(cn);
    }, 300);
  }

  /* ── Common name field ──────────────────────────────────── */
  function _nameField(el) {
    return `
      <div class="prop-group">
        <div class="prop-label">Name</div>
        <input class="prop-input" id="prop-name" type="text" value="${_esc(el.name)}">
      </div>
    `;
  }

  function _bindName(el, data) {
    const inp = document.getElementById('prop-name');
    if (!inp) return;
    inp.addEventListener('input', () => {
      el.name = inp.value;
      _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
    });
  }

  /* ── CLASS diagram properties ────────────────────────────── */
  function _renderClassProps(pane, el) {
    const data = el.data ? JSON.parse(el.data) : {};
    data.attributes = data.attributes || [];
    data.methods     = data.methods    || [];

    const stereoOpts = ['', 'interface', 'abstract', 'enum', 'utility']
      .map(s => `<option value="${s}" ${data.stereotype === s ? 'selected' : ''}>${s || '(none)'}</option>`)
      .join('');

    pane.innerHTML = `
      ${_nameField(el)}
      <div class="prop-group">
        <div class="prop-label">Stereotype</div>
        <select class="prop-select" id="prop-stereotype">${stereoOpts}</select>
      </div>
      <div class="prop-group">
        <label class="prop-checkbox-row">
          <input type="checkbox" id="prop-abstract" ${data.isAbstract ? 'checked' : ''}>
          Abstract class
        </label>
      </div>
      <div class="prop-divider"></div>
      <div class="prop-section-title">Attributes</div>
      <div class="list-editor" id="attr-list"></div>
      <button class="add-list-btn" id="btn-add-attr">+ Add attribute</button>
      <div class="prop-divider"></div>
      <div class="prop-section-title">Methods</div>
      <div class="list-editor" id="meth-list"></div>
      <button class="add-list-btn" id="btn-add-meth">+ Add method</button>
    `;

    _renderAttrList(el, data);
    _renderMethList(el, data);

    _bindName(el, data);

    document.getElementById('prop-stereotype').addEventListener('change', e => {
      data.stereotype = e.target.value;
      _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
    });
    document.getElementById('prop-abstract').addEventListener('change', e => {
      data.isAbstract = e.target.checked;
      _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
    });
    document.getElementById('btn-add-attr').addEventListener('click', () => {
      data.attributes.push({ visibility: '+', name: 'attr', type: 'String' });
      _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
      _renderAttrList(el, data);
    });
    document.getElementById('btn-add-meth').addEventListener('click', () => {
      data.methods.push({ visibility: '+', name: 'method', params: '', returnType: 'void' });
      _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
      _renderMethList(el, data);
    });
  }

  function _renderAttrList(el, data) {
    const list = document.getElementById('attr-list');
    if (!list) return;
    list.innerHTML = '';
    data.attributes.forEach((a, i) => {
      const row = document.createElement('div');
      row.className = 'list-item';
      row.innerHTML = `
        <select title="Visibility">
          ${_visOptions(a.visibility)}
        </select>
        <input type="text" placeholder="name" value="${_esc(a.name)}" style="flex:1.2">
        <input type="text" placeholder="type" value="${_esc(a.type)}" style="flex:1">
        <button class="list-item-remove" title="Remove">×</button>
      `;
      const [selVis, inpName, inpType, btnRem] = row.children;
      selVis.addEventListener('change', () => { a.visibility = selVis.value; _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      inpName.addEventListener('input',  () => { a.name = inpName.value;    _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      inpType.addEventListener('input',  () => { a.type = inpType.value;    _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      btnRem.addEventListener('click',   () => {
        data.attributes.splice(i, 1);
        _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
        _renderAttrList(el, data);
      });
      list.appendChild(row);
    });
  }

  function _renderMethList(el, data) {
    const list = document.getElementById('meth-list');
    if (!list) return;
    list.innerHTML = '';
    data.methods.forEach((m, i) => {
      const row = document.createElement('div');
      row.className = 'list-item';
      row.innerHTML = `
        <select title="Visibility">${_visOptions(m.visibility)}</select>
        <input type="text" placeholder="name"   value="${_esc(m.name)}"       style="flex:1.2">
        <input type="text" placeholder="params" value="${_esc(m.params || '')}" style="flex:0.8">
        <input type="text" placeholder="type"   value="${_esc(m.returnType || 'void')}" style="flex:0.8">
        <button class="list-item-remove" title="Remove">×</button>
      `;
      const [selVis, inpName, inpParams, inpRet, btnRem] = row.children;
      selVis.addEventListener('change',  () => { m.visibility  = selVis.value;   _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      inpName.addEventListener('input',  () => { m.name        = inpName.value;  _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      inpParams.addEventListener('input',() => { m.params      = inpParams.value;_changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      inpRet.addEventListener('input',   () => { m.returnType  = inpRet.value;   _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      btnRem.addEventListener('click',   () => {
        data.methods.splice(i, 1);
        _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
        _renderMethList(el, data);
      });
      list.appendChild(row);
    });
  }

  function _visOptions(current) {
    const opts = ['+', '−', '#', '~'];
    return opts.map(o => `<option value="${o}" ${current === o ? 'selected' : ''}>${o}</option>`).join('');
  }

  /* ── ER diagram properties ───────────────────────────────── */
  function _renderERProps(pane, el) {
    const data = el.data ? JSON.parse(el.data) : {};
    data.columns = data.columns || [];

    pane.innerHTML = `
      ${_nameField(el)}
      <div class="prop-group">
        <label class="prop-checkbox-row">
          <input type="checkbox" id="prop-weak" ${el.type === 'weak_entity' ? 'checked' : ''}>
          Weak entity
        </label>
      </div>
      <div class="prop-divider"></div>
      <div class="prop-section-title">Columns</div>
      <div class="list-editor" id="col-list"></div>
      <button class="add-list-btn" id="btn-add-col">+ Add column</button>
    `;

    _renderColList(el, data);
    _bindName(el, data);

    document.getElementById('prop-weak').addEventListener('change', e => {
      _changed({ id: el.id, name: el.name, type: e.target.checked ? 'weak_entity' : 'entity', data: JSON.stringify(data) });
    });
    document.getElementById('btn-add-col').addEventListener('click', () => {
      data.columns.push({ name: 'column', type: 'VARCHAR', isPK: false, isFK: false, isNullable: true });
      _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
      _renderColList(el, data);
    });
  }

  function _renderColList(el, data) {
    const list = document.getElementById('col-list');
    if (!list) return;
    list.innerHTML = '';
    data.columns.forEach((col, i) => {
      const row = document.createElement('div');
      row.className = 'list-item';
      row.style.flexWrap = 'wrap';
      row.innerHTML = `
        <input type="text" placeholder="name" value="${_esc(col.name)}" style="flex:1.5;min-width:60px">
        <input type="text" placeholder="type" value="${_esc(col.type)}" style="flex:1;min-width:50px">
        <label title="Primary Key" style="cursor:pointer;font-size:10px;color:#fbbf24"><input type="checkbox" ${col.isPK ? 'checked' : ''}> PK</label>
        <label title="Foreign Key" style="cursor:pointer;font-size:10px;color:#60a5fa"><input type="checkbox" ${col.isFK ? 'checked' : ''}> FK</label>
        <button class="list-item-remove" title="Remove">×</button>
      `;
      const [inpName, inpType, lblPK, lblFK, btnRem] = row.children;
      const cbPK = lblPK.querySelector('input');
      const cbFK = lblFK.querySelector('input');
      inpName.addEventListener('input', () => { col.name = inpName.value; _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      inpType.addEventListener('input', () => { col.type = inpType.value; _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      cbPK.addEventListener('change',   () => { col.isPK = cbPK.checked; _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      cbFK.addEventListener('change',   () => { col.isFK = cbFK.checked; _changed({ id: el.id, name: el.name, data: JSON.stringify(data) }); });
      btnRem.addEventListener('click',  () => {
        data.columns.splice(i, 1);
        _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
        _renderColList(el, data);
      });
      list.appendChild(row);
    });
  }

  /* ── Sequence diagram properties ─────────────────────────── */
  function _renderSeqProps(pane, el) {
    const data = el.data ? JSON.parse(el.data) : {};

    pane.innerHTML = `
      ${_nameField(el)}
      <div class="prop-group">
        <label class="prop-checkbox-row">
          <input type="checkbox" id="prop-actor" ${data.isActor ? 'checked' : ''}>
          Actor (stick figure)
        </label>
      </div>
    `;

    _bindName(el, data);
    document.getElementById('prop-actor').addEventListener('change', e => {
      data.isActor = e.target.checked;
      _changed({ id: el.id, name: el.name, data: JSON.stringify(data) });
    });
  }

  /* ── Connection properties ──────────────────────────────── */
  function _renderConnectionProps(pane, cn, diagramType) {
    switch (diagramType) {
      case 'class':    _renderClassConnProps(pane, cn);    break;
      case 'er':       _renderERConnProps(pane, cn);       break;
      case 'sequence': _renderSeqConnProps(pane, cn);      break;
    }
  }

  function _renderClassConnProps(pane, cn) {
    const typeOpts = ClassDiagram.CONNECTION_TYPES.map(t =>
      `<option value="${t.value}" ${cn.type === t.value ? 'selected' : ''}>${t.label}  ${t.hint}</option>`
    ).join('');

    pane.innerHTML = `
      <div class="prop-group">
        <div class="prop-label">Relationship type</div>
        <select class="prop-select" id="prop-cn-type">${typeOpts}</select>
      </div>
      <div class="prop-group">
        <div class="prop-label">Label</div>
        <input class="prop-input" id="prop-cn-label" type="text" value="${_esc(cn.label || '')}">
      </div>
    `;

    document.getElementById('prop-cn-type').addEventListener('change', e => {
      cn.type = e.target.value;
      _changedConn({ id: cn.id, type: cn.type });
    });
    document.getElementById('prop-cn-label').addEventListener('input', e => {
      cn.label = e.target.value;
      _changedConn({ id: cn.id, label: cn.label });
    });
  }

  function _renderERConnProps(pane, cn) {
    const d      = cn.data ? JSON.parse(cn.data) : {};
    const srcEnd = d.sourceEnd || { cardinality: 'one',  participation: 'mandatory' };
    const tgtEnd = d.targetEnd || { cardinality: 'many', participation: 'optional'  };

    const endSelect = (prefix, end) => {
      return ERDiagram.CARD_OPTIONS.map(opt =>
        `<option value="${opt.cardinality}_${opt.participation}"
          ${end.cardinality === opt.cardinality && end.participation === opt.participation ? 'selected' : ''}>
          ${opt.label}
        </option>`
      ).join('');
    };

    pane.innerHTML = `
      <div class="prop-group">
        <div class="prop-label">Source end</div>
        <select class="prop-select" id="prop-src-end">${endSelect('src', srcEnd)}</select>
      </div>
      <div class="prop-group">
        <div class="prop-label">Target end</div>
        <select class="prop-select" id="prop-tgt-end">${endSelect('tgt', tgtEnd)}</select>
      </div>
      <div class="prop-group">
        <div class="prop-label">Label</div>
        <input class="prop-input" id="prop-cn-label" type="text" value="${_esc(cn.label || '')}">
      </div>
    `;

    const parseEnd = val => {
      const [c, p] = val.split('_');
      return { cardinality: c, participation: p };
    };

    document.getElementById('prop-src-end').addEventListener('change', e => {
      d.sourceEnd = parseEnd(e.target.value);
      cn.data = JSON.stringify(d);
      _changedConn({ id: cn.id, data: cn.data });
    });
    document.getElementById('prop-tgt-end').addEventListener('change', e => {
      d.targetEnd = parseEnd(e.target.value);
      cn.data = JSON.stringify(d);
      _changedConn({ id: cn.id, data: cn.data });
    });
    document.getElementById('prop-cn-label').addEventListener('input', e => {
      cn.label = e.target.value;
      _changedConn({ id: cn.id, label: cn.label });
    });
  }

  function _renderSeqConnProps(pane, cn) {
    const d = cn.data ? JSON.parse(cn.data) : {};
    const typeOpts = SeqDiagram.MESSAGE_TYPES.map(t =>
      `<option value="${t.value}" ${cn.type === t.value ? 'selected' : ''}>${t.label}  ${t.hint}</option>`
    ).join('');

    pane.innerHTML = `
      <div class="prop-group">
        <div class="prop-label">Message type</div>
        <select class="prop-select" id="prop-cn-type">${typeOpts}</select>
      </div>
      <div class="prop-group">
        <div class="prop-label">Label / operation</div>
        <input class="prop-input" id="prop-cn-label" type="text" value="${_esc(cn.label || '')}">
      </div>
      <div class="prop-group">
        <div class="prop-label">Order (sequence)</div>
        <input class="prop-input" id="prop-cn-order" type="number" min="1" value="${d.order || 1}">
      </div>
    `;

    document.getElementById('prop-cn-type').addEventListener('change', e => {
      cn.type = e.target.value;
      _changedConn({ id: cn.id, type: cn.type });
    });
    document.getElementById('prop-cn-label').addEventListener('input', e => {
      cn.label = e.target.value;
      _changedConn({ id: cn.id, label: cn.label });
    });
    document.getElementById('prop-cn-order').addEventListener('change', e => {
      d.order = parseInt(e.target.value, 10) || 1;
      cn.data = JSON.stringify(d);
      _changedConn({ id: cn.id, data: cn.data });
    });
  }

  function showMulti(count) {
    _currentEl = null;
    _currentCn = null;
    clearTimeout(_debounceTimer);
    const pane = document.getElementById('properties-content');
    pane.innerHTML = `<div class="no-selection">${count} elements selected<br><span style="font-size:10px;color:var(--text-muted)">Drag to move · Delete to remove · Ctrl+click to deselect</span></div>`;
  }

  /* ── HTML helpers ───────────────────────────────────────── */
  function _esc(s) {
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  return { init, show, showMulti, clear };
})();
