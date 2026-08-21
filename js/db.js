/* js/db.js — SQLite wrapper using sql.js (WebAssembly) */
'use strict';

const DB = (() => {
  const STORAGE_KEY = 'indie_architect_db_v1';
  let _db = null;
  let _SQL = null;

  const SCHEMA = `
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS projects (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      name       TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS diagrams (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name       TEXT NOT NULL,
      type       TEXT NOT NULL CHECK(type IN ('class','er','sequence')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS elements (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      diagram_id INTEGER NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
      type       TEXT NOT NULL,
      name       TEXT NOT NULL,
      x          REAL NOT NULL DEFAULT 0,
      y          REAL NOT NULL DEFAULT 0,
      width      REAL NOT NULL DEFAULT 160,
      height     REAL NOT NULL DEFAULT 80,
      data       TEXT
    );

    CREATE TABLE IF NOT EXISTS connections (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      diagram_id INTEGER NOT NULL REFERENCES diagrams(id) ON DELETE CASCADE,
      source_id  INTEGER NOT NULL REFERENCES elements(id) ON DELETE CASCADE,
      target_id  INTEGER NOT NULL REFERENCES elements(id) ON DELETE CASCADE,
      type       TEXT NOT NULL,
      label      TEXT,
      data       TEXT
    );
  `;

  /* ── Initialisation ──────────────────────────────────────── */
  async function init() {
    _SQL = await initSqlJs({
      locateFile: f => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.2/${f}`
    });

    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const bytes = Uint8Array.from(atob(saved), c => c.charCodeAt(0));
        _db = new _SQL.Database(bytes);
        _db.run('PRAGMA foreign_keys = ON;');
        // Ensure schema is up-to-date (idempotent CREATE IF NOT EXISTS)
        _db.run(SCHEMA);
      } catch (e) {
        console.warn('Failed to restore DB from localStorage, starting fresh.', e);
        _db = new _SQL.Database();
        _db.run(SCHEMA);
      }
    } else {
      _db = new _SQL.Database();
      _db.run(SCHEMA);
    }

    persist();
  }

  /* ── Persistence ─────────────────────────────────────────── */
  function persist() {
    try {
      const data = _db.export();
      // Chunk the Uint8Array → binary string to avoid spread-based stack overflow
      // on larger databases.
      const CHUNK = 8192;
      let binary = '';
      for (let i = 0; i < data.length; i += CHUNK) {
        binary += String.fromCharCode.apply(null, data.subarray(i, i + CHUNK));
      }
      localStorage.setItem(STORAGE_KEY, btoa(binary));
    } catch (e) {
      console.warn('DB persist failed:', e);
    }
  }

  function exportFile() {
    const data = _db.export();
    const blob = new Blob([data], { type: 'application/octet-stream' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url; a.download = 'indie_architect.sqlite'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importFile(arrayBuffer) {
    _db = new _SQL.Database(new Uint8Array(arrayBuffer));
    _db.run('PRAGMA foreign_keys = ON;');
    _db.run(SCHEMA);
    persist();
  }

  /* ── Internal helpers ────────────────────────────────────── */

  // Run a mutating statement (UPDATE / DELETE / PRAGMA) then persist.
  function run(sql, params = []) {
    if (params && params.length) {
      _db.run(sql, params);
    } else {
      _db.run(sql);
    }
    persist();
  }

  // Run an INSERT, capture the new rowid BEFORE persisting, then persist.
  // Returns the new row id.
  function runInsert(sql, params) {
    if (params && params.length) {
      _db.run(sql, params);
    } else {
      _db.run(sql);
    }
    // Capture the id immediately — before export() can affect last_insert_rowid
    const res = _db.exec('SELECT last_insert_rowid() AS id');
    const id  = res[0].values[0][0];
    persist();
    return id;
  }

  function query(sql, params = []) {
    const stmt = _db.prepare(sql);
    if (params && params.length) stmt.bind(params);
    const rows = [];
    while (stmt.step()) rows.push(stmt.getAsObject());
    stmt.free();
    return rows;
  }

  /* ── Projects ────────────────────────────────────────────── */
  function createProject(name) {
    const id = runInsert('INSERT INTO projects (name) VALUES (?)', [name]);
    return query('SELECT * FROM projects WHERE id = ?', [id])[0] || null;
  }

  function getProjects() {
    return query('SELECT * FROM projects ORDER BY created_at ASC');
  }

  function updateProject(id, name) {
    run("UPDATE projects SET name=?, updated_at=datetime('now') WHERE id=?", [name, id]);
  }

  function deleteProject(id) {
    run('DELETE FROM projects WHERE id=?', [id]);
  }

  /* ── Diagrams ────────────────────────────────────────────── */
  function createDiagram(projectId, name, type) {
    const id = runInsert('INSERT INTO diagrams (project_id,name,type) VALUES (?,?,?)', [projectId, name, type]);
    return query('SELECT * FROM diagrams WHERE id=?', [id])[0] || null;
  }

  function getDiagrams(projectId) {
    return query('SELECT * FROM diagrams WHERE project_id=? ORDER BY created_at ASC', [projectId]);
  }

  function getDiagram(id) {
    return query('SELECT * FROM diagrams WHERE id=?', [id])[0] || null;
  }

  function updateDiagram(id, name) {
    run("UPDATE diagrams SET name=?, updated_at=datetime('now') WHERE id=?", [name, id]);
  }

  function deleteDiagram(id) {
    run('DELETE FROM diagrams WHERE id=?', [id]);
  }

  /* ── Elements ────────────────────────────────────────────── */
  function createElement(diagramId, type, name, x, y, width, height, data) {
    const dataStr = data != null ? JSON.stringify(data) : null;
    const id = runInsert(
      'INSERT INTO elements (diagram_id,type,name,x,y,width,height,data) VALUES (?,?,?,?,?,?,?,?)',
      [diagramId, type, name, x, y, width, height, dataStr]
    );
    return query('SELECT * FROM elements WHERE id=?', [id])[0] || null;
  }

  function getElements(diagramId) {
    return query('SELECT * FROM elements WHERE diagram_id=? ORDER BY id ASC', [diagramId]);
  }

  function getElement(id) {
    return query('SELECT * FROM elements WHERE id=?', [id])[0] || null;
  }

  function updateElement(id, fields) {
    const keys = Object.keys(fields);
    if (!keys.length) return;
    const sets = keys.map(k => `${k}=?`).join(',');
    const vals = keys.map(k => {
      const v = fields[k];
      return (k === 'data' && v !== null && typeof v === 'object') ? JSON.stringify(v) : v;
    });
    run(`UPDATE elements SET ${sets} WHERE id=?`, [...vals, id]);
  }

  function deleteElement(id) {
    run('DELETE FROM elements WHERE id=?', [id]);
  }

  /* ── Connections ─────────────────────────────────────────── */
  function createConnection(diagramId, sourceId, targetId, type, label, data) {
    const dataStr = data != null ? JSON.stringify(data) : null;
    const id = runInsert(
      'INSERT INTO connections (diagram_id,source_id,target_id,type,label,data) VALUES (?,?,?,?,?,?)',
      [diagramId, sourceId, targetId, type, label || null, dataStr]
    );
    return query('SELECT * FROM connections WHERE id=?', [id])[0] || null;
  }

  function getConnections(diagramId) {
    return query('SELECT * FROM connections WHERE diagram_id=? ORDER BY id ASC', [diagramId]);
  }

  function getConnection(id) {
    return query('SELECT * FROM connections WHERE id=?', [id])[0] || null;
  }

  function updateConnection(id, fields) {
    const keys = Object.keys(fields);
    if (!keys.length) return;
    const sets = keys.map(k => `${k}=?`).join(',');
    const vals = keys.map(k => {
      const v = fields[k];
      return (k === 'data' && v !== null && typeof v === 'object') ? JSON.stringify(v) : v;
    });
    run(`UPDATE connections SET ${sets} WHERE id=?`, [...vals, id]);
  }

  function deleteConnection(id) {
    run('DELETE FROM connections WHERE id=?', [id]);
  }

  return {
    init, persist, exportFile, importFile,
    createProject, getProjects, updateProject, deleteProject,
    createDiagram, getDiagrams, getDiagram, updateDiagram, deleteDiagram,
    createElement, getElements, getElement, updateElement, deleteElement,
    createConnection, getConnections, getConnection, updateConnection, deleteConnection
  };
})();
