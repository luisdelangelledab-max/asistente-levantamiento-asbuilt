# -*- coding: utf-8 -*-
"""Contrato de intercambio AS-BUILT -> VoiceORD (Voice2ORD Studio).

Serializa muros (largo, espesor, altura) y vanos (ancho, alto, posición base)
en milímetros medidos, más DSL/Markdown importables por el previsualizador.
"""
from __future__ import annotations

import base64
import json
import math
import re
from typing import Any, Dict, List, Optional, Tuple

from core_engine import (
    evaluate_door_nine_readings,
    get_vertex_map,
    wall_geometry_metrics,
)

SCHEMA = "voiceord.asbuilt.handoff/v1"
MARKER = "VOICEORD_HANDOFF_B64:"
DXF_LAYER = "A_VOICEORD_HANDOFF"
CHUNK = 96


def _num(value: Any, default: float = 0.0) -> float:
    try:
        n = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(n):
        return default
    return n


def _is_plan_concept(concept: Dict[str, Any]) -> bool:
    return concept.get("conceptType") != "PUERTA" and concept.get("mode") != "DOOR_FRONTAL"


def _is_door_concept(concept: Dict[str, Any]) -> bool:
    return concept.get("conceptType") == "PUERTA" or concept.get("mode") == "DOOR_FRONTAL"


def _is_opening(el: Dict[str, Any]) -> bool:
    cat = str(el.get("category") or "")
    sub = str(el.get("subType") or "")
    return cat in {"WINDOW", "OPENING"} or sub in {"VENTANA_ESTANDAR", "VANO_PASO", "PUERTA_MURO"}


def _fmt(value: float) -> str:
    n = round(float(value), 3)
    if abs(n - round(n)) < 1e-9:
        return str(int(round(n)))
    text = f"{n:.3f}".rstrip("0").rstrip(".")
    return text


def infer_domain(project: Dict[str, Any]) -> str:
    blob = " ".join(
        [
            str(project.get("name") or ""),
            str(project.get("notes") or ""),
            " ".join(str(c.get("name") or "") + " " + str(c.get("conceptType") or "") for c in project.get("concepts") or []),
        ]
    ).lower()
    if any(k in blob for k in ("closet", "vestidor", "walk-in", "walk in")):
        return "closet"
    return "cocina"


def _opening_payload(
    el: Dict[str, Any],
    wall_alias: str,
    wall_length: float,
    wall_height: float,
    kind: str,
    alias: str,
) -> Dict[str, Any]:
    refs = el.get("references") or {}
    width = _num(el.get("widthMm"), 900.0)
    height = _num(el.get("heightMm"), 2100.0)
    local_x = _num(refs.get("distLeftMm"), 0.0)
    if kind == "window":
        elevation = _num(refs.get("distFloorMm"), _num(el.get("sillHeightMm"), 914.3))
    else:
        elevation = _num(refs.get("distFloorMm"), _num(el.get("sillHeightMm"), 0.0))
    dist_right = _num(refs.get("distRightMm"), max(0.0, wall_length - local_x - width))
    dist_top = _num(refs.get("distTopMm"), max(0.0, wall_height - elevation - height))
    return {
        "alias": alias,
        "code": el.get("code") or alias,
        "label": el.get("label") or alias,
        "kind": kind,
        "parent_wall": wall_alias,
        "width": round(width, 3),
        "height": round(height, 3),
        "local_x": round(local_x, 3),
        "elevation": round(elevation, 3),
        "dist_right_mm": round(dist_right, 3),
        "dist_top_mm": round(dist_top, 3),
        "source": "measured_opening",
        "id": "auto",
    }


def build_voiceord_handoff(project: Dict[str, Any]) -> Dict[str, Any]:
    domain = infer_domain(project)
    walls: List[Dict[str, Any]] = []
    windows: List[Dict[str, Any]] = []
    doors: List[Dict[str, Any]] = []
    win_i = 1
    door_i = 1
    wall_i = 1

    for concept in project.get("concepts") or []:
        if not _is_plan_concept(concept):
            continue
        vmap = get_vertex_map(concept)
        concept_h = _num(concept.get("heightMm"), _num(project.get("predominantHeightMm"), 2600.0))
        for wall in concept.get("walls") or []:
            try:
                metrics = wall_geometry_metrics(wall, vmap)
            except Exception:
                continue
            length = _num(wall.get("realLengthMm"), _num(metrics.get("geomLengthMm"), 0.0))
            if length <= 0:
                continue
            height = _num(wall.get("heightMm"), concept_h)
            thickness = _num(wall.get("thicknessMm"), 150.0)
            angle = _num(wall.get("angleDeg"), _num(metrics.get("geomAngleDeg"), 0.0)) % 360.0
            alias = f"M{wall_i}"
            wall_i += 1
            walls.append(
                {
                    "alias": alias,
                    "source_code": wall.get("code") or alias,
                    "source_label": wall.get("label") or alias,
                    "x": round(_num(metrics.get("ax")), 3),
                    "y": round(_num(metrics.get("ay")), 3),
                    "angle": round(angle, 3),
                    "length": round(length, 3),
                    "height": round(height, 3),
                    "thickness": round(thickness, 3),
                    "number": 0,
                    "class_code": 2,
                    "id": "auto",
                    "top_points": [
                        {"u": round(_num(pt.get("uMm")), 3), "h": round(_num(pt.get("heightMm"), height), 3)}
                        for pt in (wall.get("topControlPoints") or [])
                        if isinstance(pt, dict)
                    ],
                }
            )
            walls[-1]["number"] = len(walls)
            for el in wall.get("elements") or []:
                if not _is_opening(el):
                    continue
                cat = str(el.get("category") or "")
                sub = str(el.get("subType") or "")
                if cat == "WINDOW" or sub == "VENTANA_ESTANDAR":
                    windows.append(_opening_payload(el, alias, length, height, "window", f"V{win_i}"))
                    win_i += 1
                else:
                    doors.append(_opening_payload(el, alias, length, height, "door", f"P{door_i}"))
                    door_i += 1

    for concept in project.get("concepts") or []:
        if not _is_door_concept(concept):
            continue
        ds = concept.get("doorSurvey") or {}
        ev = evaluate_door_nine_readings(
            ds.get("widths", {}),
            ds.get("heights", {}),
            ds.get("thicknesses", {}),
            ceiling_height_mm=_num(ds.get("ceilingHeightMm"), _num(project.get("predominantHeightMm"), 2600.0)),
            base_offset_mm=_num(ds.get("baseOffsetMm"), 0.0),
        )
        mins = ev.get("referenceMinimumsMm") or {}
        width = _num(mins.get("widthMm"), 900.0)
        height = _num(mins.get("heightMm"), 2100.0)
        thickness = _num(mins.get("thicknessMm"), 150.0)
        elevation = _num(ds.get("baseOffsetMm"), 0.0)
        parent = walls[0]["alias"] if walls else "M1"
        if not walls:
            wall_h = _num(ds.get("ceilingHeightMm"), _num(project.get("predominantHeightMm"), 2600.0))
            walls.append(
                {
                    "alias": "M1",
                    "source_code": "M01",
                    "source_label": "Muro vano de puerta",
                    "x": 0.0,
                    "y": 0.0,
                    "angle": 0.0,
                    "length": round(width + 400.0, 3),
                    "height": round(wall_h, 3),
                    "thickness": round(thickness, 3),
                    "number": 1,
                    "class_code": 2,
                    "id": "auto",
                    "top_points": [],
                }
            )
            parent = "M1"
        elif abs(walls[0]["thickness"] - 150.0) < 1e-6 or walls[0]["thickness"] <= 0:
            walls[0]["thickness"] = round(thickness, 3)
        doors.append(
            {
                "alias": f"P{door_i}",
                "code": ds.get("code") or f"P{door_i}",
                "label": concept.get("name") or f"P{door_i}",
                "kind": "door",
                "parent_wall": parent,
                "width": round(width, 3),
                "height": round(height, 3),
                "local_x": 0.0,
                "elevation": round(elevation, 3),
                "dist_right_mm": round(max(0.0, walls[0]["length"] - width) if walls else 400.0, 3),
                "dist_top_mm": round(max(0.0, walls[0]["height"] - elevation - height) if walls else 0.0, 3),
                "source": "door_nine_readings_minima",
                "nine_readings": ev.get("originalReadingsMm"),
                "id": "auto",
            }
        )
        door_i += 1

    dsl = _build_dsl(project, domain, walls, windows, doors)
    markdown = _build_markdown(project, domain, walls, windows, doors, dsl)
    return {
        "schema": SCHEMA,
        "source": "CODEX Asistente Levantamiento AS-BUILT",
        "units": "mm",
        "project_name": project.get("name") or "Levantamiento AS-BUILT",
        "domain": domain,
        "walls": walls,
        "windows": windows,
        "doors": doors,
        "cabinets": [],
        "dsl_text": dsl,
        "markdown": markdown,
        "technical_prompt": markdown,
    }


def _build_dsl(
    project: Dict[str, Any],
    domain: str,
    walls: List[Dict[str, Any]],
    windows: List[Dict[str, Any]],
    doors: List[Dict[str, Any]],
) -> str:
    name = str(project.get("name") or f"Proyecto {domain}").replace('"', "'")
    lines = [
        f'PROYECTO nombre="{name}" descripcion="Importado desde asistente de levantamiento AS-BUILT"',
        f'HABITACION nombre="{domain}" tipo={domain}',
        "",
    ]
    for w in walls:
        lines.append(
            f'MURO alias={w["alias"]} x={_fmt(w["x"])} y={_fmt(w["y"])} '
            f'angulo={_fmt(w["angle"])} largo={_fmt(w["length"])} alto={_fmt(w["height"])} '
            f'espesor={_fmt(w["thickness"])} numero={w["number"]} clase=2 id=auto'
        )
    if windows:
        lines.append("")
        for win in windows:
            lines.append(
                f'VENTANA alias={win["alias"]} ancho={_fmt(win["width"])} alto={_fmt(win["height"])} '
                f'padre={win["parent_wall"]} x={_fmt(win["local_x"])} elevacion={_fmt(win["elevation"])} id=auto'
            )
    if doors:
        lines.append("")
        for d in doors:
            lines.append(
                f'PUERTA alias={d["alias"]} ancho={_fmt(d["width"])} alto={_fmt(d["height"])} '
                f'padre={d["parent_wall"]} x={_fmt(d["local_x"])} elevacion={_fmt(d["elevation"])} id=auto'
            )
    return "\n".join(lines).strip() + "\n"


def _build_markdown(
    project: Dict[str, Any],
    domain: str,
    walls: List[Dict[str, Any]],
    windows: List[Dict[str, Any]],
    doors: List[Dict[str, Any]],
    dsl: str,
) -> str:
    parts = [
        "# SOLICITUD TÉCNICA PARA EL PROYECTO GENERADOR CABINET VISION",
        "",
        f"<!-- {SCHEMA} units=mm source=asistente-levantamiento -->",
        "",
        "## 1. Objetivo de modelado",
        f"Modelar {domain} compuesto por {len(walls)} muro(s), {len(windows)} ventana(s) y {len(doors)} puerta(s) "
        "con las medidas base del asistente de levantamiento AS-BUILT.",
        "",
        "## 2. Estado de la especificación",
        "- **Continuidad:** IMPORTADA DESDE ASISTENTE DE LEVANTAMIENTO",
        "- **Unidades establecidas:** Milímetros (mm) medidos, sin conversión",
        f"- **Dominio principal:** {domain.upper()}",
        "- **Condición operativa:** LISTA PARA PREVISUALIZAR EN VoiceORD",
        f"- **Proyecto origen:** {project.get('name') or 'Levantamiento'}",
        "",
        "## 3. Muros",
    ]
    if walls:
        for w in walls:
            parts.append(
                f"- **{w['alias']}** ({w.get('source_label') or w['alias']}): "
                f"Longitud={_fmt(w['length'])} mm, Altura={_fmt(w['height'])} mm, "
                f"Espesor={_fmt(w['thickness'])} mm, Ángulo={_fmt(w['angle'])}°, "
                f"Origen=({_fmt(w['x'])}, {_fmt(w['y'])}). Atributos: MEDIDOS."
            )
    else:
        parts.append("Ninguno.")
    parts.extend(["", "## 4. Ventanas"])
    if windows:
        for win in windows:
            parts.append(
                f"- **{win['alias']}**: Ancho={_fmt(win['width'])} mm, Alto={_fmt(win['height'])} mm, "
                f"Muro anfitrión={win['parent_wall']}, Posición x={_fmt(win['local_x'])} mm, "
                f"Elevación={_fmt(win['elevation'])} mm."
            )
    else:
        parts.append("Ninguna.")
    parts.extend(["", "## 5. Puertas arquitectónicas"])
    if doors:
        for d in doors:
            extra = ""
            if d.get("nine_readings"):
                extra = " Medida base = mínimo de 9 lecturas originales del vano."
            parts.append(
                f"- **{d['alias']}**: Ancho={_fmt(d['width'])} mm, Alto={_fmt(d['height'])} mm, "
                f"Muro anfitrión={d['parent_wall']}, Posición x={_fmt(d['local_x'])} mm, "
                f"Elevación={_fmt(d['elevation'])} mm.{extra}"
            )
    else:
        parts.append("Ninguna.")
    parts.extend(
        [
            "",
            "## 6. Muebles y configuraciones internas",
            "Ninguno (solo geometría de levantamiento).",
            "",
            "## 7. Relaciones geométricas, espaciales y dependencias",
            f"- Configuración de {len(walls)} muro(s) coordinados con continuidad angular del boceto AS-BUILT.",
            "",
            "## 8. Parámetros no especificados y ambigüedades",
            "Ninguna en muros, ventanas y puertas exportados.",
            "",
            "## 9. Instrucciones obligatorias de ejecución para el proyecto receptor",
            "Importar este Markdown o el DXF/PDF embebido en VoiceORD y reflejar las mismas cotas en el previsualizador.",
            "",
            "## 10. Restricciones de fidelidad",
            "- Conservar largo, espesor y altura de cada muro en milímetros.",
            "- Conservar ancho, alto, x local y elevación de cada ventana y puerta.",
            "",
            "## 11. Criterios de validación del resultado",
            f"- Conteo exacto: {len(walls)} muros, {len(windows)} ventanas, {len(doors)} puertas.",
            "",
            "## 12. Contrato de entrega del archivo final",
            "Archivo listo para previsualizar y, si procede, compilar a .ord.",
            "",
            "## DSL VoiceORD",
            "",
            "```voiceord-dsl",
            dsl.strip(),
            "```",
            "",
        ]
    )
    return "\n".join(parts)


def encode_payload_chunks(handoff: Dict[str, Any]) -> List[str]:
    compact = {
        "schema": SCHEMA,
        "project_name": handoff.get("project_name"),
        "domain": handoff.get("domain"),
        "units": "mm",
        "walls": [
            {k: w[k] for k in ("alias", "x", "y", "angle", "length", "height", "thickness", "number", "class_code", "id", "top_points") if k in w}
            for w in handoff.get("walls") or []
        ],
        "windows": [
            {k: w[k] for k in ("alias", "width", "height", "parent_wall", "local_x", "elevation", "id") if k in w}
            for w in handoff.get("windows") or []
        ],
        "doors": [
            {k: w[k] for k in ("alias", "width", "height", "parent_wall", "local_x", "elevation", "id", "source") if k in w}
            for w in handoff.get("doors") or []
        ],
        "dsl_text": handoff.get("dsl_text"),
    }
    raw = base64.b64encode(json.dumps(compact, ensure_ascii=False, separators=(",", ":")).encode("utf-8")).decode("ascii")
    return [raw[i : i + CHUNK] for i in range(0, len(raw), CHUNK)] or [""]


def payload_marker_lines(handoff: Dict[str, Any]) -> List[str]:
    chunks = encode_payload_chunks(handoff)
    return [f"{MARKER}{idx:03d}/{len(chunks):03d}:{chunk}" for idx, chunk in enumerate(chunks, start=1)]


def decode_handoff_from_text(text: str) -> Optional[Dict[str, Any]]:
    if not text:
        return None
    matches = re.findall(
        rf"{re.escape(MARKER)}(\d{{3}})/(\d{{3}}):([A-Za-z0-9+/=]+)",
        text,
    )
    if matches:
        total = int(matches[0][1])
        ordered = sorted(matches, key=lambda m: int(m[0]))
        blob = "".join(m[2] for m in ordered)
        if len(ordered) != total:
            return None
        try:
            return json.loads(base64.b64decode(blob).decode("utf-8"))
        except Exception:
            return None
    fence = re.search(r"```voiceord-dsl\s*(.*?)```", text, re.S)
    if fence:
        dsl = fence.group(1).strip()
        parsed = parse_voiceord_dsl(dsl)
        parsed["dsl_text"] = dsl + "\n"
        parsed["markdown"] = text
        return parsed
    if re.search(r"^\s*MURO\s+", text, re.M):
        parsed = parse_voiceord_dsl(text)
        parsed["dsl_text"] = text if text.endswith("\n") else text + "\n"
        parsed["markdown"] = text
        return parsed
    return None


def parse_voiceord_dsl(dsl: str) -> Dict[str, Any]:
    walls: List[Dict[str, Any]] = []
    windows: List[Dict[str, Any]] = []
    doors: List[Dict[str, Any]] = []
    domain = "cocina"
    project_name = "Levantamiento AS-BUILT"
    for raw in dsl.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        cmd, _, rest = line.partition(" ")
        fields = {k: (v1 if v1 else v2) for k, v1, v2 in re.findall(r'([A-Za-z_]+)=(?:"([^"]*)"|(\S+))', rest)}
        cmd_u = cmd.upper()
        if cmd_u == "PROYECTO":
            project_name = fields.get("nombre") or project_name
        elif cmd_u in {"HABITACION", "CUARTO"}:
            domain = (fields.get("tipo") or fields.get("nombre") or domain).lower()
        elif cmd_u == "MURO":
            walls.append(
                {
                    "alias": fields.get("alias") or f"M{len(walls) + 1}",
                    "x": _num(fields.get("x")),
                    "y": _num(fields.get("y")),
                    "angle": _num(fields.get("angulo")),
                    "length": _num(fields.get("largo")),
                    "height": _num(fields.get("alto")),
                    "thickness": _num(fields.get("espesor"), 150.0),
                    "number": int(_num(fields.get("numero"), len(walls) + 1)),
                    "class_code": int(_num(fields.get("clase"), 2)),
                    "id": fields.get("id") or "auto",
                }
            )
        elif cmd_u == "VENTANA":
            windows.append(
                {
                    "alias": fields.get("alias") or f"V{len(windows) + 1}",
                    "width": _num(fields.get("ancho")),
                    "height": _num(fields.get("alto")),
                    "parent_wall": fields.get("padre") or "M1",
                    "local_x": _num(fields.get("x")),
                    "elevation": _num(fields.get("elevacion"), 914.3),
                    "id": "auto",
                }
            )
        elif cmd_u == "PUERTA":
            doors.append(
                {
                    "alias": fields.get("alias") or f"P{len(doors) + 1}",
                    "width": _num(fields.get("ancho")),
                    "height": _num(fields.get("alto")),
                    "parent_wall": fields.get("padre") or "M1",
                    "local_x": _num(fields.get("x")),
                    "elevation": _num(fields.get("elevacion"), 0.0),
                    "id": "auto",
                }
            )
    return {
        "schema": SCHEMA,
        "project_name": project_name,
        "domain": domain,
        "units": "mm",
        "walls": walls,
        "windows": windows,
        "doors": doors,
        "cabinets": [],
        "dsl_text": dsl if dsl.endswith("\n") else dsl + "\n",
    }


def extract_text_from_dxf_bytes(data: bytes) -> str:
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        text = data.decode("latin-1", errors="replace")
    return text


def extract_text_from_pdf_bytes(data: bytes) -> str:
    raw_latin = data.decode("latin-1", errors="replace")
    try:
        import zlib
        inflated = []
        for m in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", data, flags=re.S):
            blob = m.group(1)
            if blob.startswith(b"\r\n"):
                blob = blob[2:]
            elif blob.startswith(b"\n"):
                blob = blob[1:]
            try:
                inflated.append(zlib.decompress(blob).decode("latin-1", errors="replace"))
            except Exception:
                continue
        if inflated:
            raw_latin += "\n" + "\n".join(inflated)
    except Exception:
        pass
    try:
        import pypdfium2 as pdfium
    except ImportError:
        return raw_latin
    pdf = pdfium.PdfDocument(data)
    try:
        chunks: List[str] = []
        for idx in range(len(pdf)):
            page = pdf[idx]
            textpage = page.get_textpage()
            try:
                chunks.append(textpage.get_text_bounded() or "")
            finally:
                textpage.close()
        extracted = "\n".join(chunks)
        return extracted + "\n" + raw_latin
    finally:
        pdf.close()
