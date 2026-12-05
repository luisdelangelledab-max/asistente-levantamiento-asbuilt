/* Contrato AS-BUILT -> VoiceORD: DSL, Markdown y payload embebible en DXF/PDF. */
(function (global) {
  'use strict';

  const SCHEMA = 'voiceord.asbuilt.handoff/v1';
  const MARKER = 'VOICEORD_HANDOFF_B64:';
  const DXF_LAYER = 'A_VOICEORD_HANDOFF';
  const CHUNK = 96;

  function num(v, d) {
    const n = Number(v);
    return Number.isFinite(n) ? n : (d || 0);
  }

  function fmt(v) {
    const n = Math.round(num(v) * 1000) / 1000;
    if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
    return String(n);
  }

  function isPlan(c) {
    return c && c.conceptType !== 'PUERTA' && c.mode !== 'DOOR_FRONTAL';
  }

  function isDoorConcept(c) {
    return c && (c.conceptType === 'PUERTA' || c.mode === 'DOOR_FRONTAL');
  }

  function isOpening(el) {
    const cat = el && el.category;
    const sub = el && el.subType;
    return cat === 'WINDOW' || cat === 'OPENING' || sub === 'VENTANA_ESTANDAR' || sub === 'VANO_PASO' || sub === 'PUERTA_MURO';
  }

  function inferDomain(project) {
    const blob = [project.name, project.notes].concat((project.concepts || []).map((c) => `${c.name} ${c.conceptType}`)).join(' ').toLowerCase();
    if (/(closet|vestidor|walk-in|walk in)/.test(blob)) return 'closet';
    return 'cocina';
  }

  function openingPayload(el, wallAlias, wallLength, wallHeight, kind, alias) {
    const refs = el.references || {};
    const width = num(el.widthMm, 900);
    const height = num(el.heightMm, 2100);
    const localX = num(refs.distLeftMm, 0);
    const elevation = kind === 'window'
      ? num(refs.distFloorMm, num(el.sillHeightMm, 914.3))
      : num(refs.distFloorMm, num(el.sillHeightMm, 0));
    return {
      alias,
      parent_wall: wallAlias,
      width,
      height,
      local_x: localX,
      elevation,
      id: 'auto',
      source: 'measured_opening'
    };
  }

  function buildDsl(project, domain, walls, windows, doors) {
    const name = String(project.name || `Proyecto ${domain}`).replace(/"/g, "'");
    const lines = [
      `PROYECTO nombre="${name}" descripcion="Importado desde asistente de levantamiento AS-BUILT"`,
      `HABITACION nombre="${domain}" tipo=${domain}`,
      ''
    ];
    walls.forEach((w) => {
      lines.push(
        `MURO alias=${w.alias} x=${fmt(w.x)} y=${fmt(w.y)} angulo=${fmt(w.angle)} largo=${fmt(w.length)} alto=${fmt(w.height)} espesor=${fmt(w.thickness)} numero=${w.number} clase=2 id=auto`
      );
    });
    if (windows.length) {
      lines.push('');
      windows.forEach((win) => {
        lines.push(
          `VENTANA alias=${win.alias} ancho=${fmt(win.width)} alto=${fmt(win.height)} padre=${win.parent_wall} x=${fmt(win.local_x)} elevacion=${fmt(win.elevation)} id=auto`
        );
      });
    }
    if (doors.length) {
      lines.push('');
      doors.forEach((d) => {
        lines.push(
          `PUERTA alias=${d.alias} ancho=${fmt(d.width)} alto=${fmt(d.height)} padre=${d.parent_wall} x=${fmt(d.local_x)} elevacion=${fmt(d.elevation)} id=auto`
        );
      });
    }
    return lines.join('\n').trim() + '\n';
  }

  function buildMarkdown(project, domain, walls, windows, doors, dsl) {
    const wallLines = walls.length
      ? walls.map((w) => `- **${w.alias}**: Longitud=${fmt(w.length)} mm, Altura=${fmt(w.height)} mm, Espesor=${fmt(w.thickness)} mm, Ángulo=${fmt(w.angle)}°, Origen=(${fmt(w.x)}, ${fmt(w.y)}). Atributos: MEDIDOS.`)
      : ['Ninguno.'];
    const winLines = windows.length
      ? windows.map((w) => `- **${w.alias}**: Ancho=${fmt(w.width)} mm, Alto=${fmt(w.height)} mm, Muro anfitrión=${w.parent_wall}, Posición x=${fmt(w.local_x)} mm, Elevación=${fmt(w.elevation)} mm.`)
      : ['Ninguna.'];
    const doorLines = doors.length
      ? doors.map((d) => `- **${d.alias}**: Ancho=${fmt(d.width)} mm, Alto=${fmt(d.height)} mm, Muro anfitrión=${d.parent_wall}, Posición x=${fmt(d.local_x)} mm, Elevación=${fmt(d.elevation)} mm.`)
      : ['Ninguna.'];
    return [
      '# SOLICITUD TÉCNICA PARA EL PROYECTO GENERADOR CABINET VISION',
      '',
      `<!-- ${SCHEMA} units=mm source=asistente-levantamiento -->`,
      '',
      '## 1. Objetivo de modelado',
      `Modelar ${domain} compuesto por ${walls.length} muro(s), ${windows.length} ventana(s) y ${doors.length} puerta(s) con las medidas base del asistente de levantamiento AS-BUILT.`,
      '',
      '## 2. Estado de la especificación',
      '- **Continuidad:** IMPORTADA DESDE ASISTENTE DE LEVANTAMIENTO',
      '- **Unidades establecidas:** Milímetros (mm) medidos, sin conversión',
      `## 3. Muros`,
      ...wallLines,
      '',
      '## 4. Ventanas',
      ...winLines,
      '',
      '## 5. Puertas arquitectónicas',
      ...doorLines,
      '',
      '## 12. Contrato de entrega del archivo final',
      'Archivo listo para previsualizar en VoiceORD.',
      '',
      '## DSL VoiceORD',
      '',
      '```voiceord-dsl',
      dsl.trim(),
      '```',
      ''
    ].join('\n');
  }

  function buildVoiceordHandoff(project) {
    const G = global.ASBuiltGeometry;
    const domain = inferDomain(project);
    const walls = [];
    const windows = [];
    const doors = [];
    let winI = 1;
    let doorI = 1;
    let wallI = 1;

    (project.concepts || []).filter(isPlan).forEach((concept) => {
      const vmap = G.getVertexMap(concept);
      const conceptH = num(concept.heightMm, num(project.predominantHeightMm, 2600));
      (concept.walls || []).forEach((wall) => {
        const m = G.wallGeometryMetrics(wall, vmap);
        const length = num(wall.realLengthMm, num(m.geomLengthMm, 0));
        if (length <= 0) return;
        const height = num(wall.heightMm, conceptH);
        const thickness = num(wall.thicknessMm, 150);
        const angle = num(wall.angleDeg, num(m.geomAngleDeg, 0)) % 360;
        const alias = `M${wallI++}`;
        walls.push({
          alias,
          x: num(m.ax),
          y: num(m.ay),
          angle,
          length,
          height,
          thickness,
          number: walls.length + 1,
          class_code: 2,
          id: 'auto',
          top_points: (wall.topControlPoints || []).map((pt) => ({ u: num(pt.uMm), h: num(pt.heightMm, height) }))
        });
        (wall.elements || []).forEach((el) => {
          if (!isOpening(el)) return;
          const cat = el.category;
          const sub = el.subType;
          if (cat === 'WINDOW' || sub === 'VENTANA_ESTANDAR') {
            windows.push(openingPayload(el, alias, length, height, 'window', `V${winI++}`));
          } else {
            doors.push(openingPayload(el, alias, length, height, 'door', `P${doorI++}`));
          }
        });
      });
    });

    (project.concepts || []).filter(isDoorConcept).forEach((concept) => {
      const ds = concept.doorSurvey || {};
      const ev = G.evaluateDoorNineReadings(ds.widths, ds.heights, ds.thicknesses, ds.ceilingHeightMm || project.predominantHeightMm, ds.baseOffsetMm);
      const mins = ev.referenceMinimumsMm || { widthMm: 900, heightMm: 2100, thicknessMm: 150 };
      if (!walls.length) {
        walls.push({
          alias: 'M1', x: 0, y: 0, angle: 0,
          length: num(mins.widthMm) + 400,
          height: num(ds.ceilingHeightMm, num(project.predominantHeightMm, 2600)),
          thickness: num(mins.thicknessMm, 150),
          number: 1, class_code: 2, id: 'auto', top_points: []
        });
      }
      doors.push({
        alias: `P${doorI++}`,
        parent_wall: walls[0].alias,
        width: num(mins.widthMm),
        height: num(mins.heightMm),
        local_x: 0,
        elevation: num(ds.baseOffsetMm, 0),
        id: 'auto',
        source: 'door_nine_readings_minima'
      });
    });

    const dsl = buildDsl(project, domain, walls, windows, doors);
    const markdown = buildMarkdown(project, domain, walls, windows, doors, dsl);
    return {
      schema: SCHEMA,
      project_name: project.name || 'Levantamiento AS-BUILT',
      domain,
      units: 'mm',
      walls,
      windows,
      doors,
      cabinets: [],
      dsl_text: dsl,
      markdown
    };
  }

  function utf8ToB64(str) {
    if (typeof Buffer !== 'undefined') return Buffer.from(str, 'utf8').toString('base64');
    return btoa(unescape(encodeURIComponent(str)));
  }

  function payloadMarkerLines(handoff) {
    const compact = {
      schema: SCHEMA,
      project_name: handoff.project_name,
      domain: handoff.domain,
      units: 'mm',
      walls: handoff.walls,
      windows: handoff.windows,
      doors: (handoff.doors || []).map((d) => ({
        alias: d.alias, width: d.width, height: d.height, parent_wall: d.parent_wall,
        local_x: d.local_x, elevation: d.elevation, id: d.id, source: d.source
      })),
      dsl_text: handoff.dsl_text
    };
    const raw = utf8ToB64(JSON.stringify(compact));
    const chunks = [];
    for (let i = 0; i < raw.length; i += CHUNK) chunks.push(raw.slice(i, i + CHUNK));
    const total = String(chunks.length).padStart(3, '0');
    return chunks.map((chunk, i) => `${MARKER}${String(i + 1).padStart(3, '0')}/${total}:${chunk}`);
  }

  global.ASBuiltVoiceordHandoff = {
    SCHEMA,
    MARKER,
    DXF_LAYER,
    buildVoiceordHandoff,
    payloadMarkerLines
  };
})(typeof window !== 'undefined' ? window : global);
