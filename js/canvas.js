/* js/canvas.js — Canvas rendering engine & mouse interaction */
'use strict';

class Canvas {
  constructor(canvasEl) {
    this.el  = canvasEl;
    this.ctx = canvasEl.getContext('2d');

    // Viewport
    this.vp = { x: 0, y: 0, scale: 1 };

    // Current diagram state
    this.diagram     = null;
    this.elements    = [];
    this.connections = [];

    // Interaction state
    this.tool          = 'select';
    this.addType       = null;
    this.selectedElId  = null;
    this.selectedCnId  = null;
    this.hoverElId     = null;
    this.hoverCnId     = null;

    // Drag state
    this._drag    = null;  // { el, ox, oy, sx, sy }
    // Connect state
    this._conn    = null;  // { src, cx, cy }
    // Pan state
    this._pan     = null;  // { sx, sy, ox, oy }

    // Callbacks (set by app.js)
    this.onElementMoved     = null;
    this.onElementAdded     = null;
    this.onElementDeleted   = null;
    this.onConnectionAdded  = null;
    this.onConnectionDeleted= null;
    this.onSelectionChanged = null;
    this.onElementDblClick  = null;

    this._bindEvents();
    this._resizeObserver = new ResizeObserver(() => this._resize());
    this._resizeObserver.observe(this.el.parentElement);
    this._resize();
  }

  /* ── Public API ─────────────────────────────────────────── */
  load(diagram, elements, connections) {
    this.diagram     = diagram;
    this.elements    = elements.map(e => ({ ...e }));
    this.connections = connections.map(c => ({ ...c }));
    this.selectedElId = null;
    this.selectedCnId = null;
    this.render();
  }

  clearDiagram() {
    this.diagram     = null;
    this.elements    = [];
    this.connections = [];
    this.selectedElId = null;
    this.selectedCnId = null;
    this.render();
  }

  setTool(tool) {
    this.tool = tool;
    this._updateCursor();
    // Deselect when switching tools
    this.selectedElId = null;
    this.selectedCnId = null;
    if (this.onSelectionChanged) this.onSelectionChanged(null, null);
    this.render();
  }

  setAddType(type) { this.addType = type; }

  // Called by app.js after DB write to sync in-memory state
  refreshElement(el) {
    if (!el) return;
    const i = this.elements.findIndex(e => e.id === el.id);
    if (i >= 0) this.elements[i] = { ...el };
    else this.elements.push({ ...el });
    this.render();
  }

  refreshConnection(cn) {
    if (!cn) return;
    const i = this.connections.findIndex(c => c.id === cn.id);
    if (i >= 0) this.connections[i] = { ...cn };
    else this.connections.push({ ...cn });
    this.render();
  }

  removeElement(id) {
    this.elements    = this.elements.filter(e => e.id !== id);
    this.connections = this.connections.filter(c => c.source_id !== id && c.target_id !== id);
    if (this.selectedElId === id) {
      this.selectedElId = null;
      if (this.onSelectionChanged) this.onSelectionChanged(null, null);
    }
    this.render();
  }

  removeConnection(id) {
    this.connections = this.connections.filter(c => c.id !== id);
    if (this.selectedCnId === id) {
      this.selectedCnId = null;
      if (this.onSelectionChanged) this.onSelectionChanged(null, null);
    }
    this.render();
  }

  selectElement(id) {
    this.selectedElId = id;
    this.selectedCnId = null;
    const el = this.elements.find(e => e.id === id) || null;
    if (this.onSelectionChanged) this.onSelectionChanged(el, null);
    this.render();
  }

  resetView() {
    this.vp = { x: 0, y: 0, scale: 1 };
    this.render();
    if (this._onZoom) this._onZoom(1);
  }

  zoom(delta) {
    const cx = this.el.width  / 2;
    const cy = this.el.height / 2;
    const ns = Math.max(0.15, Math.min(4, this.vp.scale * (1 + delta)));
    this.vp.x = cx - (cx - this.vp.x) * (ns / this.vp.scale);
    this.vp.y = cy - (cy - this.vp.y) * (ns / this.vp.scale);
    this.vp.scale = ns;
    this.render();
    if (this._onZoom) this._onZoom(ns);
  }

  setOnZoom(fn) { this._onZoom = fn; }

  /* ── Rendering ──────────────────────────────────────────── */
  render() {
    const ctx = this.ctx;
    const W = this.el.width, H = this.el.height;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0e0e1c';
    ctx.fillRect(0, 0, W, H);

    if (!this.diagram) return;

    ctx.save();
    ctx.translate(this.vp.x, this.vp.y);
    ctx.scale(this.vp.scale, this.vp.scale);

    this._renderGrid();

    // Connections (below elements)
    this.connections.forEach(cn => {
      const src = this.elements.find(e => e.id === cn.source_id);
      const tgt = this.elements.find(e => e.id === cn.target_id);
      if (!src || !tgt) return;
      const sel = cn.id === this.selectedCnId;
      this._renderConn(cn, src, tgt, sel);
    });

    // In-progress connection
    if (this._conn) {
      const src = this._conn.src;
      const h   = this._elemH(src);
      const cx  = src.x + src.width / 2;
      const cy  = src.y + h / 2;
      ctx.save();
      ctx.strokeStyle = DiagramBase.CONN_COLOR;
      ctx.lineWidth   = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(this._conn.cx, this._conn.cy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Elements (above connections)
    this.elements.forEach(el => {
      const sel      = el.id === this.selectedElId;
      const hov      = el.id === this.hoverElId;
      const connMode = this.tool === 'connect';
      this._renderEl(el, sel, hov, connMode);
    });

    ctx.restore();
  }

  _renderGrid() {
    const ctx = this.ctx;
    const GRID = 40;
    const W = this.el.width / this.vp.scale;
    const H = this.el.height / this.vp.scale;
    const ox = -this.vp.x / this.vp.scale;
    const oy = -this.vp.y / this.vp.scale;
    const startX = Math.floor(ox / GRID) * GRID;
    const startY = Math.floor(oy / GRID) * GRID;

    ctx.fillStyle = '#1e1e38';
    for (let gx = startX; gx < ox + W; gx += GRID) {
      for (let gy = startY; gy < oy + H; gy += GRID) {
        ctx.beginPath();
        ctx.arc(gx, gy, 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _renderEl(el, sel, hov, connMode) {
    switch (this.diagram.type) {
      case 'class':
        ClassDiagram.renderElement(this.ctx, el, sel, hov, connMode);
        break;
      case 'er':
        ERDiagram.renderElement(this.ctx, el, sel, hov, connMode);
        break;
      case 'sequence':
        SeqDiagram.renderElement(this.ctx, el, sel, hov, connMode, this.connections);
        break;
    }
  }

  _renderConn(cn, src, tgt, sel) {
    switch (this.diagram.type) {
      case 'class':
        ClassDiagram.renderConnection(this.ctx, cn, src, tgt, this.elements, sel);
        break;
      case 'er':
        ERDiagram.renderConnection(this.ctx, cn, src, tgt, this.elements, sel);
        break;
      case 'sequence':
        SeqDiagram.renderConnection(this.ctx, cn, src, tgt, this.connections, sel);
        break;
    }
  }

  /* ── Height helper ──────────────────────────────────────── */
  _elemH(el) {
    if (!this.diagram) return el.height;
    switch (this.diagram.type) {
      case 'class':    return ClassDiagram.getHeight(el);
      case 'er':       return ERDiagram.getHeight(el);
      case 'sequence': return SeqDiagram.getHeight(el, this.connections);
    }
    return el.height;
  }

  /* ── Hit tests ──────────────────────────────────────────── */
  _hitEl(wx, wy) {
    if (!this.diagram) return null;
    for (let i = this.elements.length - 1; i >= 0; i--) {
      const el = this.elements[i];
      let hit = false;
      switch (this.diagram.type) {
        case 'class':    hit = ClassDiagram.hitTest(el, wx, wy); break;
        case 'er':       hit = ERDiagram.hitTest(el, wx, wy); break;
        case 'sequence': hit = SeqDiagram.hitTest(el, wx, wy, this.connections); break;
      }
      if (hit) return el;
    }
    return null;
  }

  _hitCn(wx, wy) {
    if (!this.diagram) return null;
    for (const cn of this.connections) {
      const src = this.elements.find(e => e.id === cn.source_id);
      const tgt = this.elements.find(e => e.id === cn.target_id);
      if (!src || !tgt) continue;
      let hit = false;
      switch (this.diagram.type) {
        case 'class':    hit = ClassDiagram.hitTestConn(cn, src, tgt, wx, wy); break;
        case 'er':       hit = ERDiagram.hitTestConn(cn, src, tgt, wx, wy); break;
        case 'sequence': hit = SeqDiagram.hitTestConn(cn, src, tgt, wx, wy); break;
      }
      if (hit) return cn;
    }
    return null;
  }

  /* ── Coordinate helpers ─────────────────────────────────── */
  _evtWorld(e) {
    const r = this.el.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    return {
      wx: (sx - this.vp.x) / this.vp.scale,
      wy: (sy - this.vp.y) / this.vp.scale,
      sx, sy
    };
  }

  /* ── Events ─────────────────────────────────────────────── */
  _bindEvents() {
    this.el.addEventListener('mousedown',  e => this._onDown(e));
    this.el.addEventListener('mousemove',  e => this._onMove(e));
    this.el.addEventListener('mouseup',    e => this._onUp(e));
    this.el.addEventListener('dblclick',   e => this._onDbl(e));
    this.el.addEventListener('wheel',      e => this._onWheel(e), { passive: false });
    this.el.addEventListener('contextmenu',e => e.preventDefault());
    window.addEventListener('keydown',     e => this._onKey(e));
  }

  _onDown(e) {
    if (!this.diagram) return;
    const { wx, wy, sx, sy } = this._evtWorld(e);

    // Middle-mouse or space+left: pan
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      this._pan = { sx, sy, ox: this.vp.x, oy: this.vp.y };
      this.el.classList.add('cursor-grabbing');
      e.preventDefault();
      return;
    }

    if (e.button !== 0) return;

    if (this.tool === 'add') {
      this._doAdd(wx, wy);
      return;
    }

    if (this.tool === 'connect') {
      const el = this._hitEl(wx, wy);
      if (el) {
        this._conn = { src: el, cx: wx, cy: wy };
      }
      return;
    }

    if (this.tool === 'delete') {
      const el = this._hitEl(wx, wy);
      if (el) { if (this.onElementDeleted) this.onElementDeleted(el); return; }
      const cn = this._hitCn(wx, wy);
      if (cn) { if (this.onConnectionDeleted) this.onConnectionDeleted(cn); }
      return;
    }

    // select tool
    const cn = this._hitCn(wx, wy);
    if (cn) {
      this.selectedCnId = cn.id;
      this.selectedElId = null;
      if (this.onSelectionChanged) this.onSelectionChanged(null, cn);
      this.render();
      return;
    }

    const el = this._hitEl(wx, wy);
    if (el) {
      this.selectedElId = el.id;
      this.selectedCnId = null;
      if (this.onSelectionChanged) this.onSelectionChanged(el, null);
      this._drag = { el, ox: el.x, oy: el.y, sx: wx, sy: wy };
      this.el.classList.add('cursor-move');
      this.render();
    } else {
      this.selectedElId = null;
      this.selectedCnId = null;
      if (this.onSelectionChanged) this.onSelectionChanged(null, null);
      this.render();
    }
  }

  _onMove(e) {
    if (!this.diagram) return;
    const { wx, wy, sx, sy } = this._evtWorld(e);

    if (this._pan) {
      this.vp.x = this._pan.ox + (sx - this._pan.sx);
      this.vp.y = this._pan.oy + (sy - this._pan.sy);
      this.render();
      return;
    }

    if (this._drag) {
      const el  = this._drag.el;
      const dx  = wx - this._drag.sx;
      const dy  = wy - this._drag.sy;

      // For sequence diagrams, only allow horizontal drag of lifelines
      const newX = this._drag.ox + dx;
      const newY = this.diagram.type === 'sequence'
        ? el.y  // locked vertical
        : this._drag.oy + dy;

      el.x = newX;
      el.y = newY;
      this.render();
      return;
    }

    if (this._conn) {
      this._conn.cx = wx;
      this._conn.cy = wy;
      this.render();
      return;
    }

    // Hover detection
    const prevHovEl = this.hoverElId;
    const prevHovCn = this.hoverCnId;
    const hovEl = this._hitEl(wx, wy);
    const hovCn = hovEl ? null : this._hitCn(wx, wy);
    this.hoverElId = hovEl ? hovEl.id : null;
    this.hoverCnId = hovCn ? hovCn.id : null;

    if (this.hoverElId !== prevHovEl || this.hoverCnId !== prevHovCn) {
      this.render();
    }

    this._updateCursor(hovEl, hovCn);
  }

  _onUp(e) {
    this.el.classList.remove('cursor-grabbing', 'cursor-move');

    if (this._pan) { this._pan = null; return; }

    if (this._drag) {
      const el  = this._drag.el;
      const moved = el.x !== this._drag.ox || el.y !== this._drag.oy;
      if (moved && this.onElementMoved) {
        this.onElementMoved(el, el.x, el.y);
      } else if (!moved) {
        this.render();
      }
      this._drag = null;
      return;
    }

    if (this._conn) {
      const { wx, wy } = this._evtWorld(e);
      const tgt = this._hitEl(wx, wy);
      if (tgt && this.onConnectionAdded) {
        this.onConnectionAdded(this._conn.src, tgt);
      }
      this._conn = null;
      this.render();
    }
  }

  _onDbl(e) {
    if (!this.diagram) return;
    const { wx, wy } = this._evtWorld(e);
    const el = this._hitEl(wx, wy);
    if (el && this.onElementDblClick) this.onElementDblClick(el);
  }

  _onWheel(e) {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.08 : 0.08;
    const r  = this.el.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const ns = Math.max(0.15, Math.min(4, this.vp.scale * (1 + delta)));
    this.vp.x = sx - (sx - this.vp.x) * (ns / this.vp.scale);
    this.vp.y = sy - (sy - this.vp.y) * (ns / this.vp.scale);
    this.vp.scale = ns;
    this.render();
    if (this._onZoom) this._onZoom(ns);
  }

  _onKey(e) {
    if (!this.diagram) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (this.selectedElId && this.onElementDeleted) {
        const el = this.elements.find(x => x.id === this.selectedElId);
        if (el) this.onElementDeleted(el);
      } else if (this.selectedCnId && this.onConnectionDeleted) {
        const cn = this.connections.find(x => x.id === this.selectedCnId);
        if (cn) this.onConnectionDeleted(cn);
      }
    }
    if (e.key === 's' && !e.ctrlKey) Toolbar && Toolbar.activateTool('select');
    if (e.key === 'a' && !e.ctrlKey) Toolbar && Toolbar.activateTool('add');
    if (e.key === 'c' && !e.ctrlKey) Toolbar && Toolbar.activateTool('connect');
    if (e.key === '+' || e.key === '=') this.zoom(0.1);
    if (e.key === '-') this.zoom(-0.1);
    if (e.key === '0') this.resetView();
  }

  /* ── Internal helpers ───────────────────────────────────── */
  _doAdd(wx, wy) {
    if (!this.addType) return;
    if (this.onElementAdded) this.onElementAdded(this.addType, wx, wy);
  }

  _updateCursor(hovEl, hovCn) {
    this.el.className = '';
    if (this._pan) { this.el.classList.add('cursor-grabbing'); return; }
    switch (this.tool) {
      case 'select':
        if (hovEl || hovCn) this.el.classList.add('cursor-pointer');
        break;
      case 'add':     this.el.classList.add('cursor-crosshair'); break;
      case 'connect': this.el.classList.add('cursor-crosshair'); break;
      case 'delete':  this.el.classList.add('cursor-pointer');   break;
    }
  }

  _resize() {
    const p = this.el.parentElement;
    this.el.width  = p.clientWidth;
    this.el.height = p.clientHeight;
    this.render();
  }
}
