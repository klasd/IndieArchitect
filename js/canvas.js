/* js/canvas.js — Canvas rendering engine & mouse interaction */
'use strict';

/* Zoom snap: after a multiplicative step, snap to these levels if within 4% */
const ZOOM_SNAPS     = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
const ZOOM_THRESHOLD = 0.04;
const HANDLE_HIT     = 8;   // px world-space tolerance for resize handle
const MIN_EL_WIDTH   = 80;  // minimum element width in px
const BAND_MIN       = 4;   // minimum rubber-band size before it counts

function _snapZoom(scale) {
  for (const s of ZOOM_SNAPS) {
    if (Math.abs(scale - s) / s < ZOOM_THRESHOLD) return s;
  }
  return scale;
}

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

    // Selection  (multi-element via Set; single connection via id)
    this.selectedIds  = new Set();
    this.selectedCnId = null;
    this.hoverElId    = null;
    this.hoverCnId    = null;

    // Tool
    this.tool    = 'select';
    this.addType = null;

    // Interaction states
    this._drag         = null; // { el, ox, oy, sx, sy }
    this._groupDrag    = null; // { items:[{el,ox,oy}], sx, sy }
    this._resizeHandle = null; // { el, startW, startSx }
    this._conn         = null; // { src, cx, cy }
    this._pan          = null; // { sx, sy, ox, oy }
    this._band         = null; // { x0, y0, x1, y1 }
    this._mouseW       = { wx: 0, wy: 0 }; // last known world mouse pos

    // Callbacks
    this.onElementMoved      = null; // (el, newX, newY, oldX, oldY)
    this.onElementsGroupMoved= null; // ([{id,x,y,oldX,oldY}])
    this.onElementAdded      = null; // (type, wx, wy)
    this.onElementDeleted    = null; // (elements[])  — always array
    this.onElementResized    = null; // (el, oldWidth)
    this.onConnectionAdded   = null; // (src, tgt)
    this.onConnectionDeleted = null; // (cn)
    this.onSelectionChanged  = null; // (el|null, cn|null)
    this.onElementDblClick   = null; // (el)

    this._bindEvents();
    this._resizeObserver = new ResizeObserver(() => this._resize());
    this._resizeObserver.observe(this.el.parentElement);
    this._resize();
  }

  /* ── Public API ──────────────────────────────────────────── */
  load(diagram, elements, connections) {
    this.diagram     = diagram;
    this.elements    = elements.map(e => ({ ...e }));
    this.connections = connections.map(c => ({ ...c }));
    this._clearInteraction();
    this.render();
  }

  clearDiagram() {
    this.diagram = null;
    this.elements = [];
    this.connections = [];
    this._clearInteraction();
    this.render();
  }

  setTool(tool) {
    this.tool = tool;
    this._clearInteraction();
    if (this.onSelectionChanged) this.onSelectionChanged(null, null);
    this._updateCursor();
    this.render();
  }

  setAddType(type) { this.addType = type; }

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
    this.selectedIds.delete(id);
    if (this.selectedIds.size === 0 && this.selectedCnId === null) {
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
    this.selectedIds  = new Set([id]);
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
    let ns = Math.max(0.15, Math.min(4, this.vp.scale * (1 + delta)));
    ns = _snapZoom(ns);
    this.vp.x = cx - (cx - this.vp.x) * (ns / this.vp.scale);
    this.vp.y = cy - (cy - this.vp.y) * (ns / this.vp.scale);
    this.vp.scale = ns;
    this.render();
    if (this._onZoom) this._onZoom(ns);
  }

  setOnZoom(fn) { this._onZoom = fn; }

  /* ── Rendering ───────────────────────────────────────────── */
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
      this._renderConn(cn, src, tgt, cn.id === this.selectedCnId);
    });

    // In-progress connection line
    if (this._conn) {
      const src = this._conn.src;
      const h   = this._elemH(src);
      ctx.save();
      ctx.strokeStyle = DiagramBase.CONN_COLOR;
      ctx.lineWidth   = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(src.x + src.width / 2, src.y + h / 2);
      ctx.lineTo(this._conn.cx, this._conn.cy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Elements
    this.elements.forEach(el => {
      this._renderEl(
        el,
        this.selectedIds.has(el.id),
        el.id === this.hoverElId,
        this.tool === 'connect'
      );
    });

    // Resize handle (single selection only)
    if (this.selectedIds.size === 1) {
      const selEl = this.elements.find(e => this.selectedIds.has(e.id));
      if (selEl) this._renderResizeHandle(selEl);
    }

    // Rubber-band selection rectangle
    if (this._band) this._renderBand();

    ctx.restore();
  }

  _renderGrid() {
    const ctx  = this.ctx;
    const GRID = 40;
    const W    = this.el.width  / this.vp.scale;
    const H    = this.el.height / this.vp.scale;
    const ox   = -this.vp.x / this.vp.scale;
    const oy   = -this.vp.y / this.vp.scale;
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
      case 'class':    ClassDiagram.renderElement(this.ctx, el, sel, hov, connMode); break;
      case 'er':       ERDiagram.renderElement(this.ctx, el, sel, hov, connMode); break;
      case 'sequence': SeqDiagram.renderElement(this.ctx, el, sel, hov, connMode, this.connections); break;
    }
  }

  _renderConn(cn, src, tgt, sel) {
    switch (this.diagram.type) {
      case 'class':    ClassDiagram.renderConnection(this.ctx, cn, src, tgt, this.elements, sel); break;
      case 'er':       ERDiagram.renderConnection(this.ctx, cn, src, tgt, this.elements, sel); break;
      case 'sequence': SeqDiagram.renderConnection(this.ctx, cn, src, tgt, this.connections, sel); break;
    }
  }

  /* ── Resize handle ───────────────────────────────────────── */
  _handlePos(el) {
    const hx = el.x + el.width;
    let hy;
    if (this.diagram?.type === 'sequence') {
      const d    = el.data ? JSON.parse(el.data) : {};
      const boxH = d.isActor ? SeqDiagram.ACTOR_H : SeqDiagram.BOX_H;
      hy = SeqDiagram.BOX_Y + boxH / 2;
    } else {
      hy = el.y + this._elemH(el) / 2;
    }
    return { hx, hy };
  }

  _renderResizeHandle(el) {
    const ctx = this.ctx;
    const { hx, hy } = this._handlePos(el);
    ctx.save();
    ctx.fillStyle   = '#ffffff';
    ctx.strokeStyle = '#4361ee';
    ctx.lineWidth   = 1;
    ctx.fillRect(hx - 4, hy - 4, 8, 8);
    ctx.strokeRect(hx - 4, hy - 4, 8, 8);
    ctx.restore();
  }

  _hitHandle(el, wx, wy) {
    if (!this.diagram || this.selectedIds.size !== 1) return false;
    const { hx, hy } = this._handlePos(el);
    return Math.abs(wx - hx) <= HANDLE_HIT && Math.abs(wy - hy) <= HANDLE_HIT;
  }

  /* ── Rubber-band ─────────────────────────────────────────── */
  _renderBand() {
    const ctx = this.ctx;
    const { x0, y0, x1, y1 } = this._band;
    const bx = Math.min(x0, x1), by = Math.min(y0, y1);
    const bw = Math.abs(x1 - x0), bh = Math.abs(y1 - y0);
    ctx.save();
    ctx.fillStyle   = 'rgba(67,97,238,0.08)';
    ctx.strokeStyle = '#4361ee';
    ctx.lineWidth   = 1;
    ctx.setLineDash([4, 3]);
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeRect(bx, by, bw, bh);
    ctx.setLineDash([]);
    ctx.restore();
  }

  _elemInBand(el) {
    const band = this._band;
    if (!band) return false;
    const h   = this._elemH(el);
    const bx0 = Math.min(band.x0, band.x1), bx1 = Math.max(band.x0, band.x1);
    const by0 = Math.min(band.y0, band.y1), by1 = Math.max(band.y0, band.y1);
    return el.x < bx1 && el.x + el.width > bx0 && el.y < by1 && el.y + h > by0;
  }

  /* ── Helpers ─────────────────────────────────────────────── */
  _elemH(el) {
    if (!this.diagram) return el.height;
    switch (this.diagram.type) {
      case 'class':    return ClassDiagram.getHeight(el);
      case 'er':       return ERDiagram.getHeight(el);
      case 'sequence': return SeqDiagram.getHeight(el, this.connections);
    }
    return el.height;
  }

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

  _evtWorld(e) {
    const r  = this.el.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    return {
      wx: (sx - this.vp.x) / this.vp.scale,
      wy: (sy - this.vp.y) / this.vp.scale,
      sx, sy
    };
  }

  _clearInteraction() {
    this.selectedIds.clear();
    this.selectedCnId = null;
    this._drag         = null;
    this._groupDrag    = null;
    this._resizeHandle = null;
    this._band         = null;
    this._conn         = null;
  }

  _startGroupDrag(sx, sy) {
    const items = [];
    this.selectedIds.forEach(id => {
      const el = this.elements.find(e => e.id === id);
      if (el) items.push({ el, ox: el.x, oy: el.y });
    });
    this._groupDrag = { items, sx, sy };
    this.el.classList.add('cursor-move');
  }

  /* ── Event binding ───────────────────────────────────────── */
  _bindEvents() {
    this.el.addEventListener('mousedown',  e => this._onDown(e));
    this.el.addEventListener('mousemove',  e => this._onMove(e));
    this.el.addEventListener('mouseup',    e => this._onUp(e));
    this.el.addEventListener('dblclick',   e => this._onDbl(e));
    this.el.addEventListener('wheel',      e => this._onWheel(e), { passive: false });
    this.el.addEventListener('contextmenu',e => e.preventDefault());
    window.addEventListener('keydown',     e => this._onKey(e));
  }

  /* ── Mouse: down ─────────────────────────────────────────── */
  _onDown(e) {
    if (!this.diagram) return;
    const { wx, wy, sx, sy } = this._evtWorld(e);

    // Pan: middle-mouse or Alt+left
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      this._pan = { sx, sy, ox: this.vp.x, oy: this.vp.y };
      this.el.classList.add('cursor-grabbing');
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;

    // ── Add tool
    if (this.tool === 'add') {
      if (this.addType && this.onElementAdded) this.onElementAdded(this.addType, wx, wy);
      return;
    }

    // ── Connect tool
    if (this.tool === 'connect') {
      const el = this._hitEl(wx, wy);
      if (el) this._conn = { src: el, cx: wx, cy: wy };
      return;
    }

    // ── Delete tool
    if (this.tool === 'delete') {
      const el = this._hitEl(wx, wy);
      if (el) { if (this.onElementDeleted) this.onElementDeleted([el]); return; }
      const cn = this._hitCn(wx, wy);
      if (cn) { if (this.onConnectionDeleted) this.onConnectionDeleted(cn); }
      return;
    }

    // ── Select tool
    // 1. Resize handle (only when exactly one element selected)
    if (this.selectedIds.size === 1) {
      const selEl = this.elements.find(el => this.selectedIds.has(el.id));
      if (selEl && this._hitHandle(selEl, wx, wy)) {
        this._resizeHandle = { el: selEl, startW: selEl.width, startSx: wx };
        this.el.classList.add('cursor-ew-resize');
        return;
      }
    }

    // 2. Connection
    const cn = this._hitCn(wx, wy);
    if (cn) {
      const changed = this.selectedIds.size > 0 || this.selectedCnId !== cn.id;
      this.selectedIds.clear();
      this.selectedCnId = cn.id;
      if (changed) {
        if (this.onSelectionChanged) this.onSelectionChanged(null, cn);
        this.render();
      }
      return;
    }

    // 3. Element
    const el = this._hitEl(wx, wy);
    if (el) {
      if (e.ctrlKey) {
        // Ctrl+Click: toggle element in/out of selection
        if (this.selectedIds.has(el.id)) {
          this.selectedIds.delete(el.id);
        } else {
          this.selectedIds.add(el.id);
          this.selectedCnId = null;
        }
        const single = this.selectedIds.size === 1
          ? this.elements.find(x => this.selectedIds.has(x.id)) : null;
        if (this.onSelectionChanged) this.onSelectionChanged(single, null);
        this.render();
        return;
      }

      if (this.selectedIds.has(el.id) && this.selectedIds.size > 1) {
        // Part of a multi-selection → group drag
        this._startGroupDrag(wx, wy);
        this.render();
        return;
      }

      if (!this.selectedIds.has(el.id)) {
        // Not selected → select it (clear others), start single drag
        this.selectedIds = new Set([el.id]);
        this.selectedCnId = null;
        if (this.onSelectionChanged) this.onSelectionChanged(el, null);
      }
      // Already single-selected or just selected → start single drag
      this._drag = { el, ox: el.x, oy: el.y, sx: wx, sy: wy };
      this.el.classList.add('cursor-move');
      this.render();
      return;
    }

    // 4. Empty canvas → rubber-band (replaces selection)
    const hadSel = this.selectedIds.size > 0 || this.selectedCnId !== null;
    this.selectedIds.clear();
    this.selectedCnId = null;
    if (hadSel && this.onSelectionChanged) this.onSelectionChanged(null, null);
    this._band = { x0: wx, y0: wy, x1: wx, y1: wy };
    this.render();
  }

  /* ── Mouse: move ─────────────────────────────────────────── */
  _onMove(e) {
    if (!this.diagram) return;
    const { wx, wy, sx, sy } = this._evtWorld(e);
    this._mouseW = { wx, wy };

    if (this._pan) {
      this.vp.x = this._pan.ox + (sx - this._pan.sx);
      this.vp.y = this._pan.oy + (sy - this._pan.sy);
      this.render();
      return;
    }

    if (this._resizeHandle) {
      const { el, startW, startSx } = this._resizeHandle;
      el.width = Math.max(MIN_EL_WIDTH, startW + (wx - startSx));
      this.render();
      return;
    }

    if (this._drag) {
      const el = this._drag.el;
      el.x = this._drag.ox + (wx - this._drag.sx);
      if (this.diagram.type !== 'sequence') {
        el.y = this._drag.oy + (wy - this._drag.sy);
      }
      this.render();
      return;
    }

    if (this._groupDrag) {
      const dx = wx - this._groupDrag.sx;
      const dy = wy - this._groupDrag.sy;
      const isSeq = this.diagram.type === 'sequence';
      this._groupDrag.items.forEach(({ el, ox, oy }) => {
        el.x = ox + dx;
        if (!isSeq) el.y = oy + dy;
      });
      this.render();
      return;
    }

    if (this._conn) {
      this._conn.cx = wx;
      this._conn.cy = wy;
      this.render();
      return;
    }

    if (this._band) {
      this._band.x1 = wx;
      this._band.y1 = wy;
      this.render();
      return;
    }

    // Hover detection
    const prevEl = this.hoverElId, prevCn = this.hoverCnId;
    const hovEl = this._hitEl(wx, wy);
    const hovCn = hovEl ? null : this._hitCn(wx, wy);
    this.hoverElId = hovEl ? hovEl.id : null;
    this.hoverCnId = hovCn ? hovCn.id : null;
    if (this.hoverElId !== prevEl || this.hoverCnId !== prevCn) this.render();
    this._updateCursor(hovEl, hovCn);
  }

  /* ── Mouse: up ───────────────────────────────────────────── */
  _onUp(e) {
    this.el.classList.remove('cursor-grabbing', 'cursor-move', 'cursor-ew-resize');

    if (this._pan)   { this._pan = null; return; }

    if (this._resizeHandle) {
      const { el, startW } = this._resizeHandle;
      if (el.width !== startW && this.onElementResized) {
        this.onElementResized(el, startW);
      }
      this._resizeHandle = null;
      this.render();
      return;
    }

    if (this._drag) {
      const el    = this._drag.el;
      const moved = el.x !== this._drag.ox || el.y !== this._drag.oy;
      if (moved && this.onElementMoved) {
        this.onElementMoved(el, el.x, el.y, this._drag.ox, this._drag.oy);
      }
      this._drag = null;
      return;
    }

    if (this._groupDrag) {
      const moved = this._groupDrag.items.some(({ el, ox, oy }) => el.x !== ox || el.y !== oy);
      if (moved && this.onElementsGroupMoved) {
        const moves = this._groupDrag.items.map(({ el, ox, oy }) =>
          ({ id: el.id, x: el.x, y: el.y, oldX: ox, oldY: oy })
        );
        this.onElementsGroupMoved(moves);
      }
      this._groupDrag = null;
      return;
    }

    if (this._conn) {
      const { wx, wy } = this._evtWorld(e);
      const tgt = this._hitEl(wx, wy);
      if (tgt && this.onConnectionAdded) this.onConnectionAdded(this._conn.src, tgt);
      this._conn = null;
      this.render();
      return;
    }

    if (this._band) {
      const band = this._band;
      this._band = null;
      const bw = Math.abs(band.x1 - band.x0), bh = Math.abs(band.y1 - band.y0);
      if (bw > BAND_MIN || bh > BAND_MIN) {
        const inBand = this.elements.filter(el => {
          // temporarily set band for _elemInBand
          this._band = band;
          const hit = this._elemInBand(el);
          this._band = null;
          return hit;
        });
        if (inBand.length > 0) {
          this.selectedIds = new Set(inBand.map(e => e.id));
          this.selectedCnId = null;
          const single = inBand.length === 1 ? inBand[0] : null;
          if (this.onSelectionChanged) this.onSelectionChanged(single, null);
        }
      }
      this.render();
    }
  }

  /* ── Mouse: dbl-click ────────────────────────────────────── */
  _onDbl(e) {
    if (!this.diagram) return;
    const { wx, wy } = this._evtWorld(e);
    const el = this._hitEl(wx, wy);
    if (el && this.onElementDblClick) this.onElementDblClick(el);
  }

  /* ── Wheel ───────────────────────────────────────────────── */
  _onWheel(e) {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.08 : 0.08;
    const r  = this.el.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    let ns = Math.max(0.15, Math.min(4, this.vp.scale * (1 + delta)));
    ns = _snapZoom(ns);
    this.vp.x = sx - (sx - this.vp.x) * (ns / this.vp.scale);
    this.vp.y = sy - (sy - this.vp.y) * (ns / this.vp.scale);
    this.vp.scale = ns;
    this.render();
    if (this._onZoom) this._onZoom(ns);
  }

  /* ── Keyboard ────────────────────────────────────────────── */
  _onKey(e) {
    if (!this.diagram) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    // Ctrl+A: select all elements
    if (e.ctrlKey && e.key === 'a') {
      e.preventDefault();
      this.selectedIds  = new Set(this.elements.map(x => x.id));
      this.selectedCnId = null;
      const single = this.elements.length === 1 ? this.elements[0] : null;
      if (this.onSelectionChanged) this.onSelectionChanged(single, null);
      this.render();
      return;
    }

    // Escape: clear selection
    if (e.key === 'Escape') {
      const hadSel = this.selectedIds.size > 0 || this.selectedCnId !== null;
      this.selectedIds.clear();
      this.selectedCnId = null;
      if (hadSel && this.onSelectionChanged) this.onSelectionChanged(null, null);
      this.render();
      return;
    }

    // Delete / Backspace
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (this.selectedIds.size > 0 && this.onElementDeleted) {
        const els = [...this.selectedIds]
          .map(id => this.elements.find(x => x.id === id))
          .filter(Boolean);
        if (els.length) this.onElementDeleted(els);
      } else if (this.selectedCnId && this.onConnectionDeleted) {
        const cn = this.connections.find(x => x.id === this.selectedCnId);
        if (cn) this.onConnectionDeleted(cn);
      }
      return;
    }

    // Tool shortcuts (no Ctrl)
    if (!e.ctrlKey) {
      if (e.key === 's') Toolbar && Toolbar.activateTool('select');
      if (e.key === 'a') Toolbar && Toolbar.activateTool('add');
      if (e.key === 'c') Toolbar && Toolbar.activateTool('connect');
    }

    // Zoom shortcuts
    if (e.key === '+' || e.key === '=') this.zoom(0.1);
    if (e.key === '-') this.zoom(-0.1);
    if (e.key === '0') this.resetView();
  }

  /* ── Cursor ──────────────────────────────────────────────── */
  _updateCursor(hovEl, hovCn) {
    this.el.className = '';
    if (this._pan)          { this.el.classList.add('cursor-grabbing'); return; }
    if (this._resizeHandle) { this.el.classList.add('cursor-ew-resize'); return; }

    switch (this.tool) {
      case 'select':
        // Check if hovering over the resize handle of the selected element
        if (this.selectedIds.size === 1) {
          const selEl = this.elements.find(el => this.selectedIds.has(el.id));
          if (selEl && this._hitHandle(selEl, this._mouseW.wx, this._mouseW.wy)) {
            this.el.classList.add('cursor-ew-resize');
            return;
          }
        }
        if (hovEl || hovCn) this.el.classList.add('cursor-pointer');
        break;
      case 'add':     this.el.classList.add('cursor-crosshair'); break;
      case 'connect': this.el.classList.add('cursor-crosshair'); break;
      case 'delete':  this.el.classList.add('cursor-pointer');   break;
    }
  }

  /* ── Canvas resize ───────────────────────────────────────── */
  _resize() {
    const p = this.el.parentElement;
    this.el.width  = p.clientWidth;
    this.el.height = p.clientHeight;
    this.render();
  }
}
