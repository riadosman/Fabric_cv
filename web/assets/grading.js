// 4-point fabric grading (ASTM D5430 style) and timeline state.
// Pure functions, no DOM access, so they can be tested on their own.

import { FALLBACK_RULES } from './config.js';

export const IN_PER_M = 39.37;
export const YD_PER_M = 1.0936;
export const MM_PER_IN = 25.4;

/** Points for one defect by its length: <=3 in = 1, 3-6 = 2, 6-9 = 3, >9 = 4. */
export function pointsForLengthMm(lengthMm) {
  const inches = Number(lengthMm) / MM_PER_IN;
  const eps = 1e-9; // 76.2 mm / 25.4 is 3.0000000000000004 in floating point
  if (!Number.isFinite(inches) || inches <= 3 + eps) return 1;
  if (inches <= 6 + eps) return 2;
  if (inches <= 9 + eps) return 3;
  return 4;
}

/** Points of a timeline defect: the timeline's own value wins, length rule is the fallback. */
export function defectPoints(defect) {
  const p = Number(defect && defect.points);
  return Number.isFinite(p) && p >= 0 ? p : pointsForLengthMm(defect && defect.length_mm);
}

/** points x 3600 / (width_in x length_yd). Returns null when the area is unknown or zero. */
export function pointsPer100yd2(points, widthM, lengthM) {
  const widthIn = Number(widthM) * IN_PER_M;
  const lengthYd = Number(lengthM) * YD_PER_M;
  if (!(widthIn > 0) || !(lengthYd > 0)) return null;
  return (points * 3600) / (widthIn * lengthYd);
}

/** 'A' | 'B' | 'Reject' from points/100 yd2 and the roll rules. */
export function gradeFor(ppu, rules) {
  if (ppu == null || !Number.isFinite(ppu)) return null;
  if (ppu <= rules.grade_a_max) return 'A';
  if (ppu <= rules.grade_b_max) return 'B';
  return 'Reject';
}

const num = (v, fallback) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : fallback);

/** Validates and normalises a timeline JSON object. Throws on unusable input. */
export function normalizeTimeline(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Timeline is empty.');
  const defects = (Array.isArray(raw.defects) ? raw.defects : [])
    .filter((d) => d && Number.isFinite(Number(d.t)))
    .map((d, i) => ({ ...d, id: d.id ?? i + 1, t: Number(d.t) }))
    .sort((a, b) => a.t - b.t);
  const lastT = defects.length ? defects[defects.length - 1].t : 0;
  let duration = num(raw.duration_s, NaN);
  const speed = num(raw.speed_m_min, NaN);
  let rollLength = num(raw.roll_length_m, NaN);
  if (!Number.isFinite(duration) && Number.isFinite(rollLength) && speed > 0) duration = (rollLength / speed) * 60;
  if (!Number.isFinite(duration)) duration = Math.max(lastT + 1, 10);
  if (!Number.isFinite(rollLength) && speed > 0) rollLength = (duration * speed) / 60;
  if (!Number.isFinite(rollLength)) rollLength = duration; // last resort: 1 m per second
  const rawRules = raw.rules && typeof raw.rules === 'object' ? raw.rules : {};
  const rules = {
    grade_a_max: num(rawRules.grade_a_max, FALLBACK_RULES.grade_a_max),
    grade_b_max: num(rawRules.grade_b_max, FALLBACK_RULES.grade_b_max),
    min_grading_m: num(rawRules.min_grading_m, Math.min(FALLBACK_RULES.min_grading_m, rollLength / 4)),
    alert_min_points: num(rawRules.alert_min_points, FALLBACK_RULES.alert_min_points),
  };
  return {
    fps: num(raw.fps, 30),
    duration_s: duration,
    speed_m_min: Number.isFinite(speed) && speed > 0 ? speed : null,
    mm_per_px: num(raw.mm_per_px, null),
    width_m: num(raw.width_m, null),
    roll_length_m: rollLength,
    rules,
    rulesFromTimeline: 'grade_a_max' in rawRules && 'grade_b_max' in rawRules,
    defects,
    summary: raw.summary && typeof raw.summary === 'object' ? raw.summary : null,
    // optional fields (live page)
    description: typeof raw.description === 'string' ? raw.description : '',
    frames: num(raw.frames, null),
    frame_m: num(raw.frame_m, null),
  };
}

/** Metres that have passed the camera at video time t. */
export function metresAt(t, tl) {
  const time = Math.max(0, Number(t) || 0);
  const m = tl.speed_m_min ? (time * tl.speed_m_min) / 60 : (time / tl.duration_s) * tl.roll_length_m;
  return Math.min(tl.roll_length_m, m);
}

/** Video time at which a roll position (metres) reaches the camera. */
export function timeAtMetre(m, tl) {
  const metres = Math.min(tl.roll_length_m, Math.max(0, Number(m) || 0));
  const t = tl.speed_m_min ? (metres * 60) / tl.speed_m_min : (metres / tl.roll_length_m) * tl.duration_s;
  return Math.min(tl.duration_s, t);
}

/**
 * Full inspection state at time t, recomputed from scratch so seeking
 * backwards is always correct.
 */
export function stateAt(t, tl, { final = false } = {}) {
  const time = final ? Math.max(t, tl.duration_s) : t;
  const metres = final ? tl.roll_length_m : metresAt(time, tl);
  let count = 0;
  let points = 0;
  for (const d of tl.defects) {
    if (d.t > time + 1e-6) break;
    count += 1;
    points += defectPoints(d);
  }
  const ppu = pointsPer100yd2(points, tl.width_m, metres);
  const pending = !final && metres < tl.rules.min_grading_m;
  return {
    time,
    metres,
    count,
    seen: tl.defects.slice(0, count),
    points,
    ppu: ppu == null ? null : ppu,
    grade: pending || ppu == null ? null : gradeFor(ppu, tl.rules),
    pending,
    final,
  };
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // keep spreadsheet apps from evaluating text as a formula
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const round = (v, d = 2) => (Number.isFinite(Number(v)) ? Number(Number(v).toFixed(d)) : null);

/** Whole-roll CSV report generated client-side from the timeline. */
export function buildRollReportCsv(tl, { brand, title, nameFor, generatedAt = new Date() }) {
  const end = stateAt(tl.duration_s, tl, { final: true });
  const rows = [
    ['Report', `${brand} roll report (demo)`],
    ['Source', title || ''],
    ['Generated', generatedAt.toISOString()],
    ['Roll length (m)', round(tl.roll_length_m, 2)],
    ['Fabric width (m)', round(tl.width_m, 3)],
    ['Line speed (m/min)', tl.speed_m_min ?? ''],
    ['Grade limits (points/100 yd2)', `A <= ${tl.rules.grade_a_max}; B <= ${tl.rules.grade_b_max}; Reject > ${tl.rules.grade_b_max}`],
    ['Defects', end.count],
    ['Total points', end.points],
    ['Points per 100 yd2', end.ppu == null ? '' : round(end.ppu, 1)],
    ['Roll grade', end.grade ?? ''],
    ['Note', 'Simulated demonstration data. Not a production inspection record.'],
    [],
    ['defect_id', 'time_s', 'position_m', 'across_width_m', 'class_id', 'class_name', 'confidence', 'length_mm', 'length_in', 'points', 'camera_frame', 'across_mm', 'along_mm'],
    ...tl.defects.map((d) => [
      d.id,
      round(d.t, 2),
      round(d.metre ?? metresAt(d.t, tl), 2),
      round(d.x_m, 3),
      d.class_id ?? '',
      nameFor ? nameFor(d) : d.class_name ?? '',
      round(d.score, 3),
      round(d.length_mm, 1),
      round(Number(d.length_mm) / MM_PER_IN, 2),
      defectPoints(d),
      d.frame ?? '',
      round(d.w_mm, 1),
      round(d.h_mm, 1),
    ]),
  ];
  return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
