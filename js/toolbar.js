/* js/toolbar.js — Tool-mode management & add-element dropdown */
'use strict';

const Toolbar = (() => {
  let _canvas = null;
  let _diagramType = null;

  const TOOLS = ['select', 'add', 'connect', 'delete'];

  /* ── Element types per diagram ──────────────────────────── */
  const ADD_TYPES = {
    class: [
      { value: 'class',     label: 'Class',     color: '#2a5d99' },
      { value: 'interface', label: 'Interface',  color: '#3a7acc' },
      { value: 'abstract',  label: 'Abstract',   color: '#1f4d80' },
    ],
    er: [
      { value: 'entity',      label: 'Entity',       color: '#267a56' },
      { value: 'weak_entity', label: 'Weak Entity',   color: '#1a5540' },
    ],
    sequence: [
      { value: 'lifeline', label: 'Lifeline / Participant', color: '#6230a0' },
    ],
  };

  function init(canvasInstance) {
    _canvas = canvasInstance;

    TOOLS.forEach(t => {
      const btn = document.getElementById(`tool-${t}`);
      if (btn) btn.addEventListener('click', () => activateTool(t));
    });

    // Add dropdown toggle
    const addBtn  = document.getElementById('tool-add');
    const addMenu = document.getElementById('add-menu');
    addBtn.addEventListener('click', e => {
      e.stopPropagation();
      activateTool('add');
      const visible = addMenu.style.display !== 'none';
      addMenu.style.display = visible ? 'none' : 'block';
    });

    document.addEventListener('click', () => {
      if (addMenu) addMenu.style.display = 'none';
    });

    // Zoom buttons
    document.getElementById('btn-zoom-in')   .addEventListener('click', () => _canvas.zoom(0.15));
    document.getElementById('btn-zoom-out')  .addEventListener('click', () => _canvas.zoom(-0.15));
    document.getElementById('btn-zoom-reset').addEventListener('click', () => _canvas.resetView());

    _canvas.setOnZoom(scale => {
      const el = document.getElementById('zoom-label');
      if (el) el.textContent = Math.round(scale * 100) + '%';
    });

    activateTool('select');
    _buildAddMenu(null); // show placeholder until a diagram is opened
  }

  function activateTool(tool) {
    TOOLS.forEach(t => {
      const btn = document.getElementById(`tool-${t}`);
      if (btn) btn.classList.toggle('active', t === tool);
    });
    if (_canvas) _canvas.setTool(tool);
  }

  function setDiagramType(type) {
    _diagramType = type;
    _buildAddMenu(type);
    // Reset to select when switching diagrams
    activateTool('select');
  }

  function _buildAddMenu(type) {
    const menu  = document.getElementById('add-menu');
    const types = ADD_TYPES[type] || [];
    menu.innerHTML = '';

    if (!types.length) {
      menu.innerHTML = '<div style="padding:8px 14px;color:#55556a;font-size:11px;">Open a diagram first</div>';
      return;
    }

    types.forEach(t => {
      const item = document.createElement('div');
      item.className = 'dropdown-item';
      item.innerHTML = `<span class="dot" style="background:${t.color}"></span>${t.label}`;
      item.addEventListener('click', e => {
        e.stopPropagation();
        if (_canvas) _canvas.setAddType(t.value);
        activateTool('add');
        menu.style.display = 'none';
      });
      menu.appendChild(item);
    });

    // Pre-select first type
    if (types.length && _canvas) _canvas.setAddType(types[0].value);
  }

  return { init, activateTool, setDiagramType };
})();
