/* ==========================================================================
   CONTROLADOR PRINCIPAL INTERACTIVO 2D — CODEX AS-BUILT MOBILIARIO
   Soporte completo Mouse + Touch (Pointer Events), Undo/Redo, Persistencia
   Dual (LocalStorage / IndexedDB + Servidor Local) y Exportación PDF / DXF
   ========================================================================== */
(function (global) {
  'use strict';

  const G = global.ASBuiltGeometry;
  const LOCAL_STORAGE_KEY = 'codex_asbuilt_active_project_v1';
  const LOCAL_LIST_KEY = 'codex_asbuilt_projects_index_v1';

  const state = {
    mainView: 'PROJECT', // 'PROJECT' | 'PLAN' | 'ELEVATION' | 'DOOR'
    project: null,
    activeConceptId: null,
    activeWallId: null,
    selectedEntity: null, // { kind: 'WALL' | 'POLLO' | 'GAP' | 'ELEMENT', id: string }
    planTool: 'WALL', // 'WALL' | 'CHAINED' | 'FREEHAND' | 'GAP' | 'POLLO' | 'SARDINEL' | 'SELECT' | 'PAN'
    orthoMode: true,
    manualAngleDeg: 135,
    drawingStartWorld: null,
    drawingPreviewWorld: null,
    chainedPoints: [], // [{ x, y, vertexId, angleDeg, lengthMm }]
    polloPoints: [], // [{ x, y }] para base de concreto poligonal
    gapStartNode: null, // { vertexId, wallId, wallLabel, x, y } para herramienta Huecos
    isFreehandDrawing: false,
    freehandRawPoints: [], // [{ x, y }]
    planDimensionHitBoxes: [], // [{ wallId, rect, currentVal }]
    activeInlineDimWallId: null,
    planCam: { x: 140, y: 420, scale: 0.11 }, // px por mm
    elevCam: { x: 100, y: 420, scale: 0.14 },
    isPanning: false,
    panStartClient: null,
    panStartCam: null,
    draggingElevElementId: null,
    draggingElevTopPointIdx: null,
    dragElevOffset: null,
    draggingPlanNode: null,
    hoverWallSnapPreview: null,
    undoStack: [],
    redoStack: [],
    activeNumpadInput: null,
    activeNumpadWallId: null
  };

  // ==========================================================================
  // 1. INICIALIZACIÓN Y PERSISTENCIA LOCAL + SERVIDOR
  // ==========================================================================

  async function init() {
    bindCanvasEvents();
    bindGlobalNumpadFocus();
    bindGlobalKeyboardEvents();
    window.addEventListener('resize', () => {
      resizeCanvases();
      renderAll();
    });

    // Intentar recuperar último proyecto de LocalStorage o del servidor local
    let loaded = null;
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) loaded = JSON.parse(raw);
    } catch (_) {}

    if (!loaded) {
      try {
        const resp = await fetch('/api/projects/proy-asbuilt-referencia-2026');
        if (resp.ok) {
          const data = await resp.json();
          loaded = data.project;
        }
      } catch (_) {}
    }

    if (!loaded) {
      loaded = buildDefaultReferenceProjectClient();
    }

    loadProjectIntoState(loaded, false);
    saveCurrentProject(false);
    await refreshRecentProjects();
    resizeCanvases();
    fitPlanToScreen();
    renderAll();

    if (typeof caches !== 'undefined') {
      caches.keys().then((keys) => {
        keys.forEach((key) => {
          if (key !== 'asbuilt-mobiliario-v2.5.1') {
            caches.delete(key);
          }
        });
      }).catch(() => {});
    }

    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js?v=2.5.1').then((reg) => {
        reg.update();
      }).catch(() => {});
    }
  }

  function buildDefaultReferenceProjectClient() {
    // Mismo proyecto de referencia de 7 muros + pollo + elevaciones + puerta de 9 lecturas
    const v1 = 'v-c-1', v2 = 'v-c-2', v3 = 'v-c-3', v4 = 'v-c-4', v5 = 'v-c-5', v6 = 'v-c-6', v7 = 'v-c-7', v8 = 'v-c-8', v9 = 'v-c-9';
    const w1 = 'w-c-1', w2 = 'w-c-2', w3 = 'w-c-3', w4 = 'w-c-4', w5 = 'w-c-5', w6 = 'w-c-6', w7 = 'w-c-7';

    const cocina = {
      id: 'conc-cocina-7m',
      name: 'Cocina Principal (7 Muros)',
      conceptType: 'COCINA',
      mode: 'PLAN_ELEVATION',
      isClosedLoop: false,
      heightMm: 2600,
      heightMode: 'INHERITED',
      vertices: [
        { id: v1, xMm: 0, yMm: 2800 },
        { id: v2, xMm: 0, yMm: 0 },
        { id: v3, xMm: 1600, yMm: 0 },
        { id: v4, xMm: 2500, yMm: 0 },
        { id: v5, xMm: 4100, yMm: 0 },
        { id: v6, xMm: 4100, yMm: 1900 },
        { id: v7, xMm: 3200, yMm: 2800 },
        { id: v8, xMm: 1800, yMm: 2800 },
        { id: v9, xMm: 1800, yMm: 3300 }
      ],
      walls: [
        {
          id: w1, orderIndex: 1, label: 'Muro 1', code: 'M01', startVertexId: v1, endVertexId: v2,
          provisionalLengthM: 2.8, realLengthMm: 2800, heightMm: 2600, thicknessMm: 150, angleDeg: 270, angleMode: 'ORTHO', outwardNormalSign: 1, status: 'fijado',
          elements: [
            {
              id: 'el-e01', code: 'E01', category: 'ELECTRICAL', subType: 'CONTACTO_GFCI', label: 'Contacto GFCI Refrigerador',
              widthMm: 70, heightMm: 115, gfci: true, provenance: 'MEASURED',
              references: { distLeftMm: 650, distRightMm: 2150, distFloorMm: 1150, distTopMm: 1450, horizontalAnchor: 'LEFT', verticalAnchor: 'FLOOR' }
            }
          ]
        },
        {
          id: w2, orderIndex: 2, label: 'Muro 2', code: 'M02', startVertexId: v2, endVertexId: v3,
          provisionalLengthM: 1.6, realLengthMm: 1600, heightMm: 2600, thicknessMm: 150, angleDeg: 0, angleMode: 'ORTHO', outwardNormalSign: 1, status: 'fijado',
          elements: []
        },
        {
          id: w3, orderIndex: 3, label: 'Muro 3', code: 'M03', startVertexId: v7, endVertexId: v8,
          provisionalLengthM: 1.4, realLengthMm: 1400, heightMm: 2600, thicknessMm: 150, angleDeg: 180, angleMode: 'ORTHO', outwardNormalSign: 1, status: 'fijado',
          elements: []
        },
        {
          id: w4, orderIndex: 4, label: 'Muro 4', code: 'M04', startVertexId: v8, endVertexId: v9,
          provisionalLengthM: 0.5, realLengthMm: 500, heightMm: 2600, thicknessMm: 120, angleDeg: 90, angleMode: 'ORTHO', outwardNormalSign: 1, status: 'fijado',
          elements: []
        },
        {
          id: w5, orderIndex: 5, label: 'Muro 5', code: 'M05', startVertexId: v4, endVertexId: v5,
          provisionalLengthM: 1.6, realLengthMm: 1600, heightMm: 2600, thicknessMm: 150, angleDeg: 0, angleMode: 'ORTHO', outwardNormalSign: 1, status: 'fijado',
          elements: [
            {
              id: 'el-h01', code: 'H01', category: 'PLUMBING', subType: 'CONJUNTO_TARJA_CONAVI', label: 'Conjunto Tarja (AC+AF+Dren)',
              isSet: true, separationAfAcMm: 200, hotOffsetUMm: -100, hotOffsetVMm: 50, coldOffsetUMm: 100, coldOffsetVMm: 50,
              drainDiameterMm: 50, supplyDiameterMm: 13, widthMm: 220, heightMm: 120, provenance: 'MEASURED',
              references: { distLeftMm: 800, distRightMm: 800, distFloorMm: 500, distTopMm: 2100, horizontalAnchor: 'LEFT', verticalAnchor: 'FLOOR' }
            },
            {
              id: 'el-e02', code: 'E02', category: 'ELECTRICAL', subType: 'CONTACTO_GFCI', label: 'Contacto GFCI Cubierta',
              widthMm: 70, heightMm: 115, gfci: true, provenance: 'MEASURED',
              references: { distLeftMm: 350, distRightMm: 1250, distFloorMm: 1150, distTopMm: 1450, horizontalAnchor: 'LEFT', verticalAnchor: 'FLOOR' }
            }
          ]
        },
        {
          id: w6, orderIndex: 6, label: 'Muro 6', code: 'M06', startVertexId: v6, endVertexId: v7,
          provisionalLengthM: 1.27, realLengthMm: 1272.792, heightMm: 2600, thicknessMm: 150, angleDeg: 135, angleMode: 'MANUAL', outwardNormalSign: 1, status: 'fijado',
          elements: []
        },
        {
          id: w7, orderIndex: 7, label: 'Muro 7', code: 'M07', startVertexId: v5, endVertexId: v6,
          provisionalLengthM: 1.9, realLengthMm: 1900, heightMm: 2600, thicknessMm: 150, angleDeg: 90, angleMode: 'ORTHO', outwardNormalSign: 1, status: 'fijado',
          elements: [
            {
              id: 'el-v01', code: 'V01', category: 'WINDOW', subType: 'VENTANA_ESTANDAR', label: 'Ventana sobre tarja',
              widthMm: 1000, heightMm: 1100, sillHeightMm: 1100, provenance: 'MEASURED',
              references: { distLeftMm: 950, distRightMm: 950, distFloorMm: 1650, distTopMm: 950, horizontalAnchor: 'LEFT', verticalAnchor: 'FLOOR' }
            }
          ]
        }
      ],
      separations: [
        { id: 'sep-01', label: 'Paso abierto a comedor', x1Mm: 1600, y1Mm: 0, x2Mm: 2500, y2Mm: 0, distanceMm: 900 }
      ],
      concreteBases: [
        {
          id: 'pollo-01', code: 'P01', kind: 'POLLO', label: 'Base de concreto / Pollo Tarja',
          xMm: 2500, yMm: 0, lengthMm: 1600, widthMm: 580, heightMm: 100, angleDeg: 0, hostWallId: w5,
          references: { distLeftWallMm: 0, distRightWallMm: 0, distBackWallMm: 0, referenceWallLabel: 'Muro 5 (M05)' }
        }
      ],
      notes: 'Levantamiento de 7 muros en orden izquierda→derecha con separación de 900 mm y chaflán manual a 135°.'
    };
    G.applyRenumberLeftToRight(cocina);

    const puerta = {
      id: 'conc-puerta-01',
      name: 'Puerta Intercomunicación Cocina-Pasillo (P-01)',
      conceptType: 'PUERTA',
      mode: 'DOOR_FRONTAL',
      doorSurvey: {
        id: 'door-p01',
        code: 'P-01',
        ceilingHeightMm: 2600,
        baseOffsetMm: 0,
        widths: { inferior: 904, medio: 898, superior: 901 },
        heights: { izquierdo: 2115, centro: 2112, derecho: 2108 },
        thicknesses: { superior: 152, medio: 148, inferior: 155 }
      }
    };

    return {
      id: 'proy-asbuilt-referencia-2026',
      schemaVersion: '1.0.0',
      name: 'Residencial Reforma · Levantamiento AS-BUILT Mobiliario',
      client: 'Arquitectura & Mobiliario Custom',
      siteAddress: 'Av. Paseo de la Reforma, CDMX',
      displayUnit: 'mm',
      predominantHeightMm: 2600,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      notes: 'Expediente AS-BUILT en milímetros (mm) compatible con Rhinoceros 8.',
      concepts: [cocina, puerta]
    };
  }

  function pushUndoSnapshot() {
    if (!state.project) return;
    state.undoStack.push(JSON.stringify(state.project));
    if (state.undoStack.length > 40) state.undoStack.shift();
    state.redoStack = [];
  }

  function undo() {
    if (!state.undoStack.length) return;
    const prevConceptId = state.activeConceptId;
    const prevMainView = state.mainView;
    state.redoStack.push(JSON.stringify(state.project));
    const prev = JSON.parse(state.undoStack.pop());
    loadProjectIntoState(prev, false);
    if (prevConceptId && (state.project.concepts || []).some((c) => c.id === prevConceptId)) {
      state.activeConceptId = prevConceptId;
    }
    if (prevMainView) state.mainView = prevMainView;
    saveCurrentProject(false);
    renderAll();
  }

  function redo() {
    if (!state.redoStack.length) return;
    const prevConceptId = state.activeConceptId;
    const prevMainView = state.mainView;
    state.undoStack.push(JSON.stringify(state.project));
    const next = JSON.parse(state.redoStack.pop());
    loadProjectIntoState(next, false);
    if (prevConceptId && (state.project.concepts || []).some((c) => c.id === prevConceptId)) {
      state.activeConceptId = prevConceptId;
    }
    if (prevMainView) state.mainView = prevMainView;
    saveCurrentProject(false);
    renderAll();
  }

  function loadProjectIntoState(proj, recordUndo = false) {
    if (recordUndo) pushUndoSnapshot();
    state.project = proj;
    const concepts = proj.concepts || [];
    const firstPlan = concepts.find((c) => c.conceptType !== 'PUERTA' && c.mode !== 'DOOR_FRONTAL') || concepts[0];
    state.activeConceptId = firstPlan ? firstPlan.id : null;
    if (firstPlan && firstPlan.walls && firstPlan.walls.length > 0) {
      state.activeWallId = firstPlan.walls[0].id;
      state.selectedEntity = { kind: 'WALL', id: firstPlan.walls[0].id };
    } else {
      state.activeWallId = null;
      state.selectedEntity = null;
    }
    syncProjectFormInputs();
  }

  async function saveCurrentProject(showToast = false) {
    if (!state.project) return;
    state.project.updatedAt = new Date().toISOString();
    const pill = document.getElementById('saveStatusPill');

    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state.project));
      let idx = [];
      try {
        idx = JSON.parse(localStorage.getItem(LOCAL_LIST_KEY) || '[]');
      } catch (_) {}
      idx = idx.filter((item) => item.id !== state.project.id);
      idx.unshift({
        id: state.project.id,
        name: state.project.name,
        client: state.project.client || '',
        updatedAt: state.project.updatedAt,
        conceptsCount: (state.project.concepts || []).length
      });
      localStorage.setItem(LOCAL_LIST_KEY, JSON.stringify(idx.slice(0, 25)));
      localStorage.setItem(`codex_proj_${state.project.id}`, JSON.stringify(state.project));
    } catch (_) {}

    try {
      const resp = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: state.project })
      });
      if (resp.ok) {
        if (pill) {
          pill.className = 'status-pill';
          pill.textContent = `Guardado + Respaldo (${new Date().toLocaleTimeString()})`;
        }
        if (showToast) refreshRecentProjects();
        return;
      }
    } catch (_) {}

    if (pill) {
      pill.className = 'status-pill';
      pill.textContent = `Guardado Local (${new Date().toLocaleTimeString()})`;
    }
    if (showToast) refreshRecentProjects();
  }

  function showToastNotification(msg) {
    const pill = document.getElementById('saveStatusPill');
    if (pill) {
      const origText = pill.textContent;
      pill.textContent = `✔ ${msg}`;
      pill.style.background = '#dcfce7';
      pill.style.color = '#15803d';
      setTimeout(() => {
        pill.textContent = origText || 'Guardado en este equipo OK';
        pill.style.background = '';
        pill.style.color = '';
      }, 3500);
    }
  }

  async function refreshRecentProjects() {
    const container = document.getElementById('recentProjectsList');
    if (!container) return;
    let list = [];
    try {
      const resp = await fetch('/api/projects');
      if (resp.ok) {
        const data = await resp.json();
        list = data.projects || [];
      }
    } catch (_) {}

    if (!list.length) {
      try {
        list = JSON.parse(localStorage.getItem(LOCAL_LIST_KEY) || '[]');
      } catch (_) {}
    }

    if (!list.length) {
      container.innerHTML = '<div style="font-size:12.5px; color:var(--text-muted);">No hay proyectos adicionales guardados.</div>';
      return;
    }

    container.innerHTML = list.map((p) => `
      <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 10px; border:1.5px solid var(--border-color); border-radius:8px; background:#fff;">
        <div>
          <div style="font-weight:800; font-size:13px;">${escapeHtml(p.name)}</div>
          <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(p.client || 'Sin cliente')} · ${p.conceptsCount || 0} conceptos</div>
        </div>
        <div style="display:flex; align-items:center; gap:6px;">
          <button class="btn btn-sm" onclick="App.openSavedProject('${escapeHtml(p.id)}')">Abrir</button>
          <button class="btn btn-sm" style="color:#dc2626; border-color:#fca5a5; background:#fff; padding:4px 8px;" onclick="App.deleteSavedProject('${escapeHtml(p.id)}', '${escapeHtml(p.name)}')" title="Eliminar proyecto guardado">🗑️</button>
        </div>
      </div>
    `).join('');
  }

  async function deleteSavedProject(projectId, projectName) {
    const name = projectName || 'este proyecto';
    if (!confirm(`¿Deseas eliminar permanentemente el proyecto "${name}"?\nEsta acción no se puede deshacer.`)) {
      return;
    }

    try {
      await fetch(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' });
    } catch (_) {}

    try {
      localStorage.removeItem(`codex_proj_${projectId}`);
      let list = [];
      try {
        list = JSON.parse(localStorage.getItem(LOCAL_LIST_KEY) || '[]');
      } catch (_) {}
      list = list.filter((p) => p.id !== projectId);
      localStorage.setItem(LOCAL_LIST_KEY, JSON.stringify(list));
    } catch (_) {}

    if (state.project && state.project.id === projectId) {
      let remaining = [];
      try {
        remaining = JSON.parse(localStorage.getItem(LOCAL_LIST_KEY) || '[]');
      } catch (_) {}
      if (remaining.length > 0) {
        await openSavedProject(remaining[0].id);
      } else {
        loadProjectIntoState(buildDefaultReferenceProjectClient(), true);
        saveCurrentProject(false);
        renderAll();
      }
    }

    showToastNotification('Proyecto eliminado correctamente');
    await refreshRecentProjects();
    renderProjectDashboard();
  }

  async function openSavedProject(projectId) {
    try {
      const resp = await fetch(`/api/projects/${encodeURIComponent(projectId)}`);
      if (resp.ok) {
        const data = await resp.json();
        loadProjectIntoState(data.project, true);
        saveCurrentProject(false);
        fitPlanToScreen();
        renderAll();
        return;
      }
    } catch (_) {}

    const raw = localStorage.getItem(`codex_proj_${projectId}`);
    if (raw) {
      loadProjectIntoState(JSON.parse(raw), true);
      saveCurrentProject(false);
      fitPlanToScreen();
      renderAll();
    }
  }

  function createNewProjectPrompt() {
    const name = prompt('Nombre del nuevo proyecto AS-BUILT:', 'Levantamiento Mobiliario ' + new Date().toLocaleDateString());
    if (!name) return;
    const newProj = {
      id: G.newId('proy'),
      schemaVersion: '1.0.0',
      name: name.trim(),
      client: '',
      siteAddress: '',
      displayUnit: 'mm',
      predominantHeightMm: 2600,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      notes: '',
      concepts: [
        {
          id: G.newId('conc'),
          name: 'Cocina 01',
          conceptType: 'COCINA',
          mode: 'PLAN_ELEVATION',
          isClosedLoop: false,
          heightMm: 2600,
          heightMode: 'INHERITED',
          vertices: [],
          walls: [],
          separations: [],
          concreteBases: [],
          notes: ''
        }
      ]
    };
    loadProjectIntoState(newProj, true);
    saveCurrentProject(true);
    renderAll();
  }

  async function loadDemoReferenceProject() {
    try {
      const resp = await fetch('/api/seed-demo', { method: 'POST' });
      if (resp.ok) {
        const data = await resp.json();
        loadProjectIntoState(data.project, true);
        saveCurrentProject(true);
        fitPlanToScreen();
        renderAll();
        return;
      }
    } catch (_) {}
    loadProjectIntoState(buildDefaultReferenceProjectClient(), true);
    saveCurrentProject(true);
    fitPlanToScreen();
    renderAll();
  }

  function importProjectFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        const proj = parsed.project || parsed;
        if (!proj.concepts) throw new Error('Archivo JSON no contiene conceptos AS-BUILT válidos.');
        loadProjectIntoState(proj, true);
        saveCurrentProject(true);
        fitPlanToScreen();
        renderAll();
        showToastNotification(`Proyecto transferido cargado: ${proj.name || 'Sin nombre'} (${(proj.concepts || []).length} conceptos).`);
      } catch (err) {
        alert('Error al cargar el proyecto: ' + err.message);
      } finally {
        const fileInput = document.getElementById('fileImportInput');
        if (fileInput) fileInput.value = '';
      }
    };
    reader.readAsText(file);
  }

  function downloadBackupJson() {
    if (!state.project) return;
    const safe = String(state.project.name || 'Proyecto_AsBuilt').replace(/[^a-zA-Z0-9_\-]+/g, '_');
    const payload = { ...state.project };
    if (global.ASBuiltVoiceordHandoff) {
      payload.voiceord = global.ASBuiltVoiceordHandoff.buildVoiceordHandoff(state.project);
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    global.ASBuiltDxfExporter.triggerBlobDownload(blob, `${safe}.asbuilt.json`);
    showToastNotification(`Archivo transferible descargado: ${safe}.asbuilt.json`);
  }

  // ==========================================================================
  // 2. GESTIÓN DE PROYECTO Y CONCEPTOS
  // ==========================================================================

  function syncProjectFormInputs() {
    if (!state.project) return;
    const p = state.project;
    document.getElementById('topProjectTitle').textContent = p.name || 'Proyecto AS-BUILT';
    document.getElementById('projNameInput').value = p.name || '';
    document.getElementById('projClientInput').value = p.client || '';
    document.getElementById('projSiteInput').value = p.siteAddress || '';
    document.getElementById('projHeightInput').value = p.predominantHeightMm || 2600;
    document.getElementById('projNotesInput').value = p.notes || '';
  }

  function updateProjectMeta() {
    if (!state.project) return;
    state.project.name = document.getElementById('projNameInput').value;
    state.project.client = document.getElementById('projClientInput').value;
    state.project.siteAddress = document.getElementById('projSiteInput').value;
    const h = Number(document.getElementById('projHeightInput').value);
    if (Number.isFinite(h) && h > 0) {
      state.project.predominantHeightMm = h;
      for (const c of (state.project.concepts || [])) {
        if (c.heightMode !== 'OVERRIDE') c.heightMm = h;
        for (const w of (c.walls || [])) {
          if (w.heightMode !== 'OVERRIDE') w.heightMm = h;
        }
      }
    }
    state.project.notes = document.getElementById('projNotesInput').value;
    document.getElementById('topProjectTitle').textContent = state.project.name || 'Proyecto AS-BUILT';
    saveCurrentProject(false);
    renderProjectDashboard();
  }

  function onConceptTypeChange() {
    const sel = document.getElementById('newConceptTypeSelect').value;
    const inp = document.getElementById('newConceptNameInput');
    const found = G.CONCEPT_TYPES.find((t) => t.id === sel);
    if (found) {
      const count = (state.project.concepts || []).filter((c) => c.conceptType === sel).length + 1;
      inp.value = `${found.label} ${String(count).padStart(2, '0')}`;
    }
  }

  function addConcept() {
    if (!state.project) return;
    pushUndoSnapshot();
    const typeId = document.getElementById('newConceptTypeSelect').value;
    const typeInfo = G.CONCEPT_TYPES.find((t) => t.id === typeId) || G.CONCEPT_TYPES[0];
    const rawName = document.getElementById('newConceptNameInput').value.trim();
    const count = (state.project.concepts || []).length + 1;
    const name = rawName || `${typeInfo.label} ${String(count).padStart(2, '0')}`;

    let newC;
    if (typeId === 'PUERTA') {
      newC = {
        id: G.newId('conc-door'),
        name,
        conceptType: 'PUERTA',
        mode: 'DOOR_FRONTAL',
        doorSurvey: {
          id: G.newId('door'),
          code: `P-${String(count).padStart(2, '0')}`,
          ceilingHeightMm: state.project.predominantHeightMm || 2600,
          baseOffsetMm: 0,
          widths: { inferior: 900, medio: 900, superior: 900 },
          heights: { izquierdo: 2100, centro: 2100, derecho: 2100 },
          thicknesses: { superior: 150, medio: 150, inferior: 150 }
        }
      };
    } else {
      newC = {
        id: G.newId('conc'),
        name,
        conceptType: typeId,
        mode: 'PLAN_ELEVATION',
        isClosedLoop: false,
        heightMm: state.project.predominantHeightMm || 2600,
        heightMode: 'INHERITED',
        vertices: [],
        walls: [],
        separations: [],
        concreteBases: [],
        notes: ''
      };
    }

    state.project.concepts.push(newC);
    state.activeConceptId = newC.id;
    document.getElementById('newConceptNameInput').value = '';
    saveCurrentProject(false);
    renderAll();

    if (typeId === 'PUERTA') {
      switchMainView('DOOR');
    } else {
      switchMainView('PLAN');
    }
  }

  function deleteConcept(conceptId) {
    if (!state.project) return;
    if ((state.project.concepts || []).length <= 1) {
      alert('El proyecto debe conservar al menos un concepto.');
      return;
    }
    pushUndoSnapshot();
    state.project.concepts = state.project.concepts.filter((c) => c.id !== conceptId);
    state.activeConceptId = state.project.concepts[0].id;
    saveCurrentProject(false);
    renderAll();
  }

  function getActivePlanConcept() {
    if (!state.project) return null;
    const planConcepts = (state.project.concepts || []).filter((c) => c.conceptType !== 'PUERTA' && c.mode !== 'DOOR_FRONTAL');
    return planConcepts.find((c) => c.id === state.activeConceptId) || planConcepts[0] || null;
  }

  function getActiveDoorConcept() {
    if (!state.project) return null;
    const doorConcepts = (state.project.concepts || []).filter((c) => c.conceptType === 'PUERTA' || c.mode === 'DOOR_FRONTAL');
    return doorConcepts.find((c) => c.id === state.activeConceptId) || doorConcepts[0] || null;
  }

  const navigationHistory = [];

  function updateBackButtonState() {
    const backBtn = document.getElementById('globalBackBtn');
    if (!backBtn) return;
    if (state.mainView === 'PROJECT') {
      backBtn.style.display = 'none';
      backBtn.setAttribute('disabled', 'true');
      backBtn.disabled = true;
    } else {
      backBtn.style.display = 'inline-flex';
      backBtn.removeAttribute('disabled');
      backBtn.disabled = false;
      const prevName = getPreviousViewName();
      backBtn.title = `Regresar a ${prevName}`;
    }
  }

  function getPreviousViewName() {
    if (navigationHistory.length > 0) {
      const last = navigationHistory[navigationHistory.length - 1];
      if (last === 'PROJECT') return 'Proyecto y Conceptos';
      if (last === 'PLAN') return 'Boceto en Planta';
      if (last === 'ELEVATION') return 'Elevaciones';
      if (last === 'DOOR') return 'Puertas (9 Medidas)';
    }
    if (state.mainView === 'ELEVATION') return 'Boceto en Planta';
    if (state.mainView === 'DOOR') return 'Proyecto y Conceptos';
    if (state.mainView === 'PLAN') return 'Proyecto y Conceptos';
    return 'Pantalla anterior';
  }

  function navigateBack() {
    // 1. Conservar los datos y cambios realizados al regresar
    saveCurrentProject(false);

    // 2. Determinar la pantalla destino desde el historial
    let targetView = 'PROJECT';
    if (navigationHistory.length > 0) {
      targetView = navigationHistory.pop();
      while (targetView === state.mainView && navigationHistory.length > 0) {
        targetView = navigationHistory.pop();
      }
    } else {
      if (state.mainView === 'ELEVATION') targetView = 'PLAN';
      else if (state.mainView === 'DOOR') targetView = 'PROJECT';
      else if (state.mainView === 'PLAN') targetView = 'PROJECT';
    }

    switchMainView(targetView, true);
  }

  function switchMainView(viewName, isBackNavigation = false) {
    if (!isBackNavigation && state.mainView && state.mainView !== viewName) {
      navigationHistory.push(state.mainView);
    }
    state.mainView = viewName;
    document.querySelectorAll('.view-panel').forEach((el) => el.classList.remove('active'));
    document.querySelectorAll('.nav-step').forEach((el) => el.classList.remove('active'));

    if (viewName === 'PROJECT') {
      document.getElementById('viewProject').classList.add('active');
      document.getElementById('navBtnProject').classList.add('active');
    } else if (viewName === 'PLAN') {
      document.getElementById('viewPlan').classList.add('active');
      document.getElementById('navBtnPlan').classList.add('active');
      const pc = getActivePlanConcept();
      if (pc) state.activeConceptId = pc.id;
    } else if (viewName === 'ELEVATION') {
      document.getElementById('viewElevation').classList.add('active');
      document.getElementById('navBtnElevation').classList.add('active');
      const pc = getActivePlanConcept();
      if (pc && pc.walls && pc.walls.length && !pc.walls.some((w) => w.id === state.activeWallId)) {
        state.activeWallId = pc.walls[0].id;
      }
    } else if (viewName === 'DOOR') {
      document.getElementById('viewDoor').classList.add('active');
      document.getElementById('navBtnDoor').classList.add('active');
      let dc = getActiveDoorConcept();
      if (!dc && state.project) {
        // Crear concepto puerta automáticamente si el usuario entra a la pestaña de puertas
        dc = {
          id: G.newId('conc-door'),
          name: 'Puerta Intercomunicación P-01',
          conceptType: 'PUERTA',
          mode: 'DOOR_FRONTAL',
          doorSurvey: {
            id: G.newId('door'),
            code: 'P-01',
            ceilingHeightMm: state.project.predominantHeightMm || 2600,
            baseOffsetMm: 0,
            widths: { inferior: 904, medio: 898, superior: 901 },
            heights: { izquierdo: 2115, centro: 2112, derecho: 2108 },
            thicknesses: { superior: 152, medio: 148, inferior: 155 }
          }
        };
        state.project.concepts.push(dc);
      }
      if (dc) state.activeConceptId = dc.id;
    }

    updateBackButtonState();
    saveCurrentProject(false);

    setTimeout(() => {
      resizeCanvases();
      if (viewName === 'PLAN') fitPlanToScreen();
      if (viewName === 'ELEVATION') fitElevationToScreen();
      renderAll();
    }, 30);
  }

  function openConceptInProperView(conceptId) {
    if (!state.project) return;
    const c = (state.project.concepts || []).find((item) => item.id === conceptId);
    if (!c) return;
    state.activeConceptId = c.id;
    if (c.conceptType === 'PUERTA' || c.mode === 'DOOR_FRONTAL') {
      switchMainView('DOOR');
    } else {
      if (c.walls && c.walls.length > 0) {
        state.activeWallId = c.walls[0].id;
        state.selectedEntity = { kind: 'WALL', id: c.walls[0].id };
      }
      switchMainView('PLAN');
    }
  }

  function openWallElevation(wallId) {
    state.activeWallId = wallId;
    const c = getActivePlanConcept();
    if (c) {
      const w = (c.walls || []).find((item) => item.id === wallId);
      if (w && w.elements && w.elements.length > 0) {
        state.selectedEntity = { kind: 'ELEMENT', id: w.elements[0].id };
      } else {
        state.selectedEntity = null;
      }
    }
    switchMainView('ELEVATION');
  }

  // ==========================================================================
  // 3. INTERACCIÓN Y DIBUJO 2D EN PLANTA (MOUSE + TABLET TOUCH)
  // ==========================================================================

  function setPlanTool(toolName) {
    cancelCurrentDrawing();
    state.planTool = toolName;
    const mapIds = {
      WALL: 'toolBtnWall',
      CHAINED: 'toolBtnChained',
      FREEHAND: 'toolBtnFreehand',
      GAP: 'toolBtnGap',
      POLLO: 'toolBtnPollo',
      SARDINEL: 'toolBtnSardinel',
      SELECT: 'toolBtnSelect',
      PAN: 'toolBtnPan'
    };
    Object.values(mapIds).forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.classList.remove('active');
    });
    if (mapIds[toolName]) {
      const btn = document.getElementById(mapIds[toolName]);
      if (btn) btn.classList.add('active');
    }

    const hints = {
      WALL: '✏️ Muro individual (2 puntos): toque punto inicial y punto final. Cota real en mm fija el muro.',
      CHAINED: '🔗 Muros encadenados: marque puntos consecutivos (P1→P2→P3...). Pulse "Finalizar trazado" o Enter para crearlos.',
      FREEHAND: '✍️ Mano alzada: dibuje libremente el contorno con mouse o lápiz/dedo. Al soltar se convertirá en muros ortogonales editables.',
      GAP: '↔️ Separación / Hueco: toque extremo A (nodo muro 1) y extremo B (nodo muro 2) para registrar separación en mm (no une los muros).',
      POLLO: '🧱 Base de concreto / Pollo: toque puntos consecutivos para trazar base poligonal (L, U o recta). Pulse "Finalizar Base" o Enter.',
      SARDINEL: '🚿 Sardinel de piso: toque puntos para definir base de sardinel en piso.',
      SELECT: '👆 Seleccionar: toque cualquier muro, base o hueco para editar sus medidas o presione Supr / Delete para eliminarlo.',
      PAN: '✋ Panorámica: arrastre con mouse o dedo para desplazar la vista.'
    };
    const hintEl = document.getElementById('planToolHint');
    if (hintEl) hintEl.textContent = hints[toolName] || '';
    updateDrawingActionButtons();
    renderPlanCanvas();
  }

  function cancelCurrentDrawing() {
    state.drawingStartWorld = null;
    state.drawingPreviewWorld = null;
    state.chainedPoints = [];
    state.polloPoints = [];
    state.gapStartNode = null;
    state.isFreehandDrawing = false;
    state.freehandRawPoints = [];
    cancelInlineDimension();
    updateDrawingActionButtons();
    renderPlanCanvas();
  }

  function updateDrawingActionButtons() {
    const isChained = state.planTool === 'CHAINED' && state.chainedPoints && state.chainedPoints.length >= 2;
    const isPollo = state.planTool === 'POLLO' && state.polloPoints && state.polloPoints.length >= 2;
    const isDrawingActive = !!(
      state.drawingStartWorld ||
      (state.chainedPoints && state.chainedPoints.length > 0) ||
      (state.polloPoints && state.polloPoints.length > 0) ||
      state.gapStartNode ||
      state.isFreehandDrawing
    );

    const btnFinish = document.getElementById('btnFinishChained');
    const hudFinish = document.getElementById('hudBtnFinishChained');
    const dispFinish = isChained ? 'block' : 'none';
    if (btnFinish) btnFinish.style.display = dispFinish;
    if (hudFinish) hudFinish.style.display = dispFinish;

    const btnFinishPollo = document.getElementById('btnFinishPollo');
    const hudFinishPollo = document.getElementById('hudBtnFinishPollo');
    const dispPollo = isPollo ? 'block' : 'none';
    if (btnFinishPollo) btnFinishPollo.style.display = dispPollo;
    if (hudFinishPollo) hudFinishPollo.style.display = dispPollo;

    const btnCancel = document.getElementById('btnCancelDrawing');
    const hudCancel = document.getElementById('hudBtnCancelDrawing');
    if (btnCancel) btnCancel.style.opacity = isDrawingActive ? '1' : '0.7';
    if (hudCancel) hudCancel.style.opacity = isDrawingActive ? '1' : '0.7';
  }

  function bindGlobalKeyboardEvents() {
    window.addEventListener('keydown', (e) => {
      const active = document.activeElement;
      const isInput = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey) {
        const keyLower = (e.key || '').toLowerCase();
        if (keyLower === 'z' && !e.shiftKey) {
          if (!isInput) {
            e.preventDefault();
            undo();
            return;
          }
        } else if (keyLower === 'y' || (keyLower === 'z' && e.shiftKey)) {
          if (!isInput) {
            e.preventDefault();
            redo();
            return;
          }
        }
      }

      if (e.key === 'Escape') {
        cancelCurrentDrawing();
      } else if (e.key === 'Enter') {
        if (!isInput && state.planTool === 'CHAINED' && state.chainedPoints && state.chainedPoints.length >= 2) {
          e.preventDefault();
          finishChainedDrawing();
        } else if (!isInput && state.planTool === 'POLLO' && state.polloPoints && state.polloPoints.length >= 2) {
          e.preventDefault();
          finishPolloDrawing();
        }
      } else if (e.key === 'Delete' || e.key === 'Del') {
        // Habilitar tecla Suprimir / Delete para cualquier elemento seleccionado (muros, bases, huecos o dispositivos/vanos en elevación)
        if (!isInput && state.selectedEntity) {
          if (state.mainView === 'ELEVATION' && state.selectedEntity.kind !== 'ELEMENT') {
            return;
          }
          e.preventDefault();
          deleteSelectedEntity();
        }
      }
    });
  }

  function finishChainedDrawing() {
    const c = getActivePlanConcept();
    if (!c || !state.chainedPoints || state.chainedPoints.length < 2) {
      cancelCurrentDrawing();
      return;
    }

    pushUndoSnapshot();
    c.vertices = c.vertices || [];
    c.walls = c.walls || [];

    const pts = state.chainedPoints;
    let prevVertexId = null;
    let firstVertexId = null;

    for (let i = 0; i < pts.length - 1; i++) {
      const p1 = pts[i];
      const p2 = pts[i + 1];

      let v1Id = prevVertexId || p1.vertexId;
      if (!v1Id) {
        v1Id = G.newId('v');
        c.vertices.push({ id: v1Id, xMm: p1.x, yMm: p1.y });
      }
      if (i === 0) firstVertexId = v1Id;

      let v2Id = p2.vertexId;
      const isLast = i === pts.length - 2;
      const distToFirst = firstVertexId ? Math.hypot(p2.x - pts[0].x, p2.y - pts[0].y) : 9999;
      if (isLast && distToFirst < 60) {
        v2Id = firstVertexId;
        c.isClosedLoop = true;
      } else if (!v2Id) {
        v2Id = G.newId('v');
        c.vertices.push({ id: v2Id, xMm: p2.x, yMm: p2.y });
      }
      prevVertexId = v2Id;

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const lenMm = Math.hypot(dx, dy);
      const ang = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;

      const nextNum = (c.walls || []).length + 1;
      const hostAtt = p1.hostWallId
        ? {
            attachedEnd: 'START',
            attachedVertexId: v1Id,
            hostWallId: p1.hostWallId,
            hostWallLabel: p1.hostWallLabel,
            offsetFromStartMm: p1.offsetFromStartMm,
            offsetFromEndMm: p1.offsetFromEndMm
          }
        : (p2.hostWallId
            ? {
                attachedEnd: 'END',
                attachedVertexId: v2Id,
                hostWallId: p2.hostWallId,
                hostWallLabel: p2.hostWallLabel,
                offsetFromStartMm: p2.offsetFromStartMm,
                offsetFromEndMm: p2.offsetFromEndMm
              }
            : null);

      const newWall = {
        id: G.newId('w'),
        orderIndex: nextNum,
        label: `Muro ${nextNum}`,
        code: `M${String(nextNum).padStart(2, '0')}`,
        startVertexId: v1Id,
        endVertexId: v2Id,
        provisionalLengthM: Number((lenMm / 1000).toFixed(2)),
        realLengthMm: null,
        heightMm: c.heightMm || state.project.predominantHeightMm || 2600,
        heightMode: 'INHERITED',
        thicknessMm: 150,
        angleDeg: G.snapOrthogonalAngle(ang),
        angleMode: state.orthoMode ? 'ORTHO' : 'MANUAL',
        outwardNormalSign: 1,
        status: 'provisional',
        hostAttachment: hostAtt,
        elements: []
      };
      c.walls.push(newWall);
      G.detectWallHostAttachment(c, newWall);
      state.activeWallId = newWall.id;
      state.selectedEntity = { kind: 'WALL', id: newWall.id };
    }

    G.autoOrientWallNormals(c);
    state.chainedPoints = [];
    state.drawingStartWorld = null;
    state.drawingPreviewWorld = null;
    updateDrawingActionButtons();
    saveCurrentProject(false);
    renderAll();
  }

  function finishPolloDrawing() {
    const c = getActivePlanConcept();
    if (!c || !state.polloPoints || state.polloPoints.length < 2) {
      cancelCurrentDrawing();
      return;
    }

    pushUndoSnapshot();
    c.concreteBases = c.concreteBases || [];
    const idx = c.concreteBases.length + 1;
    let pts = state.polloPoints.slice();

    if (pts.length === 2) {
      const p0 = pts[0];
      const p1 = pts[1];
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      const u = { x: dx / len, y: dy / len };
      const n = { x: -u.y, y: u.x };
      const W = 600;
      pts = [
        p0,
        p1,
        { x: p1.x + W * n.x, y: p1.y + W * n.y },
        { x: p0.x + W * n.x, y: p0.y + W * n.y }
      ];
    }

    const hostW = (c.walls && c.walls[0]) ? c.walls[0].id : null;
    const pb = {
      id: G.newId('pollo'),
      code: `P0${idx}`,
      kind: 'POLLO',
      label: `Base de concreto / Pollo ${idx}`,
      heightMm: 100,
      widthMm: 600,
      lengthMm: Math.round(Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)),
      points: pts,
      hostWallId: hostW,
      references: {
        distLeftWallMm: 0,
        distRightWallMm: 0,
        distBackWallMm: 0,
        referenceWallLabel: hostW ? 'Muro 1' : 'Referencia local'
      }
    };

    c.concreteBases.push(pb);
    state.selectedEntity = { kind: 'POLLO', id: pb.id };
    state.polloPoints = [];
    state.drawingStartWorld = null;
    state.drawingPreviewWorld = null;
    updateDrawingActionButtons();
    saveCurrentProject(false);
    renderAll();
    showToastNotification(`Base de concreto creada: ${pb.label} (${pts.length} vértices).`);
  }

  function commitFreehandDrawing() {
    const c = getActivePlanConcept();
    if (!c || !state.freehandRawPoints || state.freehandRawPoints.length < 5) {
      state.freehandRawPoints = [];
      renderPlanCanvas();
      return;
    }
    const result = G.interpretFreehandToWalls(state.freehandRawPoints);
    state.freehandRawPoints = [];
    if (!result || !result.segments || result.segments.length === 0) {
      renderPlanCanvas();
      return;
    }

    pushUndoSnapshot();
    c.vertices = c.vertices || [];
    c.walls = c.walls || [];

    let prevVertexId = null;
    let firstVertexId = null;

    result.segments.forEach((seg, idx) => {
      let v1Id = prevVertexId;
      if (!v1Id) {
        const snap1 = snapToExistingVertexPlan(c, seg.p1.x, seg.p1.y, 14);
        v1Id = snap1.vertexId || G.newId('v');
        if (!snap1.vertexId) {
          c.vertices.push({ id: v1Id, xMm: seg.p1.x, yMm: seg.p1.y });
        }
        firstVertexId = v1Id;
      }

      let v2Id;
      const isLast = idx === result.segments.length - 1;
      if (isLast && result.isClosed && firstVertexId) {
        v2Id = firstVertexId;
      } else {
        const snap2 = snapToExistingVertexPlan(c, seg.p2.x, seg.p2.y, 14);
        v2Id = snap2.vertexId || G.newId('v');
        if (!snap2.vertexId) {
          c.vertices.push({ id: v2Id, xMm: seg.p2.x, yMm: seg.p2.y });
        }
      }
      prevVertexId = v2Id;

      const nextNum = (c.walls || []).length + 1;
      const newWall = {
        id: G.newId('w'),
        orderIndex: nextNum,
        label: `Muro ${nextNum}`,
        code: `M${String(nextNum).padStart(2, '0')}`,
        startVertexId: v1Id,
        endVertexId: v2Id,
        provisionalLengthM: Number((seg.lengthMm / 1000).toFixed(2)),
        realLengthMm: null,
        heightMm: c.heightMm || state.project.predominantHeightMm || 2600,
        heightMode: 'INHERITED',
        thicknessMm: 150,
        angleDeg: seg.angleDeg,
        angleMode: 'ORTHO',
        outwardNormalSign: 1,
        status: 'provisional',
        elements: []
      };
      c.walls.push(newWall);
      state.activeWallId = newWall.id;
      state.selectedEntity = { kind: 'WALL', id: newWall.id };
    });

    if (result.isClosed) {
      c.isClosedLoop = true;
    }
    G.autoOrientWallNormals(c);

    saveCurrentProject(false);
    renderAll();
  }

  function toggleOrthoMode() {
    state.orthoMode = !state.orthoMode;
    const btn = document.getElementById('btnToggleOrtho');
    const box = document.getElementById('manualAngleBox');
    if (state.orthoMode) {
      btn.textContent = '📐 Ortogonal: ACTIVO (0°/90°)';
      box.style.display = 'none';
    } else {
      btn.textContent = '📐 Ángulo Manual: ACTIVO';
      box.style.display = 'block';
    }
  }

  function toggleClosedLoop() {
    const c = getActivePlanConcept();
    if (!c) return;
    pushUndoSnapshot();
    c.isClosedLoop = !c.isClosedLoop;
    saveCurrentProject(false);
    renderAll();
  }

  function screenToWorldPlan(sx, sy) {
    return {
      x: (sx - state.planCam.x) / state.planCam.scale,
      y: (state.planCam.y - sy) / state.planCam.scale
    };
  }

  function worldToScreenPlan(wx, wy) {
    return {
      x: state.planCam.x + wx * state.planCam.scale,
      y: state.planCam.y - wy * state.planCam.scale
    };
  }

  function snapToExistingVertexPlan(concept, wx, wy, pixelRadius = 20, excludeVertexId = null) {
    const tolMm = pixelRadius / Math.max(state.planCam.scale, 0.01);
    let best = null;
    let bestDist = tolMm;
    for (const v of (concept.vertices || [])) {
      if (excludeVertexId && v.id === excludeVertexId) continue;
      const d = Math.hypot(Number(v.xMm) - wx, Number(v.yMm) - wy);
      if (d <= bestDist) {
        bestDist = d;
        best = v;
      }
    }
    if (best) {
      let hostW = null;
      let anchorEnd = null;
      for (const w of (concept.walls || [])) {
        if (w.startVertexId === best.id) {
          hostW = w;
          anchorEnd = 'START';
          break;
        }
        if (w.endVertexId === best.id) {
          hostW = w;
          anchorEnd = 'END';
          break;
        }
      }
      const vmap = G.getVertexMap(concept);
      const hostLen = hostW ? Math.round(G.wallGeometryMetrics(hostW, vmap).geomLengthMm) : 0;
      return {
        x: Number(best.xMm),
        y: Number(best.yMm),
        vertexId: best.id,
        hostWallId: hostW ? hostW.id : null,
        hostWallLabel: hostW ? (hostW.label || hostW.code) : null,
        anchorEnd,
        offsetFromStartMm: anchorEnd === 'END' ? hostLen : 0,
        offsetFromEndMm: anchorEnd === 'START' ? hostLen : 0
      };
    }

    // Si no cayó en una esquina existente, verificar si se hizo clic sobre el cuerpo de un muro existente
    // para que el muro extra nazca exactamente desde ese muro con cotas de posicionamiento
    if (concept && Array.isArray(concept.walls) && typeof G.projectPointOnWallSegment === 'function') {
      const segTolMm = Math.max((pixelRadius + 8) / Math.max(state.planCam.scale, 0.01), 160);
      const wallProj = G.projectPointOnWallSegment(concept, wx, wy, segTolMm);
      if (wallProj) {
        return {
          x: wallProj.x,
          y: wallProj.y,
          vertexId: null,
          hostWallId: wallProj.hostWallId,
          hostWallLabel: wallProj.hostWallLabel,
          anchorEnd: 'MIDDLE',
          hostWallLengthMm: wallProj.hostWallLengthMm,
          offsetFromStartMm: wallProj.offsetFromStartMm,
          offsetFromEndMm: wallProj.offsetFromEndMm
        };
      }
    }

    return { x: Math.round(wx / 10) * 10, y: Math.round(wy / 10) * 10, vertexId: null };
  }

  function findWallVertexNearPlan(concept, wx, wy, pixelRadius = 26) {
    if (!concept || !concept.walls) return null;
    const vmap = G.getVertexMap(concept);
    const tolMm = pixelRadius / Math.max(state.planCam.scale, 0.01);
    let best = null;
    let bestDist = tolMm;

    for (const w of concept.walls) {
      const vStart = vmap[w.startVertexId];
      const vEnd = vmap[w.endVertexId];
      if (vStart) {
        const d1 = Math.hypot(Number(vStart.xMm) - wx, Number(vStart.yMm) - wy);
        if (d1 <= bestDist) {
          bestDist = d1;
          best = {
            vertexId: vStart.id,
            wallId: w.id,
            wallLabel: w.label,
            isStart: true,
            x: Number(vStart.xMm),
            y: Number(vStart.yMm)
          };
        }
      }
      if (vEnd) {
        const d2 = Math.hypot(Number(vEnd.xMm) - wx, Number(vEnd.yMm) - wy);
        if (d2 <= bestDist) {
          bestDist = d2;
          best = {
            vertexId: vEnd.id,
            wallId: w.id,
            wallLabel: w.label,
            isStart: false,
            x: Number(vEnd.xMm),
            y: Number(vEnd.yMm)
          };
        }
      }
    }
    return best;
  }

  function findWallEndNodeNearPlan(concept, wx, wy, pixelRadius = 26) {
    if (!concept || !concept.walls || !concept.walls.length) return null;
    const vmap = G.getVertexMap(concept);
    const tolMm = pixelRadius / Math.max(state.planCam.scale, 0.01);
    const selectedWallId = (state.selectedEntity && state.selectedEntity.kind === 'WALL') ? state.selectedEntity.id : null;
    let best = null;
    let bestScore = Infinity;

    for (const w of concept.walls) {
      const m = G.wallGeometryMetrics(w, vmap);
      if (!m || m.geomLengthMm < 1) continue;
      const endpoints = [
        { nodeEnd: 'END', vertexId: w.endVertexId, anchorVertexId: w.startVertexId, x: m.bx, y: m.by, ax: m.ax, ay: m.ay },
        { nodeEnd: 'START', vertexId: w.startVertexId, anchorVertexId: w.endVertexId, x: m.ax, y: m.ay, ax: m.bx, ay: m.by }
      ];
      for (const ep of endpoints) {
        const d = Math.hypot(ep.x - wx, ep.y - wy);
        if (d <= tolMm) {
          // Priorizar el muro seleccionado y en igualdad el nodo final
          const selBias = (w.id === selectedWallId) ? tolMm * 0.55 : 0;
          const endBias = (ep.nodeEnd === 'END') ? tolMm * 0.05 : 0;
          const score = d - selBias - endBias;
          if (score < bestScore) {
            bestScore = score;
            const len = Math.max(Math.hypot(ep.x - ep.ax, ep.y - ep.ay), 1);
            best = {
              wallId: w.id,
              nodeEnd: ep.nodeEnd,
              vertexId: ep.vertexId,
              anchorVertexId: ep.anchorVertexId,
              wallLabel: w.label,
              startX: ep.ax,
              startY: ep.ay,
              endX: ep.x,
              endY: ep.y,
              ux: (ep.x - ep.ax) / len,
              uy: (ep.y - ep.ay) / len,
              initialLengthMm: len
            };
          }
        }
      }
    }
    return best;
  }

  function computeParallelWallMagnetSnap(concept, dragInfo, rawLengthMm) {
    const minLen = 200;
    const rawLen = Math.max(Number(rawLengthMm) || minLen, minLen);
    const vmap = G.getVertexMap(concept);
    const snapTolMm = Math.min(Math.max(14 / Math.max(state.planCam.scale, 0.01), 45), 160);
    const candidates = [];

    for (const p of (concept.walls || [])) {
      if (p.id === dragInfo.wallId) continue;
      const pm = G.wallGeometryMetrics(p, vmap);
      if (!pm || pm.geomLengthMm < 1) continue;
      const pux = (pm.bx - pm.ax) / pm.geomLengthMm;
      const puy = (pm.by - pm.ay) / pm.geomLengthMm;
      // Verificar paralelismo (producto punto cercano a +-1)
      if (Math.abs(dragInfo.ux * pux + dragInfo.uy * puy) <= 0.985) continue;

      const equalLen = Math.round(pm.geomLengthMm);
      if (equalLen >= minLen) {
        candidates.push({
          lengthMm: equalLen,
          kind: 'EQUAL_LENGTH',
          refWallId: p.id,
          refLabel: p.label,
          refLenMm: equalLen
        });
      }

      const tA = (pm.ax - dragInfo.startX) * dragInfo.ux + (pm.ay - dragInfo.startY) * dragInfo.uy;
      if (tA >= minLen) {
        candidates.push({
          lengthMm: Math.round(tA),
          kind: 'ORTHO_ALIGN',
          refWallId: p.id,
          refLabel: p.label,
          alignPt: { x: pm.ax, y: pm.ay }
        });
      }

      const tB = (pm.bx - dragInfo.startX) * dragInfo.ux + (pm.by - dragInfo.startY) * dragInfo.uy;
      if (tB >= minLen) {
        candidates.push({
          lengthMm: Math.round(tB),
          kind: 'ORTHO_ALIGN',
          refWallId: p.id,
          refLabel: p.label,
          alignPt: { x: pm.bx, y: pm.by }
        });
      }
    }

    let bestCand = null;
    let bestDiff = Infinity;
    for (const cand of candidates) {
      const diff = Math.abs(rawLen - cand.lengthMm);
      if (diff <= snapTolMm && diff < bestDiff) {
        bestDiff = diff;
        bestCand = cand;
      }
    }

    if (bestCand) {
      const snappedLen = bestCand.lengthMm;
      const matchingGuides = candidates.filter((c) => Math.abs(c.lengthMm - snappedLen) <= 2);
      return {
        lengthMm: snappedLen,
        snapped: true,
        guides: matchingGuides
      };
    }

    return {
      lengthMm: Math.round(rawLen),
      snapped: false,
      guides: []
    };
  }

  function applyPlanEndNodeShift(concept, wallId, vertexId, dxShift, dyShift, anchorVertexId = null) {
    const walls = concept.walls || [];
    const vmap = G.getVertexMap(concept);
    const targetIdx = walls.findIndex((w) => w.id === wallId);
    if (targetIdx < 0) return;
    const targetWall = walls[targetIdx];
    const fixedVid = anchorVertexId || (targetWall.endVertexId === vertexId ? targetWall.startVertexId : targetWall.endVertexId);

    const firstVid = walls.length ? walls[0].startVertexId : null;
    const lastVid = walls.length ? walls[walls.length - 1].endVertexId : null;
    const topologicallyClosed = Boolean(concept.isClosedLoop) || (walls.length >= 3 && firstVid === lastVid);

    if (!topologicallyClosed) {
      const visited = new Set([vertexId]);
      // Si movemos en dirección axial pura un nodo intermedio, propagar aguas abajo; si es nodo libre, solo mueve vertexId
      let changed = true;
      while (changed) {
        changed = false;
        for (const w of walls) {
          if (w.id === wallId) continue;
          if (w.startVertexId === fixedVid || w.endVertexId === fixedVid) continue;
          if (visited.has(w.startVertexId) && !visited.has(w.endVertexId)) {
            visited.add(w.endVertexId);
            changed = true;
          } else if (visited.has(w.endVertexId) && !visited.has(w.startVertexId)) {
            visited.add(w.startVertexId);
            changed = true;
          }
        }
      }
      // Evitar arrastrar otros nodos si estamos en modo movimiento libre 2D
      if (state.draggingPlanNode && state.draggingPlanNode.freeMove) {
        visited.clear();
        visited.add(vertexId);
      }
      for (const vid of visited) {
        const v = vmap[vid];
        if (v) {
          v.xMm = Number((Number(v.xMm) + dxShift).toFixed(4));
          v.yMm = Number((Number(v.yMm) + dyShift).toFixed(4));
        }
      }
    } else {
      const v = vmap[vertexId];
      if (v) {
        v.xMm = Number((Number(v.xMm) + dxShift).toFixed(4));
        v.yMm = Number((Number(v.yMm) + dyShift).toFixed(4));
      }
    }
  }

  function computeConstrainedEndPoint(startPt, rawEndPt) {
    const dx = rawEndPt.x - startPt.x;
    const dy = rawEndPt.y - startPt.y;
    const dist = Math.max(Math.hypot(dx, dy), 200);
    let ang;
    if (state.orthoMode) {
      const rawAng = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
      ang = G.snapOrthogonalAngle(rawAng);
    } else {
      const man = Number(document.getElementById('manualAngleInput').value);
      ang = Number.isFinite(man) ? ((man % 360) + 360) % 360 : (((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360);
    }
    const uv = G.unitVectorDeg(ang);
    return {
      x: Number((startPt.x + dist * uv.x).toFixed(2)),
      y: Number((startPt.y + dist * uv.y).toFixed(2)),
      angleDeg: ang,
      lengthMm: Number(dist.toFixed(1))
    };
  }

  function bindCanvasEvents() {
    const planCanvas = document.getElementById('planCanvas');
    if (planCanvas) {
      planCanvas.addEventListener('pointerdown', onPlanPointerDown);
      planCanvas.addEventListener('pointermove', onPlanPointerMove);
      planCanvas.addEventListener('pointerup', onPlanPointerUp);
      planCanvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        zoomPlan(factor, e.offsetX, e.offsetY);
      }, { passive: false });

      // Gestos táctiles de pellizco (Pinch-to-zoom con dos dedos) en iPad / Tablet
      planCanvas.addEventListener('touchstart', onPlanTouchStart, { passive: false });
      planCanvas.addEventListener('touchmove', onPlanTouchMove, { passive: false });
      planCanvas.addEventListener('touchend', onPlanTouchEnd, { passive: false });
      planCanvas.addEventListener('touchcancel', onPlanTouchEnd, { passive: false });
    }

    const elevCanvas = document.getElementById('elevationCanvas');
    if (elevCanvas) {
      elevCanvas.addEventListener('pointerdown', onElevPointerDown);
      elevCanvas.addEventListener('pointermove', onElevPointerMove);
      elevCanvas.addEventListener('pointerup', onElevPointerUp);
      elevCanvas.addEventListener('pointercancel', onElevPointerUp);
      elevCanvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        zoomElevation(factor, e.offsetX, e.offsetY);
      }, { passive: false });

      elevCanvas.addEventListener('touchstart', onElevTouchStart, { passive: false });
      elevCanvas.addEventListener('touchmove', onElevTouchMove, { passive: false });
      elevCanvas.addEventListener('touchend', onElevTouchEnd, { passive: false });
      elevCanvas.addEventListener('touchcancel', onElevTouchEnd, { passive: false });
    }
    bindElevationPaletteTouchDrag();
  }

  function bindElevationPaletteTouchDrag() {
    const paletteBtns = document.querySelectorAll('#viewElevation .left-toolbar .tool-btn[draggable="true"]');
    if (!paletteBtns.length) return;

    let touchDrag = null;
    let ghostEl = null;
    let holdTimer = null;
    let suppressNextClick = false;

    const removeGhost = () => {
      if (ghostEl && ghostEl.parentNode) {
        ghostEl.parentNode.removeChild(ghostEl);
      }
      ghostEl = null;
    };

    const activateDrag = (clientX, clientY) => {
      if (!touchDrag || touchDrag.active) return;
      touchDrag.active = true;
      suppressNextClick = true;
      removeGhost();
      ghostEl = document.createElement('div');
      ghostEl.className = 'elev-palette-drag-ghost';
      ghostEl.textContent = touchDrag.label;
      ghostEl.style.left = `${clientX}px`;
      ghostEl.style.top = `${clientY}px`;
      document.body.appendChild(ghostEl);
    };

    const parseDragArgs = (btn) => {
      const attr = btn.getAttribute('ondragstart') || '';
      const m = attr.match(/onPaletteDragStart\(event,\s*'([^']+)',\s*'([^']+)'\)/);
      if (!m) return null;
      return { category: m[1], subType: m[2] };
    };

    paletteBtns.forEach((btn) => {
      const parsed = parseDragArgs(btn);
      if (!parsed) return;

      btn.addEventListener('click', (ev) => {
        if (suppressNextClick) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          suppressNextClick = false;
        }
      }, true);

      btn.addEventListener('touchstart', (ev) => {
        if (!ev.touches || ev.touches.length !== 1) return;
        const t = ev.touches[0];
        if (holdTimer) clearTimeout(holdTimer);
        touchDrag = {
          category: parsed.category,
          subType: parsed.subType,
          label: btn.textContent.trim(),
          startX: t.clientX,
          startY: t.clientY,
          lastX: t.clientX,
          lastY: t.clientY,
          active: false
        };
        holdTimer = setTimeout(() => {
          if (touchDrag) activateDrag(touchDrag.lastX, touchDrag.lastY);
        }, 180);
      }, { passive: true });

      btn.addEventListener('touchmove', (ev) => {
        if (!touchDrag || !ev.touches || ev.touches.length !== 1) return;
        const t = ev.touches[0];
        touchDrag.lastX = t.clientX;
        touchDrag.lastY = t.clientY;
        const dx = t.clientX - touchDrag.startX;
        const dy = t.clientY - touchDrag.startY;
        if (!touchDrag.active) {
          if (Math.abs(dx) > 10 && Math.abs(dx) >= Math.abs(dy) * 0.6) {
            if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
            activateDrag(t.clientX, t.clientY);
          } else if (Math.abs(dy) > 14) {
            if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
            touchDrag = null;
            return;
          }
        }
        if (touchDrag && touchDrag.active) {
          ev.preventDefault();
          if (ghostEl) {
            ghostEl.style.left = `${t.clientX}px`;
            ghostEl.style.top = `${t.clientY}px`;
          }
        }
      }, { passive: false });

      const finishTouch = (ev) => {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        if (!touchDrag) return;
        const wasActive = touchDrag.active;
        const dropX = (ev.changedTouches && ev.changedTouches[0]) ? ev.changedTouches[0].clientX : touchDrag.lastX;
        const dropY = (ev.changedTouches && ev.changedTouches[0]) ? ev.changedTouches[0].clientY : touchDrag.lastY;
        const { category, subType } = touchDrag;
        touchDrag = null;
        removeGhost();

        if (wasActive) {
          ev.preventDefault();
          const canvas = document.getElementById('elevationCanvas');
          if (canvas) {
            const rect = canvas.getBoundingClientRect();
            if (dropX >= rect.left && dropX <= rect.right && dropY >= rect.top && dropY <= rect.bottom) {
              const sx = dropX - rect.left;
              const sy = dropY - rect.top;
              const uMm = Math.round((sx - state.elevCam.x) / state.elevCam.scale);
              const vMm = Math.round((state.elevCam.y - sy) / state.elevCam.scale);
              insertElevationElement(category, subType, uMm, vMm);
            }
          }
          setTimeout(() => { suppressNextClick = false; }, 100);
        }
      };

      btn.addEventListener('touchend', finishTouch, { passive: false });
      btn.addEventListener('touchcancel', () => {
        if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
        touchDrag = null;
        removeGhost();
      });
    });
  }

  // --- Handlers de gestos táctiles con dos dedos (iPad/Tablet) ---
  function onPlanTouchStart(e) {
    if (e.touches.length === 2) {
      e.preventDefault();
      state.isPinching = true;
      // Anular trazo provisional de muro accidental si se inició con un toque previo
      if (state.planTool === 'WALL' && state.drawingStartWorld) {
        state.drawingStartWorld = null;
        state.drawingPreviewWorld = null;
      }
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const rect = e.target.getBoundingClientRect();
      const d = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const midX = (t0.clientX + t1.clientX) * 0.5 - rect.left;
      const midY = (t0.clientY + t1.clientY) * 0.5 - rect.top;
      state.lastTouchDistance = d;
      state.lastTouchCenter = { x: midX, y: midY };
    }
  }

  function onPlanTouchMove(e) {
    if (e.touches.length === 2 && state.lastTouchDistance > 0) {
      e.preventDefault();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const rect = e.target.getBoundingClientRect();
      const d = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const midX = (t0.clientX + t1.clientX) * 0.5 - rect.left;
      const midY = (t0.clientY + t1.clientY) * 0.5 - rect.top;

      if (d > 5 && state.lastTouchDistance > 5) {
        const rawRatio = d / state.lastTouchDistance;
        const ratio = Math.max(0.65, Math.min(1.5, rawRatio));
        zoomPlan(ratio, midX, midY);
        if (state.lastTouchCenter) {
          const dx = midX - state.lastTouchCenter.x;
          const dy = midY - state.lastTouchCenter.y;
          state.planCam.x += dx;
          state.planCam.y += dy;
        }
      }
      state.lastTouchDistance = d;
      state.lastTouchCenter = { x: midX, y: midY };
      renderPlanCanvas();
    }
  }

  function onPlanTouchEnd(e) {
    if (e.touches.length < 2) {
      if (state.isPinching) {
        state.isPinching = false;
        state.lastPinchTime = Date.now();
        state.lastTouchDistance = 0;
        state.lastTouchCenter = null;
      }
    }
  }

  function onElevTouchStart(e) {
    if (e.touches.length === 2) {
      e.preventDefault();
      state.isPinching = true;
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const rect = e.target.getBoundingClientRect();
      const d = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const midX = (t0.clientX + t1.clientX) * 0.5 - rect.left;
      const midY = (t0.clientY + t1.clientY) * 0.5 - rect.top;
      state.lastTouchDistance = d;
      state.lastTouchCenter = { x: midX, y: midY };
    }
  }

  function onElevTouchMove(e) {
    if (e.touches.length === 2 && state.lastTouchDistance > 0) {
      e.preventDefault();
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const rect = e.target.getBoundingClientRect();
      const d = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const midX = (t0.clientX + t1.clientX) * 0.5 - rect.left;
      const midY = (t0.clientY + t1.clientY) * 0.5 - rect.top;

      if (d > 5 && state.lastTouchDistance > 5) {
        const rawRatio = d / state.lastTouchDistance;
        const ratio = Math.max(0.65, Math.min(1.5, rawRatio));
        zoomElevation(ratio, midX, midY);
        if (state.lastTouchCenter) {
          const dx = midX - state.lastTouchCenter.x;
          const dy = midY - state.lastTouchCenter.y;
          state.elevCam.x += dx;
          state.elevCam.y += dy;
        }
      }
      state.lastTouchDistance = d;
      state.lastTouchCenter = { x: midX, y: midY };
      renderElevationCanvas();
    }
  }

  function onElevTouchEnd(e) {
    if (e.touches.length < 2) {
      if (state.isPinching) {
        state.isPinching = false;
        state.lastPinchTime = Date.now();
        state.lastTouchDistance = 0;
        state.lastTouchCenter = null;
      }
    }
  }

  function onPlanPointerDown(e) {
    // Evitar acciones accidentales si el usuario estaba pellizcando o acaba de soltar los dos dedos
    if (state.isPinching || (Date.now() - (state.lastPinchTime || 0) < 400)) {
      return;
    }

    const c = getActivePlanConcept();
    if (!c) return;
    const rect = e.target.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (e.button === 1 || e.button === 2 || state.planTool === 'PAN') {
      state.isPanning = true;
      state.panStartClient = { x: e.clientX, y: e.clientY };
      state.panStartCam = { x: state.planCam.x, y: state.planCam.y };
      return;
    }

    const wPt = screenToWorldPlan(sx, sy);

    // Clic sobre cota arquitectónica tipo CAD o cota de posición de muro extra abre editor inline
    if (state.planTool === 'SELECT' || state.planTool === 'WALL') {
      const dimHit = hitTestPlanDimension(sx, sy);
      if (dimHit) {
        if (dimHit.kind === 'BRANCH_OFFSET') {
          openInlineBranchOffsetEditor(
            dimHit.wallId,
            dimHit.fromEnd,
            dimHit.rect.x + dimHit.rect.width / 2,
            dimHit.rect.y + dimHit.rect.height / 2,
            dimHit.currentVal
          );
        } else {
          openInlineDimensionEditor(
            dimHit.wallId,
            dimHit.rect.x + dimHit.rect.width / 2,
            dimHit.rect.y + dimHit.rect.height / 2
          );
        }
        return;
      }
    }

    // MODO SELECCIÓN EXCLUSIVA (NUNCA inicia trazo)
    if (state.planTool === 'SELECT') {
      const endNodeHit = findWallEndNodeNearPlan(c, wPt.x, wPt.y, 26);
      if (endNodeHit) {
        pushUndoSnapshot();
        state.selectedEntity = { kind: 'WALL', id: endNodeHit.wallId };
        state.activeWallId = endNodeHit.wallId;
        state.draggingPlanNode = {
          wallId: endNodeHit.wallId,
          nodeEnd: endNodeHit.nodeEnd,
          vertexId: endNodeHit.vertexId,
          anchorVertexId: endNodeHit.anchorVertexId,
          wallLabel: endNodeHit.wallLabel,
          startX: endNodeHit.startX,
          startY: endNodeHit.startY,
          ux: endNodeHit.ux,
          uy: endNodeHit.uy,
          lastX: endNodeHit.endX,
          lastY: endNodeHit.endY,
          lengthMm: Math.round(endNodeHit.initialLengthMm),
          snapped: false,
          freeMove: false,
          snapTargetVertexId: null,
          guides: []
        };
        if (e.target && typeof e.target.setPointerCapture === 'function' && e.pointerId !== undefined) {
          try { e.target.setPointerCapture(e.pointerId); } catch (_) {}
        }
        renderAll();
        return;
      }

      const hit = hitTestPlan(c, sx, sy);
      if (hit) {
        state.selectedEntity = hit;
        if (hit.kind === 'WALL') state.activeWallId = hit.id;
      } else {
        state.selectedEntity = null;
        state.isPanning = true;
        state.panStartClient = { x: e.clientX, y: e.clientY };
        state.panStartCam = { x: state.planCam.x, y: state.planCam.y };
      }
      renderAll();
      return;
    }

    // MODO MANO ALZADA (BOCETO LIBRE)
    if (state.planTool === 'FREEHAND') {
      state.isFreehandDrawing = true;
      state.freehandRawPoints = [wPt];
      renderPlanCanvas();
      return;
    }

    // MODO BASE DE CONCRETO / POLLO POLIGONAL (L, U O RECTA)
    if (state.planTool === 'POLLO') {
      state.polloPoints = state.polloPoints || [];
      const snapped = snapToExistingVertexPlan(c, wPt.x, wPt.y, 22);
      if (state.polloPoints.length >= 2) {
        const p0 = state.polloPoints[0];
        if (Math.hypot(snapped.x - p0.x, snapped.y - p0.y) < 160) {
          finishPolloDrawing();
          return;
        }
      }
      state.polloPoints.push({ x: snapped.x, y: snapped.y });
      updateDrawingActionButtons();
      renderPlanCanvas();
      return;
    }

    // MODO SEPARACIÓN / HUECO (MEDICIÓN ENTRE EXTREMOS DE MUROS)
    if (state.planTool === 'GAP') {
      const snapNode = findWallVertexNearPlan(c, wPt.x, wPt.y, 30);
      if (!state.gapStartNode) {
        if (snapNode) {
          state.gapStartNode = snapNode;
          showToastNotification(`Extremo 1 seleccionado en ${snapNode.wallLabel}. Toque el extremo del segundo muro.`);
        } else {
          const snapV = snapToExistingVertexPlan(c, wPt.x, wPt.y, 22);
          state.gapStartNode = {
            vertexId: snapV.vertexId,
            wallId: null,
            wallLabel: 'Extremo 1',
            x: snapV.x,
            y: snapV.y
          };
          showToastNotification(`Punto A del hueco seleccionado. Toque el segundo extremo.`);
        }
        updateDrawingActionButtons();
        renderPlanCanvas();
        return;
      }

      // Segundo toque para GAP
      let endNode = snapNode;
      if (!endNode) {
        const snapV = snapToExistingVertexPlan(c, wPt.x, wPt.y, 22);
        endNode = {
          vertexId: snapV.vertexId,
          wallId: null,
          wallLabel: 'Extremo 2',
          x: snapV.x,
          y: snapV.y
        };
      }

      const dist = Math.hypot(endNode.x - state.gapStartNode.x, endNode.y - state.gapStartNode.y);
      if (dist < 15) {
        showToastNotification('Los extremos deben ser distintos.');
        return;
      }

      pushUndoSnapshot();
      c.separations = c.separations || [];
      const idx = c.separations.length + 1;
      const sep = {
        id: G.newId('gap'),
        code: `H0${idx}`,
        label: `Hueco ${idx}`,
        wall1Id: state.gapStartNode.wallId,
        vertex1Id: state.gapStartNode.vertexId,
        wall2Id: endNode.wallId,
        vertex2Id: endNode.vertexId,
        x1Mm: state.gapStartNode.x,
        y1Mm: state.gapStartNode.y,
        x2Mm: endNode.x,
        y2Mm: endNode.y,
        distanceMm: Math.round(dist),
        dxMm: Math.round(Math.abs(endNode.x - state.gapStartNode.x)),
        dyMm: Math.round(Math.abs(endNode.y - state.gapStartNode.y))
      };
      c.separations.push(sep);
      state.selectedEntity = { kind: 'GAP', id: sep.id };
      state.gapStartNode = null;
      saveCurrentProject(false);
      renderAll();
      showToastNotification(`Hueco registrado: ${sep.distanceMm} mm (Muros no unidos físicamente).`);
      return;
    }

    const snapped = snapToExistingVertexPlan(c, wPt.x, wPt.y);

    // MODO MUROS ENCADENADOS (MULTI-PUNTO)
    if (state.planTool === 'CHAINED') {
      if (state.chainedPoints.length === 0) {
        state.chainedPoints.push(snapped);
        updateDrawingActionButtons();
        renderPlanCanvas();
        return;
      }
      const lastPt = state.chainedPoints[state.chainedPoints.length - 1];
      const endConstrained = computeConstrainedEndPoint(lastPt, wPt);
      const snapNext = snapToExistingVertexPlan(c, endConstrained.x, endConstrained.y, 14);
      state.chainedPoints.push({
        x: snapNext.x,
        y: snapNext.y,
        vertexId: snapNext.vertexId,
        angleDeg: endConstrained.angleDeg,
        lengthMm: endConstrained.lengthMm
      });
      updateDrawingActionButtons();
      renderPlanCanvas();
      return;
    }

    // MODO MURO INDIVIDUAL (2 PUNTOS), SARDINEL
    if (!state.drawingStartWorld) {
      state.drawingStartWorld = snapped;
      state.drawingPreviewWorld = snapped;
      updateDrawingActionButtons();
      renderPlanCanvas();
      return;
    }

    // Segundo toque: completar trazo
    const startPt = state.drawingStartWorld;
    const endConstrained = computeConstrainedEndPoint(startPt, wPt);
    pushUndoSnapshot();

    if (state.planTool === 'WALL') {
      let vStartId = startPt.vertexId;
      if (!vStartId) {
        vStartId = G.newId('v');
        c.vertices.push({ id: vStartId, xMm: startPt.x, yMm: startPt.y });
      }
      // Priorizar conexión directa al vértice existente si el usuario hizo clic cerca de inicio/fin de un muro
      const rawEndSnap = snapToExistingVertexPlan(c, wPt.x, wPt.y, 22, vStartId);
      const endSnap = (rawEndSnap && rawEndSnap.vertexId)
        ? rawEndSnap
        : snapToExistingVertexPlan(c, endConstrained.x, endConstrained.y, 18, vStartId);
      let vEndId = endSnap.vertexId;
      let finalEndX = endConstrained.x;
      let finalEndY = endConstrained.y;
      if (vEndId && vEndId !== vStartId) {
        finalEndX = endSnap.x;
        finalEndY = endSnap.y;
      } else {
        vEndId = G.newId('v');
        if (!startPt.hostWallId && endSnap.hostWallId) {
          finalEndX = endSnap.x;
          finalEndY = endSnap.y;
        }
        c.vertices.push({ id: vEndId, xMm: finalEndX, yMm: finalEndY });
      }
      if (!startPt.hostWallId && c.walls && c.walls.length >= 2 && vEndId === c.walls[0].startVertexId) {
        c.isClosedLoop = true;
      }
      const actualLenMm = Math.round(Math.hypot(finalEndX - startPt.x, finalEndY - startPt.y));
      const actualAngDeg = Number((((Math.atan2(finalEndY - startPt.y, finalEndX - startPt.x) * 180) / Math.PI + 360) % 360).toFixed(3));

      const hostAtt = (startPt.hostWallId && !startPt.vertexId)
        ? {
            attachedEnd: 'START',
            attachedVertexId: vStartId,
            hostWallId: startPt.hostWallId,
            hostWallLabel: startPt.hostWallLabel,
            offsetFromStartMm: startPt.offsetFromStartMm,
            offsetFromEndMm: startPt.offsetFromEndMm
          }
        : ((endSnap.hostWallId && !endSnap.vertexId)
            ? {
                attachedEnd: 'END',
                attachedVertexId: vEndId,
                hostWallId: endSnap.hostWallId,
                hostWallLabel: endSnap.hostWallLabel,
                offsetFromStartMm: endSnap.offsetFromStartMm,
                offsetFromEndMm: endSnap.offsetFromEndMm
              }
            : null);

      const nextNum = (c.walls || []).length + 1;
      const newWall = {
        id: G.newId('w'),
        orderIndex: nextNum,
        label: `Muro ${nextNum}`,
        code: `M${String(nextNum).padStart(2, '0')}`,
        startVertexId: vStartId,
        endVertexId: vEndId,
        provisionalLengthM: Number((actualLenMm / 1000).toFixed(2)),
        realLengthMm: null,
        heightMm: c.heightMm || state.project.predominantHeightMm || 2600,
        heightMode: 'INHERITED',
        thicknessMm: 150,
        angleDeg: actualAngDeg,
        angleMode: state.orthoMode ? 'ORTHO' : 'MANUAL',
        outwardNormalSign: 1,
        status: 'provisional',
        hostAttachment: hostAtt,
        elements: []
      };
      c.walls.push(newWall);
      G.detectWallHostAttachment(c, newWall);
      G.autoOrientWallNormals(c);
      state.activeWallId = newWall.id;
      state.selectedEntity = { kind: 'WALL', id: newWall.id };
      if (startPt.anchorEnd === 'START') {
        showToastNotification(`${newWall.label} conectado: nace en inicio del muro (${startPt.hostWallLabel}).`);
      } else if (startPt.anchorEnd === 'END') {
        showToastNotification(`${newWall.label} conectado: nace en final del muro (${startPt.hostWallLabel}).`);
      } else if (newWall.hostAttachment) {
        showToastNotification(`${newWall.label} generado desde ${newWall.hostAttachment.hostWallLabel} (a ${newWall.hostAttachment.offsetFromStartMm} mm / ${newWall.hostAttachment.offsetFromEndMm} mm).`);
      }
    } else if (state.planTool === 'SARDINEL') {
      c.concreteBases = c.concreteBases || [];
      const idx = c.concreteBases.length + 1;
      const hostW = (c.walls && c.walls[0]) ? c.walls[0].id : null;
      const pb = {
        id: G.newId('sard'),
        code: `S0${idx}`,
        kind: 'SARDINEL',
        label: `Sardinel ${idx}`,
        xMm: startPt.x,
        yMm: startPt.y,
        lengthMm: Math.round(endConstrained.lengthMm),
        widthMm: 120,
        heightMm: 150,
        angleDeg: endConstrained.angleDeg,
        hostWallId: hostW,
        references: {
          distLeftWallMm: 0,
          distRightWallMm: 0,
          distBackWallMm: 0,
          referenceWallLabel: hostW ? 'Muro 1' : 'Referencia local'
        }
      };
      c.concreteBases.push(pb);
      state.selectedEntity = { kind: 'POLLO', id: pb.id };
    }

    state.drawingStartWorld = null;
    state.drawingPreviewWorld = null;
    state.hoverWallSnapPreview = null;
    updateDrawingActionButtons();
    saveCurrentProject(false);
    renderAll();
  }

  function onPlanPointerMove(e) {
    const rect = e.target.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (state.isPanning && state.panStartClient) {
      state.planCam.x = state.panStartCam.x + (e.clientX - state.panStartClient.x);
      state.planCam.y = state.panStartCam.y + (e.clientY - state.panStartClient.y);
      renderPlanCanvas();
      return;
    }

    const wPt = screenToWorldPlan(sx, sy);

    if (state.draggingPlanNode) {
      const c = getActivePlanConcept();
      if (!c) return;
      const drag = state.draggingPlanNode;
      // 1. Verificar si el usuario acerca el nodo a otro vértice existente para conectarlo libremente
      const vertexSnap = snapToExistingVertexPlan(c, wPt.x, wPt.y, 16, drag.vertexId);
      const perpDistMm = Math.abs(-(wPt.x - drag.startX) * drag.uy + (wPt.y - drag.startY) * drag.ux);
      const perpDistPx = perpDistMm * Math.max(state.planCam.scale, 0.01);

      let newX, newY;
      if (vertexSnap && vertexSnap.vertexId && vertexSnap.vertexId !== drag.anchorVertexId) {
        newX = vertexSnap.x;
        newY = vertexSnap.y;
        drag.freeMove = true;
        drag.snapTargetVertexId = vertexSnap.vertexId;
        drag.snapped = true;
        drag.guides = [{ kind: 'VERTEX_CONNECT', refLabel: vertexSnap.hostWallLabel || 'Nodo' }];
        drag.lengthMm = Math.round(Math.hypot(newX - drag.startX, newY - drag.startY));
      } else if (perpDistPx > 28) {
        // Desplazamiento libre 2D cuando el usuario saca el nodo del eje del muro
        newX = Math.round(wPt.x / 10) * 10;
        newY = Math.round(wPt.y / 10) * 10;
        drag.freeMove = true;
        drag.snapTargetVertexId = null;
        drag.snapped = false;
        drag.guides = [];
        drag.lengthMm = Math.round(Math.hypot(newX - drag.startX, newY - drag.startY));
      } else {
        // Deslizamiento sobre la dirección del muro con anclaje ortogonal magnético a muros paralelos
        const rawProj = (wPt.x - drag.startX) * drag.ux + (wPt.y - drag.startY) * drag.uy;
        const snapRes = computeParallelWallMagnetSnap(c, drag, rawProj);
        newX = Number((drag.startX + snapRes.lengthMm * drag.ux).toFixed(3));
        newY = Number((drag.startY + snapRes.lengthMm * drag.uy).toFixed(3));
        drag.freeMove = false;
        drag.snapTargetVertexId = null;
        drag.lengthMm = snapRes.lengthMm;
        drag.snapped = snapRes.snapped;
        drag.guides = snapRes.guides;
      }

      const dxShift = newX - drag.lastX;
      const dyShift = newY - drag.lastY;

      if (Math.abs(dxShift) > 0.001 || Math.abs(dyShift) > 0.001) {
        applyPlanEndNodeShift(c, drag.wallId, drag.vertexId, dxShift, dyShift, drag.anchorVertexId);
        drag.lastX = newX;
        drag.lastY = newY;
      }
      renderPlanCanvas();
      return;
    }

    if (state.planTool === 'FREEHAND' && state.isFreehandDrawing) {
      const last = state.freehandRawPoints[state.freehandRawPoints.length - 1];
      if (!last || Math.hypot(wPt.x - last.x, wPt.y - last.y) > 25) {
        state.freehandRawPoints.push(wPt);
        renderPlanCanvas();
      }
      return;
    }

    if (state.planTool === 'CHAINED' && state.chainedPoints && state.chainedPoints.length > 0) {
      const lastPt = state.chainedPoints[state.chainedPoints.length - 1];
      state.drawingPreviewWorld = computeConstrainedEndPoint(lastPt, wPt);
      renderPlanCanvas();
      return;
    }

    if (state.planTool === 'POLLO' && state.polloPoints && state.polloPoints.length > 0) {
      state.drawingPreviewWorld = wPt;
      renderPlanCanvas();
      return;
    }

    if (state.planTool === 'GAP' && state.gapStartNode) {
      state.drawingPreviewWorld = wPt;
      renderPlanCanvas();
      return;
    }

    if (state.drawingStartWorld) {
      state.drawingPreviewWorld = computeConstrainedEndPoint(state.drawingStartWorld, wPt);
      renderPlanCanvas();
      return;
    }

    // Mostrar previsualización magnética cuando el usuario pasa el cursor sobre un muro para sacar un muro extra
    if (state.planTool === 'WALL' || state.planTool === 'CHAINED') {
      const c = getActivePlanConcept();
      if (c) {
        const snap = snapToExistingVertexPlan(c, wPt.x, wPt.y);
        const hadPrev = Boolean(state.hoverWallSnapPreview);
        if (snap && snap.hostWallId) {
          state.hoverWallSnapPreview = snap;
          renderPlanCanvas();
        } else if (hadPrev) {
          state.hoverWallSnapPreview = null;
          renderPlanCanvas();
        }
      }
    }
  }

  function onPlanPointerUp() {
    state.isPanning = false;
    if (state.draggingPlanNode) {
      const c = getActivePlanConcept();
      const drag = state.draggingPlanNode;
      state.draggingPlanNode = null;
      if (c) {
        const w = (c.walls || []).find((item) => item.id === drag.wallId);
        if (w) {
          if (drag.snapTargetVertexId && drag.snapTargetVertexId !== drag.anchorVertexId) {
            if (drag.nodeEnd === 'START') {
              w.startVertexId = drag.snapTargetVertexId;
            } else {
              w.endVertexId = drag.snapTargetVertexId;
            }
          }
          const vmap = G.getVertexMap(c);
          const mNow = G.wallGeometryMetrics(w, vmap);
          w.angleDeg = Number(mNow.geomAngleDeg.toFixed(3));
          w.provisionalLengthM = Number((mNow.geomLengthMm / 1000).toFixed(2));
          if (w.status === 'fijado' || (w.realLengthMm !== null && w.realLengthMm !== undefined)) {
            w.realLengthMm = Number(mNow.geomLengthMm.toFixed(1));
          }
          G.detectWallHostAttachment(c, w);
        }
        G.autoOrientWallNormals(c);
        saveCurrentProject(false);
        renderAll();
        if (drag.snapTargetVertexId) {
          showToastNotification(`🔗 ${drag.wallLabel} conectado al nodo.`);
        } else if (drag.snapped && drag.guides && drag.guides.length > 0) {
          const g0 = drag.guides[0];
          showToastNotification(`🧲 ${drag.wallLabel} anclado a ${drag.lengthMm} mm (paralelo a ${g0.refLabel}).`);
        }
      }
      return;
    }
    if (state.planTool === 'FREEHAND' && state.isFreehandDrawing) {
      state.isFreehandDrawing = false;
      commitFreehandDrawing();
    }
  }

  function hitTestPlan(concept, sx, sy) {
    const vmap = G.getVertexMap(concept);
    for (const w of (concept.walls || [])) {
      const m = G.wallGeometryMetrics(w, vmap);
      const p1 = worldToScreenPlan(m.ax, m.ay);
      const p2 = worldToScreenPlan(m.bx, m.by);
      if (distPointToSegment(sx, sy, p1.x, p1.y, p2.x, p2.y) <= 22) {
        return { kind: 'WALL', id: w.id };
      }
    }
    for (const pb of (concept.concreteBases || [])) {
      if (pb.points && pb.points.length >= 3) {
        const screenPts = pb.points.map((pt) => worldToScreenPlan(pt.x, pt.y));
        if (G.pointInPolygon(sx, sy, screenPts)) {
          return { kind: 'POLLO', id: pb.id };
        }
        for (let i = 0; i < screenPts.length; i++) {
          const pA = screenPts[i];
          const pB = screenPts[(i + 1) % screenPts.length];
          if (distPointToSegment(sx, sy, pA.x, pA.y, pB.x, pB.y) <= 22) {
            return { kind: 'POLLO', id: pb.id };
          }
        }
      } else {
        const p1 = worldToScreenPlan(pb.xMm, pb.yMm);
        const p2 = worldToScreenPlan(pb.xMm + (pb.lengthMm || 1000), pb.yMm + (pb.widthMm || 600));
        const minX = Math.min(p1.x, p2.x) - 15, maxX = Math.max(p1.x, p2.x) + 15;
        const minY = Math.min(p1.y, p2.y) - 15, maxY = Math.max(p1.y, p2.y) + 15;
        if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) {
          return { kind: 'POLLO', id: pb.id };
        }
      }
    }
    for (const sep of (concept.separations || [])) {
      const v1 = vmap[sep.vertex1Id];
      const v2 = vmap[sep.vertex2Id];
      const x1 = v1 ? Number(v1.xMm) : Number(sep.x1Mm);
      const y1 = v1 ? Number(v1.yMm) : Number(sep.y1Mm);
      const x2 = v2 ? Number(v2.xMm) : Number(sep.x2Mm);
      const y2 = v2 ? Number(v2.yMm) : Number(sep.y2Mm);
      const p1 = worldToScreenPlan(x1, y1);
      const p2 = worldToScreenPlan(x2, y2);
      if (distPointToSegment(sx, sy, p1.x, p1.y, p2.x, p2.y) <= 24) {
        return { kind: 'GAP', id: sep.id };
      }
    }
    return null;
  }

  function distPointToSegment(px, py, x1, y1, x2, y2) {
    const A = px - x1, B = py - y1, C = x2 - x1, D = y2 - y1;
    const dot = A * C + B * D;
    const lenSq = C * C + D * D;
    let param = -1;
    if (lenSq !== 0) param = dot / lenSq;
    let xx, yy;
    if (param < 0) { xx = x1; yy = y1; }
    else if (param > 1) { xx = x2; yy = y2; }
    else { xx = x1 + param * C; yy = y1 + param * D; }
    return Math.hypot(px - xx, py - yy);
  }

  function zoomPlan(factor, centerX, centerY) {
    const canvas = document.getElementById('planCanvas');
    const cx = centerX !== undefined ? centerX : (canvas ? canvas.width * 0.5 : 400);
    const cy = centerY !== undefined ? centerY : (canvas ? canvas.height * 0.5 : 300);
    const worldBefore = screenToWorldPlan(cx, cy);
    state.planCam.scale = Math.min(Math.max(state.planCam.scale * factor, 0.025), 0.85);
    state.planCam.x = cx - worldBefore.x * state.planCam.scale;
    state.planCam.y = cy + worldBefore.y * state.planCam.scale;
    renderPlanCanvas();
  }

  function fitPlanToScreen() {
    const c = getActivePlanConcept();
    const canvas = document.getElementById('planCanvas');
    if (!c || !canvas || canvas.width < 50) return;
    const vs = c.vertices || [];
    if (!vs.length) {
      state.planCam = { x: canvas.width * 0.25, y: canvas.height * 0.7, scale: 0.11 };
      renderPlanCanvas();
      return;
    }
    const xs = vs.map((v) => Number(v.xMm));
    const ys = vs.map((v) => Number(v.yMm));
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const spanX = Math.max(maxX - minX, 1200);
    const spanY = Math.max(maxY - minY, 1200);
    const pad = 110;
    const sc = Math.min((canvas.width - pad * 2) / spanX, (canvas.height - pad * 2) / spanY, 0.35);
    state.planCam.scale = Math.max(sc, 0.03);
    state.planCam.x = pad - minX * state.planCam.scale + (canvas.width - pad * 2 - spanX * state.planCam.scale) * 0.5;
    state.planCam.y = canvas.height - pad + minY * state.planCam.scale - (canvas.height - pad * 2 - spanY * state.planCam.scale) * 0.5;
    renderPlanCanvas();
  }

  // ==========================================================================
  // 4. RENDERIZADO 2D DE PLANTA Y OVERLAYS RECTANGULARES DE MUROS
  // ==========================================================================

  function resizeCanvases() {
    for (const id of ['planCanvas', 'elevationCanvas', 'doorCanvas']) {
      const cv = document.getElementById(id);
      if (cv && cv.parentElement) {
        const r = cv.parentElement.getBoundingClientRect();
        if (r.width > 20 && r.height > 20) {
          cv.width = r.width;
          cv.height = r.height;
        }
      }
    }
  }

  function renderPlanCanvas() {
    const canvas = document.getElementById('planCanvas');
    const overlayLayer = document.getElementById('wallOverlaysLayer');
    if (!canvas || !overlayLayer) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    // Fondo blanco con cuadrícula métrica suave
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    drawMetricGrid(ctx, W, H, state.planCam);

    const c = getActivePlanConcept();
    if (!c) {
      overlayLayer.innerHTML = '';
      return;
    }

    const closedBtn = document.getElementById('btnToggleClosedLoop');
    if (closedBtn) {
      closedBtn.textContent = c.isClosedLoop ? '🔗 Planta: CERRADA' : '🔓 Planta: ABIERTA';
    }

    const vmap = G.getVertexMap(c);

    // 1. Dibujar Bases de Concreto / Pollos y Sardineles (Poligonales o Rectangulares)
    for (const pb of (c.concreteBases || [])) {
      const segs = G.computePolygonalBaseSegments(pb);
      let screenPts = [];
      if (pb.points && pb.points.length >= 3) {
        screenPts = pb.points.map((pt) => worldToScreenPlan(pt.x, pt.y));
      } else {
        const ang = ((Number(pb.angleDeg) || 0) * Math.PI) / 180;
        const ux = Math.cos(ang), uy = Math.sin(ang);
        const vx = -uy, vy = ux;
        const l = Number(pb.lengthMm || 1000);
        const w = Number(pb.widthMm || 600);
        screenPts = [
          worldToScreenPlan(pb.xMm, pb.yMm),
          worldToScreenPlan(pb.xMm + l * ux, pb.yMm + l * uy),
          worldToScreenPlan(pb.xMm + l * ux + w * vx, pb.yMm + l * uy + w * vy),
          worldToScreenPlan(pb.xMm + w * vx, pb.yMm + w * vy)
        ];
      }

      const isSelected = state.selectedEntity && state.selectedEntity.kind === 'POLLO' && state.selectedEntity.id === pb.id;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(screenPts[0].x, screenPts[0].y);
      for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);
      ctx.closePath();

      // Relleno característico de concreto: fondo neutro con textura suave
      ctx.fillStyle = pb.kind === 'SARDINEL' ? 'rgba(217, 70, 239, 0.12)' : 'rgba(148, 163, 184, 0.22)';
      ctx.fill();

      // Contorno de la base
      ctx.setLineDash([7, 4]);
      ctx.lineWidth = isSelected ? 3 : 2;
      ctx.strokeStyle = isSelected ? '#1d4ed8' : (pb.kind === 'SARDINEL' ? '#a21caf' : '#475569');
      ctx.stroke();
      ctx.setLineDash([]);

      // Etiqueta principal de la base
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 11.5px Inter, sans-serif';
      ctx.fillText(`${pb.label} (H=${pb.heightMm || 100} mm)`, screenPts[0].x + 8, screenPts[0].y - 8);

      // Cotas de los tramos exteriores de la base
      for (const seg of segs) {
        const sA = worldToScreenPlan(seg.pA.x, seg.pA.y);
        const sB = worldToScreenPlan(seg.pB.x, seg.pB.y);
        const smx = 0.5 * (sA.x + sB.x);
        const smy = 0.5 * (sA.y + sB.y);
        const sdx = sB.x - sA.x;
        const sdy = sB.y - sA.y;
        const slen = Math.hypot(sdx, sdy);
        if (slen > 35) {
          const snx = -sdy / slen;
          const sny = sdx / slen;
          const labelX = smx + snx * 12;
          const labelY = smy + sny * 12;
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#64748b';
          ctx.lineWidth = 1;
          const tw = ctx.measureText(`${seg.lengthMm}`).width + 10;
          ctx.fillRect(labelX - tw / 2, labelY - 8, tw, 16);
          ctx.strokeRect(labelX - tw / 2, labelY - 8, tw, 16);
          ctx.fillStyle = '#334155';
          ctx.font = '600 10.5px Inter, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${seg.lengthMm}`, labelX, labelY);
        }
      }
      ctx.restore();
    }

    // 2. Dibujar Separaciones / Huecos entre extremos de muros
    for (const sep of (c.separations || [])) {
      const v1 = vmap[sep.vertex1Id];
      const v2 = vmap[sep.vertex2Id];
      const x1 = v1 ? Number(v1.xMm) : Number(sep.x1Mm);
      const y1 = v1 ? Number(v1.yMm) : Number(sep.y1Mm);
      const x2 = v2 ? Number(v2.xMm) : Number(sep.x2Mm);
      const y2 = v2 ? Number(v2.yMm) : Number(sep.y2Mm);

      const p1 = worldToScreenPlan(x1, y1);
      const p2 = worldToScreenPlan(x2, y2);
      const isSelected = state.selectedEntity && state.selectedEntity.kind === 'GAP' && state.selectedEntity.id === sep.id;

      ctx.save();
      const gdx = p2.x - p1.x;
      const gdy = p2.y - p1.y;
      const glen = Math.hypot(gdx, gdy);
      const gnx = glen > 1e-4 ? -gdy / glen : 0;
      const gny = glen > 1e-4 ? gdx / glen : 0;

      ctx.strokeStyle = isSelected ? '#1d4ed8' : '#d97706';
      ctx.lineWidth = 1.5;

      // Líneas de testigo en ambos extremos
      ctx.beginPath();
      ctx.moveTo(p1.x - gnx * 8, p1.y - gny * 8);
      ctx.lineTo(p1.x + gnx * 8, p1.y + gny * 8);
      ctx.moveTo(p2.x - gnx * 8, p2.y - gny * 8);
      ctx.lineTo(p2.x + gnx * 8, p2.y + gny * 8);
      ctx.stroke();

      // Ticks arquitectónicos a 45°
      const tick = 6;
      ctx.beginPath();
      ctx.moveTo(p1.x - tick, p1.y - tick);
      ctx.lineTo(p1.x + tick, p1.y + tick);
      ctx.moveTo(p2.x - tick, p2.y - tick);
      ctx.lineTo(p2.x + tick, p2.y + tick);
      ctx.stroke();

      // Línea de separación discontinua
      ctx.beginPath();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = isSelected ? 2.5 : 2;
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Pastilla de cota de hueco
      const mx = 0.5 * (p1.x + p2.x);
      const my = 0.5 * (p1.y + p2.y);
      const diagExtra = (sep.dxMm && sep.dyMm && sep.dxMm > 50 && sep.dyMm > 50) ? ` (ΔX:${sep.dxMm} ΔY:${sep.dyMm})` : '';
      const textGap = `↔ Hueco: ${sep.distanceMm} mm${diagExtra}`;
      ctx.font = 'bold 11.5px Inter, sans-serif';
      const gw = Math.max(ctx.measureText(textGap).width + 18, 110);
      const gh = 24;

      ctx.fillStyle = isSelected ? '#eff6ff' : '#fef3c7';
      ctx.strokeStyle = isSelected ? '#1d4ed8' : '#d97706';
      ctx.lineWidth = isSelected ? 2 : 1.5;
      ctx.fillRect(mx - gw / 2, my - gh / 2, gw, gh);
      ctx.strokeRect(mx - gw / 2, my - gh / 2, gw, gh);

      ctx.fillStyle = isSelected ? '#1e40af' : '#92400e';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(textGap, mx, my);
      ctx.restore();
    }

    // 3. Dibujar Muros y Cotas Arquitectónicas tipo CAD
    state.planDimensionHitBoxes = [];
    const overlayControlsHtml = [];

    for (const w of (c.walls || [])) {
      const m = G.wallGeometryMetrics(w, vmap);
      const p1 = worldToScreenPlan(m.ax, m.ay);
      const p2 = worldToScreenPlan(m.bx, m.by);
      const L = Math.max(m.geomLengthMm, 1);
      const tx = (m.bx - m.ax) / L;
      const ty = (m.by - m.ay) / L;
      const th = Number(w.thicknessMm || 150);
      const n = G.outwardNormalForWall(tx, ty, w.outwardNormalSign ?? 1);
      const q1 = worldToScreenPlan(m.ax + th * n.x, m.ay + th * n.y);
      const q2 = worldToScreenPlan(m.bx + th * n.x, m.by + th * n.y);

      const isSelected = state.selectedEntity && state.selectedEntity.kind === 'WALL' && state.selectedEntity.id === w.id;
      const status = w.status || 'provisional';

      ctx.save();
      // Huella con espesor
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(q2.x, q2.y);
      ctx.lineTo(q1.x, q1.y);
      ctx.closePath();
      if (status === 'conflicto') {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.16)';
      } else if (status === 'fijado') {
        ctx.fillStyle = isSelected ? 'rgba(29, 78, 216, 0.20)' : 'rgba(15, 23, 42, 0.12)';
      } else {
        ctx.fillStyle = isSelected ? 'rgba(37, 99, 235, 0.22)' : 'rgba(37, 99, 235, 0.08)';
      }
      ctx.fill();

      // Cara interior medida
      ctx.beginPath();
      if (status === 'provisional') ctx.setLineDash([8, 5]);
      ctx.lineWidth = isSelected ? 4.5 : 3;
      ctx.strokeStyle = status === 'conflicto' ? '#dc2626' : (status === 'fijado' ? (isSelected ? '#1d4ed8' : '#0f172a') : '#2563eb');
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Vértices extremos (tanto inicio como final son deslizables en modo SELECT)
      for (const pt of [p1, p2]) {
        const isEditableHandle = (state.planTool === 'SELECT' || isSelected);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isEditableHandle ? 6 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = isEditableHandle ? '#eff6ff' : '#ffffff';
        ctx.fill();
        ctx.lineWidth = isEditableHandle ? 2.5 : 2;
        ctx.strokeStyle = isEditableHandle ? '#2563eb' : '#0f172a';
        ctx.stroke();
      }

      // =====================================================================
      // COTA ARQUITECTÓNICA TIPO CAD (LÍNEA PARALELA, TESTIGOS Y TICKS A 45°)
      // =====================================================================
      const screenDx = p2.x - p1.x;
      const screenDy = p2.y - p1.y;
      const screenLen = Math.max(Math.hypot(screenDx, screenDy), 1);
      const stx = screenDx / screenLen;
      const sty = screenDy / screenLen;
      const sign = (w.outwardNormalSign === undefined || w.outwardNormalSign >= 0) ? 1 : -1;
      const snx = -sty * sign;
      const sny = stx * sign;

      const thPx = Math.max(th * state.planCam.scale, 8);
      const dimOffsetPx = thPx + 30;
      const witnessStartPx = thPx + 4;
      const witnessEndPx = dimOffsetPx + 10;

      const d1 = { x: p1.x + dimOffsetPx * snx, y: p1.y + dimOffsetPx * sny };
      const d2 = { x: p2.x + dimOffsetPx * snx, y: p2.y + dimOffsetPx * sny };

      // Líneas de extensión / testigo
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = status === 'conflicto' ? '#f87171' : '#94a3b8';
      ctx.beginPath();
      ctx.moveTo(p1.x + witnessStartPx * snx, p1.y + witnessStartPx * sny);
      ctx.lineTo(p1.x + witnessEndPx * snx, p1.y + witnessEndPx * sny);
      ctx.moveTo(p2.x + witnessStartPx * snx, p2.y + witnessStartPx * sny);
      ctx.lineTo(p2.x + witnessEndPx * snx, p2.y + witnessEndPx * sny);
      ctx.stroke();

      // Línea de cota paralela
      ctx.lineWidth = isSelected ? 2.2 : 1.4;
      const dimColor = status === 'conflicto' ? '#dc2626' : (status === 'fijado' ? '#0f172a' : '#2563eb');
      ctx.strokeStyle = dimColor;
      ctx.beginPath();
      ctx.moveTo(d1.x, d1.y);
      ctx.lineTo(d2.x, d2.y);
      ctx.stroke();

      // Marcas de remate: Ticks a 45°
      const tickCos = 0.7071;
      const tickSin = 0.7071;
      const tickVx = (stx * tickCos - sty * tickSin) * 8;
      const tickVy = (stx * tickSin + sty * tickCos) * 8;

      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(d1.x - tickVx, d1.y - tickVy);
      ctx.lineTo(d1.x + tickVx, d1.y + tickVy);
      ctx.moveTo(d2.x - tickVx, d2.y - tickVy);
      ctx.lineTo(d2.x + tickVx, d2.y + tickVy);
      ctx.stroke();

      // Texto de cota en milímetros sobre pastilla blanca
      const midX = 0.5 * (d1.x + d2.x);
      const midY = 0.5 * (d1.y + d2.y);
      const displayText = status === 'fijado'
        ? `${w.realLengthMm} mm`
        : `~${Math.round(m.geomLengthMm)} mm`;

      ctx.font = 'bold 12px Inter, sans-serif';
      const textMetrics = ctx.measureText(displayText);
      const pillW = Math.max(textMetrics.width + 18, 80);
      const pillH = 22;

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = isSelected ? '#1d4ed8' : (status === 'fijado' ? '#10b981' : '#94a3b8');
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(midX - pillW / 2, midY - pillH / 2, pillW, pillH, 5);
      } else {
        ctx.rect(midX - pillW / 2, midY - pillH / 2, pillW, pillH);
      }
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = dimColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(displayText, midX, midY + 0.5);

      // Hit-box para clic / toque sobre el texto de la cota
      state.planDimensionHitBoxes.push({
        wallId: w.id,
        rect: { x: midX - pillW / 2, y: midY - pillH / 2, width: pillW, height: pillH },
        currentVal: w.realLengthMm ?? Math.round(m.geomLengthMm)
      });

      // Etiqueta del muro
      const labelX = 0.5 * (p1.x + p2.x) - snx * (thPx + 16);
      const labelY = 0.5 * (p1.y + p2.y) - sny * (thPx + 16);
      ctx.fillStyle = '#475569';
      ctx.font = '600 11px Inter, sans-serif';
      ctx.fillText(w.label, labelX, labelY);

      ctx.restore();

      // Botón sutil de Elevación en capa superior
      if (midX > -100 && midX < W + 100 && midY > -50 && midY < H + 50) {
        overlayControlsHtml.push(`
          <button
            class="cad-elev-tag"
            style="position:absolute; left:${(midX + pillW/2 + 20).toFixed(1)}px; top:${midY.toFixed(1)}px; transform:translate(-50%, -50%); pointer-events:auto;"
            onclick="App.openWallElevation('${w.id}')"
            title="Abrir Elevación de ${escapeHtml(w.label)}"
          >
            + Elev
          </button>
        `);
      }

      // =====================================================================
      // COTAS DE POSICIONAMIENTO CUANDO UN MURO EXTRA NACE DESDE OTRO MURO
      // =====================================================================
      const att = G.detectWallHostAttachment(c, w);
      if (att) {
        const hostW = (c.walls || []).find((hw) => hw.id === att.hostWallId);
        if (hostW) {
          const pH1 = worldToScreenPlan(att.hostStartPoint.x, att.hostStartPoint.y);
          const pJoin = worldToScreenPlan(att.joinPoint.x, att.joinPoint.y);
          const pH2 = worldToScreenPlan(att.hostEndPoint.x, att.hostEndPoint.y);

          const hDx = pH2.x - pH1.x;
          const hDy = pH2.y - pH1.y;
          const hLen = Math.max(Math.hypot(hDx, hDy), 1);
          const htx = hDx / hLen;
          const hty = hDy / hLen;
          const hSign = (hostW.outwardNormalSign === undefined || hostW.outwardNormalSign >= 0) ? 1 : -1;
          // Colocar las cotas de posición hacia el lado interior (opuesto a la cota total del muro anfitrión)
          const bnx = hty * hSign;
          const bny = -htx * hSign;
          const bOffsetPx = 28;

          const bdA1 = { x: pH1.x + bOffsetPx * bnx, y: pH1.y + bOffsetPx * bny };
          const bdJoin = { x: pJoin.x + bOffsetPx * bnx, y: pJoin.y + bOffsetPx * bny };
          const bdB2 = { x: pH2.x + bOffsetPx * bnx, y: pH2.y + bOffsetPx * bny };

          ctx.save();
          // Anillo de anclaje en la unión sobre el muro anfitrión
          ctx.beginPath();
          ctx.arc(pJoin.x, pJoin.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#4f46e5';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();

          // Testigos para las dos cotas de posición
          ctx.strokeStyle = '#818cf8';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(pH1.x, pH1.y); ctx.lineTo(bdA1.x + 5 * bnx, bdA1.y + 5 * bny);
          ctx.moveTo(pJoin.x, pJoin.y); ctx.lineTo(bdJoin.x + 5 * bnx, bdJoin.y + 5 * bny);
          ctx.moveTo(pH2.x, pH2.y); ctx.lineTo(bdB2.x + 5 * bnx, bdB2.y + 5 * bny);
          ctx.stroke();

          // Línea de cota bilateral (Inicio->Unión y Unión->Fin)
          ctx.strokeStyle = '#4338ca';
          ctx.lineWidth = isSelected ? 2 : 1.5;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(bdA1.x, bdA1.y);
          ctx.lineTo(bdJoin.x, bdJoin.y);
          ctx.lineTo(bdB2.x, bdB2.y);
          ctx.stroke();
          ctx.setLineDash([]);

          // Ticks a 45° en los 3 puntos (Inicio, Unión, Fin)
          const bTickVx = (htx * 0.7071 - hty * 0.7071) * 6;
          const bTickVy = (htx * 0.7071 + hty * 0.7071) * 6;
          ctx.lineWidth = 2;
          ctx.beginPath();
          for (const bPt of [bdA1, bdJoin, bdB2]) {
            ctx.moveTo(bPt.x - bTickVx, bPt.y - bTickVy);
            ctx.lineTo(bPt.x + bTickVx, bPt.y + bTickVy);
          }
          ctx.stroke();

          // Pastilla 1: Offset desde el inicio del muro anfitrión
          const drawBranchPill = (ptA, ptB, valMm, fromEnd) => {
            const mx = 0.5 * (ptA.x + ptB.x);
            const my = 0.5 * (ptA.y + ptB.y);
            const txt = `${Math.round(valMm)} mm`;
            ctx.font = 'bold 11px Inter, sans-serif';
            const pw = Math.max(ctx.measureText(txt).width + 14, 64);
            const ph = 20;
            ctx.fillStyle = isSelected ? '#eef2ff' : '#ffffff';
            ctx.strokeStyle = '#4f46e5';
            ctx.lineWidth = isSelected ? 1.8 : 1.2;
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') {
              ctx.roundRect(mx - pw / 2, my - ph / 2, pw, ph, 4);
            } else {
              ctx.rect(mx - pw / 2, my - ph / 2, pw, ph);
            }
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#3730a3';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(txt, mx, my + 0.5);

            state.planDimensionHitBoxes.push({
              kind: 'BRANCH_OFFSET',
              wallId: w.id,
              fromEnd,
              rect: { x: mx - pw / 2, y: my - ph / 2, width: pw, height: ph },
              currentVal: Math.round(valMm)
            });
          };

          drawBranchPill(bdA1, bdJoin, att.offsetFromStartMm, 'START');
          drawBranchPill(bdJoin, bdB2, att.offsetFromEndMm, 'END');
          ctx.restore();
        }
      }
    }

    overlayLayer.innerHTML = overlayControlsHtml.join('');

    // 3a. Guías magnéticas ortogonales al arrastrar nodo final en modo SELECT
    if (state.draggingPlanNode) {
      const drag = state.draggingPlanNode;
      const pDrag = worldToScreenPlan(drag.lastX, drag.lastY);
      ctx.save();

      // Líneas guía ortogonales hacia muros paralelos
      if (drag.snapped && drag.guides && drag.guides.length > 0) {
        for (const g of drag.guides) {
          if (g.kind === 'ORTHO_ALIGN' && g.alignPt) {
            const pAlign = worldToScreenPlan(g.alignPt.x, g.alignPt.y);
            ctx.beginPath();
            ctx.setLineDash([6, 4]);
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#10b981';
            ctx.moveTo(pDrag.x, pDrag.y);
            ctx.lineTo(pAlign.x, pAlign.y);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.beginPath();
            ctx.arc(pAlign.x, pAlign.y, 5, 0, Math.PI * 2);
            ctx.fillStyle = '#10b981';
            ctx.fill();
          }
        }
      }

      // Halo activo en el nodo arrastrado
      ctx.beginPath();
      ctx.arc(pDrag.x, pDrag.y, 12, 0, Math.PI * 2);
      ctx.fillStyle = drag.snapped ? 'rgba(16, 185, 129, 0.28)' : 'rgba(37, 99, 235, 0.22)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = drag.snapped ? '#059669' : '#1d4ed8';
      ctx.stroke();

      // Etiqueta flotante con longitud actual y referencia de anclaje
      const equalGuide = (drag.guides || []).find((g) => g.kind === 'EQUAL_LENGTH');
      const refLabel = equalGuide
        ? `🧲 ${drag.lengthMm} mm (= ${equalGuide.refLabel})`
        : (drag.snapped && drag.guides.length ? `🧲 ${drag.lengthMm} mm (⊥ ${drag.guides[0].refLabel})` : `${drag.lengthMm} mm`);
      ctx.font = 'bold 12px Inter, sans-serif';
      const tw = ctx.measureText(refLabel).width + 16;
      ctx.fillStyle = drag.snapped ? '#065f46' : '#1e3a8a';
      ctx.fillRect(pDrag.x + 14, pDrag.y - 28, tw, 24);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(refLabel, pDrag.x + 22, pDrag.y - 16);
      ctx.restore();
    }

    // 3b. Previsualización magnética cuando el cursor está sobre un muro existente antes de iniciar trazo
    if (state.hoverWallSnapPreview && !state.drawingStartWorld && (state.planTool === 'WALL' || state.planTool === 'CHAINED')) {
      const sp = state.hoverWallSnapPreview;
      const pSnap = worldToScreenPlan(sp.x, sp.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(pSnap.x, pSnap.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(79, 70, 229, 0.25)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#4f46e5';
      ctx.stroke();

      const tag = sp.anchorEnd === 'START'
        ? `📍 Nace en inicio del muro (${sp.hostWallLabel})`
        : (sp.anchorEnd === 'END'
            ? `📍 Nace en final del muro (${sp.hostWallLabel})`
            : `📍 Nace en ${sp.hostWallLabel}: ${sp.offsetFromStartMm} mm | ${sp.offsetFromEndMm} mm`);
      ctx.font = 'bold 11.5px Inter, sans-serif';
      const tw = ctx.measureText(tag).width + 16;
      ctx.fillStyle = '#312e81';
      ctx.fillRect(pSnap.x + 12, pSnap.y - 26, tw, 22);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, pSnap.x + 20, pSnap.y - 15);
      ctx.restore();
    }

    // 4. Previsualización de Muros Encadenados
    if (state.planTool === 'CHAINED' && state.chainedPoints && state.chainedPoints.length > 0) {
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#2563eb';
      for (let i = 0; i < state.chainedPoints.length - 1; i++) {
        const pA = worldToScreenPlan(state.chainedPoints[i].x, state.chainedPoints[i].y);
        const pB = worldToScreenPlan(state.chainedPoints[i + 1].x, state.chainedPoints[i + 1].y);
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
      }
      if (state.drawingPreviewWorld) {
        const last = state.chainedPoints[state.chainedPoints.length - 1];
        const pA = worldToScreenPlan(last.x, last.y);
        const pB = worldToScreenPlan(state.drawingPreviewWorld.x, state.drawingPreviewWorld.y);
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      for (let i = 0; i < state.chainedPoints.length; i++) {
        const pt = worldToScreenPlan(state.chainedPoints[i].x, state.chainedPoints[i].y);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#2563eb';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.fillStyle = '#1e3a8a';
        ctx.font = 'bold 11px Inter, sans-serif';
        ctx.fillText(`P${i + 1}`, pt.x + 8, pt.y - 8);
      }
      ctx.restore();
    }

    // 5. Previsualización de Mano Alzada
    if (state.planTool === 'FREEHAND' && state.freehandRawPoints && state.freehandRawPoints.length > 0) {
      ctx.save();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#2563eb';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      const p0 = worldToScreenPlan(state.freehandRawPoints[0].x, state.freehandRawPoints[0].y);
      ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < state.freehandRawPoints.length; i++) {
        const pt = worldToScreenPlan(state.freehandRawPoints[i].x, state.freehandRawPoints[i].y);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 6. Previsualización de trazo individual en curso (WALL, SARDINEL)
    if (state.drawingStartWorld && state.drawingPreviewWorld && state.planTool !== 'CHAINED' && state.planTool !== 'POLLO' && state.planTool !== 'GAP') {
      const p0 = worldToScreenPlan(state.drawingStartWorld.x, state.drawingStartWorld.y);
      const p1 = worldToScreenPlan(state.drawingPreviewWorld.x, state.drawingPreviewWorld.y);
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#2563eb';
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const provM = ((state.drawingPreviewWorld.lengthMm || 0) / 1000).toFixed(2);
      ctx.fillStyle = '#1d4ed8';
      ctx.font = 'bold 13px Inter, sans-serif';
      ctx.fillText(`~${provM} m (Provisional) · ${state.drawingPreviewWorld.angleDeg || 0}°`, p1.x + 12, p1.y - 10);
      ctx.restore();
    }

    // 7. Previsualización de Base de Concreto Poligonal en curso
    if (state.planTool === 'POLLO' && state.polloPoints && state.polloPoints.length > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      const prevPts = state.polloPoints.map((pt) => worldToScreenPlan(pt.x, pt.y));
      if (state.drawingPreviewWorld) {
        prevPts.push(worldToScreenPlan(state.drawingPreviewWorld.x, state.drawingPreviewWorld.y));
      }
      ctx.beginPath();
      ctx.moveTo(prevPts[0].x, prevPts[0].y);
      for (let i = 1; i < prevPts.length; i++) ctx.lineTo(prevPts[i].x, prevPts[i].y);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < state.polloPoints.length; i++) {
        const pt = worldToScreenPlan(state.polloPoints[i].x, state.polloPoints[i].y);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#10b981';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 8. Previsualización de Separación / Hueco en curso
    if (state.planTool === 'GAP' && state.gapStartNode) {
      const pA = worldToScreenPlan(state.gapStartNode.x, state.gapStartNode.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(pA.x, pA.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (state.drawingPreviewWorld) {
        const pB = worldToScreenPlan(state.drawingPreviewWorld.x, state.drawingPreviewWorld.y);
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
        const distProv = Math.round(Math.hypot(state.drawingPreviewWorld.x - state.gapStartNode.x, state.drawingPreviewWorld.y - state.gapStartNode.y));
        ctx.fillStyle = '#b45309';
        ctx.font = 'bold 12px Inter, sans-serif';
        ctx.fillText(`Hueco: ~${distProv} mm`, pB.x + 12, pB.y - 10);
      }
      ctx.restore();
    }
  }

  function drawMetricGrid(ctx, W, H, cam) {
    const stepMm = cam.scale > 0.18 ? 200 : (cam.scale > 0.07 ? 500 : 1000);
    const stepPx = stepMm * cam.scale;
    if (stepPx < 14) return;
    ctx.save();
    ctx.strokeStyle = '#f1f5f9';
    ctx.lineWidth = 1;
    const startX = cam.x % stepPx;
    for (let x = startX; x < W; x += stepPx) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    const startY = cam.y % stepPx;
    for (let y = startY; y < H; y += stepPx) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function selectWallFromOverlay(wallId) {
    state.activeWallId = wallId;
    state.selectedEntity = { kind: 'WALL', id: wallId };
    renderAll();
  }

  function hitTestPlanDimension(sx, sy) {
    for (const item of (state.planDimensionHitBoxes || [])) {
      const r = item.rect;
      if (sx >= r.x - 6 && sx <= r.x + r.width + 6 && sy >= r.y - 6 && sy <= r.y + r.height + 6) {
        return item;
      }
    }
    return null;
  }

  function openInlineDimensionEditor(wallId, screenX, screenY) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    state.activeWallId = wallId;
    state.selectedEntity = { kind: 'WALL', id: wallId };
    renderPlanInspector();

    const overlayLayer = document.getElementById('wallOverlaysLayer');
    if (!overlayLayer) return;

    cancelInlineDimension();

    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const currentVal = w.realLengthMm ?? Math.round(m.geomLengthMm);

    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.id = 'inlineDimEditor';
    input.className = 'inline-dim-editor';
    input.value = currentVal;
    input.style.left = `${screenX}px`;
    input.style.top = `${screenY}px`;
    input.placeholder = `${Math.round(m.geomLengthMm)} mm`;

    let committed = false;
    const commit = () => {
      if (committed) return;
      committed = true;
      const raw = input.value;
      const evaluated = G.evaluateSafeArithmetic(raw, null);
      input.remove();
      if (Number.isFinite(evaluated) && evaluated > 0) {
        applyWallRealLengthFromInput(wallId, evaluated, true);
      }
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        committed = true;
        input.remove();
      }
    });

    input.addEventListener('blur', () => {
      commit();
    });

    overlayLayer.appendChild(input);
    setTimeout(() => {
      input.focus();
      input.select();
    }, 20);
  }

  function cancelInlineDimension() {
    const old = document.getElementById('inlineDimEditor');
    if (old) old.remove();
  }

  function openInlineBranchOffsetEditor(wallId, fromEnd, screenX, screenY, currentVal) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    state.activeWallId = wallId;
    state.selectedEntity = { kind: 'WALL', id: wallId };
    renderPlanInspector();

    const overlayLayer = document.getElementById('wallOverlaysLayer');
    if (!overlayLayer) return;

    cancelInlineDimension();

    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = 'decimal';
    input.id = 'inlineDimEditor';
    input.className = 'inline-dim-editor';
    input.value = currentVal;
    input.style.left = `${screenX}px`;
    input.style.top = `${screenY}px`;
    input.style.borderColor = '#4f46e5';

    let committed = false;
    const commit = () => {
      if (committed) return;
      committed = true;
      const raw = input.value;
      const evaluated = G.evaluateSafeArithmetic(raw, null);
      input.remove();
      if (Number.isFinite(evaluated) && evaluated >= 0) {
        applyBranchedWallOffset(wallId, evaluated, fromEnd);
      }
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        committed = true;
        input.remove();
      }
    });

    input.addEventListener('blur', () => {
      commit();
    });

    overlayLayer.appendChild(input);
    setTimeout(() => {
      input.focus();
      input.select();
    }, 20);
  }

  function applyBranchedWallOffset(wallId, rawValue, fromEnd = 'START') {
    const c = getActivePlanConcept();
    if (!c) return;
    const evaluated = G.evaluateSafeArithmetic(rawValue, null);
    if (!Number.isFinite(evaluated) || evaluated < 0) return;

    try {
      pushUndoSnapshot();
      const res = G.repositionBranchedWallOnHost(c, wallId, evaluated, fromEnd);
      G.autoOrientWallNormals(c);
      state.activeWallId = wallId;
      state.selectedEntity = { kind: 'WALL', id: wallId };
      saveCurrentProject(false);
      renderAll();
      if (res && res.attachment) {
        showToastNotification(`Posición exacta sobre ${res.attachment.hostWallLabel}: ${res.attachment.offsetFromStartMm} mm / ${res.attachment.offsetFromEndMm} mm.`);
      }
    } catch (err) {
      alert(err.message);
    }
  }

  function deleteSelectedWall(wallId) {
    const c = getActivePlanConcept();
    if (!c) return;
    const targetId = wallId || (state.selectedEntity && state.selectedEntity.kind === 'WALL' ? state.selectedEntity.id : state.activeWallId);
    const w = (c.walls || []).find((item) => item.id === targetId);
    if (!w) return;

    if (w.elements && w.elements.length > 0) {
      const ok = confirm(`El muro ${w.label} contiene ${w.elements.length} instalación(es) (contactos, salidas o vanos). ¿Confirma que desea eliminarlo?`);
      if (!ok) return;
    }

    pushUndoSnapshot();
    G.deleteWallAndCleanTopology(c, targetId);
    G.autoOrientWallNormals(c);
    state.activeWallId = (c.walls && c.walls[0]) ? c.walls[0].id : null;
    state.selectedEntity = state.activeWallId ? { kind: 'WALL', id: state.activeWallId } : null;
    saveCurrentProject(false);
    renderAll();
  }

  function clearCurrentRoomPlan() {
    const c = getActivePlanConcept();
    if (!c) return;
    const ok = confirm(`¿Desea limpiar todos los muros, cotas y elementos del ambiente "${c.name}" para comenzar un nuevo boceto desde cero?\n\nLos demás conceptos y el proyecto se conservarán intactos. Podrá deshacer esta acción con el botón Deshacer.`);
    if (!ok) return;

    pushUndoSnapshot();
    c.vertices = [];
    c.walls = [];
    c.separations = [];
    c.concreteBases = [];
    c.isClosedLoop = false;
    state.selectedEntity = null;
    state.activeWallId = null;
    cancelCurrentDrawing();
    saveCurrentProject(false);
    renderAll();
  }

  function applyWallRealLengthFromInput(wallId, rawValue, allowUnlock = false) {
    const c = getActivePlanConcept();
    if (!c) return;
    const evaluated = G.evaluateSafeArithmetic(rawValue, null);
    if (!evaluated || evaluated <= 0) return;
    const val = evaluated;
    pushUndoSnapshot();
    const w = (c.walls || []).find((item) => item.id === wallId);
    const forceUnlock = allowUnlock || (w && w.status === 'fijado' && confirm(`El muro ${w.label} ya está FIJADO en ${w.realLengthMm} mm. ¿Autoriza desbloquearlo para actualizar su cota a ${val} mm?`));
    const res = G.progressiveFixWallLength(c, wallId, val, null, forceUnlock);
    G.autoOrientWallNormals(c);
    state.activeWallId = wallId;
    state.selectedEntity = { kind: 'WALL', id: wallId };
    saveCurrentProject(false);
    renderAll();
    if (res.status === 'conflicto' && res.conflict) {
      alert(res.conflict.message);
    }
  }

  // ==========================================================================
  // 5. ELEVACIÓN DE CADA MURO, DRAG & DROP Y 4 REFERENCIAS VISIBLES
  // ==========================================================================

  function selectElevationWall(wallId) {
    state.activeWallId = wallId;
    const c = getActivePlanConcept();
    if (c) {
      const w = (c.walls || []).find((item) => item.id === wallId);
      if (w && w.elements && w.elements.length > 0) {
        state.selectedEntity = { kind: 'ELEMENT', id: w.elements[0].id };
      } else {
        state.selectedEntity = null;
      }
    }
    fitElevationToScreen();
    renderAll();
  }

  function stepElevationWall(delta) {
    const c = getActivePlanConcept();
    if (!c || !c.walls || !c.walls.length) return;
    const idx = c.walls.findIndex((w) => w.id === state.activeWallId);
    const nextIdx = ((idx + delta) % c.walls.length + c.walls.length) % c.walls.length;
    selectElevationWall(c.walls[nextIdx].id);
  }

  function updateElevationWallHeight(rawVal) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId);
    if (!w) return;
    const H = G.evaluateSafeArithmetic(rawVal, null);
    if (!Number.isFinite(H) || H <= 0) return;
    pushUndoSnapshot();
    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);

    w.heightMm = H;
    w.heightMode = (H !== (state.project.predominantHeightMm || 2600)) ? 'OVERRIDE' : 'INHERITED';
    const pts = G.ensureWallTopControlPoints(w, H, L);
    for (const pt of pts) {
      pt.heightMm = Number(H.toFixed(1));
    }
    G.syncWallElementsWithTopProfile(w, L, H);
    saveCurrentProject(false);
    fitElevationToScreen();
    renderAll();
  }

  function addElevationTopControlPoint() {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) return;
    pushUndoSnapshot();
    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
    const pts = G.addWallTopControlPoint(w, L, H);
    saveCurrentProject(false);
    renderAll();
    showToastNotification(`Punto de control superior agregado (${pts.length} puntos activos).`);
  }

  function removeElevationTopControlPoint(index = null) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) return;
    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
    const pts = G.ensureWallTopControlPoints(w, H, L);
    if (pts.length <= 2) {
      showToastNotification('El muro conserva al menos sus 2 puntos de control extremos (Izquierdo y Derecho).');
      return;
    }
    pushUndoSnapshot();
    const res = G.removeWallTopControlPoint(w, index, L, H);
    saveCurrentProject(false);
    renderAll();
    if (res.removed) {
      showToastNotification(`Punto de control quitado (${res.points.length} puntos activos).`);
    }
  }

  function resetElevationTopControlPoints() {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) return;
    pushUndoSnapshot();
    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
    G.resetWallTopControlPointsToThree(w, L, H);
    saveCurrentProject(false);
    renderAll();
    showToastNotification('Restaurados 3 puntos de control superiores base.');
  }

  function updateElevationTopControlPoint(index, field, rawVal) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) return;
    const val = G.evaluateSafeArithmetic(rawVal, null);
    if (!Number.isFinite(val) || val < 0) return;

    pushUndoSnapshot();
    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
    const newU = field === 'uMm' ? val : null;
    const newH = field === 'heightMm' ? val : null;
    G.updateWallTopControlPoint(w, Number(index), newU, newH, L, H);
    saveCurrentProject(false);
    renderAll();
  }

  function zoomElevation(factor, centerX, centerY) {
    const cv = document.getElementById('elevationCanvas');
    if (!cv) return;
    const cx = centerX !== undefined ? centerX : cv.width * 0.5;
    const cy = centerY !== undefined ? centerY : cv.height * 0.5;
    const uBefore = (cx - state.elevCam.x) / state.elevCam.scale;
    const vBefore = (state.elevCam.y - cy) / state.elevCam.scale;
    state.elevCam.scale = Math.min(Math.max(state.elevCam.scale * factor, 0.02), 0.95);
    state.elevCam.x = cx - uBefore * state.elevCam.scale;
    state.elevCam.y = cy + vBefore * state.elevCam.scale;
    renderElevationCanvas();
  }

  function fitElevationToScreen() {
    const c = getActivePlanConcept();
    const cv = document.getElementById('elevationCanvas');
    if (!c || !cv || cv.width < 50) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) return;
    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = G.getWallMaxHeight(w, Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600), L);
    const pad = 110;
    const sc = Math.min((cv.width - pad * 2) / L, (cv.height - pad * 2) / H, 0.35);
    state.elevCam.scale = Math.max(sc, 0.04);
    state.elevCam.x = (cv.width - L * state.elevCam.scale) * 0.5;
    state.elevCam.y = cv.height - (cv.height - H * state.elevCam.scale) * 0.5;
    renderElevationCanvas();
  }

  function onPaletteDragStart(event, category, subType) {
    event.dataTransfer.setData('text/plain', JSON.stringify({ category, subType }));
  }

  function onElevationCanvasDrop(event) {
    event.preventDefault();
    try {
      const data = JSON.parse(event.dataTransfer.getData('text/plain'));
      const rect = document.getElementById('elevationCanvas').getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const uMm = Math.round((sx - state.elevCam.x) / state.elevCam.scale);
      const vMm = Math.round((state.elevCam.y - sy) / state.elevCam.scale);
      insertElevationElement(data.category, data.subType, uMm, vMm);
    } catch (_) {}
  }

  function insertElevationElement(category, subType, customLeftMm, customFloorMm) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) return;
    pushUndoSnapshot();
    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
    G.ensureWallTopControlPoints(w, H, L);

    const groupKey = category === 'ELECTRICAL' ? 'electrical' : (category === 'PLUMBING' ? 'plumbing' : 'openings');
    const preset = (G.CEREBRO_PRESETS[groupKey] || {})[subType] || {
      label: subType,
      widthMm: 70,
      heightMm: 115,
      defaultHeightNptMm: 1100,
      provenance: 'DEFAULT_PRESET'
    };

    const isOpening = category === 'WINDOW' || category === 'OPENING' || subType === 'VENTANA_ESTANDAR' || subType === 'VANO_PASO' || subType === 'PUERTA_MURO';
    const ew = Number(preset.widthMm ?? (isOpening ? 900 : 70));
    const eh = Number(preset.heightMm ?? (isOpening ? 2100 : 115));

    let refs;
    if (isOpening) {
      // Para puertas y ventanas: distLeftMm es inicio izquierdo del vano, distFloorMm es inicio inferior (antepecho/piso)
      const uStart = customLeftMm !== undefined
        ? Math.max(0, Math.min(Math.max(0, L - ew), Math.round(customLeftMm - ew * 0.5)))
        : Math.max(0, Math.round((L - ew) * 0.5));
      const defaultSill = (subType === 'VANO_PASO' || subType === 'PUERTA_MURO') ? 0 : Number(preset.sillHeightMm ?? 900);
      const hAtMid = G.getWallHeightAtU(w, uStart + ew * 0.5, H, L);
      const vStart = customFloorMm !== undefined
        ? Math.max(0, Math.min(Math.max(0, hAtMid - eh), Math.round(customFloorMm - eh * 0.5)))
        : defaultSill;
      refs = G.computeOpeningFourReferences(L, hAtMid, ew, eh, uStart, null, vStart, null);
    } else {
      const uLeft = customLeftMm !== undefined ? Math.max(0, Math.min(L, customLeftMm)) : Math.round(L * 0.5);
      const hAtU = G.getWallHeightAtU(w, uLeft, H, L);
      const vFloor = customFloorMm !== undefined ? Math.max(0, Math.min(hAtU, customFloorMm)) : Number(preset.defaultHeightNptMm || 1100);
      refs = G.computeFourReferences(L, hAtU, uLeft, null, vFloor, null);
    }

    w.elements = w.elements || [];
    const prefix = category === 'ELECTRICAL' ? 'E' : (category === 'PLUMBING' ? 'H' : (subType === 'PUERTA_MURO' ? 'P' : 'V'));
    const count = w.elements.filter((e) => e.category === category || (isOpening && G.isOpeningElement(e))).length + 1;

    const newEl = {
      id: G.newId('el'),
      code: `${prefix}${String(count).padStart(2, '0')}`,
      category,
      subType,
      label: preset.label,
      isSet: Boolean(preset.isSet),
      separationAfAcMm: preset.separationAfAcMm ?? 200,
      hotOffsetUMm: preset.hotOffsetUMm ?? -100,
      hotOffsetVMm: preset.hotOffsetVMm ?? 50,
      coldOffsetUMm: preset.coldOffsetUMm ?? 100,
      coldOffsetVMm: preset.coldOffsetVMm ?? 50,
      drainDiameterMm: preset.drainDiameterMm ?? 50,
      supplyDiameterMm: preset.supplyDiameterMm ?? 13,
      diameterMm: preset.diameterMm ?? 25,
      widthMm: ew,
      heightMm: eh,
      gfci: Boolean(preset.gfci),
      provenance: 'DEFAULT_PRESET',
      references: refs
    };

    w.elements.push(newEl);
    state.selectedEntity = { kind: 'ELEMENT', id: newEl.id };
    saveCurrentProject(false);
    renderAll();
  }

  function onElevPointerDown(e) {
    if (state.isPinching || (Date.now() - (state.lastPinchTime || 0) < 400)) {
      return;
    }

    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) return;
    const rect = e.target.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const uMm = (sx - state.elevCam.x) / state.elevCam.scale;
    const vMm = (state.elevCam.y - sy) / state.elevCam.scale;

    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
    const topPts = G.ensureWallTopControlPoints(w, H, L);

    // 1. Verificar si tocó alguno de los Puntos de Control Superiores de altura del muro
    for (let i = 0; i < topPts.length; i++) {
      const pt = topPts[i];
      const px = state.elevCam.x + Number(pt.uMm) * state.elevCam.scale;
      const py = state.elevCam.y - Number(pt.heightMm) * state.elevCam.scale;
      if (Math.hypot(sx - px, sy - py) <= 18) {
        pushUndoSnapshot();
        state.draggingElevTopPointIdx = i;
        renderAll();
        return;
      }
    }

    // 2. Buscar si tocó algún dispositivo o puerta/ventana para arrastrarlo o seleccionarlo
    for (const el of (w.elements || [])) {
      const isOp = G.isOpeningElement(el);
      if (isOp) {
        G.normalizeOpeningReferences(el, L, G.getWallHeightAtU(w, Number(el.references?.distLeftMm || 0) + Number(el.widthMm || 900) * 0.5, H, L));
        const r = el.references || {};
        const uStart = Number(r.distLeftMm || 0);
        const vStart = Number(r.distFloorMm || 0);
        const ew = Number(el.widthMm || 900);
        const eh = Number(el.heightMm || 2100);
        if (uMm >= uStart - 80 && uMm <= uStart + ew + 80 && vMm >= vStart - 80 && vMm <= vStart + eh + 80) {
          pushUndoSnapshot();
          state.selectedEntity = { kind: 'ELEMENT', id: el.id };
          state.draggingElevElementId = el.id;
          state.dragElevOffset = { du: uMm - uStart, dv: vMm - vStart };
          if (e.target && typeof e.target.setPointerCapture === 'function' && e.pointerId !== undefined) {
            try { e.target.setPointerCapture(e.pointerId); } catch (_) {}
          }
          renderAll();
          return;
        }
      } else {
        const r = el.references || {};
        const ex = Number(r.distLeftMm || 0);
        const ey = Number(r.distFloorMm || 0);
        const minTouchMm = 26 / Math.max(state.elevCam.scale, 0.01);
        const hw = Math.max(Number(el.widthMm || 80) * 0.6, 120, minTouchMm);
        const hh = Math.max(Number(el.heightMm || 115) * 0.6, 120, minTouchMm);
        if (Math.abs(uMm - ex) <= hw && Math.abs(vMm - ey) <= hh) {
          pushUndoSnapshot();
          state.selectedEntity = { kind: 'ELEMENT', id: el.id };
          state.draggingElevElementId = el.id;
          state.dragElevOffset = { du: 0, dv: 0 };
          if (e.target && typeof e.target.setPointerCapture === 'function' && e.pointerId !== undefined) {
            try { e.target.setPointerCapture(e.pointerId); } catch (_) {}
          }
          renderAll();
          return;
        }
      }
    }
  }

  function onElevPointerMove(e) {
    if (state.draggingElevTopPointIdx === null && !state.draggingElevElementId) return;
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) return;

    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);

    const rect = e.target.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // 1. Arrastre de Punto de Control Superior de Altura
    if (state.draggingElevTopPointIdx !== null) {
      const idx = state.draggingElevTopPointIdx;
      const pts = G.ensureWallTopControlPoints(w, H, L);
      const rawU = (sx - state.elevCam.x) / state.elevCam.scale;
      const rawH = (state.elevCam.y - sy) / state.elevCam.scale;
      const newH = Math.round(Math.max(300, Math.min(8000, rawH)) / 5) * 5;
      let newU = null;
      if (idx > 0 && idx < pts.length - 1) {
        const minU = Number(pts[idx - 1].uMm) + 40;
        const maxU = Number(pts[idx + 1].uMm) - 40;
        newU = Math.round(Math.max(minU, Math.min(maxU, rawU)) / 5) * 5;
      }
      G.updateWallTopControlPoint(w, idx, newU, newH, L, H);
      renderElevationCanvas();
      renderElevationInspector();
      return;
    }

    // 2. Arrastre de Dispositivo o Puerta/Ventana
    const el = (w.elements || []).find((item) => item.id === state.draggingElevElementId);
    if (!el) return;

    const rawU = (sx - state.elevCam.x) / state.elevCam.scale;
    const rawV = (state.elevCam.y - sy) / state.elevCam.scale;

    if (G.isOpeningElement(el)) {
      const ew = Number(el.widthMm || 900);
      const eh = Number(el.heightMm || 2100);
      const du = state.dragElevOffset ? state.dragElevOffset.du : ew * 0.5;
      const dv = state.dragElevOffset ? state.dragElevOffset.dv : eh * 0.5;
      const uStart = Math.round(Math.max(0, Math.min(Math.max(0, L - ew), rawU - du)) / 5) * 5;
      const hAtMid = G.getWallHeightAtU(w, uStart + ew * 0.5, H, L);
      const vStart = Math.round(Math.max(0, Math.min(Math.max(0, hAtMid - eh), rawV - dv)) / 5) * 5;
      el.references = G.computeOpeningFourReferences(L, hAtMid, ew, eh, uStart, null, vStart, null);
    } else {
      const uLeft = Math.round(Math.max(0, Math.min(L, rawU)) / 5) * 5;
      const hAtU = G.getWallHeightAtU(w, uLeft, H, L);
      const vFloor = Math.round(Math.max(0, Math.min(hAtU, rawV)) / 5) * 5;
      el.references = G.computeFourReferences(L, hAtU, uLeft, null, vFloor, null);
    }

    renderElevationCanvas();
    renderElevationInspector();
  }

  function onElevPointerUp() {
    if (state.draggingElevTopPointIdx !== null || state.draggingElevElementId) {
      state.draggingElevTopPointIdx = null;
      state.draggingElevElementId = null;
      state.dragElevOffset = null;
      saveCurrentProject(false);
    }
  }

  function drawElevDimensionTick(ctx, px, py) {
    ctx.beginPath();
    ctx.moveTo(px - 5, py + 5);
    ctx.lineTo(px + 5, py - 5);
    ctx.stroke();
  }

  function renderElevationCanvas() {
    const cv = document.getElementById('elevationCanvas');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, Hc = cv.height;
    ctx.clearRect(0, 0, W, Hc);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, Hc);
    drawMetricGrid(ctx, W, Hc, state.elevCam);

    const c = getActivePlanConcept();
    if (!c || !c.walls || !c.walls.length) return;
    const w = c.walls.find((item) => item.id === state.activeWallId) || c.walls[0];
    if (!w) return;

    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
    const topPts = G.ensureWallTopControlPoints(w, H, L);
    const maxH = G.getWallMaxHeight(w, H, L);

    document.getElementById('elevHeaderTitle').textContent = `Elevación Frontal: ${w.label} (${w.code})`;
    document.getElementById('elevWallWidthLabel').textContent = `${L.toFixed(1)} mm`;
    const hInp = document.getElementById('elevWallHeightInput');
    if (document.activeElement !== hInp) hInp.value = Math.round(maxH);

    const x0 = state.elevCam.x;
    const y0 = state.elevCam.y;
    const ww = L * state.elevCam.scale;
    const whMax = maxH * state.elevCam.scale;

    // 1. Paramento frontal poligonal del muro según Puntos de Control Superiores
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    for (const pt of topPts) {
      const px = x0 + Number(pt.uMm) * state.elevCam.scale;
      const py = y0 - Number(pt.heightMm) * state.elevCam.scale;
      ctx.lineTo(px, py);
    }
    ctx.lineTo(x0 + ww, y0);
    ctx.closePath();
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Línea de piso terminado NPT = 0
    ctx.strokeStyle = '#047857';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x0 - 40, y0);
    ctx.lineTo(x0 + ww + 40, y0);
    ctx.stroke();
    ctx.fillStyle = '#047857';
    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.fillText('PISO TERMINADO (NPT = 0 mm)', x0, y0 + 20);

    // 2. Dibujar Puntos de Control Superiores interactivos (arrastrables y con altura exacta)
    for (let i = 0; i < topPts.length; i++) {
      const pt = topPts[i];
      const px = x0 + Number(pt.uMm) * state.elevCam.scale;
      const py = y0 - Number(pt.heightMm) * state.elevCam.scale;
      const isEnd = (i === 0 || i === topPts.length - 1);
      const isDragging = state.draggingElevTopPointIdx === i;

      // Guía vertical punteada para puntos intermedios o con desnivel
      ctx.save();
      ctx.setLineDash([3, 4]);
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, y0);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.restore();

      // Nodo circular del punto de control superior
      ctx.beginPath();
      ctx.arc(px, py, isDragging ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = isEnd ? '#1d4ed8' : '#d97706';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // Etiqueta del punto de control con su altura exacta
      const tagText = `${pt.label}: H=${Math.round(pt.heightMm)} mm` + (!isEnd ? ` (X=${Math.round(pt.uMm)})` : '');
      ctx.font = 'bold 11px Inter, sans-serif';
      const tw = ctx.measureText(tagText).width + 12;
      const th = 20;
      const tx = Math.max(8, Math.min(W - tw - 8, px - tw * 0.5));
      const ty = py - 26;

      ctx.fillStyle = isEnd ? '#eff6ff' : '#fef3c7';
      ctx.strokeStyle = isEnd ? '#1d4ed8' : '#d97706';
      ctx.lineWidth = 1.5;
      ctx.fillRect(tx, ty, tw, th);
      ctx.strokeRect(tx, ty, tw, th);

      ctx.fillStyle = isEnd ? '#1e3a8a' : '#92400e';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tagText, tx + tw * 0.5, ty + th * 0.5);
    }
    ctx.restore();

    // 3. Proyección de Pollo de concreto si está alojado en este muro
    for (const pb of (c.concreteBases || [])) {
      if (pb.hostWallId === w.id) {
        const pbh = Number(pb.heightMm || 100) * state.elevCam.scale;
        const pbl = Math.min(L, Number(pb.lengthMm || L)) * state.elevCam.scale;
        const pbu0 = Number((pb.references || {}).distLeftWallMm || 0) * state.elevCam.scale;
        ctx.save();
        ctx.fillStyle = 'rgba(100, 116, 139, 0.22)';
        ctx.strokeStyle = '#475569';
        ctx.setLineDash([5, 3]);
        ctx.fillRect(x0 + pbu0, y0 - pbh, pbl, pbh);
        ctx.strokeRect(x0 + pbu0, y0 - pbh, pbl, pbh);
        ctx.setLineDash([]);
        ctx.fillStyle = '#334155';
        ctx.font = 'bold 11px Inter, sans-serif';
        ctx.fillText(`${pb.label} (H=${pb.heightMm} mm)`, x0 + pbu0 + 8, y0 - 6);
        ctx.restore();
      }
    }

    // 4. Dispositivos e instalaciones vs Puertas y Ventanas
    for (const el of (w.elements || [])) {
      const isSelected = state.selectedEntity && state.selectedEntity.kind === 'ELEMENT' && state.selectedEntity.id === el.id;

      if (G.isOpeningElement(el)) {
        // ===================================================================
        // COMPORTAMIENTO EXCLUSIVO PARA PUERTAS Y VENTANAS:
        // Medidas y líneas rojas ligadas al INICIO y FIN de la ventana/puerta
        // en ambos sentidos (paño izquierdo, paño derecho, paño inferior, paño superior)
        // ===================================================================
        const ewMm = Number(el.widthMm || 1200);
        const ehMm = Number(el.heightMm || 1100);
        const uMidInit = Number(el.references?.distLeftMm || 0) + ewMm * 0.5;
        const hLocalInit = G.getWallHeightAtU(w, uMidInit, H, L);
        const r = G.normalizeOpeningReferences(el, L, hLocalInit);

        const uStart = Number(r.distLeftMm ?? 0);
        const uEnd = uStart + ewMm;
        const uRight = Number(r.distRightMm ?? (L - uEnd));
        const vStart = Number(r.distFloorMm ?? 0);
        const vEnd = vStart + ehMm;
        const uMid = uStart + ewMm * 0.5;
        const hAtMid = G.getWallHeightAtU(w, uMid, H, L);
        const vTop = Number(r.distTopMm ?? (hAtMid - vEnd));

        const xStart = x0 + uStart * state.elevCam.scale;
        const xEnd = x0 + uEnd * state.elevCam.scale;
        const yBottom = y0 - vStart * state.elevCam.scale;
        const yTop = y0 - vEnd * state.elevCam.scale;
        const yRoofAtMid = y0 - hAtMid * state.elevCam.scale;

        const cx = 0.5 * (xStart + xEnd);
        const cy = 0.5 * (yBottom + yTop);
        const rectW = Math.max(xEnd - xStart, 16);
        const rectH = Math.max(yBottom - yTop, 16);

        ctx.save();
        // Rectángulo del vano (Puerta o Ventana)
        const isDoorOpening = el.subType === 'PUERTA_MURO' || el.subType === 'VANO_PASO' || vStart === 0;
        ctx.fillStyle = isDoorOpening ? 'rgba(234, 88, 12, 0.14)' : 'rgba(6, 182, 212, 0.16)';
        ctx.strokeStyle = isSelected ? '#1d4ed8' : (isDoorOpening ? '#ea580c' : '#0284c7');
        ctx.lineWidth = isSelected ? 3 : 2.2;
        ctx.fillRect(xStart, yTop, rectW, rectH);
        ctx.strokeRect(xStart, yTop, rectW, rectH);

        // Las 4 líneas rojas de cota ligadas al INICIO y FIN del vano en ambos sentidos
        ctx.strokeStyle = '#dc2626';
        ctx.lineWidth = isSelected ? 2.2 : 1.8;

        // 1. Izquierda: Muro Izq (x0) -> Inicio Vano (xStart)
        if (xStart > x0 + 2) {
          ctx.beginPath();
          ctx.moveTo(x0, cy);
          ctx.lineTo(xStart, cy);
          ctx.stroke();
          drawElevDimensionTick(ctx, x0, cy);
          drawElevDimensionTick(ctx, xStart, cy);
        }

        // 2. Derecha: Fin Vano (xEnd) -> Muro Der (x0 + ww)
        if (x0 + ww > xEnd + 2) {
          ctx.beginPath();
          ctx.moveTo(xEnd, cy);
          ctx.lineTo(x0 + ww, cy);
          ctx.stroke();
          drawElevDimensionTick(ctx, xEnd, cy);
          drawElevDimensionTick(ctx, x0 + ww, cy);
        }

        // 3. Inferior: Piso (y0) -> Inicio Inferior Vano (yBottom)
        if (y0 > yBottom + 2) {
          ctx.beginPath();
          ctx.moveTo(cx, y0);
          ctx.lineTo(cx, yBottom);
          ctx.stroke();
          drawElevDimensionTick(ctx, cx, y0);
          drawElevDimensionTick(ctx, cx, yBottom);
        }

        // 4. Superior: Fin Superior Vano (yTop) -> Techo Local (yRoofAtMid)
        if (yTop > yRoofAtMid + 2) {
          ctx.beginPath();
          ctx.moveTo(cx, yTop);
          ctx.lineTo(cx, yRoofAtMid);
          ctx.stroke();
          drawElevDimensionTick(ctx, cx, yTop);
          drawElevDimensionTick(ctx, cx, yRoofAtMid);
        }

        // Textos de las 4 cotas a paños de inicio y fin
        ctx.font = 'bold 11.5px Inter, sans-serif';
        ctx.fillStyle = '#b91c1c';
        ctx.textAlign = 'center';
        if (uStart > 0) {
          ctx.fillText(`← Izq: ${uStart.toFixed(0)} mm`, 0.5 * (x0 + xStart), cy - 8);
        }
        if (uRight > 0) {
          ctx.fillText(`Der: ${uRight.toFixed(0)} mm →`, 0.5 * (xEnd + x0 + ww), cy - 8);
        }
        ctx.textAlign = 'left';
        if (vStart > 0) {
          ctx.fillText(`↓ Piso: ${vStart.toFixed(0)} mm`, cx + 8, 0.5 * (y0 + yBottom));
        } else {
          ctx.fillText(`Piso: 0 mm (NPT)`, cx + 8, yBottom - 8);
        }
        if (vTop > 0) {
          ctx.fillText(`↑ Arriba: ${vTop.toFixed(0)} mm`, cx + 8, 0.5 * (yTop + yRoofAtMid));
        }

        // Dimensiones internas del vano (Ancho × Alto) y código
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 12px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(`${el.code} (${el.provenance === 'MEASURED' ? 'MEDIDO' : 'PRESET'})`, xStart, yTop - 7);
        ctx.textAlign = 'center';
        ctx.fillStyle = isDoorOpening ? '#9a3412' : '#0369a1';
        ctx.font = 'bold 11.5px Inter, sans-serif';
        ctx.fillText(`${ewMm.toFixed(0)} × ${ehMm.toFixed(0)} mm`, cx, cy);
        ctx.restore();
        continue;
      }

      // ===================================================================
      // CONTACTOS ELÉCTRICOS Y SALIDAS HIDROSANITARIAS (4 REFERENCIAS AL CENTRO)
      // ===================================================================
      const r = el.references || {};
      const uL = Number(r.distLeftMm ?? L * 0.5);
      const uR = Number(r.distRightMm ?? (L - uL));
      const vF = Number(r.distFloorMm ?? 1100);
      const hAtEl = G.getWallHeightAtU(w, uL, H, L);
      const vT = Number(r.distTopMm ?? (hAtEl - vF));

      const cx = x0 + uL * state.elevCam.scale;
      const cy = y0 - vF * state.elevCam.scale;
      const yRoofAtEl = y0 - hAtEl * state.elevCam.scale;
      const ew = Math.max(Number(el.widthMm || 70) * state.elevCam.scale, 18);
      const eh = Math.max(Number(el.heightMm || 115) * state.elevCam.scale, 18);

      // Dibujar las 4 líneas de referencia visibles al centro (Izquierda, Derecha, Piso, Arriba)
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = isSelected ? 1.8 : 1;
      ctx.strokeStyle = isSelected ? '#1d4ed8' : '#94a3b8';
      // 1. Izquierda
      ctx.beginPath(); ctx.moveTo(x0, cy); ctx.lineTo(cx, cy); ctx.stroke();
      // 2. Derecha
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x0 + ww, cy); ctx.stroke();
      // 3. Piso
      ctx.beginPath(); ctx.moveTo(cx, y0); ctx.lineTo(cx, cy); ctx.stroke();
      // 4. Superior (al techo local interpolado)
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, yRoofAtEl); ctx.stroke();
      ctx.setLineDash([]);

      // Etiquetas de las 4 referencias
      if (isSelected || (w.elements || []).length <= 4) {
        ctx.font = 'bold 11px Inter, sans-serif';
        ctx.fillStyle = '#1e40af';
        ctx.textAlign = 'center';
        ctx.fillText(`← Izq: ${uL.toFixed(0)} mm`, 0.5 * (x0 + cx), cy - 6);
        ctx.fillText(`Der: ${uR.toFixed(0)} mm →`, 0.5 * (cx + x0 + ww), cy - 6);
        ctx.textAlign = 'left';
        ctx.fillText(`↓ Piso: ${vF.toFixed(0)} mm`, cx + 6, 0.5 * (cy + y0));
        ctx.fillText(`↑ Arriba: ${vT.toFixed(0)} mm`, cx + 6, 0.5 * (cy + yRoofAtEl));
      }

      // Símbolo gráfico según categoría
      if (el.category === 'ELECTRICAL') {
        ctx.fillStyle = '#fef2f2';
        ctx.strokeStyle = isSelected ? '#1d4ed8' : '#dc2626';
        ctx.lineWidth = isSelected ? 3 : 2;
        ctx.fillRect(cx - ew * 0.5, cy - eh * 0.5, ew, eh);
        ctx.strokeRect(cx - ew * 0.5, cy - eh * 0.5, ew, eh);
      } else if (el.category === 'PLUMBING') {
        if (el.isSet) {
          const hotX = cx + Number(el.hotOffsetUMm ?? -100) * state.elevCam.scale;
          const hotY = cy - Number(el.hotOffsetVMm ?? 50) * state.elevCam.scale;
          const coldX = cx + Number(el.coldOffsetUMm ?? 100) * state.elevCam.scale;
          const coldY = cy - Number(el.coldOffsetVMm ?? 50) * state.elevCam.scale;
          // Drenaje en el centro
          ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2);
          ctx.fillStyle = '#e2e8f0'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#0f172a'; ctx.stroke();
          // Agua caliente (Izq - Rojo)
          ctx.beginPath(); ctx.arc(hotX, hotY, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#ef4444'; ctx.fill(); ctx.stroke();
          // Agua fría (Der - Azul)
          ctx.beginPath(); ctx.arc(coldX, coldY, 7, 0, Math.PI * 2);
          ctx.fillStyle = '#2563eb'; ctx.fill(); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2);
          ctx.fillStyle = '#dbeafe'; ctx.fill();
          ctx.lineWidth = isSelected ? 3 : 2;
          ctx.strokeStyle = '#1d4ed8'; ctx.stroke();
        }
      }

      // Cruz de centro del símbolo
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx - 5, cy); ctx.lineTo(cx + 5, cy);
      ctx.moveTo(cx, cy - 5); ctx.lineTo(cx, cy + 5);
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px Inter, sans-serif';
      ctx.fillText(`${el.code} (${el.provenance === 'MEASURED' ? 'MEDIDO' : 'PRESET'})`, cx - ew * 0.5, cy - eh * 0.5 - 6);
      ctx.restore();
    }
  }

  // ==========================================================================
  // 6. PUERTAS DE INTERCOMUNICACIÓN (VISTA FRONTAL Y 9 MEDIDAS)
  // ==========================================================================

  function selectDoorConcept(conceptId) {
    state.activeConceptId = conceptId;
    syncDoorInputsFromConcept();
    renderDoorCanvas();
  }

  function syncDoorInputsFromConcept() {
    const dc = getActiveDoorConcept();
    if (!dc) return;
    const ds = dc.doorSurvey || {};
    const rw = ds.widths || {};
    const rh = ds.heights || {};
    const rt = ds.thicknesses || {};
    document.getElementById('doorWInf').value = rw.inferior ?? '';
    document.getElementById('doorWMed').value = rw.medio ?? '';
    document.getElementById('doorWSup').value = rw.superior ?? '';
    document.getElementById('doorHIzq').value = rh.izquierdo ?? '';
    document.getElementById('doorHCen').value = rh.centro ?? '';
    document.getElementById('doorHDer').value = rh.derecho ?? '';
    document.getElementById('doorTSup').value = rt.superior ?? '';
    document.getElementById('doorTMed').value = rt.medio ?? '';
    document.getElementById('doorTInf').value = rt.inferior ?? '';
    document.getElementById('doorCeilingH').value = ds.ceilingHeightMm ?? (state.project ? state.project.predominantHeightMm : 2600);
    document.getElementById('doorBaseOffset').value = ds.baseOffsetMm ?? 0;
    updateDoorComputedUI();
  }

  function onDoorInputChanged() {
    const dc = getActiveDoorConcept();
    if (!dc) return;
    dc.doorSurvey = dc.doorSurvey || {};
    const parseVal = (id) => {
      const raw = document.getElementById(id).value;
      return raw === '' ? null : Number(raw);
    };
    dc.doorSurvey.widths = {
      inferior: parseVal('doorWInf'),
      medio: parseVal('doorWMed'),
      superior: parseVal('doorWSup')
    };
    dc.doorSurvey.heights = {
      izquierdo: parseVal('doorHIzq'),
      centro: parseVal('doorHCen'),
      derecho: parseVal('doorHDer')
    };
    dc.doorSurvey.thicknesses = {
      superior: parseVal('doorTSup'),
      medio: parseVal('doorTMed'),
      inferior: parseVal('doorTInf')
    };
    dc.doorSurvey.ceilingHeightMm = parseVal('doorCeilingH') || 2600;
    dc.doorSurvey.baseOffsetMm = parseVal('doorBaseOffset') || 0;
    saveCurrentProject(false);
    updateDoorComputedUI();
    renderDoorCanvas();
  }

  function updateDoorComputedUI() {
    const dc = getActiveDoorConcept();
    if (!dc) return;
    const ds = dc.doorSurvey || {};
    const ev = G.evaluateDoorNineReadings(ds.widths, ds.heights, ds.thicknesses, ds.ceilingHeightMm, ds.baseOffsetMm);
    if (ev.isComplete && ev.referenceMinimumsMm) {
      document.getElementById('doorMinWLabel').textContent = `${ev.referenceMinimumsMm.widthMm} mm`;
      document.getElementById('doorMinHLabel').textContent = `${ev.referenceMinimumsMm.heightMm} mm`;
      document.getElementById('doorMinTLabel').textContent = `${ev.referenceMinimumsMm.thicknessMm} mm`;
      document.getElementById('doorSpreadWLabel').textContent = `Máx: ${ev.maximumsMm.widthMm} | Δ = ${ev.spreadsMm.widthMm} mm`;
      document.getElementById('doorSpreadHLabel').textContent = `Máx: ${ev.maximumsMm.heightMm} | Δ = ${ev.spreadsMm.heightMm} mm`;
      document.getElementById('doorSpreadTLabel').textContent = `Máx: ${ev.maximumsMm.thicknessMm} | Δ = ${ev.spreadsMm.thicknessMm} mm`;
    } else {
      document.getElementById('doorMinWLabel').textContent = 'Incompleto';
      document.getElementById('doorMinHLabel').textContent = 'Incompleto';
      document.getElementById('doorMinTLabel').textContent = 'Incompleto';
    }

    const wbox = document.getElementById('doorWarningsBox');
    const msgs = (ev.warnings || []).map((m) => `<div style="color:#b45309; font-weight:700; margin-bottom:4px;">⚠️ ${escapeHtml(m)}</div>`).join('');
    const topInfo = ev.topStripConceptualMm !== null
      ? `<div style="color:#0f172a; font-weight:700;">Franja conceptual superior al techo local: ${ev.topStripConceptualMm} mm</div>`
      : '';
    wbox.innerHTML = msgs + topInfo;
  }

  function renderDoorCanvas() {
    const cv = document.getElementById('doorCanvas');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const W = cv.width, Hc = cv.height;
    ctx.clearRect(0, 0, W, Hc);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, Hc);

    const dc = getActiveDoorConcept();
    if (!dc) return;
    const ds = dc.doorSurvey || {};
    const ev = G.evaluateDoorNineReadings(ds.widths, ds.heights, ds.thicknesses, ds.ceilingHeightMm, ds.baseOffsetMm);
    const mins = ev.referenceMinimumsMm || { widthMm: 900, heightMm: 2100, thicknessMm: 150 };
    const rw = (ev.originalReadingsMm || {}).widths || {};
    const rh = (ev.originalReadingsMm || {}).heights || {};
    const rt = (ev.originalReadingsMm || {}).thicknesses || {};

    const pad = 65;
    const sc = Math.min((W * 0.55 - pad) / Math.max(mins.widthMm, 500), (Hc - pad * 2) / Math.max(mins.heightMm, 1500));
    const dw = mins.widthMm * sc;
    const dh = mins.heightMm * sc;
    const x0 = 70;
    const y0 = Hc - 55;

    ctx.save();
    // Vano frontal con dimensiones mínimas
    ctx.fillStyle = '#fff7ed';
    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 3;
    ctx.fillRect(x0, y0 - dh, dw, dh);
    ctx.strokeRect(x0, y0 - dh, dw, dh);

    // 3 Lecturas de Ancho (Superior, Medio, Inferior)
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Ancho Superior: ${rw.superior ?? '-'} mm`, x0 + dw * 0.5, y0 - dh + 20);
    ctx.fillText(`Ancho Medio: ${rw.medio ?? '-'} mm`, x0 + dw * 0.5, y0 - dh * 0.5);
    ctx.fillText(`Ancho Inferior: ${rw.inferior ?? '-'} mm`, x0 + dw * 0.5, y0 - 10);

    // 3 Lecturas de Alto (Izquierdo, Centro, Derecho) escalonadas verticalmente para evitar traslape en tablets angostas
    ctx.fillStyle = '#1d4ed8';
    ctx.textAlign = 'left';
    ctx.fillText(`Alto Izq: ${rh.izquierdo ?? '-'} mm`, x0 + 8, y0 - dh * 0.78);
    ctx.textAlign = 'center';
    ctx.fillText(`Alto Centro: ${rh.centro ?? '-'} mm`, x0 + dw * 0.5, y0 - dh * 0.28);
    ctx.textAlign = 'right';
    ctx.fillText(`Alto Der: ${rh.derecho ?? '-'} mm`, x0 + dw - 8, y0 - dh * 0.64);

    // Perfil de Espesor del Muro a la derecha
    const tx0 = x0 + dw + 110;
    const tw = Math.max(mins.thicknessMm * sc * 1.4, 38);
    ctx.fillStyle = '#f1f5f9';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.5;
    ctx.fillRect(tx0, y0 - dh, tw, dh);
    ctx.strokeRect(tx0, y0 - dh, tw, dh);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(`Espesor Sup: ${rt.superior ?? '-'} mm`, tx0 + tw + 12, y0 - dh + 22);
    ctx.fillText(`Espesor Med: ${rt.medio ?? '-'} mm`, tx0 + tw + 12, y0 - dh * 0.5);
    ctx.fillText(`Espesor Inf: ${rt.inferior ?? '-'} mm`, tx0 + tw + 12, y0 - 10);

    // Resumen de mínimos de referencia exportados
    ctx.fillStyle = '#047857';
    ctx.font = 'bold 13px Inter, sans-serif';
    ctx.fillText(
      `GEOMETRÍA MÍNIMA EXPORTADA: ${mins.widthMm} × ${mins.heightMm} × ${mins.thicknessMm} mm (Sin descontar holguras)`,
      x0,
      y0 + 32
    );
    ctx.restore();
  }

  // ==========================================================================
  // 7. INSPECTORES CONTEXTUALES (PLANTA Y ELEVACIÓN)
  // ==========================================================================

  function renderPlanInspector() {
    const box = document.getElementById('planInspectorContent');
    if (!box) return;
    const c = getActivePlanConcept();
    if (!c) {
      box.innerHTML = '<div style="color:var(--text-muted);">Seleccione o cree un concepto de planta.</div>';
      return;
    }

    const renum = G.previewRenumberLeftToRight(c);
    const renumBanner = renum.needsRenumbering
      ? `<div style="background:#fef3c7; border:1.5px solid #f59e0b; padding:10px; border-radius:8px; margin-bottom:10px;">
           <div style="font-weight:800; font-size:12.5px; color:#92400e;">⚠️ Orden Izquierda→Derecha disponible</div>
           <div style="font-size:11.5px; color:#78350f; margin:4px 0 8px;">Los muros actuales se dibujaron en otro orden. Puede previsualizar y aplicar la enumeración izquierda→derecha sin cambios silenciosos.</div>
           <button class="btn btn-warning btn-sm" style="width:100%;" onclick="App.openRenumberPreviewModal()">🔢 Ver Vista Previa Renumeración</button>
         </div>`
      : '';

    if (state.selectedEntity && state.selectedEntity.kind === 'POLLO') {
      const pb = (c.concreteBases || []).find((item) => item.id === state.selectedEntity.id);
      if (pb) {
        const refs = pb.references || {};
        const wallOpts = (c.walls || []).map((w) => `<option value="${w.id}" ${pb.hostWallId === w.id ? 'selected' : ''}>${escapeHtml(w.label)} (${w.code})</option>`).join('');
        const segs = G.computePolygonalBaseSegments(pb);
        const segsHtml = (segs && segs.length > 0)
          ? `<div class="tool-section-title" style="margin-top:10px;">Tramos de la Base Poligonal</div>
             <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:6px;">Ajuste la longitud de cada tramo en mm (admite operaciones como 1800+200):</div>
             ${segs.map((s) => `
               <div style="display:flex; justify-content:space-between; align-items:center; background:var(--bg-subtle); padding:6px 10px; border-radius:6px; margin-bottom:6px;">
                 <span style="font-weight:700; font-size:12px;">${escapeHtml(s.label)}</span>
                 <div style="display:flex; align-items:center; gap:4px;">
                   <input
                     type="text"
                     inputmode="decimal"
                     class="form-input numpad-target"
                     style="width:95px; padding:3px 6px; font-size:12px;"
                     value="${s.lengthMm}"
                     onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.updatePolloSegmentLength('${pb.id}', ${s.index}, this.value); }"
                     onchange="App.updatePolloSegmentLength('${pb.id}', ${s.index}, this.value)"
                   />
                   <span style="font-size:11px; color:var(--text-muted);">mm</span>
                 </div>
               </div>
             `).join('')}`
          : '';

        box.innerHTML = `
          ${renumBanner}
          <div class="card-header"><h3 class="card-title">🧱 ${escapeHtml(pb.label)}</h3></div>
          <div class="form-group">
            <label class="form-label">Nombre / Etiqueta</label>
            <input type="text" class="form-input" value="${escapeHtml(pb.label)}" onchange="App.updatePolloField('${pb.id}', 'label', this.value)" />
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <div class="form-group">
              <label class="form-label">Largo / Eje (mm)</label>
              <input
                type="text"
                inputmode="decimal"
                class="form-input numpad-target"
                value="${pb.lengthMm}"
                onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.updatePolloField('${pb.id}', 'lengthMm', this.value); }"
                onchange="App.updatePolloField('${pb.id}', 'lengthMm', this.value)"
              />
            </div>
            <div class="form-group">
              <label class="form-label">Ancho / Prof. (mm)</label>
              <input
                type="text"
                inputmode="decimal"
                class="form-input numpad-target"
                value="${pb.widthMm}"
                onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.updatePolloField('${pb.id}', 'widthMm', this.value); }"
                onchange="App.updatePolloField('${pb.id}', 'widthMm', this.value)"
              />
            </div>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <div class="form-group">
              <label class="form-label">Altura sobre NPT (mm) *</label>
              <input
                type="text"
                inputmode="decimal"
                class="form-input numpad-target"
                value="${pb.heightMm || 100}"
                onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.updatePolloField('${pb.id}', 'heightMm', this.value); }"
                onchange="App.updatePolloField('${pb.id}', 'heightMm', this.value)"
              />
            </div>
            <div class="form-group">
              <label class="form-label">Muro de Referencia</label>
              <select class="form-input" onchange="App.updatePolloField('${pb.id}', 'hostWallId', this.value)">${wallOpts}</select>
            </div>
          </div>
          ${segsHtml}
          <div class="tool-section-title">Distancias a Muros / Referencias (mm)</div>
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px;">
            <div>
              <label class="form-label">A Muro Izq</label>
              <input type="text" inputmode="decimal" class="form-input numpad-target" value="${refs.distLeftWallMm ?? 0}" onchange="App.updatePolloRef('${pb.id}', 'distLeftWallMm', this.value)" />
            </div>
            <div>
              <label class="form-label">A Muro Der</label>
              <input type="text" inputmode="decimal" class="form-input numpad-target" value="${refs.distRightWallMm ?? 0}" onchange="App.updatePolloRef('${pb.id}', 'distRightWallMm', this.value)" />
            </div>
            <div>
              <label class="form-label">A Fondo</label>
              <input type="text" inputmode="decimal" class="form-input numpad-target" value="${refs.distBackWallMm ?? 0}" onchange="App.updatePolloRef('${pb.id}', 'distBackWallMm', this.value)" />
            </div>
          </div>
          <button class="btn btn-danger" style="margin-top:12px; width:100%;" onclick="App.deleteSelectedEntity()">🗑️ Eliminar Base / Pollo (Supr)</button>
        `;
        return;
      }
    }

    if (state.selectedEntity && state.selectedEntity.kind === 'GAP') {
      const sep = (c.separations || []).find((item) => item.id === state.selectedEntity.id);
      if (sep) {
        const w1 = sep.wall1Id ? (c.walls || []).find((item) => item.id === sep.wall1Id) : null;
        const w2 = sep.wall2Id ? (c.walls || []).find((item) => item.id === sep.wall2Id) : null;
        box.innerHTML = `
          ${renumBanner}
          <div class="card-header"><h3 class="card-title">↔️ Separación / Hueco (${escapeHtml(sep.code || 'H01')})</h3></div>
          <div class="form-group">
            <label class="form-label">Identificador / Etiqueta</label>
            <input type="text" class="form-input" value="${escapeHtml(sep.label || '')}" onchange="App.updateGapField('${sep.id}', 'label', this.value)" />
          </div>
          <div class="form-group">
            <label class="form-label">Distancia Directa de Separación (mm) *</label>
            <div style="display:flex; gap:6px;">
              <input
                type="text"
                inputmode="decimal"
                class="form-input numpad-target"
                id="inspectorGapDistMm"
                value="${sep.distanceMm}"
                placeholder="Ej. 1200 o 1000+200"
                onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.onGapDistanceChange('${sep.id}', this.value); }"
                onchange="App.onGapDistanceChange('${sep.id}', this.value)"
              />
              <button class="btn btn-primary" onclick="App.onGapDistanceChange('${sep.id}', document.getElementById('inspectorGapDistMm').value)">
                ✔ Aplicar
              </button>
            </div>
          </div>
          <div style="background:var(--bg-subtle); padding:10px; border-radius:8px; margin:10px 0; font-size:12px; line-height:1.5;">
            <div><strong>Distancia proyectada ΔX:</strong> ${sep.dxMm ?? 0} mm</div>
            <div><strong>Distancia proyectada ΔY:</strong> ${sep.dyMm ?? 0} mm</div>
            <div><strong>Muros vinculados:</strong> ${w1 ? escapeHtml(w1.label) : 'Punto 1'} ↔ ${w2 ? escapeHtml(w2.label) : 'Punto 2'}</div>
          </div>
          <div style="font-size:11.5px; color:var(--text-muted); line-height:1.4;">
            💡 <strong>Regla AS-BUILT:</strong> Vincular dos nodos mediante una cota de hueco no une físicamente los muros. Conservan la separación registrada.
          </div>
          <button class="btn btn-danger" style="margin-top:12px; width:100%;" onclick="App.deleteSelectedEntity()">🗑️ Eliminar Separación (Supr)</button>
        `;
        return;
      }
    }

    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) {
      box.innerHTML = `${renumBanner}<div style="color:var(--text-muted); font-size:13px;">Toque dos puntos en el lienzo blanco para trazar el primer muro.</div>`;
      return;
    }

    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const status = w.status || 'provisional';
    const att = G.detectWallHostAttachment(c, w);
    const branchOffsetHtml = att
      ? `<div style="background:#eef2ff; border:1.5px solid #6366f1; padding:10px; border-radius:8px; margin-bottom:10px;">
           <div style="font-weight:800; font-size:12px; color:#312e81; margin-bottom:6px;">
             📍 Posición Exacta sobre ${escapeHtml(att.hostWallLabel)} (Total: ${att.hostWallLengthMm} mm)
           </div>
           <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
             <div>
               <label class="form-label" style="color:#3730a3;">Desde Inicio ${escapeHtml(att.hostWallLabel)} (mm)</label>
               <input
                 type="text"
                 inputmode="decimal"
                 class="form-input numpad-target"
                 id="inspectorBranchOffsetStart"
                 value="${Math.round(att.offsetFromStartMm)}"
                 onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.applyBranchedWallOffset('${w.id}', this.value, 'START'); }"
                 onchange="App.applyBranchedWallOffset('${w.id}', this.value, 'START')"
               />
             </div>
             <div>
               <label class="form-label" style="color:#3730a3;">Desde Fin ${escapeHtml(att.hostWallLabel)} (mm)</label>
               <input
                 type="text"
                 inputmode="decimal"
                 class="form-input numpad-target"
                 id="inspectorBranchOffsetEnd"
                 value="${Math.round(att.offsetFromEndMm)}"
                 onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.applyBranchedWallOffset('${w.id}', this.value, 'END'); }"
                 onchange="App.applyBranchedWallOffset('${w.id}', this.value, 'END')"
               />
             </div>
           </div>
           <div style="font-size:11px; color:#4338ca; margin-top:5px;">
             💡 Este muro nace directamente desde ${escapeHtml(att.hostWallLabel)}. Edite cualquiera de las dos cotas para posicionarlo en el punto exacto.
           </div>
         </div>`
      : '';

    const conflictHtml = (status === 'conflicto' && w.conflictInfo)
      ? `<div style="background:#fee2e2; border:1.5px solid #dc2626; padding:10px; border-radius:8px; margin-bottom:10px;">
           <div style="font-weight:800; color:#b91c1c; font-size:12.5px;">🚨 Conflicto de Fijación Progresiva</div>
           <div style="font-size:12px; color:#7f1d1d; margin:4px 0 8px;">${escapeHtml(w.conflictInfo.message)}</div>
           <div style="display:flex; flex-direction:column; gap:6px;">
             <button class="btn btn-sm" onclick="App.resolveConflictOpenLoop('${w.id}')">🔓 Abrir lazo y conservar todas las medidas fijadas</button>
             <button class="btn btn-sm btn-warning" onclick="App.resolveConflictUnlockOpposite('${w.id}')">🔑 Desbloquear muros para permitir ajuste</button>
           </div>
         </div>`
      : '';

    box.innerHTML = `
      ${renumBanner}
      ${conflictHtml}
      <div class="card-header">
        <div>
          <h3 class="card-title">${escapeHtml(w.label)} (${escapeHtml(w.code)})</h3>
          <div style="font-size:11.5px; color:var(--text-muted);">Longitud provisional trazo: ~${m.provisionalLengthM.toFixed(2)} m</div>
        </div>
        <span class="state-badge ${status}">${status}</span>
      </div>

      ${branchOffsetHtml}

      <div class="form-group">
        <label class="form-label">Longitud Real Medida en Campo (mm) *</label>
        <div style="display:flex; gap:6px;">
          <input
            type="text"
            inputmode="decimal"
            class="form-input numpad-target"
            id="inspectorWallLengthMm"
            value="${w.realLengthMm ?? ''}"
            placeholder="${Math.round(m.geomLengthMm)} mm (ej. 2500+1000)"
            onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.applyWallRealLengthFromInput('${w.id}', this.value, true); }"
            onchange="App.applyWallRealLengthFromInput('${w.id}', this.value, true)"
          />
          <button class="btn btn-success" onclick="App.applyWallRealLengthFromInput('${w.id}', document.getElementById('inspectorWallLengthMm').value, true)" title="Fijar cota real (Enter)">
            🔒 Fijar
          </button>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
        <div class="form-group">
          <label class="form-label">Altura Real (mm)</label>
          <input
            type="text"
            inputmode="decimal"
            class="form-input numpad-target"
            value="${w.heightMm || c.heightMm || 2600}"
            onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.updateWallProp('${w.id}', 'heightMm', this.value); }"
            onchange="App.updateWallProp('${w.id}', 'heightMm', this.value)"
          />
        </div>
        <div class="form-group">
          <label class="form-label">Espesor Muro (mm)</label>
          <input
            type="text"
            inputmode="decimal"
            class="form-input numpad-target"
            value="${w.thicknessMm || 150}"
            onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.updateWallProp('${w.id}', 'thicknessMm', this.value); }"
            onchange="App.updateWallProp('${w.id}', 'thicknessMm', this.value)"
          />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Ángulo del Muro (° grados)</label>
        <div style="display:flex; gap:6px;">
          <input type="text" inputmode="decimal" class="form-input numpad-target" id="inspectorWallAngleDeg" value="${w.angleDeg ?? m.geomAngleDeg}" step="0.5" />
          <button class="btn btn-sm" onclick="App.applyWallAngle('${w.id}', document.getElementById('inspectorWallAngleDeg').value)">
            📐 Definir Ángulo
          </button>
        </div>
      </div>

      <div style="background:#f0fdf4; border:1px solid #bbf7d0; padding:8px 10px; border-radius:8px; margin:6px 0; font-size:11.5px; color:#166534; line-height:1.4;">
        🧭 <strong>Orientación de Caras:</strong> Las cotas arquitectónicas se sitúan hacia el exterior; la cara interior mira al espacio habitable (para elevaciones e instalaciones).
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:4px;">
        <button class="btn btn-sm" onclick="App.unlockWall('${w.id}')">🔓 Desbloquear</button>
        <button class="btn btn-sm" onclick="App.flipWallNormal('${w.id}')" title="Invertir cara interior/exterior">🔄 Invertir Cara</button>
      </div>

      <button class="btn btn-primary" style="width:100%; margin-top:10px;" onclick="App.openWallElevation('${w.id}')">
        ➕ Abrir Elevación de ${escapeHtml(w.label)} (${(w.elements || []).length} inst.)
      </button>

      <button class="btn btn-danger" style="width:100%; margin-top:8px;" onclick="App.deleteSelectedWall('${w.id}')">
        🗑️ Eliminar Muro ${escapeHtml(w.label)} (Supr)
      </button>
    `;
  }

  function renderElevationInspector() {
    const box = document.getElementById('elevInspectorContent');
    if (!box) return;
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === state.activeWallId) || (c.walls || [])[0];
    if (!w) return;

    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
    const topPts = G.ensureWallTopControlPoints(w, H, L);

    // Panel de Puntos de Control Superiores de Altura del Cuarto
    const topPointsRowsHtml = topPts.map((pt, idx) => {
      const isEnd = (idx === 0 || idx === topPts.length - 1);
      return `
        <div style="display:grid; grid-template-columns: 78px 1fr 1fr auto; gap:5px; align-items:center; background:#ffffff; border:1px solid #e2e8f0; padding:5px 7px; border-radius:6px; margin-bottom:5px;">
          <span style="font-weight:800; font-size:11.5px; color:${isEnd ? '#1e3a8a' : '#92400e'};">${escapeHtml(pt.label)}</span>
          <div>
            <span style="font-size:10px; color:var(--text-muted); display:block;">Pos X (mm)</span>
            <input
              type="text"
              inputmode="decimal"
              class="form-input numpad-target"
              style="padding:2px 6px; font-size:11.5px; min-height:28px;"
              value="${Math.round(pt.uMm)}"
              ${isEnd ? 'disabled title="Extremo fijo del muro"' : ''}
              onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.updateElevationTopControlPoint(${idx}, 'uMm', this.value); }"
              onchange="App.updateElevationTopControlPoint(${idx}, 'uMm', this.value)"
            />
          </div>
          <div>
            <span style="font-size:10px; color:var(--text-muted); display:block;">Altura Exacta (mm)</span>
            <input
              type="text"
              inputmode="decimal"
              class="form-input numpad-target"
              style="padding:2px 6px; font-size:11.5px; min-height:28px; font-weight:700;"
              value="${Math.round(pt.heightMm)}"
              onkeydown="if(event.key==='Enter'){ event.preventDefault(); App.updateElevationTopControlPoint(${idx}, 'heightMm', this.value); }"
              onchange="App.updateElevationTopControlPoint(${idx}, 'heightMm', this.value)"
            />
          </div>
          <div>
            ${!isEnd && topPts.length > 2
              ? `<button class="btn btn-sm" style="padding:2px 6px; min-height:26px; color:#b91c1c; border-color:#fca5a5;" onclick="App.removeElevationTopControlPoint(${idx})" title="Quitar este punto de control">✕</button>`
              : `<span style="display:inline-block; width:24px;"></span>`
            }
          </div>
        </div>
      `;
    }).join('');

    const topProfileCardHtml = `
      <div style="background:#f8fafc; border:1.5px solid #cbd5e1; padding:10px; border-radius:8px; margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <div style="font-weight:800; font-size:12px; color:#0f172a;">📐 Puntos de Control Superiores (Altura)</div>
          <span style="font-size:11px; font-weight:700; color:#1d4ed8;">${topPts.length} puntos</span>
        </div>
        <div style="font-size:11px; color:var(--text-muted); margin-bottom:8px;">
          Arrastre los nodos superiores en el dibujo o escriba su altura exacta en mm para cuartos con desnivel.
        </div>
        ${topPointsRowsHtml}
        <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:5px; margin-top:6px;">
          <button class="btn btn-sm" style="font-size:11px; padding:4px 6px; background:#eff6ff; color:#1d4ed8; border-color:#93c5fd;" onclick="App.addElevationTopControlPoint()">➕ Agregar</button>
          <button class="btn btn-sm" style="font-size:11px; padding:4px 6px; background:#fef2f2; color:#b91c1c; border-color:#fca5a5;" onclick="App.removeElevationTopControlPoint()" ${topPts.length <= 2 ? 'disabled' : ''}>➖ Quitar</button>
          <button class="btn btn-sm" style="font-size:11px; padding:4px 6px;" onclick="App.resetElevationTopControlPoints()">🔄 3 Base</button>
        </div>
      </div>
    `;

    const el = (w.elements || []).find((item) => state.selectedEntity && state.selectedEntity.kind === 'ELEMENT' && item.id === state.selectedEntity.id)
      || (w.elements || [])[0];

    if (!el) {
      box.innerHTML = `
        <div class="card-header"><h3 class="card-title">Elevación ${escapeHtml(w.label)}</h3></div>
        ${topProfileCardHtml}
        <p style="font-size:12.5px; color:var(--text-muted);">
          Toque o arrastre un contacto eléctrico, salida hidrosanitaria, puerta o ventana desde la paleta izquierda para posicionarlo.
        </p>
      `;
      return;
    }

    const isOp = G.isOpeningElement(el);
    let r = el.references || {};
    let chk;
    let hLocalAtEl = H;

    if (isOp) {
      const ew = Number(el.widthMm || 1200);
      const eh = Number(el.heightMm || 1100);
      const uMid = Number(r.distLeftMm || 0) + ew * 0.5;
      hLocalAtEl = G.getWallHeightAtU(w, uMid, H, L);
      r = G.normalizeOpeningReferences(el, L, hLocalAtEl);
      chk = G.computeOpeningFourReferences(L, hLocalAtEl, ew, eh, r.distLeftMm, r.distRightMm, r.distFloorMm, r.distTopMm);
    } else {
      const uCenter = Number(r.distLeftMm ?? L * 0.5);
      hLocalAtEl = G.getWallHeightAtU(w, uCenter, H, L);
      chk = G.computeFourReferences(L, hLocalAtEl, r.distLeftMm, r.distRightMm, r.distFloorMm, r.distTopMm);
    }

    const errHtml = (chk.errors || []).map((err) => `<div style="background:#fee2e2; color:#b91c1c; padding:8px; border-radius:6px; font-weight:700; font-size:12px; margin-bottom:6px;">🚨 ${escapeHtml(err)}</div>`).join('');

    const plumbingSetControls = el.isSet
      ? `<div style="background:var(--bg-subtle); padding:10px; border-radius:8px; margin-top:8px;">
           <div style="font-weight:800; font-size:12px; margin-bottom:6px;">Parámetros Editables del Conjunto (Centro Conservado)</div>
           <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
             <div>
               <label class="form-label">Offset AC Izq (mm)</label>
               <input type="number" class="form-input numpad-target" value="${el.hotOffsetUMm ?? -100}" onchange="App.updateElementProp('${w.id}', '${el.id}', 'hotOffsetUMm', Number(this.value))" />
             </div>
             <div>
               <label class="form-label">Offset AF Der (mm)</label>
               <input type="number" class="form-input numpad-target" value="${el.coldOffsetUMm ?? 100}" onchange="App.updateElementProp('${w.id}', '${el.id}', 'coldOffsetUMm', Number(this.value))" />
             </div>
           </div>
         </div>`
      : '';

    const openingSummaryHtml = isOp
      ? `<div style="background:#fef2f2; border:1px solid #fecaca; padding:8px 10px; border-radius:6px; margin-bottom:8px; font-size:11.5px; color:#991b1b; line-height:1.45;">
           <div><strong>↔ Horizontal (Inicio → Fin):</strong> ${Math.round(r.distLeftMm)} mm → ${Math.round(Number(r.distLeftMm) + Number(el.widthMm || 0))} mm (Der: ${Math.round(r.distRightMm)} mm)</div>
           <div><strong>↕ Vertical (Inicio → Fin):</strong> ${Math.round(r.distFloorMm)} mm → ${Math.round(Number(r.distFloorMm) + Number(el.heightMm || 0))} mm (Arriba: ${Math.round(r.distTopMm)} mm)</div>
         </div>`
      : '';

    box.innerHTML = `
      ${topProfileCardHtml}

      <div class="card-header">
        <div>
          <h3 class="card-title">${escapeHtml(el.code)} · ${escapeHtml(el.label)}</h3>
          <div style="font-size:11.5px; color:var(--text-muted);">Muro anfitrión: ${escapeHtml(w.label)} (${L} × ${Math.round(hLocalAtEl)} mm)</div>
        </div>
        <span class="state-badge ${el.provenance === 'MEASURED' ? 'fijado' : 'provisional'}">
          ${el.provenance === 'MEASURED' ? 'MEDIDO' : 'PRESET'}
        </span>
      </div>

      ${errHtml}

      <div class="tool-section-title">
        ${isOp ? '4 Referencias a Inicio y Fin de Vano (mm)' : '4 Referencias Visibles al Centro (mm)'}
      </div>
      <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:8px;">
        ${isOp
          ? 'Medidas ligadas al inicio y fin de la puerta/ventana en ambos sentidos (líneas rojas): Izq + Ancho + Der = Ancho Muro | Piso + Alto + Sup = Altura Muro.'
          : 'Al editar una referencia horizontal o vertical se calcula automáticamente su complementaria. Si introduce ambas de un eje, se valida su suma contra el muro.'}
      </div>

      ${openingSummaryHtml}

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
        <div class="form-group">
          <label class="form-label">${isOp ? '1. Muro Izq a Inicio Vano (mm)' : '1. Desde Izquierda (mm)'}</label>
          <input type="number" class="form-input numpad-target" id="refInputLeft" value="${Math.round(r.distLeftMm ?? 0)}" onchange="App.updateElementSingleRef('${w.id}', '${el.id}', 'LEFT', this.value)" />
        </div>
        <div class="form-group">
          <label class="form-label">${isOp ? '2. Fin Vano a Muro Der (mm)' : '2. Desde Derecha (mm)'}</label>
          <input type="number" class="form-input numpad-target" id="refInputRight" value="${Math.round(r.distRightMm ?? 0)}" onchange="App.updateElementSingleRef('${w.id}', '${el.id}', 'RIGHT', this.value)" />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
        <div class="form-group">
          <label class="form-label">${isOp ? '3. Piso a Inicio Vano (mm)' : '3. Altura desde Piso (mm)'}</label>
          <input type="number" class="form-input numpad-target" id="refInputFloor" value="${Math.round(r.distFloorMm ?? 0)}" onchange="App.updateElementSingleRef('${w.id}', '${el.id}', 'FLOOR', this.value)" />
        </div>
        <div class="form-group">
          <label class="form-label">${isOp ? '4. Fin Vano a Parte Superior (mm)' : '4. Desde Parte Superior (mm)'}</label>
          <input type="number" class="form-input numpad-target" id="refInputTop" value="${Math.round(r.distTopMm ?? 0)}" onchange="App.updateElementSingleRef('${w.id}', '${el.id}', 'TOP', this.value)" />
        </div>
      </div>

      <button class="btn btn-sm" style="width:100%; margin-bottom:8px;" onclick="App.validateDualAxisEntry('${w.id}', '${el.id}')">
        🔍 Validar Consistencia de Doble Lectura (${isOp ? 'Izq+Ancho+Der y Piso+Alto+Sup' : 'Izq+Der y Piso+Sup'})
      </button>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
        <div class="form-group">
          <label class="form-label">${isOp ? 'Ancho Vano (Fin - Inicio) (mm)' : 'Ancho Símbolo/Vano (mm)'}</label>
          <input type="number" class="form-input numpad-target" value="${el.widthMm || 70}" onchange="App.updateElementProp('${w.id}', '${el.id}', 'widthMm', Number(this.value))" />
        </div>
        <div class="form-group">
          <label class="form-label">${isOp ? 'Alto Vano (Fin - Inicio) (mm)' : 'Alto Símbolo/Vano (mm)'}</label>
          <input type="number" class="form-input numpad-target" value="${el.heightMm || 115}" onchange="App.updateElementProp('${w.id}', '${el.id}', 'heightMm', Number(this.value))" />
        </div>
      </div>

      ${plumbingSetControls}

      <button class="btn btn-danger" style="width:100%; margin-top:12px;" onclick="App.deleteElevationElement('${w.id}', '${el.id}')">
        🗑️ Eliminar ${isOp ? 'Puerta / Ventana' : 'Dispositivo'} (${escapeHtml(el.code)})
      </button>
    `;
  }

  function updateElementSingleRef(wallId, elId, changedSide, rawVal) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    const el = (w.elements || []).find((item) => item.id === elId);
    if (!el) return;
    const val = G.evaluateSafeArithmetic(rawVal, null);
    if (!Number.isFinite(val)) return;

    pushUndoSnapshot();
    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
    const cur = el.references || {};

    let dL = cur.distLeftMm, dR = null, dF = cur.distFloorMm, dT = null;
    if (changedSide === 'LEFT') { dL = val; dR = null; }
    else if (changedSide === 'RIGHT') { dL = null; dR = val; }
    else if (changedSide === 'FLOOR') { dF = val; dT = null; }
    else if (changedSide === 'TOP') { dF = null; dT = val; }

    if (G.isOpeningElement(el)) {
      const ew = Number(el.widthMm || 900);
      const eh = Number(el.heightMm || 2100);
      const estStartU = dL !== null && dL !== undefined ? Number(dL) : Math.max(0, L - Number(dR || 0) - ew);
      const hAtMid = G.getWallHeightAtU(w, estStartU + ew * 0.5, H, L);
      el.references = G.computeOpeningFourReferences(L, hAtMid, ew, eh, dL, dR, dF, dT);
    } else {
      const estU = dL !== null && dL !== undefined ? Number(dL) : Math.max(0, L - Number(dR || 0));
      const hAtU = G.getWallHeightAtU(w, estU, H, L);
      el.references = G.computeFourReferences(L, hAtU, dL, dR, dF, dT);
    }

    el.provenance = 'MEASURED';
    saveCurrentProject(false);
    renderAll();
  }

  function validateDualAxisEntry(wallId, elId) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    const el = (w.elements || []).find((item) => item.id === elId);
    if (!el) return;

    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
    const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);

    const dL = Number(document.getElementById('refInputLeft').value);
    const dR = Number(document.getElementById('refInputRight').value);
    const dF = Number(document.getElementById('refInputFloor').value);
    const dT = Number(document.getElementById('refInputTop').value);

    if (G.isOpeningElement(el)) {
      const ew = Number(el.widthMm || 900);
      const eh = Number(el.heightMm || 2100);
      const hAtMid = G.getWallHeightAtU(w, dL + ew * 0.5, H, L);
      el.references = G.computeOpeningFourReferences(L, hAtMid, ew, eh, dL, dR, dF, dT);
      saveCurrentProject(false);
      renderAll();
      if (!el.references.consistent) {
        alert(el.references.errors.join('\n'));
      } else {
        alert(`Consistencia de vano verificada:\nHorizontal: Inicio Izq (${dL}) + Ancho (${ew}) + Fin Der (${dR}) = ${L} mm\nVertical: Inicio Piso (${dF}) + Alto (${eh}) + Fin Sup (${dT}) = ${Math.round(hAtMid)} mm.`);
      }
      return;
    }

    const hAtU = G.getWallHeightAtU(w, dL, H, L);
    el.references = G.computeFourReferences(L, hAtU, dL, dR, dF, dT);
    saveCurrentProject(false);
    renderAll();
    if (!el.references.consistent) {
      alert(el.references.errors.join('\n'));
    } else {
      alert(`Consistencia verificada: Izq (${dL}) + Der (${dR}) = ${L} mm | Piso (${dF}) + Sup (${dT}) = ${Math.round(hAtU)} mm.`);
    }
  }

  function updateElementProp(wallId, elId, prop, val) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    const el = (w.elements || []).find((item) => item.id === elId);
    if (!el) return;
    pushUndoSnapshot();
    el[prop] = val;
    el.provenance = 'MEASURED';

    if (G.isOpeningElement(el) && (prop === 'widthMm' || prop === 'heightMm')) {
      const vmap = G.getVertexMap(c);
      const m = G.wallGeometryMetrics(w, vmap);
      const L = Number(w.realLengthMm || m.geomLengthMm || 2000);
      const H = Number(w.heightMm || c.heightMm || state.project.predominantHeightMm || 2600);
      const ew = Number(el.widthMm || 900);
      const eh = Number(el.heightMm || 2100);
      const uStart = Number(el.references?.distLeftMm ?? 0);
      const vStart = Number(el.references?.distFloorMm ?? 0);
      const hAtMid = G.getWallHeightAtU(w, uStart + ew * 0.5, H, L);
      el.references = G.computeOpeningFourReferences(L, hAtMid, ew, eh, uStart, null, vStart, null);
    }

    saveCurrentProject(false);
    renderAll();
  }

  function deleteElevationElement(wallId, elId) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    pushUndoSnapshot();
    w.elements = (w.elements || []).filter((item) => item.id !== elId);
    state.selectedEntity = w.elements[0] ? { kind: 'ELEMENT', id: w.elements[0].id } : null;
    saveCurrentProject(false);
    renderAll();
  }

  // ==========================================================================
  // 8. EDICIÓN DE PROPIEDADES, CONFLICTOS Y RENUMERACIÓN IZQUIERDA -> DERECHA
  // ==========================================================================

  function updateWallProp(wallId, prop, val) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    pushUndoSnapshot();
    w[prop] = val;
    if (prop === 'heightMm') w.heightMode = 'OVERRIDE';
    saveCurrentProject(false);
    renderAll();
  }

  function applyWallAngle(wallId, rawAngle) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    const ang = Number(rawAngle);
    if (!Number.isFinite(ang)) return;
    pushUndoSnapshot();
    const vmap = G.getVertexMap(c);
    const m = G.wallGeometryMetrics(w, vmap);
    const L = Number(w.realLengthMm || m.geomLengthMm || 1000);
    G.progressiveFixWallLength(c, wallId, L, ang, true);
    saveCurrentProject(false);
    renderAll();
  }

  function unlockWall(wallId) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    pushUndoSnapshot();
    w.status = 'provisional';
    w.conflictInfo = null;
    saveCurrentProject(false);
    renderAll();
  }

  function flipWallNormal(wallId) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    pushUndoSnapshot();
    w.outwardNormalSign = (w.outwardNormalSign ?? 1) * -1;
    saveCurrentProject(false);
    renderAll();
  }

  function resolveConflictOpenLoop(wallId) {
    const c = getActivePlanConcept();
    if (!c) return;
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (!w) return;
    pushUndoSnapshot();
    c.isClosedLoop = false;
    // Si el último muro compartía vértice con el primero, desacoplar el vértice final
    const walls = c.walls || [];
    if (walls.length >= 2 && walls[walls.length - 1].endVertexId === walls[0].startVertexId) {
      const vmap = G.getVertexMap(c);
      const v0 = vmap[walls[0].startVertexId];
      const vCloneId = G.newId('v');
      c.vertices.push({ id: vCloneId, xMm: v0.xMm, yMm: v0.yMm });
      walls[walls.length - 1].endVertexId = vCloneId;
    }
    const attempted = (w.conflictInfo && w.conflictInfo.attemptedLengthMm) || w.realLengthMm || 1000;
    G.progressiveFixWallLength(c, wallId, attempted, w.angleDeg, true);
    saveCurrentProject(false);
    renderAll();
  }

  function resolveConflictUnlockOpposite(wallId) {
    const c = getActivePlanConcept();
    if (!c) return;
    pushUndoSnapshot();
    for (const ow of (c.walls || [])) {
      if (ow.id !== wallId) {
        ow.status = 'provisional';
        ow.conflictInfo = null;
      }
    }
    const w = (c.walls || []).find((item) => item.id === wallId);
    if (w) {
      const attempted = (w.conflictInfo && w.conflictInfo.attemptedLengthMm) || w.realLengthMm || 1000;
      G.progressiveFixWallLength(c, wallId, attempted, w.angleDeg, true);
    }
    saveCurrentProject(false);
    renderAll();
  }

  function updatePolloField(polloId, prop, rawVal) {
    const c = getActivePlanConcept();
    if (!c) return;
    const pb = (c.concreteBases || []).find((item) => item.id === polloId);
    if (!pb) return;
    let val = rawVal;
    if (prop === 'lengthMm' || prop === 'widthMm' || prop === 'heightMm') {
      const evalVal = G.evaluateSafeArithmetic(rawVal, null);
      if (evalVal && evalVal > 0) val = evalVal;
    }
    pushUndoSnapshot();
    pb[prop] = val;
    saveCurrentProject(false);
    renderAll();
  }

  function updatePolloSegmentLength(polloId, segmentIndex, rawVal) {
    const c = getActivePlanConcept();
    if (!c) return;
    const pb = (c.concreteBases || []).find((item) => item.id === polloId);
    if (!pb || !pb.points || pb.points.length < 2) return;
    const evalVal = G.evaluateSafeArithmetic(rawVal, null);
    if (!evalVal || evalVal <= 0) return;
    pushUndoSnapshot();

    const idx = segmentIndex - 1;
    const pA = pb.points[idx];
    const pB = pb.points[(idx + 1) % pb.points.length];
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const curLen = Math.hypot(dx, dy);
    if (curLen > 1e-4) {
      const u = { x: dx / curLen, y: dy / curLen };
      const shiftX = (pA.x + evalVal * u.x) - pB.x;
      const shiftY = (pA.y + evalVal * u.y) - pB.y;
      pB.x = pA.x + evalVal * u.x;
      pB.y = pA.y + evalVal * u.y;
      for (let j = idx + 2; j < pb.points.length; j++) {
        pb.points[j].x += shiftX;
        pb.points[j].y += shiftY;
      }
    }
    saveCurrentProject(false);
    renderAll();
  }

  function updatePolloRef(polloId, refKey, rawVal) {
    const c = getActivePlanConcept();
    if (!c) return;
    const pb = (c.concreteBases || []).find((item) => item.id === polloId);
    if (!pb) return;
    const evalVal = G.evaluateSafeArithmetic(rawVal, 0);
    pushUndoSnapshot();
    pb.references = pb.references || {};
    pb.references[refKey] = evalVal;
    saveCurrentProject(false);
    renderAll();
  }

  function updateGapField(gapId, prop, val) {
    const c = getActivePlanConcept();
    if (!c) return;
    const sep = (c.separations || []).find((item) => item.id === gapId);
    if (!sep) return;
    pushUndoSnapshot();
    sep[prop] = val;
    saveCurrentProject(false);
    renderAll();
  }

  function onGapDistanceChange(gapId, rawVal) {
    const c = getActivePlanConcept();
    if (!c) return;
    const evalVal = G.evaluateSafeArithmetic(rawVal, null);
    if (!evalVal || evalVal <= 0) return;
    pushUndoSnapshot();
    const res = G.adjustGapDistance(c, gapId, evalVal, true);
    saveCurrentProject(false);
    renderAll();
    if (res && res.status === 'blocked_by_lock') {
      alert(res.message);
    }
  }

  function deleteSelectedEntity() {
    const c = getActivePlanConcept();
    if (!c || !state.selectedEntity) return;
    pushUndoSnapshot();
    const { kind, id } = state.selectedEntity;
    if (kind === 'WALL') {
      G.deleteWallAndCleanTopology(c, id);
      G.autoOrientWallNormals(c);
      state.activeWallId = c.walls[0] ? c.walls[0].id : null;
    } else if (kind === 'POLLO') {
      c.concreteBases = (c.concreteBases || []).filter((p) => p.id !== id);
    } else if (kind === 'GAP') {
      c.separations = (c.separations || []).filter((s) => s.id !== id);
    } else if (kind === 'ELEMENT') {
      const targetWall = (c.walls || []).find((w) => (w.elements || []).some((el) => el.id === id));
      if (targetWall) {
        targetWall.elements = (targetWall.elements || []).filter((el) => el.id !== id);
        state.selectedEntity = targetWall.elements.length > 0
          ? { kind: 'ELEMENT', id: targetWall.elements[0].id }
          : null;
      } else {
        state.selectedEntity = null;
      }
      saveCurrentProject(false);
      renderAll();
      showToastNotification(`Elemento eliminado.`);
      return;
    }
    state.selectedEntity = state.activeWallId ? { kind: 'WALL', id: state.activeWallId } : null;
    saveCurrentProject(false);
    renderAll();
    showToastNotification(`Elemento eliminado.`);
  }

  function openRenumberPreviewModal() {
    const c = getActivePlanConcept();
    if (!c) return;
    const prev = G.previewRenumberLeftToRight(c);
    const rows = (prev.preview || []).map((p) => `
      <tr style="${p.changed ? 'background:#fef3c7; font-weight:800;' : ''}">
        <td>${escapeHtml(p.oldLabel)} (${escapeHtml(p.oldCode)})</td>
        <td>→</td>
        <td><strong>${escapeHtml(p.newLabel)} (${escapeHtml(p.newCode)})</strong></td>
        <td>X mín = ${p.minX.toFixed(0)} mm (Centro X = ${p.midX.toFixed(0)} mm)</td>
        <td>${p.changed ? '🔄 Se actualizará' : '✔ Sin cambio'}</td>
      </tr>
    `).join('');

    document.getElementById('renumberPreviewBody').innerHTML = `
      <div style="font-weight:700; margin-bottom:10px; color:${prev.needsRenumbering ? '#b45309' : '#047857'};">
        ${escapeHtml(prev.message)}
      </div>
      <table class="nine-grid-table">
        <thead>
          <tr><th>Nombre Actual</th><th></th><th>Nuevo Orden (Izq → Der)</th><th>Posición Horizontal X</th><th>Estado</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
    document.getElementById('renumberModal').classList.add('open');
  }

  function closeRenumberModal() {
    document.getElementById('renumberModal').classList.remove('open');
  }

  function confirmRenumberLeftToRight() {
    const c = getActivePlanConcept();
    if (!c) return;
    pushUndoSnapshot();
    G.applyRenumberLeftToRight(c);
    closeRenumberModal();
    saveCurrentProject(false);
    renderAll();
  }

  // ==========================================================================
  // 9. TECLADO NUMÉRICO TÁCTIL FLOTANTE CAD
  // ==========================================================================

  function bindGlobalNumpadFocus() {
    document.addEventListener('focusin', (e) => {
      if (e.target && e.target.classList && e.target.classList.contains('numpad-target')) {
        state.activeNumpadInput = e.target;
        state.activeNumpadWallId = null;
        document.getElementById('numpadDisplayInput').value = e.target.value || '';
      }
    });
  }

  function openNumpadForWall(wallId, inputEl) {
    state.activeNumpadWallId = wallId;
    state.activeNumpadInput = inputEl;
    const c = getActivePlanConcept();
    const w = c && (c.walls || []).find((item) => item.id === wallId);
    document.getElementById('numpadTargetLabel').textContent = w ? `Cota Real ${w.label} (mm)` : 'Medida Real (mm)';
    document.getElementById('numpadDisplayInput').value = inputEl.value || '';
    document.getElementById('floatingNumpad').classList.add('open');
  }

  function toggleTouchNumpad() {
    const np = document.getElementById('floatingNumpad');
    np.classList.toggle('open');
  }

  function closeTouchNumpad() {
    document.getElementById('floatingNumpad').classList.remove('open');
  }

  function numpadPress(key) {
    const disp = document.getElementById('numpadDisplayInput');
    if (key === 'BACK') {
      disp.value = disp.value.slice(0, -1);
    } else if (key === '.') {
      if (!disp.value.includes('.')) disp.value += '.';
    } else {
      disp.value += key;
    }
    if (state.activeNumpadInput) {
      state.activeNumpadInput.value = disp.value;
      state.activeNumpadInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function numpadConfirm() {
    const val = document.getElementById('numpadDisplayInput').value;
    if (state.activeNumpadWallId) {
      applyWallRealLengthFromInput(state.activeNumpadWallId, val);
    } else if (state.activeNumpadInput) {
      state.activeNumpadInput.value = val;
      state.activeNumpadInput.dispatchEvent(new Event('change', { bubbles: true }));
      state.activeNumpadInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    closeTouchNumpad();
  }

  // ==========================================================================
  // 10. AUDITORÍA Y EXPORTACIÓN PDF / DXF (RHINO 8)
  // ==========================================================================

  function openExportModal() {
    if (!state.project) return;
    const audit = G.auditProjectForExport(state.project);
    const conflictsHtml = audit.blockingConflicts.map((m) => `<li style="color:#b91c1c; font-weight:700;">🚨 ${escapeHtml(m)}</li>`).join('');
    const warningsHtml = audit.missingDataWarnings.map((m) => `<li style="color:#b45309; font-weight:600;">⚠️ ${escapeHtml(m)}</li>`).join('');
    const presetsHtml = audit.presetNotices.map((m) => `<li style="color:#1d4ed8;">ℹ️ ${escapeHtml(m)}</li>`).join('');

    document.getElementById('exportAuditModalBody').innerHTML = `
      <div style="padding:12px; border-radius:8px; margin-bottom:12px; font-weight:800; background:${audit.isCleanForFinalExport ? '#d1fae5' : '#fef2f2'}; color:${audit.isCleanForFinalExport ? '#047857' : '#b91c1c'};">
        ${escapeHtml(audit.stampText)}
      </div>
      <div style="font-size:13px; margin-bottom:10px;">
        <strong>Especificación de salida:</strong>
        <ul>
          <li><strong>DXF 2D Editable (Rhino 8):</strong> Formato AC1024 (R2010), <code>$INSUNITS = 4</code> (mm), polilíneas cerradas (<code>70 = 1</code>, ancho <code>43 = 0.0</code>), capas separadas para muros, pollo, vanos, instalaciones, cotas e IDs. Planta y elevaciones desacopladas con 0 traslapes.</li>
          <li><strong>PDF Técnico Vectorial:</strong> Láminas de planta, elevaciones por muro con 4 referencias y puertas con esquema, 9 lecturas originales y mínimos de referencia. Incluye payload VoiceORD embebido.</li>
          <li><strong>Markdown VoiceORD:</strong> DSL con largo, espesor y altura de muros y ancho, alto, x y elevación de vanos, importable en el previsualizador.</li>
          <li><strong>Protección de Fuente:</strong> Exportar jamás modifica el archivo fuente del proyecto.</li>
        </ul>
      </div>
      ${(conflictsHtml || warningsHtml || presetsHtml)
        ? `<div style="max-height:200px; overflow-y:auto; background:var(--bg-subtle); padding:10px; border-radius:8px;">
             <ul style="margin:0; padding-left:18px; font-size:12.5px;">${conflictsHtml}${warningsHtml}${presetsHtml}</ul>
           </div>`
        : '<div style="color:#047857; font-weight:700;">✔ Todos los muros, elevaciones y puertas están completos y verificados en milímetros.</div>'}
    `;
    document.getElementById('exportModal').classList.add('open');
  }

  function closeExportModal() {
    document.getElementById('exportModal').classList.remove('open');
  }

  async function triggerExportDxf() {
    if (!state.project) return;
    const audit = G.auditProjectForExport(state.project);
    if (audit.requiresPreliminaryConfirmation) {
      const ok = confirm('El proyecto contiene datos pendientes o conflictos. ¿Confirma generar una EXPORTACIÓN PRELIMINAR marcada como INCOMPLETA?');
      if (!ok) return;
    }
    await global.ASBuiltDxfExporter.downloadProjectDxf(state.project, true);
  }

  async function triggerExportPdf() {
    if (!state.project) return;
    const audit = G.auditProjectForExport(state.project);
    if (audit.requiresPreliminaryConfirmation) {
      const ok = confirm('El proyecto contiene datos pendientes o conflictos. ¿Confirma generar el PDF con marca de EXPORTACIÓN PRELIMINAR / INCOMPLETA?');
      if (!ok) return;
    }
    await global.ASBuiltPdfExporter.downloadProjectPdf(state.project, true);
  }

  function triggerExportVoiceordMarkdown() {
    if (!state.project || !global.ASBuiltVoiceordHandoff) return;
    const handoff = global.ASBuiltVoiceordHandoff.buildVoiceordHandoff(state.project);
    const safeName = String(state.project.name || 'Levantamiento').replace(/[^a-zA-Z0-9_\-]+/g, '_');
    global.ASBuiltDxfExporter.triggerBlobDownload(
      new Blob([handoff.markdown], { type: 'text/markdown;charset=utf-8' }),
      `${safeName}_VOICEORD.md`
    );
  }

  // ==========================================================================
  // 11. RENDERIZADO GENERAL DE VISTAS Y SELECTORES
  // ==========================================================================

  function renderProjectDashboard() {
    if (!state.project) return;
    const grid = document.getElementById('conceptsGridContainer');
    if (grid) {
      grid.innerHTML = (state.project.concepts || []).map((c) => {
        const isDoor = c.conceptType === 'PUERTA' || c.mode === 'DOOR_FRONTAL';
        let detailsHtml = '';
        if (isDoor) {
          const ds = c.doorSurvey || {};
          const ev = G.evaluateDoorNineReadings(ds.widths, ds.heights, ds.thicknesses, ds.ceilingHeightMm, ds.baseOffsetMm);
          const mins = ev.referenceMinimumsMm;
          detailsHtml = mins
            ? `<div>9 lecturas registradas · Mínimos: <strong>${mins.widthMm} × ${mins.heightMm} × ${mins.thicknessMm} mm</strong></div>`
            : `<div style="color:#b45309;">Lecturas pendientes (${ev.missingFields.length}/9)</div>`;
        } else {
          const walls = c.walls || [];
          const fixedCount = walls.filter((w) => w.status === 'fijado').length;
          const elCount = walls.reduce((acc, w) => acc + ((w.elements || []).length), 0);
          detailsHtml = `<div><strong>${walls.length} muros</strong> (${fixedCount} fijados en mm) · <strong>${(c.concreteBases || []).length} pollos/bases</strong> · <strong>${elCount} instalaciones</strong></div>`;
        }

        return `
          <div class="concept-card ${c.id === state.activeConceptId ? 'active-concept' : ''}">
            <div>
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                <span class="concept-type-tag ${isDoor ? 'door-tag' : ''}">${escapeHtml(c.conceptType)}</span>
                <button class="btn btn-sm" style="min-height:30px; padding:2px 8px;" onclick="App.deleteConcept('${c.id}')" title="Eliminar concepto">🗑️</button>
              </div>
              <div style="font-weight:800; font-size:15px; margin-bottom:4px;">${escapeHtml(c.name)}</div>
              <div style="font-size:12.5px; color:var(--text-muted);">${detailsHtml}</div>
            </div>
            <button class="btn btn-primary btn-sm" style="width:100%;" onclick="App.openConceptInProperView('${c.id}')">
              ${isDoor ? '🚪 Abrir Interfaz Frontal (9 Medidas)' : '✏️ Abrir Boceto en Planta y Elevaciones'}
            </button>
          </div>
        `;
      }).join('');
    }

    const auditBox = document.getElementById('projectAuditSummaryBox');
    if (auditBox) {
      const audit = G.auditProjectForExport(state.project);
      auditBox.innerHTML = `
        <div style="font-weight:800; color:${audit.isCleanForFinalExport ? '#047857' : '#b45309'};">
          Estado actual: ${escapeHtml(audit.stampText)}
        </div>
        <div style="font-size:12.5px; color:var(--text-muted); margin-top:4px;">
          Conflictos bloqueantes: <strong>${audit.blockingConflicts.length}</strong> · Advertencias/pendientes: <strong>${audit.missingDataWarnings.length}</strong> · Presets editables en uso: <strong>${audit.presetNotices.length}</strong>
        </div>
      `;
    }
  }

  function syncDropdownSelectors() {
    if (!state.project) return;
    const planConcepts = (state.project.concepts || []).filter((c) => c.conceptType !== 'PUERTA' && c.mode !== 'DOOR_FRONTAL');
    const doorConcepts = (state.project.concepts || []).filter((c) => c.conceptType === 'PUERTA' || c.mode === 'DOOR_FRONTAL');

    const planSel = document.getElementById('planConceptSelect');
    if (planSel) {
      planSel.innerHTML = planConcepts.map((c) => `<option value="${c.id}" ${c.id === state.activeConceptId ? 'selected' : ''}>${escapeHtml(c.name)} (${c.conceptType})</option>`).join('');
    }

    const pc = getActivePlanConcept();
    const elevWallSel = document.getElementById('elevWallSelect');
    if (elevWallSel && pc) {
      elevWallSel.innerHTML = (pc.walls || []).map((w) => `<option value="${w.id}" ${w.id === state.activeWallId ? 'selected' : ''}>${escapeHtml(w.label)} (${w.code}) - ${w.realLengthMm || '~'} mm</option>`).join('');
    }

    const doorSel = document.getElementById('doorConceptSelect');
    if (doorSel) {
      doorSel.innerHTML = doorConcepts.map((c) => `<option value="${c.id}" ${c.id === state.activeConceptId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('');
    }
  }

  function selectConcept(conceptId) {
    state.activeConceptId = conceptId;
    const pc = getActivePlanConcept();
    if (pc && pc.walls && pc.walls.length > 0) {
      state.activeWallId = pc.walls[0].id;
      state.selectedEntity = { kind: 'WALL', id: pc.walls[0].id };
    } else {
      state.activeWallId = null;
      state.selectedEntity = null;
    }
    fitPlanToScreen();
    renderAll();
  }

  function renderAll() {
    syncDropdownSelectors();
    renderProjectDashboard();
    if (state.mainView === 'PLAN') {
      renderPlanCanvas();
      renderPlanInspector();
    } else if (state.mainView === 'ELEVATION') {
      renderElevationCanvas();
      renderElevationInspector();
    } else if (state.mainView === 'DOOR') {
      syncDoorInputsFromConcept();
      renderDoorCanvas();
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  global.App = {
    state,
    getActivePlanConcept,
    updateDrawingActionButtons,
    renderAll,
    init,
    switchMainView,
    createNewProjectPrompt,
    loadDemoReferenceProject,
    importProjectFile,
    downloadBackupJson,
    saveCurrentProject,
    refreshRecentProjects,
    openSavedProject,
    deleteSavedProject,
    updateProjectMeta,
    onConceptTypeChange,
    addConcept,
    deleteConcept,
    openConceptInProperView,
    selectConcept,
    setPlanTool,
    cancelCurrentDrawing,
    finishChainedDrawing,
    finishPolloDrawing,
    deleteSelectedWall,
    clearCurrentRoomPlan,
    openInlineDimensionEditor,
    cancelInlineDimension,
    toggleOrthoMode,
    toggleClosedLoop,
    zoomPlan,
    fitPlanToScreen,
    selectWallFromOverlay,
    applyWallRealLengthFromInput,
    openInlineBranchOffsetEditor,
    applyBranchedWallOffset,
    openWallElevation,
    selectElevationWall,
    stepElevationWall,
    updateElevationWallHeight,
    addElevationTopControlPoint,
    removeElevationTopControlPoint,
    resetElevationTopControlPoints,
    updateElevationTopControlPoint,
    fitElevationToScreen,
    onPaletteDragStart,
    onElevationCanvasDrop,
    insertElevationElement,
    updateElementSingleRef,
    validateDualAxisEntry,
    updateElementProp,
    deleteElevationElement,
    updateWallProp,
    applyWallAngle,
    unlockWall,
    flipWallNormal,
    resolveConflictOpenLoop,
    resolveConflictUnlockOpposite,
    updatePolloField,
    updatePolloRef,
    updatePolloSegmentLength,
    updateGapField,
    onGapDistanceChange,
    deleteSelectedEntity,
    renderPlanCanvas,
    renderPlanInspector,
    renderElevationCanvas,
    renderElevationInspector,
    renderAll,
    snapToExistingVertexPlan,
    showToastNotification,
    openRenumberPreviewModal,
    closeRenumberModal,
    confirmRenumberLeftToRight,
    selectDoorConcept,
    onDoorInputChanged,
    openNumpadForWall,
    toggleTouchNumpad,
    closeTouchNumpad,
    numpadPress,
    numpadConfirm,
    openExportModal,
    closeExportModal,
    triggerExportDxf,
    triggerExportPdf,
    triggerExportVoiceordMarkdown,
    openDxfPdfVisualizer: () => global.ASBuiltPdfExporter && global.ASBuiltPdfExporter.openDxfPdfVisualizer(state.project),
    navigateBack,
    zoomElevation,
    navigationHistory,
    undo,
    redo
  };

  window.addEventListener('DOMContentLoaded', init);
})(window);
