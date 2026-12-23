"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/main.ts
var main_exports = {};
__export(main_exports, {
  default: () => MdAnnotationPlugin
});
module.exports = __toCommonJS(main_exports);
var import_obsidian8 = require("obsidian");

// src/core/types.ts
function isRecord(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function isTextQuoteSelector(v) {
  return isRecord(v) && typeof v.exact === "string" && typeof v.prefix === "string" && typeof v.suffix === "string";
}
var ANNOTATION_KNOWN_KEYS = [
  "id",
  "type",
  "category",
  // Legacy alias for 'category' (pre-1.0.20). Listed as known so an old line
  // never round-trips its category into `extras` as well.
  "format",
  "selector",
  "comment",
  "author",
  "status",
  "dateCreate",
  "dateModified",
  "dateClosed"
];
function parseAnnotationValue(v) {
  if (!isRecord(v)) return null;
  if (typeof v.id !== "string" || v.id === "") return null;
  if (v.type !== "highlight" && v.type !== "comment") return null;
  const category = typeof v.category === "string" ? v.category : v.format;
  if (typeof category !== "string") return null;
  if (!isTextQuoteSelector(v.selector)) return null;
  if (typeof v.comment !== "string") return null;
  if (typeof v.author !== "string") return null;
  if (v.status !== "open" && v.status !== "closed") return null;
  if (typeof v.dateCreate !== "string") return null;
  if (typeof v.dateModified !== "string") return null;
  if (v.dateClosed !== null && typeof v.dateClosed !== "string") return null;
  const known = new Set(ANNOTATION_KNOWN_KEYS);
  let extras;
  for (const key of Object.keys(v)) {
    if (known.has(key)) continue;
    extras = extras != null ? extras : {};
    extras[key] = v[key];
  }
  const annotation = {
    id: v.id,
    type: v.type,
    category,
    selector: {
      exact: v.selector.exact,
      prefix: v.selector.prefix,
      suffix: v.selector.suffix
    },
    comment: v.comment,
    author: v.author,
    status: v.status,
    dateCreate: v.dateCreate,
    dateModified: v.dateModified,
    dateClosed: v.dateClosed
  };
  if (extras) annotation.extras = extras;
  return annotation;
}
function selectorsEqual(a, b) {
  return a.exact === b.exact && a.prefix === b.prefix && a.suffix === b.suffix;
}

// src/core/block.ts
var BLOCK_OPEN = "%%md-annotation";
var BLOCK_CLOSE = "%%";
function isMarkerLine(line, marker) {
  return line.trimEnd() === marker;
}
var FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
function fencedLines(lines) {
  var _a, _b, _c;
  const fenced = /* @__PURE__ */ new Set();
  let i = 0;
  while (i < lines.length) {
    const open = FENCE_RE.exec((_a = lines[i]) != null ? _a : "");
    const run = open == null ? void 0 : open[1];
    if (run === void 0) {
      i++;
      continue;
    }
    const ch = run.charAt(0);
    let close = -1;
    for (let j = i + 1; j < lines.length; j++) {
      const m = FENCE_RE.exec((_b = lines[j]) != null ? _b : "");
      const r = m == null ? void 0 : m[1];
      if (r !== void 0 && r.charAt(0) === ch && r.length >= run.length && ((_c = lines[j]) != null ? _c : "").trim() === r) {
        close = j;
        break;
      }
    }
    if (close === -1) {
      i++;
      continue;
    }
    for (let k = i; k <= close; k++) fenced.add(k);
    i = close + 1;
  }
  return fenced;
}
function locateBlock(lines) {
  let fenced = null;
  let openIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line === void 0 || !isMarkerLine(line, BLOCK_OPEN)) continue;
    fenced != null ? fenced : fenced = fencedLines(lines);
    if (fenced.has(i)) continue;
    openIdx = i;
    break;
  }
  if (openIdx === -1) return null;
  let closeIdx = -1;
  for (let i = openIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line !== void 0 && isMarkerLine(line, BLOCK_CLOSE)) {
      closeIdx = i;
      break;
    }
  }
  return { openIdx, closeIdx };
}
function blockRangeOf(lines, at) {
  var _a, _b, _c, _d;
  const lastIdx = at.closeIdx === -1 ? lines.length - 1 : at.closeIdx;
  let start = 0;
  for (let i = 0; i < at.openIdx; i++) start += ((_b = (_a = lines[i]) == null ? void 0 : _a.length) != null ? _b : 0) + 1;
  let end = start;
  for (let i = at.openIdx; i <= lastIdx; i++) {
    end += (_d = (_c = lines[i]) == null ? void 0 : _c.length) != null ? _d : 0;
    if (i < lastIdx) end += 1;
  }
  return { start, end };
}
function blankRange(doc, range) {
  return doc.slice(0, range.start) + doc.slice(range.start, range.end).replace(/[^\n]/g, " ") + doc.slice(range.end);
}
function parseDocument(doc) {
  const lines = doc.split("\n");
  const at = locateBlock(lines);
  if (at === null) {
    return {
      body: doc,
      matchBody: doc,
      blockRange: null,
      annotations: [],
      unparseable: [],
      legacyCategoryKey: false
    };
  }
  const { openIdx, closeIdx } = at;
  const blockRange = blockRangeOf(lines, at);
  const contentEnd = closeIdx === -1 ? lines.length : closeIdx;
  const contentLines = lines.slice(openIdx + 1, contentEnd);
  const tailLines = closeIdx === -1 ? [] : lines.slice(closeIdx + 1);
  const tail = tailLines.join("\n");
  const bodyLines = lines.slice(0, openIdx);
  const hasTail = tail.trim() !== "";
  const body = hasTail ? bodyLines.join("\n") + "\n" + tail : bodyLines.join("\n");
  const matchBody = hasTail ? blankRange(doc, blockRange) : body;
  const annotations = [];
  const unparseable = [];
  let legacyCategoryKey = false;
  for (const raw of contentLines) {
    const trimmed = raw.trim();
    if (trimmed === "") continue;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (e) {
      unparseable.push(raw);
      continue;
    }
    const annotation = parseAnnotationValue(parsed);
    if (annotation) {
      annotations.push(annotation);
      if (usesLegacyCategoryKey(parsed)) legacyCategoryKey = true;
    } else unparseable.push(raw);
  }
  return { body, matchBody, blockRange, annotations, unparseable, legacyCategoryKey };
}
function usesLegacyCategoryKey(parsed) {
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const r = parsed;
  return typeof r.category !== "string" && typeof r.format === "string";
}
function findBlockRange(doc) {
  const lines = doc.split("\n");
  const at = locateBlock(lines);
  return at === null ? null : blockRangeOf(lines, at);
}
function touchesBlock(block, from, to) {
  if (block === null) return false;
  if (from === to) return from > block.start && from <= block.end;
  return from < block.end && to > block.start;
}
function serializeAnnotationLine(a) {
  const out = {
    id: a.id,
    type: a.type,
    category: a.category,
    selector: { exact: a.selector.exact, prefix: a.selector.prefix, suffix: a.selector.suffix },
    comment: a.comment,
    author: a.author,
    status: a.status,
    dateCreate: a.dateCreate,
    dateModified: a.dateModified,
    dateClosed: a.dateClosed
  };
  if (a.extras) {
    const known = new Set(ANNOTATION_KNOWN_KEYS);
    for (const key of Object.keys(a.extras)) {
      if (!known.has(key)) out[key] = a.extras[key];
    }
  }
  return JSON.stringify(out).replace(/%/g, "\\u0025");
}
function composeDocument(body, annotations, unparseable) {
  if (annotations.length === 0 && unparseable.length === 0) return body;
  const bodyLines = body === "" ? [] : body.split("\n");
  const last = bodyLines[bodyLines.length - 1];
  if (bodyLines.length > 0 && last !== void 0 && last.trimEnd() !== "") bodyLines.push("");
  const blockLines = [
    BLOCK_OPEN,
    ...annotations.map(serializeAnnotationLine),
    ...unparseable,
    BLOCK_CLOSE,
    ""
  ];
  return [...bodyLines, ...blockLines].join("\n");
}
function upsertAnnotation(doc, annotation) {
  const { body, annotations, unparseable } = parseDocument(doc);
  const idx = annotations.findIndex((a) => a.id === annotation.id);
  if (idx === -1) annotations.push(annotation);
  else annotations[idx] = annotation;
  return composeDocument(body, annotations, unparseable);
}
function updateAnnotation(doc, id, patch) {
  const { body, annotations, unparseable } = parseDocument(doc);
  const idx = annotations.findIndex((a) => a.id === id);
  if (idx === -1) return doc;
  const current = annotations[idx];
  if (!current) return doc;
  annotations[idx] = { ...current, ...patch, id };
  return composeDocument(body, annotations, unparseable);
}
function removeAnnotation(doc, id) {
  const { body, annotations, unparseable } = parseDocument(doc);
  const next = annotations.filter((a) => a.id !== id);
  if (next.length === annotations.length) return doc;
  return composeDocument(body, next, unparseable);
}
function removeAnnotations(doc, ids) {
  if (ids.length === 0) return doc;
  const drop = new Set(ids);
  const { body, annotations, unparseable } = parseDocument(doc);
  const next = annotations.filter((a) => !drop.has(a.id));
  if (next.length === annotations.length) return doc;
  return composeDocument(body, next, unparseable);
}
function renameAnnotationCategory(doc, oldName, newName) {
  const { body, annotations, unparseable } = parseDocument(doc);
  let changed = false;
  for (const a of annotations) {
    if (a.category === oldName) {
      a.category = newName;
      changed = true;
    }
  }
  if (!changed) return doc;
  return composeDocument(body, annotations, unparseable);
}
function removeUnparseableLine(doc, raw) {
  const { body, annotations, unparseable } = parseDocument(doc);
  const idx = unparseable.indexOf(raw);
  if (idx === -1) return doc;
  const next = [...unparseable.slice(0, idx), ...unparseable.slice(idx + 1)];
  return composeDocument(body, annotations, next);
}
function normalizeBlock(doc) {
  const { body, annotations, unparseable } = parseDocument(doc);
  if (annotations.length === 0 && unparseable.length === 0) return doc;
  return composeDocument(body, annotations, unparseable);
}

// src/api.ts
function clone(a) {
  return { ...structuredClone(a), format: a.category };
}
var CATEGORY_COMMAND_PREFIX = "md-annotation:apply-";
function createApi(vault, getCategoryNames, live = () => null) {
  const getCategoryCommandId = (categoryName) => getCategoryNames().includes(categoryName) ? `${CATEGORY_COMMAND_PREFIX}${categoryName}` : null;
  const diskCache = /* @__PURE__ */ new Map();
  const fromDisk = async (file) => {
    const hit = diskCache.get(file.path);
    if (hit && hit.mtime === file.stat.mtime) return hit.annotations;
    const doc = await vault.cachedRead(file);
    const annotations = doc.includes(BLOCK_OPEN) ? parseDocument(doc).annotations : [];
    diskCache.set(file.path, { mtime: file.stat.mtime, annotations });
    return annotations;
  };
  const annotationsOf = async (file) => {
    var _a;
    return (_a = live(file.path)) != null ? _a : await fromDisk(file);
  };
  return {
    getCategoryNames,
    getCategoryCommandId,
    getFormatNames: getCategoryNames,
    getFormatCommandId: getCategoryCommandId,
    async getAnnotations(path) {
      const file = vault.getFileByPath(path);
      if (!file || file.extension !== "md") return [];
      return (await annotationsOf(file)).map(clone);
    },
    async getAllAnnotations() {
      const out = [];
      const present = /* @__PURE__ */ new Set();
      for (const file of vault.getMarkdownFiles()) {
        present.add(file.path);
        const annotations = await annotationsOf(file);
        if (annotations.length > 0) {
          out.push({ path: file.path, annotations: annotations.map(clone) });
        }
      }
      for (const path of [...diskCache.keys()]) if (!present.has(path)) diskCache.delete(path);
      return out;
    }
  };
}

// src/clipboard.ts
var import_obsidian = require("obsidian");

// src/core/annotation.ts
var ID_RANDOM_CHARS = 8;
function generateAnnotationId(nowMs, random) {
  const t = Math.max(0, Math.floor(nowMs)).toString(36);
  const span = 36 ** ID_RANDOM_CHARS;
  const clamped = Math.min(Math.max(random, 0), 1 - 1 / span);
  const r = Math.floor(clamped * span).toString(36).padStart(ID_RANDOM_CHARS, "0");
  return `${t}-${r}`;
}
function generateUniqueIds(count, nowMs, random, taken = /* @__PURE__ */ new Set()) {
  const seen = new Set(taken);
  const out = [];
  while (out.length < count) {
    const id = generateAnnotationId(nowMs, random());
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
function formatTimestamp(nowMs) {
  return new Date(nowMs).toISOString();
}
function createAnnotation(input) {
  const created = formatTimestamp(input.nowMs);
  return {
    id: input.id,
    type: input.type,
    category: input.category,
    selector: input.selector,
    comment: input.comment,
    author: input.author,
    status: "open",
    dateCreate: created,
    dateModified: created,
    dateClosed: null
  };
}

// src/core/overlap.ts
function rangesConflict(from, to, start, end) {
  const newPoint = from === to;
  const oldPoint = start === end;
  if (newPoint && oldPoint) return false;
  if (newPoint) return from > start && from < end;
  if (oldPoint) return start > from && start < to;
  return from < end && to > start;
}
function findConflictingAnnotation(annotations, outcomes, from, to, ignoreId = null) {
  for (const annotation of annotations) {
    if (annotation.id === ignoreId) continue;
    const outcome = outcomes.get(annotation.id);
    if ((outcome == null ? void 0 : outcome.status) !== "matched") continue;
    if (rangesConflict(from, to, outcome.start, outcome.end)) return annotation;
  }
  return null;
}

// src/core/matcher.ts
var CONTEXT_LENGTH = 32;
var HIGH_CONFIDENCE = 0.75;
var REPAIR_CONFIDENCE = 0.5;
var AMBIGUITY_MARGIN = 0.05;
var FUZZY_MIN_QUOTE_LENGTH = 8;
var ANCHOR_KEY_LENGTH = 16;
function captureSelector(text, start, end, contextLength = CONTEXT_LENGTH) {
  return {
    exact: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - contextLength), start),
    suffix: text.slice(end, Math.min(text.length, end + contextLength))
  };
}
function indicesOf(text, needle) {
  const out = [];
  if (needle === "") return out;
  let i = text.indexOf(needle);
  while (i !== -1) {
    out.push(i);
    i = text.indexOf(needle, i + 1);
  }
  return out;
}
function backwardOverlap(expected, text, pos) {
  let n = 0;
  while (n < expected.length && pos - n - 1 >= 0 && text.charAt(pos - n - 1) === expected.charAt(expected.length - 1 - n)) {
    n++;
  }
  return n;
}
function forwardOverlap(expected, text, pos) {
  let n = 0;
  while (n < expected.length && pos + n < text.length && text.charAt(pos + n) === expected.charAt(n)) {
    n++;
  }
  return n;
}
function contextScore(text, start, end, selector) {
  const prefixScore = selector.prefix === "" ? 1 : backwardOverlap(selector.prefix, text, start) / selector.prefix.length;
  const suffixScore = selector.suffix === "" ? 1 : forwardOverlap(selector.suffix, text, end) / selector.suffix.length;
  return (prefixScore + suffixScore) / 2;
}
function bigrams(s) {
  var _a;
  const map = /* @__PURE__ */ new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const bg = s.slice(i, i + 2);
    map.set(bg, ((_a = map.get(bg)) != null ? _a : 0) + 1);
  }
  return map;
}
function diceSimilarity(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const aBigrams = bigrams(a);
  const bBigrams = bigrams(b);
  let overlap = 0;
  for (const [bg, countA] of aBigrams) {
    const countB = bBigrams.get(bg);
    if (countB !== void 0) overlap += Math.min(countA, countB);
  }
  return 2 * overlap / (a.length - 1 + (b.length - 1));
}
function resolveExact(text, selector, minConfidence) {
  const occurrences = indicesOf(text, selector.exact);
  if (occurrences.length === 0) return null;
  const scored = occurrences.map((start) => ({
    start,
    end: start + selector.exact.length,
    ctx: contextScore(text, start, start + selector.exact.length, selector)
  })).sort((a, b) => b.ctx - a.ctx || a.start - b.start);
  const perfect = scored.filter((s) => s.ctx === 1);
  if (perfect.length === 1) {
    const hit = perfect[0];
    if (!hit) return null;
    return { status: "matched", start: hit.start, end: hit.end, confidence: 1, refreshedSelector: null };
  }
  if (perfect.length > 1) return { status: "orphaned", reason: "ambiguous" };
  const best = scored[0];
  if (!best) return null;
  if (occurrences.length === 1) {
    const confidence2 = 0.75 + 0.25 * best.ctx;
    return acceptWithRefresh(text, best.start, best.end, confidence2, selector);
  }
  const second = scored[1];
  if (second && best.ctx - second.ctx < AMBIGUITY_MARGIN) {
    return { status: "orphaned", reason: "ambiguous" };
  }
  const confidence = 0.5 + 0.5 * best.ctx;
  if (confidence < minConfidence) return { status: "orphaned", reason: "ambiguous" };
  return acceptWithRefresh(text, best.start, best.end, confidence, selector);
}
function contextAnchoredCandidates(text, selector) {
  const exact = selector.exact;
  const prefixKey = selector.prefix.slice(-ANCHOR_KEY_LENGTH);
  const suffixKey = selector.suffix.slice(0, ANCHOR_KEY_LENGTH);
  const maxGap = exact.length * 2 + CONTEXT_LENGTH;
  const ranges = [];
  const prefixEnds = prefixKey === "" ? [] : indicesOf(text, prefixKey).map((i) => i + prefixKey.length);
  const suffixStarts = suffixKey === "" ? [] : indicesOf(text, suffixKey);
  for (const p of prefixEnds) {
    for (const s of suffixStarts) {
      if (s >= p && s - p <= maxGap) ranges.push({ start: p, end: s });
    }
    ranges.push({ start: p, end: Math.min(text.length, p + exact.length) });
  }
  for (const s of suffixStarts) {
    ranges.push({ start: Math.max(0, s - exact.length), end: s });
  }
  const seen = /* @__PURE__ */ new Set();
  const candidates = [];
  for (const r of ranges) {
    if (r.end <= r.start) continue;
    const key = `${r.start}:${r.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const sim = diceSimilarity(text.slice(r.start, r.end), exact);
    candidates.push({ start: r.start, end: r.end, score: 0.5 + 0.5 * sim });
  }
  return candidates;
}
function fuzzyScanCandidates(text, selector) {
  const exact = selector.exact;
  if (exact.length < FUZZY_MIN_QUOTE_LENGTH || text.length < exact.length) return [];
  const step = Math.max(1, Math.floor(exact.length / 4));
  const coarseHits = [];
  for (let i = 0; i + exact.length <= text.length; i += step) {
    if (diceSimilarity(text.slice(i, i + exact.length), exact) >= 0.6) coarseHits.push(i);
  }
  const refined = [];
  for (const hit of coarseHits) {
    let bestStart = hit;
    let bestSim = 0;
    const from = Math.max(0, hit - step);
    const to = Math.min(text.length - exact.length, hit + step);
    for (let i = from; i <= to; i++) {
      const sim = diceSimilarity(text.slice(i, i + exact.length), exact);
      if (sim > bestSim) {
        bestSim = sim;
        bestStart = i;
      }
    }
    const last = refined[refined.length - 1];
    if (last && Math.abs(bestStart - last.start) < exact.length) {
      if (bestSim > last.sim) {
        last.start = bestStart;
        last.sim = bestSim;
      }
    } else {
      refined.push({ start: bestStart, sim: bestSim });
    }
  }
  return refined.map((r) => ({
    start: r.start,
    end: r.start + exact.length,
    score: 0.85 * r.sim
  }));
}
function sameSite(a, b) {
  const inter = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  if (inter <= 0) return false;
  const shorter = Math.min(a.end - a.start, b.end - b.start);
  return inter >= shorter / 2;
}
function pickCandidate(text, candidates, selector, minConfidence) {
  const sorted = [...candidates].sort((a, b) => b.score - a.score || a.start - b.start);
  const best = sorted[0];
  if (!best || best.score < minConfidence) return null;
  const rival = sorted.slice(1).find((c) => !sameSite(best, c));
  if (rival && best.score - rival.score < AMBIGUITY_MARGIN) {
    return { status: "orphaned", reason: "ambiguous" };
  }
  return acceptWithRefresh(text, best.start, best.end, Math.min(best.score, 0.99), selector);
}
function acceptWithRefresh(text, start, end, confidence, selector) {
  const captured = captureSelector(text, start, end);
  return {
    status: "matched",
    start,
    end,
    confidence,
    refreshedSelector: selectorsEqual(captured, selector) ? null : captured
  };
}
function resolvePoint(text, selector, minConfidence) {
  const prefixKey = selector.prefix.slice(-ANCHOR_KEY_LENGTH);
  const suffixKey = selector.suffix.slice(0, ANCHOR_KEY_LENGTH);
  if (prefixKey === "" && suffixKey === "") return { status: "orphaned", reason: "not-found" };
  const positions = /* @__PURE__ */ new Set();
  for (const i of indicesOf(text, prefixKey)) positions.add(i + prefixKey.length);
  for (const i of indicesOf(text, suffixKey)) positions.add(i);
  const scored = [...positions].map((pos) => ({ pos, score: contextScore(text, pos, pos, selector) })).sort((a, b) => b.score - a.score || a.pos - b.pos);
  const best = scored[0];
  if (!best || best.score < minConfidence) return { status: "orphaned", reason: "not-found" };
  const rival = scored.slice(1).find((c) => c.pos !== best.pos);
  if (rival && best.score - rival.score < AMBIGUITY_MARGIN) {
    return { status: "orphaned", reason: "ambiguous" };
  }
  return acceptWithRefresh(text, best.pos, best.pos, Math.min(best.score, 1), selector);
}
function resolveSelector(text, selector, minConfidence = HIGH_CONFIDENCE) {
  if (selector.exact === "") return resolvePoint(text, selector, minConfidence);
  const exactResult = resolveExact(text, selector, minConfidence);
  if (exactResult) return exactResult;
  const anchored = pickCandidate(
    text,
    contextAnchoredCandidates(text, selector),
    selector,
    minConfidence
  );
  if (anchored) return anchored;
  const fuzzy = pickCandidate(text, fuzzyScanCandidates(text, selector), selector, minConfidence);
  if (fuzzy) return fuzzy;
  return { status: "orphaned", reason: "not-found" };
}
function repairSelector(text, selector) {
  return resolveSelector(text, selector, REPAIR_CONFIDENCE);
}
var ResolveCache = class {
  constructor() {
    this.text = null;
    this.orphans = /* @__PURE__ */ new Map();
  }
  lookup(text, selector) {
    if (text !== this.text) return void 0;
    return this.orphans.get(selectorKey(selector));
  }
  remember(text, selector, result) {
    if (text !== this.text) {
      this.text = text;
      this.orphans.clear();
    }
    this.orphans.set(selectorKey(selector), result);
  }
  // A new text invalidates everything, even before anything is remembered.
  begin(text) {
    if (text === this.text) return;
    this.text = text;
    this.orphans.clear();
  }
};
function selectorKey(selector) {
  return JSON.stringify([selector.exact, selector.prefix, selector.suffix]);
}
function resolveSelectors(text, selectors, cache = null) {
  cache == null ? void 0 : cache.begin(text);
  const out = /* @__PURE__ */ new Map();
  for (const { id, selector } of selectors) {
    const known = cache == null ? void 0 : cache.lookup(text, selector);
    if (known) {
      out.set(id, known);
      continue;
    }
    const result = resolveSelector(text, selector);
    if (result.status === "orphaned") cache == null ? void 0 : cache.remember(text, selector, result);
    out.set(id, result);
  }
  return out;
}

// src/core/transfer.ts
function buildTransfer(body, placed, from, to) {
  const start = Math.max(0, Math.min(from, to));
  const end = Math.min(body.length, Math.max(from, to));
  const annotations = [];
  for (const { annotation, start: aStart, end: aEnd } of placed) {
    const point = aStart === aEnd;
    if (point) {
      if (aStart < start || aStart > end) continue;
    } else if (aEnd <= start || aStart >= end) {
      continue;
    }
    const clippedStart = Math.max(aStart, start) - start;
    const clippedEnd = Math.min(aEnd, end) - start;
    const carried = {
      start: clippedStart,
      end: clippedEnd,
      type: annotation.type,
      category: annotation.category,
      comment: annotation.comment,
      author: annotation.author,
      status: annotation.status,
      // Preserved: when the highlight was first made is a fact about the
      // annotation, not about this copy. dateModified is set at paste.
      dateCreate: annotation.dateCreate,
      dateClosed: annotation.dateClosed
    };
    if (annotation.extras) carried.extras = { ...annotation.extras };
    annotations.push(carried);
  }
  annotations.sort((a, b) => a.start - b.start || a.end - b.end);
  return { version: 1, text: body.slice(start, end), annotations };
}
function transferToAnnotations(transfer, ctx) {
  const out = [];
  for (const [i, carried] of transfer.annotations.entries()) {
    const id = ctx.ids[i];
    if (id === void 0 || id === "") continue;
    const start = ctx.insertOffset + carried.start;
    const end = ctx.insertOffset + carried.end;
    if (start < 0 || end > ctx.body.length || end < start) continue;
    const annotation = {
      id,
      type: carried.type,
      category: carried.category,
      selector: captureSelector(ctx.body, start, end),
      comment: carried.comment,
      author: carried.author,
      status: carried.status,
      dateCreate: carried.dateCreate,
      dateModified: ctx.nowIso,
      dateClosed: carried.dateClosed
    };
    if (carried.extras) annotation.extras = { ...carried.extras };
    out.push(annotation);
  }
  return out;
}

// src/clipboard.ts
var AnnotationClipboard = class {
  constructor(host) {
    this.host = host;
    // The last "Copy selection with annotations": the copied text plus the
    // annotations covering it. Held in memory only — it is provenance for a
    // paste in this session, not a document, so it deliberately does not
    // survive a restart (and does not cross into another Obsidian window).
    this.transfer = null;
  }
  // Stashes the selected text together with every annotation covering it,
  // and puts the plain text on the system clipboard so an ordinary Ctrl+V
  // still does the obvious thing.
  copy(editor, ctx) {
    var _a, _b;
    const path = (_a = ctx.file) == null ? void 0 : _a.path;
    if (path === void 0) return;
    const from = editor.posToOffset(editor.getCursor("from"));
    const to = editor.posToOffset(editor.getCursor("to"));
    if (from === to) {
      new import_obsidian.Notice("Select some text to copy");
      return;
    }
    const note = this.host.readEditorNote(path, editor.getValue());
    if (to > note.body.length || touchesBlock(note.blockRange, from, to)) {
      new import_obsidian.Notice("The annotation block itself cannot be copied with annotations");
      return;
    }
    const transfer = buildTransfer(note.body, placedIn(note), from, to);
    this.transfer = transfer;
    void ((_b = navigator.clipboard) == null ? void 0 : _b.writeText(transfer.text).catch(() => void 0));
    const n = transfer.annotations.length;
    new import_obsidian.Notice(
      n === 0 ? "Copied \u2014 no annotations in the selection" : `Copied with ${n} annotation${n === 1 ? "" : "s"}`
    );
  }
  // Inserts the stashed text at the cursor and writes its annotations into
  // the destination note, re-anchored against the text as it now reads
  // there. Pasting INTO an existing annotation still pastes the text, but
  // its annotations are left behind — an annotation is never nested inside
  // another one.
  paste(editor, ctx) {
    var _a;
    const path = (_a = ctx.file) == null ? void 0 : _a.path;
    if (path === void 0) return;
    const transfer = this.transfer;
    if (!transfer) {
      new import_obsidian.Notice("Nothing copied yet \u2014 copy a selection with annotations first");
      return;
    }
    const from = editor.posToOffset(editor.getCursor("from"));
    const to = editor.posToOffset(editor.getCursor("to"));
    const before = this.host.readEditorNote(path, editor.getValue());
    if (to > before.body.length || touchesBlock(before.blockRange, from, to)) {
      new import_obsidian.Notice("Cannot paste into the annotation block");
      return;
    }
    const conflict = transfer.annotations.length > 0 ? findConflictingAnnotation(before.annotations, before.outcomes, from, to) : null;
    editor.replaceSelection(transfer.text);
    if (conflict) {
      new import_obsidian.Notice(
        "Pasted the text only \u2014 its annotations would land inside an existing annotation"
      );
      return;
    }
    const after = this.host.readEditorNote(path, editor.getValue());
    const nowMs = Date.now();
    const annotations = transferToAnnotations(transfer, {
      body: after.body,
      insertOffset: from,
      ids: generateUniqueIds(
        transfer.annotations.length,
        nowMs,
        Math.random,
        new Set(after.annotations.map((a) => a.id))
      ),
      nowIso: formatTimestamp(nowMs)
    });
    const placed = [];
    for (const [i, annotation] of annotations.entries()) {
      const carried = transfer.annotations[i];
      if (!carried) continue;
      placed.push({ annotation, start: from + carried.start, end: from + carried.end });
    }
    if (placed.length > 0) this.host.addPlaced(path, placed);
    const n = placed.length;
    new import_obsidian.Notice(
      n === 0 ? "Pasted \u2014 no annotations travelled with the text" : `Pasted with ${n} annotation${n === 1 ? "" : "s"}`
    );
  }
};
function placedIn(note) {
  const placed = [];
  for (const annotation of note.annotations) {
    const outcome = note.outcomes.get(annotation.id);
    if ((outcome == null ? void 0 : outcome.status) !== "matched") continue;
    placed.push({ annotation, start: outcome.start, end: outcome.end });
  }
  return placed;
}

// src/core/orphans.ts
function isOrphaned(outcome) {
  return !outcome || outcome.status === "orphaned";
}
function orphanIds(annotations, outcomes) {
  return annotations.filter((a) => isOrphaned(outcomes.get(a.id))).map((a) => a.id);
}
var OrphanTracker = class {
  constructor(scheduler, delayMs, enabled, onSettled) {
    this.scheduler = scheduler;
    this.delayMs = delayMs;
    this.enabled = enabled;
    this.onSettled = onSettled;
    this.known = /* @__PURE__ */ new Map();
    this.pending = /* @__PURE__ */ new Map();
    this.timers = /* @__PURE__ */ new Map();
  }
  track(path, annotations, outcomes) {
    var _a;
    const nowOrphaned = new Set(orphanIds(annotations, outcomes));
    const previously = this.known.get(path);
    this.known.set(path, nowOrphaned);
    if (!this.enabled()) return;
    if (previously === void 0) return;
    const pending = (_a = this.pending.get(path)) != null ? _a : /* @__PURE__ */ new Set();
    for (const id of [...pending]) {
      if (!nowOrphaned.has(id)) pending.delete(id);
    }
    for (const id of nowOrphaned) {
      if (!previously.has(id)) pending.add(id);
    }
    this.clearTimer(path);
    if (pending.size === 0) {
      this.pending.delete(path);
      return;
    }
    this.pending.set(path, pending);
    this.timers.set(
      path,
      this.scheduler.set(() => {
        var _a2;
        this.timers.delete(path);
        const ids = [...(_a2 = this.pending.get(path)) != null ? _a2 : []];
        this.pending.delete(path);
        if (ids.length > 0) this.onSettled(path, ids);
      }, this.delayMs)
    );
  }
  // The ids were deleted on purpose — they are no longer "known orphans".
  drop(path, ids) {
    const known = this.known.get(path);
    const pending = this.pending.get(path);
    for (const id of ids) {
      known == null ? void 0 : known.delete(id);
      pending == null ? void 0 : pending.delete(id);
    }
  }
  forget(path) {
    this.clearTimer(path);
    this.pending.delete(path);
    this.known.delete(path);
  }
  // A renamed note keeps its history: what was already orphaned stays
  // "already known", and a prompt still waiting moves with it.
  rename(oldPath, newPath) {
    if (oldPath === newPath) return;
    const known = this.known.get(oldPath);
    const pending = this.pending.get(oldPath);
    const hadTimer = this.timers.has(oldPath);
    this.forget(oldPath);
    this.forget(newPath);
    if (known) this.known.set(newPath, known);
    if (pending && pending.size > 0) {
      this.pending.set(newPath, pending);
      if (hadTimer) {
        this.timers.set(
          newPath,
          this.scheduler.set(() => {
            var _a;
            this.timers.delete(newPath);
            const ids = [...(_a = this.pending.get(newPath)) != null ? _a : []];
            this.pending.delete(newPath);
            if (ids.length > 0) this.onSettled(newPath, ids);
          }, this.delayMs)
        );
      }
    }
  }
  dispose() {
    for (const timer of this.timers.values()) this.scheduler.clear(timer);
    this.timers.clear();
    this.pending.clear();
    this.known.clear();
  }
  clearTimer(path) {
    const timer = this.timers.get(path);
    if (timer !== void 0) {
      this.scheduler.clear(timer);
      this.timers.delete(path);
    }
  }
};

// src/core/queue.ts
var WriteQueue = class {
  constructor(io, delayMs, scheduler, onError = () => void 0) {
    this.io = io;
    this.delayMs = delayMs;
    this.scheduler = scheduler;
    this.onError = onError;
    this.pending = /* @__PURE__ */ new Map();
    // Mutations that have left the debounce window but whose write has not
    // settled yet, per key — still "unwritten" as far as a reader is concerned.
    this.inflight = /* @__PURE__ */ new Map();
    // Global write chain — every write appends here, giving strict sequencing.
    this.chain = Promise.resolve();
    this.disposed = false;
  }
  // Queue a mutation for `key`. Restarts that key's debounce window.
  request(key, mutation) {
    if (this.disposed) return;
    const entry = this.pending.get(key);
    if (entry) {
      entry.mutations.push(mutation);
      this.scheduler.clear(entry.timer);
      entry.timer = this.scheduler.set(() => this.fire(key), this.delayMs);
      return;
    }
    this.pending.set(key, {
      mutations: [mutation],
      timer: this.scheduler.set(() => this.fire(key), this.delayMs)
    });
  }
  // Move everything still waiting for `oldKey` onto `newKey` (a file was
  // renamed inside the debounce window). Without this the timer would fire
  // against a path that no longer exists and the edits would be lost. When
  // `newKey` already has pending work, oldKey's mutations run first — they
  // were requested first.
  rename(oldKey, newKey) {
    if (oldKey === newKey) return;
    const entry = this.pending.get(oldKey);
    if (!entry) return;
    this.scheduler.clear(entry.timer);
    this.pending.delete(oldKey);
    const existing = this.pending.get(newKey);
    if (existing) {
      this.scheduler.clear(existing.timer);
      entry.mutations.push(...existing.mutations);
    }
    entry.timer = this.scheduler.set(() => this.fire(newKey), this.delayMs);
    this.pending.set(newKey, entry);
  }
  // Drop everything still waiting for `key` (its file was deleted: there is
  // nothing left to write to, and reporting that as a failed write would
  // only alarm the user who just deleted it).
  discard(key) {
    const entry = this.pending.get(key);
    if (!entry) return;
    this.scheduler.clear(entry.timer);
    this.pending.delete(key);
  }
  // True while `key` has mutations that are queued or being written.
  hasPending(key) {
    return this.pending.has(key) || this.inflight.has(key);
  }
  // `text` as it will read once every unwritten mutation for `key` has been
  // applied (in-flight ones first, then the debounced ones, in order). Lets
  // a reader that re-parses the note before the write lands see the edits
  // it has already been promised. Every mutation the plugin queues is a
  // pure, idempotent block rewrite, so applying one here and again on the
  // real write is harmless.
  preview(key, text) {
    var _a, _b, _c;
    let out = text;
    for (const batch of (_a = this.inflight.get(key)) != null ? _a : []) for (const m of batch) out = m(out);
    for (const m of (_c = (_b = this.pending.get(key)) == null ? void 0 : _b.mutations) != null ? _c : []) out = m(out);
    return out;
  }
  // Keys with mutations still inside their debounce window.
  pendingKeys() {
    return [...this.pending.keys()];
  }
  get pendingCount() {
    return this.pending.size;
  }
  // Fire all pending debounce windows immediately and wait for every queued
  // write to settle.
  flush() {
    for (const key of [...this.pending.keys()]) {
      const entry = this.pending.get(key);
      if (entry) this.scheduler.clear(entry.timer);
      this.fire(key);
    }
    return this.chain;
  }
  dispose() {
    this.disposed = true;
    for (const entry of this.pending.values()) this.scheduler.clear(entry.timer);
    this.pending.clear();
    this.inflight.clear();
  }
  fire(key) {
    var _a;
    const entry = this.pending.get(key);
    if (!entry) return;
    this.pending.delete(key);
    const mutations = entry.mutations;
    const combined = (text) => mutations.reduce((acc, m) => m(acc), text);
    const batches = (_a = this.inflight.get(key)) != null ? _a : [];
    batches.push(mutations);
    this.inflight.set(key, batches);
    const settle = () => {
      const list = this.inflight.get(key);
      if (!list) return;
      const idx = list.indexOf(mutations);
      if (idx !== -1) list.splice(idx, 1);
      if (list.length === 0) this.inflight.delete(key);
    };
    this.chain = this.chain.then(() => this.io.process(key, combined)).catch((error) => {
      this.onError(key, error);
    }).finally(settle);
  }
};

// src/core/settings.ts
var GUTTER_MIN_WIDTH = 140;
var GUTTER_MAX_WIDTH = 480;
var GUTTER_DEFAULT_WIDTH = 220;
function makeToolbarHighlight(onLight, onDark) {
  return {
    toolbarUuid: "",
    itemUuid: "",
    on: { light: colorOption(onLight), dark: colorOption(onDark) },
    off: { light: colorOption(), dark: colorOption() }
  };
}
function colorOption(color = "") {
  return { enabled: color !== "", color };
}
function partStyle(fr = "", bg = "") {
  return { fr: colorOption(fr), bg: colorOption(bg) };
}
function makeCategoryStyle() {
  return { use: true, fontSize: "", light: partStyle(), dark: partStyle() };
}
function isUnsafeKey(key) {
  return key === "__proto__" || key === "constructor" || key === "prototype";
}
function defaultSettings() {
  return {
    author: "",
    categoryStyles: {
      Yellow: {
        use: true,
        fontSize: "",
        light: partStyle("", "#fff3a3"),
        dark: partStyle("", "#7a6f1f")
      }
    },
    annotationFormattingEnabled: true,
    commentsFormattingEnabled: true,
    commentsHiddenEnabled: false,
    hideAnnotationBlock: false,
    bodyEndLineEnabled: false,
    bodyEndLineColor: { light: colorOption("#b0b0b0"), dark: colorOption("#5a5a5a") },
    gutterAnnotationsEnabled: true,
    gutterCommentsEnabled: true,
    gutterAnnotationsSide: "right",
    gutterCommentsSide: "right",
    gutterWidth: GUTTER_DEFAULT_WIDTH,
    gutterOnlyWhenAnnotated: true,
    gutterAnnotationsFontSize: "",
    gutterCommentsFontSize: "",
    gutterAnnotationsToolbar: makeToolbarHighlight("#fff3a3", "#7a6f1f"),
    gutterCommentsToolbar: makeToolbarHighlight("#c8e6c9", "#2e5d33"),
    textClickJumpToolbar: makeToolbarHighlight("#fff3a3", "#7a6f1f"),
    autoRepairOrphans: false,
    promptOnNewOrphan: true,
    syncTextAndSidebar: true,
    sidebarClickJumpsToText: true,
    textClickJumpsToSidebar: true,
    commentStyle: {
      light: partStyle("", "#c8e6c9"),
      dark: partStyle("", "#2e5d33")
    }
  };
}
function asRecord(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? v : null;
}
function readString(v) {
  return typeof v === "string" ? v : "";
}
function readGutterSide(v, fallback) {
  return v === "left" || v === "right" ? v : fallback;
}
function clampGutterWidth(value) {
  if (!Number.isFinite(value)) return GUTTER_DEFAULT_WIDTH;
  return Math.min(GUTTER_MAX_WIDTH, Math.max(GUTTER_MIN_WIDTH, Math.round(value)));
}
function readColorOption(v) {
  const r = asRecord(v);
  if (!r) return colorOption();
  return { enabled: r.enabled === true, color: readString(r.color) };
}
function readPartStyle(v) {
  const r = asRecord(v);
  if (!r) return partStyle();
  return { fr: readColorOption(r.fr), bg: readColorOption(r.bg) };
}
function legacyPartStyle(v) {
  const r = asRecord(v);
  if (!r) return partStyle();
  return partStyle(readString(r.fontColor), readString(r.backgroundColor));
}
function readThemedPartStyles(v) {
  const r = asRecord(v);
  if (!r) return { light: partStyle(), dark: partStyle() };
  return { light: readPartStyle(r.light), dark: readPartStyle(r.dark) };
}
function readThemedColorOption(v, fallback) {
  const r = asRecord(v);
  if (!r) return fallback;
  return { light: readColorOption(r.light), dark: readColorOption(r.dark) };
}
function readToolbarHighlight(v, fallback) {
  const r = asRecord(v);
  if (!r) return fallback;
  let on = fallback.on;
  if (asRecord(r.on)) {
    on = readThemedColorOption(r.on, fallback.on);
  } else if (asRecord(r.style)) {
    const legacy = readThemedPartStyles(r.style);
    on = { light: legacy.light.bg, dark: legacy.dark.bg };
  }
  return {
    toolbarUuid: readString(r.toolbarUuid),
    itemUuid: readString(r.itemUuid),
    on,
    off: readThemedColorOption(r.off, fallback.off)
  };
}
function readCategoryStyle(v) {
  const r = asRecord(v);
  if (!r) return makeCategoryStyle();
  return {
    use: r.use !== false,
    fontSize: readString(r.fontSize),
    light: readPartStyle(r.light),
    dark: readPartStyle(r.dark)
  };
}
function normalizeSettings(raw) {
  var _a;
  const s = defaultSettings();
  const r = asRecord(raw);
  if (!r) return s;
  if (typeof r.author === "string") s.author = r.author;
  const booleanKeys = [
    "annotationFormattingEnabled",
    "commentsFormattingEnabled",
    "commentsHiddenEnabled",
    "hideAnnotationBlock",
    "bodyEndLineEnabled",
    "gutterAnnotationsEnabled",
    "gutterCommentsEnabled",
    "gutterOnlyWhenAnnotated",
    "autoRepairOrphans",
    "promptOnNewOrphan",
    "syncTextAndSidebar",
    "sidebarClickJumpsToText",
    "textClickJumpsToSidebar"
  ];
  for (const key of booleanKeys) {
    if (typeof r[key] === "boolean") s[key] = r[key];
  }
  s.gutterAnnotationsSide = readGutterSide(r.gutterAnnotationsSide, s.gutterAnnotationsSide);
  s.gutterCommentsSide = readGutterSide(r.gutterCommentsSide, s.gutterCommentsSide);
  if (typeof r.gutterWidth === "number") s.gutterWidth = clampGutterWidth(r.gutterWidth);
  if (typeof r.gutterAnnotationsFontSize === "string") {
    s.gutterAnnotationsFontSize = r.gutterAnnotationsFontSize;
  }
  if (typeof r.gutterCommentsFontSize === "string") {
    s.gutterCommentsFontSize = r.gutterCommentsFontSize;
  }
  s.gutterAnnotationsToolbar = readToolbarHighlight(
    r.gutterAnnotationsToolbar,
    s.gutterAnnotationsToolbar
  );
  s.gutterCommentsToolbar = readToolbarHighlight(r.gutterCommentsToolbar, s.gutterCommentsToolbar);
  s.textClickJumpToolbar = readToolbarHighlight(r.textClickJumpToolbar, s.textClickJumpToolbar);
  const styles = (_a = asRecord(r.categoryStyles)) != null ? _a : asRecord(r.formatStyles);
  if (styles) {
    const next = {};
    for (const [name, value] of Object.entries(styles)) {
      if (name === "" || isUnsafeKey(name)) continue;
      const v = asRecord(value);
      if (!v) continue;
      next[name] = readCategoryStyle(v);
    }
    if (Object.keys(next).length > 0) s.categoryStyles = next;
  } else if (Array.isArray(r.formats)) {
    const next = {};
    for (const item of r.formats) {
      const f = asRecord(item);
      if (!f) continue;
      const name = readString(f.name) !== "" ? readString(f.name) : readString(f.id);
      if (name === "" || isUnsafeKey(name) || next[name]) continue;
      const style = asRecord(f.style);
      next[name] = {
        use: true,
        fontSize: "",
        light: legacyPartStyle(style == null ? void 0 : style.light),
        dark: legacyPartStyle(style == null ? void 0 : style.dark)
      };
    }
    if (Object.keys(next).length > 0) s.categoryStyles = next;
  }
  const bel = asRecord(r.bodyEndLineColor);
  if (bel) {
    s.bodyEndLineColor = { light: readColorOption(bel.light), dark: readColorOption(bel.dark) };
  }
  const cs = asRecord(r.commentStyle);
  if (cs) {
    const light = asRecord(cs.light);
    if (light && ("fr" in light || "bg" in light)) {
      s.commentStyle = readThemedPartStyles(cs);
    } else {
      s.commentStyle = { light: legacyPartStyle(cs.light), dark: legacyPartStyle(cs.dark) };
    }
  }
  return s;
}
var CATEGORIES_EXPORT_VERSION = 1;
function exportCategories(settings) {
  const payload = {
    version: CATEGORIES_EXPORT_VERSION,
    categoryStyles: settings.categoryStyles,
    commentStyle: settings.commentStyle
  };
  return JSON.stringify(payload, null, "	");
}
function readCategoryStyleRecord(v) {
  const styles = asRecord(v);
  const next = {};
  if (!styles) return next;
  for (const [name, value] of Object.entries(styles)) {
    if (name === "" || isUnsafeKey(name)) continue;
    if (!asRecord(value)) continue;
    next[name] = readCategoryStyle(value);
  }
  return next;
}
function parseCategoriesImport(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return null;
  }
  const r = asRecord(raw);
  if (!r) return null;
  const source = "categoryStyles" in r ? r.categoryStyles : "formatStyles" in r ? r.formatStyles : raw;
  const categoryStyles = readCategoryStyleRecord(source);
  if (Object.keys(categoryStyles).length === 0) return null;
  const commentStyle = asRecord(r.commentStyle) ? readThemedPartStyles(r.commentStyle) : null;
  return { categoryStyles, commentStyle };
}
function mergeCategories(current, incoming, mode) {
  if (mode === "replace") {
    return { categoryStyles: { ...incoming }, added: Object.keys(incoming), skipped: [] };
  }
  const categoryStyles = { ...current };
  const added = [];
  const skipped = [];
  for (const [name, style] of Object.entries(incoming)) {
    if (name in categoryStyles) {
      skipped.push(name);
      continue;
    }
    categoryStyles[name] = style;
    added.push(name);
  }
  return { categoryStyles, added, skipped };
}
function normalizeHex(value) {
  const v = value.trim();
  if (v === "") return "";
  if (/^#[0-9a-fA-F]{6}$/.test(v)) return v;
  if (/^[0-9a-fA-F]{6}$/.test(v)) return "#" + v;
  return "";
}
function isValidHex(v) {
  return /^#[0-9a-fA-F]{6}$/.test(v);
}
function isValidFontSize(value) {
  const v = value.trim();
  if (v === "") return false;
  return /^\d+(\.\d+)?(px|pt|em|rem|%|vh|vw)$/.test(v) || /^[a-zA-Z-]+$/.test(v);
}
var HIGHLIGHT_CLASS = "mdann-hl";
var BODY_END_LINE_CLASS = "mdann-body-end";
var COMMENT_CLASS = "mdann-comment";
var MARKER_CLASS = "mdann-marker";
var ANCHOR_CLASS = "mdann-anchor";
var WIDGET_HL_CLASS = "mdann-widget-hl";
function unstyledHighlightClasses() {
  return HIGHLIGHT_CLASS;
}
function categoryClass(categoryName) {
  return "mdann-f-" + categoryName.replace(/[^a-zA-Z0-9_-]/g, "-");
}
function firstUsedCategoryName(settings) {
  for (const [name, style] of Object.entries(settings.categoryStyles)) {
    if (style.use) return name;
  }
  return "";
}
function usableCategoryNames(settings) {
  return Object.entries(settings.categoryStyles).filter(([, style]) => style.use).map(([name]) => name);
}
function resolveStyle(annotationType, categoryName, settings) {
  if (annotationType === "comment" && categoryName === "") {
    return { style: settings.commentStyle, fontSize: "" };
  }
  const exact = settings.categoryStyles[categoryName];
  if (exact == null ? void 0 : exact.use) return { style: exact, fontSize: exact.fontSize };
  const fallback = settings.categoryStyles[firstUsedCategoryName(settings)];
  return fallback ? { style: fallback, fontSize: fallback.fontSize } : null;
}
function enabledColor(opt) {
  return opt.enabled && isValidHex(opt.color) ? opt.color : "";
}
function toolbarHighlightColor(highlight, active, dark) {
  const themed = active ? highlight.on : highlight.off;
  return enabledColor(dark ? themed.dark : themed.light);
}
function bodyEndLineColor(settings, dark) {
  const opt = dark ? settings.bodyEndLineColor.dark : settings.bodyEndLineColor.light;
  return enabledColor(opt);
}
function highlightStyleVars(annotationType, categoryName, settings) {
  const resolved = resolveStyle(annotationType, categoryName, settings);
  if (!resolved) return {};
  const { style, fontSize } = resolved;
  const color = (opt, fallback) => enabledColor(opt) || fallback;
  const vars = {
    "--mdann-light-fg": color(style.light.fr, "inherit"),
    "--mdann-light-bg": color(style.light.bg, "transparent"),
    "--mdann-dark-fg": color(style.dark.fr, "inherit"),
    "--mdann-dark-bg": color(style.dark.bg, "transparent")
  };
  if (isValidFontSize(fontSize)) vars["font-size"] = fontSize.trim();
  return vars;
}
function highlightStyleText(annotationType, categoryName, settings) {
  return Object.entries(highlightStyleVars(annotationType, categoryName, settings)).map(([prop, value]) => `${prop}: ${value};`).join(" ");
}
function gutterStyleVars(annotationType, categoryName, settings) {
  const resolved = resolveStyle(annotationType, categoryName, settings);
  if (!resolved) return {};
  const { style } = resolved;
  const vars = {};
  const put = (name, opt) => {
    const color = enabledColor(opt);
    if (color !== "") vars[name] = color;
  };
  put("--mdann-g-light-fg", style.light.fr);
  put("--mdann-g-light-bg", style.light.bg);
  put("--mdann-g-dark-fg", style.dark.fr);
  put("--mdann-g-dark-bg", style.dark.bg);
  const gutterFontSize = annotationType === "comment" ? settings.gutterCommentsFontSize : settings.gutterAnnotationsFontSize;
  if (isValidFontSize(gutterFontSize)) vars["font-size"] = gutterFontSize.trim();
  return vars;
}
var HIGHLIGHT_STYLE_PROPS = [
  "--mdann-light-fg",
  "--mdann-light-bg",
  "--mdann-dark-fg",
  "--mdann-dark-bg",
  "font-size"
];
var GUTTER_STYLE_PROPS = [
  "--mdann-g-light-fg",
  "--mdann-g-light-bg",
  "--mdann-g-dark-fg",
  "--mdann-g-dark-bg",
  "font-size"
];
function highlightClasses(annotationType, categoryName, settings) {
  var _a;
  if (annotationType === "comment" && categoryName === "") {
    return `${HIGHLIGHT_CLASS} ${COMMENT_CLASS}`;
  }
  const known = (_a = settings.categoryStyles[categoryName]) == null ? void 0 : _a.use;
  const name = known ? categoryName : firstUsedCategoryName(settings);
  return name === "" ? HIGHLIGHT_CLASS : `${HIGHLIGHT_CLASS} ${categoryClass(name)}`;
}
function markerClasses() {
  return `${MARKER_CLASS} ${COMMENT_CLASS}`;
}

// src/core/text.ts
function excerpt(text, max) {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max / 2 ? cut.slice(0, space) : cut) + "\u2026";
}
function minimalChange(current, next) {
  if (current === next) return null;
  let start = 0;
  const shortest = Math.min(current.length, next.length);
  while (start < shortest && current[start] === next[start]) start++;
  let endCurrent = current.length;
  let endNext = next.length;
  while (endCurrent > start && endNext > start && current[endCurrent - 1] === next[endNext - 1]) {
    endCurrent--;
    endNext--;
  }
  return { from: start, to: endCurrent, insert: next.slice(start, endNext) };
}

// src/editor/applyEdit.ts
var import_state = require("@codemirror/state");
function applyThroughEditors(views, pathOf, path, mutate) {
  for (const view of views) {
    if (pathOf(view) !== path) continue;
    const current = view.state.doc.toString();
    const change = minimalChange(current, mutate(current));
    if (change === null) return true;
    view.dispatch({
      changes: change,
      annotations: import_state.Transaction.addToHistory.of(false)
    });
    return true;
  }
  return false;
}

// src/core/ordering.ts
function numberComments(annotations, outcomes) {
  const matched = [];
  for (const a of annotations) {
    if (a.type !== "comment") continue;
    const outcome = outcomes.get(a.id);
    if ((outcome == null ? void 0 : outcome.status) === "matched") matched.push({ id: a.id, start: outcome.start });
  }
  matched.sort((x, y) => x.start - y.start);
  const map = /* @__PURE__ */ new Map();
  matched.forEach((m, i) => map.set(m.id, i + 1));
  return map;
}
function lineNumberAt(body, offset) {
  const clamped = Math.max(0, Math.min(offset, body.length));
  let line = 1;
  for (let i = 0; i < clamped; i++) {
    if (body.charCodeAt(i) === 10) line++;
  }
  return line;
}
function nearestAnnotationId(annotations, outcomes, offset) {
  let best = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const a of annotations) {
    const outcome = outcomes.get(a.id);
    if ((outcome == null ? void 0 : outcome.status) !== "matched") continue;
    const dist = offset < outcome.start ? outcome.start - offset : offset > outcome.end ? offset - outcome.end : 0;
    if (dist < bestDist) {
      bestDist = dist;
      best = a.id;
    }
  }
  return best;
}

// src/editor/gutterCards.ts
var CARD_GAP = 6;
var LEADER_JOIN = 10;
var PLACEHOLDER_MAX = 60;
var MIN_TEXT_WIDTH = 280;
var CardLayers = class {
  constructor(doc, host, getPath, onEdit) {
    this.host = host;
    this.getPath = getPath;
    this.onEdit = onEdit;
    this.cards = /* @__PURE__ */ new Map();
    this.doc = doc;
    this.layers = { left: this.createLayer("left"), right: this.createLayer("right") };
  }
  // Move both layers into `parent`. Reading view rebuilds its content element
  // on every re-render, so the layers have to be re-homed rather than assumed
  // to still be attached.
  mount(parent) {
    if (this.layers.left.parentElement !== parent) parent.appendChild(this.layers.left);
    if (this.layers.right.parentElement !== parent) parent.appendChild(this.layers.right);
  }
  destroy() {
    this.cards.clear();
    this.layers.left.remove();
    this.layers.right.remove();
  }
  setLayerBox(side, left, width) {
    this.layers[side].setCssProps({ left: `${left}px`, width: `${width}px` });
  }
  setLayerWidth(width) {
    this.layers.left.setCssProps({ width: `${width}px` });
    this.layers.right.setCssProps({ width: `${width}px` });
  }
  // Create or update the card for one annotation, and return it.
  upsert(annotation, side, commentNumber, settings) {
    var _a;
    const card = (_a = this.cards.get(annotation.id)) != null ? _a : this.createCard(annotation.id, side);
    if (card.side !== side) {
      this.attach(card, side);
      card.top = Number.NaN;
    }
    const label = commentNumber === void 0 ? "" : String(commentNumber);
    if (card.num.textContent !== label) card.num.textContent = label;
    const placeholder = annotation.type === "comment" ? "Comment\u2026" : excerpt(annotation.selector.exact, PLACEHOLDER_MAX) || "Note\u2026";
    if (card.text.placeholder !== placeholder) card.text.placeholder = placeholder;
    if (this.doc.activeElement !== card.text && card.rendered !== annotation.comment) {
      card.text.value = annotation.comment;
      card.rendered = annotation.comment;
    }
    card.root.classList.toggle("mdann-gutter-card-closed", annotation.status === "closed");
    const vars = gutterStyleVars(annotation.type, annotation.category, settings);
    applyStyleProps(card.root, vars);
    applyStyleProps(card.leader, vars);
    return card;
  }
  // Drop every card that is no longer wanted.
  prune(wanted) {
    for (const [id, card] of this.cards) {
      if (wanted.has(id)) continue;
      card.root.remove();
      card.leader.remove();
      this.cards.delete(id);
    }
  }
  // Grow every note box that needs it to fit its text, in batched phases —
  // all reads, then all collapses, then all scrollHeight reads, then all
  // final heights — so the browser reflows once for the whole set instead of
  // once per card. Callers confine this to their measure phase. A card is
  // skipped when neither its text, the available width, nor the font size
  // has changed (the font size lives on card.root — font: inherit on the
  // textarea — so it is part of the cache key, or a size-only settings
  // change would leave the box stuck at its old height).
  autoSizeAll(cards) {
    const todo = [];
    for (const card of cards) {
      const key = `${card.text.clientWidth} ${card.root.style.fontSize} ${card.text.value}`;
      if (card.sizedFor !== key) todo.push({ card, key });
    }
    if (todo.length === 0) return;
    for (const { card } of todo) card.text.addClass("mdann-gutter-text-measuring");
    const heights = todo.map(({ card }) => card.text.scrollHeight);
    todo.forEach(({ card, key }, i) => {
      var _a;
      card.text.removeClass("mdann-gutter-text-measuring");
      card.text.setCssProps({ height: `${(_a = heights[i]) != null ? _a : 0}px` });
      card.sizedFor = key;
    });
  }
  // Cards want to sit level with their anchor; when two would overlap the
  // lower one is pushed down, and its leader stretches back up to the line it
  // belongs to.
  place(items) {
    for (const side of ["left", "right"]) {
      const laid = [];
      for (const item of items) {
        if (item.side !== side) continue;
        if (item.anchorY === null) this.hideCard(item.id);
        else laid.push({ id: item.id, anchorY: item.anchorY, height: item.height });
      }
      laid.sort((a, b) => a.anchorY - b.anchorY);
      let cursor = Number.NEGATIVE_INFINITY;
      for (const item of laid) {
        const top = Math.max(item.anchorY, cursor);
        this.placeCard(item.id, top, item.anchorY);
        cursor = top + item.height + CARD_GAP;
      }
    }
  }
  hideAll() {
    for (const id of this.cards.keys()) this.hideCard(id);
  }
  // ── DOM construction ─────────────────────────────────────────────────────
  createLayer(side) {
    const el = this.doc.createElement("div");
    el.className = `mdann-gutter mdann-gutter-${side}`;
    return el;
  }
  createCard(id, side) {
    const leader = this.doc.createElement("div");
    leader.className = "mdann-gutter-leader mdann-gutter-hidden";
    const tick = this.doc.createElement("div");
    tick.className = "mdann-gutter-tick";
    leader.appendChild(tick);
    const root = this.doc.createElement("div");
    root.className = "mdann-gutter-card mdann-gutter-hidden";
    root.setAttribute("data-mdann-id", id);
    const num = this.doc.createElement("span");
    num.className = "mdann-gutter-num";
    root.appendChild(num);
    const text = this.doc.createElement("textarea");
    text.className = "mdann-gutter-text";
    text.rows = 1;
    root.appendChild(text);
    const card = {
      root,
      leader,
      tick,
      num,
      text,
      side,
      rendered: "",
      top: Number.NaN,
      sizedFor: ""
    };
    this.attach(card, side);
    text.addEventListener("focus", () => {
      root.classList.add("mdann-gutter-card-active");
      this.host.flashAnnotationInText(id);
    });
    text.addEventListener("blur", () => root.classList.remove("mdann-gutter-card-active"));
    text.addEventListener("input", () => this.onEdit());
    text.addEventListener("change", () => {
      card.rendered = text.value;
      this.host.setComment(this.getPath(), id, text.value);
    });
    text.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") text.blur();
    });
    root.addEventListener("mousedown", (event) => event.stopPropagation());
    root.addEventListener("click", (event) => {
      this.host.revealFromGutter(this.getPath(), id);
      if (event.target === root) text.focus();
    });
    this.cards.set(id, card);
    return card;
  }
  attach(card, side) {
    const layer = this.layers[side];
    layer.appendChild(card.leader);
    layer.appendChild(card.root);
    card.side = side;
    card.root.classList.toggle("mdann-gutter-card-left", side === "left");
    card.leader.classList.toggle("mdann-gutter-leader-left", side === "left");
  }
  placeCard(id, top, anchorY) {
    const card = this.cards.get(id);
    if (!card) return;
    card.root.classList.remove("mdann-gutter-hidden");
    card.leader.classList.remove("mdann-gutter-hidden");
    if (card.top !== top) {
      card.root.setCssProps({ top: `${top}px` });
      card.top = top;
    }
    const join = top + LEADER_JOIN;
    card.leader.setCssProps({
      top: `${Math.min(join, anchorY)}px`,
      height: `${Math.abs(join - anchorY)}px`
    });
    card.tick.classList.toggle("mdann-gutter-tick-bottom", anchorY > join);
  }
  hideCard(id) {
    const card = this.cards.get(id);
    if (!card) return;
    card.root.classList.add("mdann-gutter-hidden");
    card.leader.classList.add("mdann-gutter-hidden");
    card.top = Number.NaN;
  }
};
function gutterShows(annotation, settings) {
  return annotation.type === "comment" ? settings.gutterCommentsEnabled : settings.gutterAnnotationsEnabled;
}
function gutterSideFor(annotation, settings) {
  return annotation.type === "comment" ? settings.gutterCommentsSide : settings.gutterAnnotationsSide;
}
function gutterContent(annotations, outcomes) {
  var _a;
  const matched = { annotations: false, comments: false };
  const present = { annotations: false, comments: false };
  for (const annotation of annotations) {
    const key = annotation.type === "comment" ? "comments" : "annotations";
    present[key] = true;
    if (((_a = outcomes.get(annotation.id)) == null ? void 0 : _a.status) === "matched") matched[key] = true;
  }
  return { matched, present };
}
function gutterOpenTypes(settings, content, previous) {
  const open = (key, enabled) => {
    if (!enabled) return false;
    if (!settings.gutterOnlyWhenAnnotated) return true;
    if (content.matched[key]) return true;
    return previous[key] && content.present[key];
  };
  return {
    annotations: open("annotations", settings.gutterAnnotationsEnabled),
    comments: open("comments", settings.gutterCommentsEnabled)
  };
}
function activeGutterSides(settings, open) {
  const active = (side) => open.annotations && settings.gutterAnnotationsSide === side || open.comments && settings.gutterCommentsSide === side;
  return { left: active("left"), right: active("right") };
}
function applyStyleProps(el, vars) {
  for (const prop of GUTTER_STYLE_PROPS) {
    if (!(prop in vars)) el.style.removeProperty(prop);
  }
  for (const [prop, value] of Object.entries(vars)) el.style.setProperty(prop, value);
}

// src/editor/gutterLayer.ts
var MIN_STRIP = 60;
var EditorGutter = class {
  constructor(view, host) {
    this.view = view;
    // Document offset each card is anchored to — the CodeMirror-specific half of
    // a card's position, so it lives here rather than on the shared card.
    this.anchors = /* @__PURE__ */ new Map();
    this.path = "";
    this.width = GUTTER_DEFAULT_WIDTH;
    this.activeSides = { left: false, right: false };
    // Which types currently have an open margin. Kept across passes because
    // closing one is hysteretic — see gutterOpenTypes.
    this.openTypes = { annotations: false, comments: false };
    this.suppressed = false;
    this.measurePending = false;
    this.layoutDirty = false;
    this.destroyed = false;
    this.doc = view.dom.ownerDocument;
    this.cards = new CardLayers(
      this.doc,
      host,
      () => this.path,
      () => this.requestLayout()
    );
    this.cards.mount(view.scrollDOM);
    view.dom.classList.add("mdann-gutter-host");
  }
  destroy() {
    this.destroyed = true;
    this.activeSides = { left: false, right: false };
    this.applyPadding();
    this.cards.destroy();
    this.view.dom.classList.remove(
      "mdann-gutter-host",
      "mdann-gutter-on-left",
      "mdann-gutter-on-right",
      "mdann-gutter-suppressed"
    );
  }
  // Reconcile the cards against the current annotations.
  sync(path, annotations, outcomes, settings) {
    if (this.destroyed) return;
    this.path = path;
    this.applyMargins(settings, gutterContent(annotations, outcomes));
    const numbers = numberComments(annotations, outcomes);
    const docLength = this.view.state.doc.length;
    const wanted = /* @__PURE__ */ new Set();
    for (const annotation of annotations) {
      if (!gutterShows(annotation, settings)) continue;
      const outcome = outcomes.get(annotation.id);
      if (!outcome || outcome.status !== "matched") continue;
      wanted.add(annotation.id);
      this.anchors.set(annotation.id, Math.max(0, Math.min(outcome.start, docLength)));
      this.cards.upsert(
        annotation,
        gutterSideFor(annotation, settings),
        numbers.get(annotation.id),
        settings
      );
    }
    this.cards.prune(wanted);
    for (const id of [...this.anchors.keys()]) {
      if (!wanted.has(id)) this.anchors.delete(id);
    }
    this.requestLayout();
  }
  // Re-place the existing cards without touching their content — the editor
  // resized, reflowed, or scrolled a new stretch of document into view.
  requestLayout() {
    if (this.destroyed) return;
    if (this.measurePending) {
      this.layoutDirty = true;
      return;
    }
    this.measurePending = true;
    this.view.requestMeasure({
      read: (view) => {
        this.layoutDirty = false;
        return this.measure(view);
      },
      write: (measured) => {
        this.measurePending = false;
        this.position(measured);
        if (this.layoutDirty) this.requestLayout();
      }
    });
  }
  // Reserve the margin the cards occupy. Padding is applied per side, not per
  // card, so adding a second annotation never shifts the text — only opening
  // or closing a side does, and styles.css transitions that.
  applyMargins(settings, content) {
    this.width = clampGutterWidth(settings.gutterWidth);
    this.openTypes = gutterOpenTypes(settings, content, this.openTypes);
    this.activeSides = activeGutterSides(settings, this.openTypes);
    const dom = this.view.dom;
    dom.classList.toggle("mdann-gutter-on-left", this.activeSides.left);
    dom.classList.toggle("mdann-gutter-on-right", this.activeSides.right);
    this.cards.setLayerWidth(this.width);
    this.applyPadding();
  }
  // The room itself. This has to be an inline !important declaration, not a
  // rule in styles.css: Obsidian puts --file-margins on .cm-content and themes
  // re-declare it, so a plugin stylesheet loses the cascade no matter what
  // specificity it uses — and a gutter with no padding behind it draws its
  // cards straight over the text.
  applyPadding() {
    const content = this.view.contentDOM;
    const set = (prop, on) => {
      if (on) content.style.setProperty(prop, `${this.width}px`, "important");
      else content.style.removeProperty(prop);
    };
    set("padding-left", this.activeSides.left && !this.suppressed);
    set("padding-right", this.activeSides.right && !this.suppressed);
  }
  // ── Measure / position ───────────────────────────────────────────────────
  measure(view) {
    var _a;
    const scroller = view.scrollDOM;
    const reserved = (this.activeSides.left ? this.width : 0) + (this.activeSides.right ? this.width : 0);
    const suppressed = scroller.clientWidth < reserved + MIN_TEXT_WIDTH;
    if (suppressed) {
      return { leftX: 0, leftW: 0, rightX: 0, rightW: 0, suppressed, items: [] };
    }
    const scrollRect = scroller.getBoundingClientRect();
    const contentRect = view.contentDOM.getBoundingClientRect();
    const originX = scrollRect.left - scroller.scrollLeft;
    const originY = scrollRect.top - scroller.scrollTop;
    const items = [];
    const shown = [];
    for (const [id, card] of this.cards.cards) {
      const anchor = this.anchors.get(id);
      const coords = anchor === void 0 ? null : anchorCoords(view, id, anchor);
      if (!coords) items.push({ id, side: card.side, anchorY: null, height: 0 });
      else shown.push({ id, card, top: coords.top });
    }
    this.cards.autoSizeAll(shown.map((s) => s.card));
    for (const { id, card, top } of shown) {
      items.push({ id, side: card.side, anchorY: top - originY, height: card.root.offsetHeight });
    }
    const style = (_a = this.doc.defaultView) == null ? void 0 : _a.getComputedStyle(view.contentDOM);
    const strip = (value) => {
      const n = value === void 0 ? Number.NaN : Number.parseFloat(value);
      return Number.isFinite(n) && n >= MIN_STRIP ? n : this.width;
    };
    const rightW = strip(style == null ? void 0 : style.paddingRight);
    return {
      leftX: contentRect.left - originX,
      leftW: strip(style == null ? void 0 : style.paddingLeft),
      rightX: contentRect.right - originX - rightW,
      rightW,
      suppressed,
      items
    };
  }
  position(m) {
    if (this.destroyed) return;
    this.view.dom.classList.toggle("mdann-gutter-suppressed", m.suppressed);
    if (this.suppressed !== m.suppressed) {
      this.suppressed = m.suppressed;
      this.applyPadding();
    }
    if (m.suppressed) return;
    this.cards.setLayerBox("left", m.leftX, m.leftW);
    this.cards.setLayerBox("right", m.rightX, m.rightW);
    this.cards.place(m.items);
  }
};
function anchorCoords(view, id, pos) {
  const painted = view.contentDOM.querySelector(`.cm-table-widget [data-mdann-id="${CSS.escape(id)}"]`);
  if (painted) {
    const rect = painted.getBoundingClientRect();
    if (rect.height > 0 || rect.width > 0) return { top: rect.top };
  }
  for (const range of view.visibleRanges) {
    if (pos >= range.from && pos <= range.to) return view.coordsAtPos(pos);
  }
  return null;
}

// src/editor/livePreview.ts
var import_state2 = require("@codemirror/state");
var import_view = require("@codemirror/view");
var import_obsidian2 = require("obsidian");

// src/core/tables.ts
var DELIMITER_ROW = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;
var PIPED_ROW = /^\|/;
var UNPIPED_ROW = /^\s*[^|].*\|/;
function looksLikeTableRow(line) {
  return line.includes("|");
}
function isDelimiterRow(line) {
  return line.includes("-") && DELIMITER_ROW.test(line);
}
function rowRuleFor(header) {
  return header.startsWith("|") ? PIPED_ROW : UNPIPED_ROW;
}
function splitRow(line, lineStart) {
  var _a;
  const cells = [];
  const push = (from, to) => {
    const raw = line.slice(from, to);
    const lead = raw.length - raw.trimStart().length;
    const text = raw.trim();
    cells.push({ text, start: lineStart + from + lead, end: lineStart + from + lead + text.length });
  };
  let segStart = 0;
  let i = 0;
  while (i < line.length) {
    if (line[i] === "\\") {
      i += 2;
      continue;
    }
    if (line[i] === "|") {
      push(segStart, i);
      segStart = i + 1;
    }
    i++;
  }
  push(segStart, line.length);
  if (cells.length > 0 && ((_a = cells[0]) == null ? void 0 : _a.text) === "" && line.trimStart().startsWith("|")) cells.shift();
  const last = cells[cells.length - 1];
  if (cells.length > 0 && (last == null ? void 0 : last.text) === "" && line.trimEnd().endsWith("|")) cells.pop();
  return cells;
}
function tableGrids(text) {
  var _a, _b, _c;
  const lines = text.split("\n");
  const lineStarts = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }
  const grids = [];
  let i = 0;
  while (i < lines.length) {
    const header = lines[i];
    const delimiter = lines[i + 1];
    if (header !== void 0 && delimiter !== void 0 && looksLikeTableRow(header) && isDelimiterRow(delimiter)) {
      const rule = rowRuleFor(header);
      const rowLines = [i];
      let endLine = i + 1;
      let j = i + 2;
      while (j < lines.length) {
        const row = lines[j];
        if (row === void 0 || !rule.test(row)) break;
        rowLines.push(j);
        endLine = j;
        j++;
      }
      grids.push({
        start: (_a = lineStarts[i]) != null ? _a : 0,
        end: ((_b = lineStarts[endLine]) != null ? _b : 0) + ((_c = lines[endLine]) != null ? _c : "").length,
        rows: rowLines.map((ln) => {
          var _a2, _b2;
          return splitRow((_a2 = lines[ln]) != null ? _a2 : "", (_b2 = lineStarts[ln]) != null ? _b2 : 0);
        }),
        rowLines: rowLines.map((ln) => {
          var _a2, _b2, _c2;
          return {
            start: (_a2 = lineStarts[ln]) != null ? _a2 : 0,
            end: ((_b2 = lineStarts[ln]) != null ? _b2 : 0) + ((_c2 = lines[ln]) != null ? _c2 : "").length
          };
        })
      });
      i = j;
      continue;
    }
    i++;
  }
  return grids;
}
function tableRanges(text) {
  return tableGrids(text).map((g) => ({ start: g.start, end: g.end }));
}
function overlapsAny(ranges, from, to) {
  return ranges.some((r) => from < r.end && to > r.start);
}
function matchTableGrid(grids, rendered) {
  var _a, _b;
  const sameShape = grids.filter(
    (g) => g.rows.length === rendered.length && g.rows.every((row, r) => {
      var _a2, _b2;
      return row.length === ((_b2 = (_a2 = rendered[r]) == null ? void 0 : _a2.length) != null ? _b2 : -1);
    })
  );
  if (sameShape.length === 1) return (_a = sameShape[0]) != null ? _a : null;
  if (sameShape.length === 0) return null;
  const sameText = sameShape.filter(
    (g) => g.rows.every((row, r) => row.every((cell, c) => {
      var _a2;
      return cell.text === ((_a2 = rendered[r]) == null ? void 0 : _a2[c]);
    }))
  );
  return sameText.length === 1 ? (_b = sameText[0]) != null ? _b : null : null;
}
function placeInCell(grid, row, col, from, to) {
  var _a, _b;
  const cells = grid.rows[row];
  const cell = cells == null ? void 0 : cells[col];
  const line = grid.rowLines[row];
  if (!cells || !cell || !line) return null;
  if (from === to) {
    if (from < line.start || from > line.end) return null;
    let owner = 0;
    for (let c = 0; c < cells.length; c++) {
      if (((_b = (_a = cells[c]) == null ? void 0 : _a.start) != null ? _b : Infinity) <= from) owner = c;
    }
    if (owner !== col) return null;
    const at = Math.max(cell.start, Math.min(from, cell.end)) - cell.start;
    return { start: at, end: at };
  }
  const start = Math.max(from, cell.start);
  const end = Math.min(to, cell.end);
  if (start >= end) return null;
  return { start: start - cell.start, end: end - cell.start };
}
function sourceToRenderedOffsets(source, rendered) {
  const before = new Array(source.length + 1);
  let j = 0;
  for (let i = 0; i < source.length; i++) {
    before[i] = j;
    if (j < rendered.length && source[i] === rendered[j]) j++;
  }
  before[source.length] = j;
  if (j !== rendered.length) return null;
  return (offset) => {
    var _a;
    return (_a = before[Math.max(0, Math.min(offset, source.length))]) != null ? _a : j;
  };
}

// src/core/decorations.ts
function selectDecorationRanges(docLength, body, annotations, outcomes, settings, skipTables) {
  const tables = skipTables ? tableRanges(body) : [];
  const ranges = [];
  for (const annotation of annotations) {
    const outcome = outcomes.get(annotation.id);
    if (!outcome || outcome.status !== "matched") continue;
    const from = Math.max(0, Math.min(outcome.start, docLength));
    const to = Math.min(outcome.end, docLength);
    if (from > to) continue;
    if (from === to && outcome.start !== outcome.end) continue;
    if (from === to ? tables.some((t) => from >= t.start && from <= t.end) : overlapsAny(tables, from, to)) {
      continue;
    }
    if (from === to) {
      if (annotation.type !== "comment" || settings.commentsHiddenEnabled) continue;
      ranges.push({ from, to, annotation });
      continue;
    }
    if (annotation.type === "highlight" && !settings.annotationFormattingEnabled) continue;
    if (annotation.type === "comment" && !settings.commentsFormattingEnabled) continue;
    ranges.push({ from, to, annotation });
  }
  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  return ranges;
}

// src/editor/livePreview.ts
var setAnnotationDecorations = import_state2.StateEffect.define({
  map: (value, mapping) => value.map(mapping)
});
var annotationDecoField = import_state2.StateField.define({
  create: () => import_view.Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setAnnotationDecorations)) next = effect.value;
    }
    return next;
  },
  provide: (field) => import_view.EditorView.decorations.from(field)
});
var EDITOR_RESOLVE_DEBOUNCE_MS = 250;
function isEmbeddedEditorView(view) {
  var _a;
  return ((_a = view.dom.parentElement) == null ? void 0 : _a.closest(".cm-editor")) != null;
}
function buildEditorExtension(host) {
  const watcher = import_view.ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.view = view;
        this.embedded = isEmbeddedEditorView(view);
        if (this.embedded) return;
        host.attachEditor(view);
        host.scheduleEditorResolve(view, 0);
      }
      update(update) {
        if (this.embedded) return;
        if (update.docChanged) host.scheduleEditorResolve(update.view, EDITOR_RESOLVE_DEBOUNCE_MS);
        else if (update.selectionSet) host.onEditorSelectionChange(update.view);
        if (update.geometryChanged || update.viewportChanged) {
          host.onEditorGeometryChange(update.view);
        }
      }
      destroy() {
        if (this.embedded) return;
        host.detachEditor(this.view);
      }
    }
  );
  const clickReveal = import_view.EditorView.domEventHandlers({
    click(event, view) {
      const target = event.target;
      const el = target == null ? void 0 : target.closest("[data-mdann-id]");
      const id = el == null ? void 0 : el.getAttribute("data-mdann-id");
      const path = id ? editorViewPath(view) : null;
      if (id && path) host.revealAnnotation(path, id);
      return false;
    }
  });
  const widgetPainter = import_view.ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.view = view;
        this.frame = null;
        var _a;
        const win = (_a = view.dom.ownerDocument.defaultView) != null ? _a : window;
        this.tableObserver = new win.MutationObserver((mutations) => {
          if (this.frame !== null || !mutations.some(addsTable)) return;
          this.frame = win.requestAnimationFrame(() => {
            this.frame = null;
            if (!isEmbeddedEditorView(this.view)) host.onEditorRedrawn(this.view);
          });
        });
        this.tableObserver.observe(view.contentDOM, { childList: true, subtree: true });
      }
      docViewUpdate(view) {
        if (isEmbeddedEditorView(view)) return;
        paintWidgetHighlights(view);
        host.onEditorRedrawn(view);
      }
      // Belt and braces: docViewUpdate is a relatively recent addition to
      // @codemirror/view, and the copy Obsidian bundles is not ours to
      // pin. A measure-phase write runs after the redraw on every
      // version, so the paint still happens if the hook above is never
      // called. Repainting is idempotent, so doing both is only wasted
      // work, never wrong.
      update(update) {
        const view = update.view;
        if (isEmbeddedEditorView(view)) return;
        if (!widgetRepaintNeeded(update)) return;
        view.requestMeasure({
          read: () => null,
          write: () => {
            paintWidgetHighlights(view);
            host.onEditorRedrawn(view);
          }
        });
      }
      destroy() {
        var _a;
        this.tableObserver.disconnect();
        if (this.frame !== null) ((_a = this.view.dom.ownerDocument.defaultView) != null ? _a : window).cancelAnimationFrame(this.frame);
        clearWidgetHighlights(this.view);
      }
    }
  );
  return [annotationDecoField, watcher, clickReveal, widgetPainter];
}
function widgetRepaintNeeded(update) {
  if (update.docChanged || update.viewportChanged || update.geometryChanged) return true;
  return update.transactions.some((tr) => tr.effects.some((e) => e.is(setAnnotationDecorations)));
}
function addsTable(mutation) {
  return Array.from(mutation.addedNodes).some(
    (node) => node.instanceOf(HTMLElement) && (node.tagName === "TABLE" || node.querySelector("table") !== null)
  );
}
function collectWidgetElements(root, out) {
  for (const child of Array.from(root.children)) {
    const el = child;
    if (el.hasAttribute("data-mdann-id")) continue;
    if (el.getAttribute("contenteditable") === "false") {
      out.push(el);
      continue;
    }
    collectWidgetElements(el, out);
  }
}
function unpaintWidget(el) {
  el.removeClass(WIDGET_HL_CLASS);
  el.removeAttribute("data-mdann-id");
  for (const prop of HIGHLIGHT_STYLE_PROPS) el.style.removeProperty(prop);
  if (el.getAttribute("style") === "") el.removeAttribute("style");
}
function clearWidgetHighlights(view) {
  for (const el of Array.from(
    view.contentDOM.querySelectorAll("." + WIDGET_HL_CLASS)
  )) {
    unpaintWidget(el);
  }
}
function paintWidgetHighlights(view) {
  var _a, _b, _c;
  clearWidgetHighlights(view);
  const deco = view.state.field(annotationDecoField, false);
  if (!deco) return;
  const marks = [];
  const iter = deco.iter();
  while (iter.value) {
    const spec = iter.value.spec;
    const id = (_a = spec == null ? void 0 : spec.attributes) == null ? void 0 : _a["data-mdann-id"];
    if (iter.to > iter.from && id !== void 0) {
      marks.push({ from: iter.from, to: iter.to, id, style: (_c = (_b = spec == null ? void 0 : spec.attributes) == null ? void 0 : _b.style) != null ? _c : "" });
    }
    iter.next();
  }
  if (marks.length === 0) return;
  const widgets = [];
  collectWidgetElements(view.contentDOM, widgets);
  for (const el of widgets) {
    let pos;
    try {
      pos = view.posAtDOM(el);
    } catch (e) {
      continue;
    }
    const mark = marks.find((m) => pos >= m.from && pos < m.to);
    if (!mark) continue;
    el.addClass(WIDGET_HL_CLASS);
    el.setAttribute("data-mdann-id", mark.id);
    for (const declaration of mark.style.split(";")) {
      const colon = declaration.indexOf(":");
      if (colon === -1) continue;
      const prop = declaration.slice(0, colon).trim();
      if (!HIGHLIGHT_STYLE_PROPS.includes(prop)) continue;
      el.style.setProperty(prop, declaration.slice(colon + 1).trim());
    }
  }
}
function editorViewPath(view) {
  var _a, _b, _c;
  return (_c = (_b = (_a = view.state.field(import_obsidian2.editorInfoField, false)) == null ? void 0 : _a.file) == null ? void 0 : _b.path) != null ? _c : null;
}
var CommentMarkerWidget = class extends import_view.WidgetType {
  constructor(annotationId, classes, styleText, label, onClick) {
    super();
    this.annotationId = annotationId;
    this.classes = classes;
    this.styleText = styleText;
    this.label = label;
    this.onClick = onClick;
  }
  eq(other) {
    return other.annotationId === this.annotationId && other.classes === this.classes && other.styleText === this.styleText && other.label === this.label;
  }
  toDOM(view) {
    const doc = view.dom.ownerDocument;
    const span = doc.createElement("span");
    span.className = this.classes;
    span.setAttribute("data-mdann-id", this.annotationId);
    if (this.styleText !== "") span.setAttribute("style", this.styleText);
    (0, import_obsidian2.setIcon)(span, "message-square");
    if (this.label !== "") {
      const num = doc.createElement("span");
      num.className = "mdann-marker-num";
      num.textContent = this.label;
      span.appendChild(num);
    }
    span.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onClick();
    });
    return span;
  }
  ignoreEvent() {
    return false;
  }
};
function applyEditorDecorations(view, body, annotations, outcomes, settings, onMarkerClick) {
  var _a, _b;
  const livePreview = (_b = (_a = view.dom.closest(".markdown-source-view")) == null ? void 0 : _a.classList.contains("is-live-preview")) != null ? _b : false;
  const ranges = selectDecorationRanges(
    view.state.doc.length,
    body,
    annotations,
    outcomes,
    settings,
    livePreview
  );
  const commentNumbers = numberComments(annotations, outcomes);
  const items = [];
  for (const r of ranges) {
    if (r.from === r.to) {
      const styled = settings.commentsFormattingEnabled;
      const number = commentNumbers.get(r.annotation.id);
      items.push(
        import_view.Decoration.widget({
          widget: new CommentMarkerWidget(
            r.annotation.id,
            markerClasses() + (styled ? "" : " mdann-marker-plain"),
            styled ? highlightStyleText(r.annotation.type, r.annotation.category, settings) : "",
            number !== void 0 ? String(number) : "",
            () => onMarkerClick(r.annotation.id)
          ),
          side: 1
        }).range(r.from)
      );
      continue;
    }
    items.push(
      import_view.Decoration.mark({
        class: highlightClasses(r.annotation.type, r.annotation.category, settings),
        attributes: {
          "data-mdann-id": r.annotation.id,
          style: highlightStyleText(r.annotation.type, r.annotation.category, settings)
        }
      }).range(r.from, r.to)
    );
  }
  addBlockAndEndLine(view, items, settings);
  view.dispatch({
    effects: setAnnotationDecorations.of(import_view.Decoration.set(items, true))
  });
}
function addBlockAndEndLine(view, items, settings) {
  if (!settings.hideAnnotationBlock && !settings.bodyEndLineEnabled) return;
  const doc = view.state.doc;
  const block = findBlockRange(doc.toString());
  const bodyEnd = block ? block.start : doc.length;
  if (settings.bodyEndLineEnabled) {
    const line = lastBodyLineBefore(view, bodyEnd);
    if (line !== null) {
      const color = bodyEndLineColor(
        settings,
        view.dom.ownerDocument.body.classList.contains("theme-dark")
      );
      items.push(
        import_view.Decoration.line({
          class: BODY_END_LINE_CLASS,
          ...color === "" ? {} : { attributes: { style: `--mdann-end-line: ${color};` } }
        }).range(line)
      );
    }
  }
  if (settings.hideAnnotationBlock && block && block.end > block.start) {
    items.push(import_view.Decoration.replace({ block: true }).range(block.start, block.end));
  }
}
function lastBodyLineBefore(view, bodyEnd) {
  const doc = view.state.doc;
  let lineNumber = doc.lineAt(Math.max(0, Math.min(bodyEnd, doc.length))).number;
  if (bodyEnd < doc.length && doc.line(lineNumber).from === bodyEnd) lineNumber--;
  if (lineNumber < 1) return null;
  const line = doc.line(lineNumber);
  if (lineNumber === 1 && line.text.trim() === "") return null;
  return line.from;
}

// src/editor/readingGutter.ts
var SCROLLER_SELECTOR = ".markdown-preview-view";
var SIZER_SELECTOR = ".markdown-preview-sizer";
var MIN_STRIP2 = 60;
var ReadingGutter = class {
  constructor(container, host) {
    this.container = container;
    this.scroller = null;
    this.sizer = null;
    this.path = "";
    this.width = GUTTER_DEFAULT_WIDTH;
    this.activeSides = { left: false, right: false };
    // Which types currently have an open margin — see gutterOpenTypes.
    this.openTypes = { annotations: false, comments: false };
    this.suppressed = false;
    this.frame = null;
    this.destroyed = false;
    this.doc = container.ownerDocument;
    this.cards = new CardLayers(
      this.doc,
      host,
      () => this.path,
      () => this.requestLayout()
    );
    const win = this.doc.defaultView;
    this.observer = win ? new win.ResizeObserver(() => this.requestLayout()) : null;
  }
  destroy() {
    var _a, _b, _c;
    this.destroyed = true;
    (_a = this.observer) == null ? void 0 : _a.disconnect();
    if (this.frame !== null) {
      (_b = this.doc.defaultView) == null ? void 0 : _b.cancelAnimationFrame(this.frame);
      this.frame = null;
    }
    this.activeSides = { left: false, right: false };
    this.applyPadding();
    (_c = this.scroller) == null ? void 0 : _c.removeClasses([
      "mdann-reading-gutter",
      "mdann-gutter-on-left",
      "mdann-gutter-on-right",
      "mdann-gutter-suppressed"
    ]);
    this.cards.destroy();
  }
  // Reconcile the cards against the current annotations, then re-place them.
  sync(path, annotations, outcomes, settings) {
    var _a;
    if (this.destroyed) return;
    this.path = path;
    if (!this.resolveElements()) {
      this.cards.hideAll();
      return;
    }
    this.applyMargins(settings, gutterContent(annotations, outcomes));
    const numbers = numberComments(annotations, outcomes);
    const wanted = /* @__PURE__ */ new Set();
    for (const annotation of annotations) {
      if (!gutterShows(annotation, settings)) continue;
      if (((_a = outcomes.get(annotation.id)) == null ? void 0 : _a.status) !== "matched") continue;
      wanted.add(annotation.id);
      this.cards.upsert(
        annotation,
        gutterSideFor(annotation, settings),
        numbers.get(annotation.id),
        settings
      );
    }
    this.cards.prune(wanted);
    this.requestLayout();
  }
  requestLayout() {
    if (this.destroyed || this.frame !== null) return;
    const win = this.doc.defaultView;
    if (!win) return;
    this.frame = win.requestAnimationFrame(() => {
      this.frame = null;
      if (this.destroyed) return;
      if (!this.resolveElements()) {
        this.cards.hideAll();
        return;
      }
      this.position(this.measure());
    });
  }
  // Find (and re-home the layers into) the current preview elements. Reading
  // view rebuilds them on every re-render, so nothing may be cached across
  // passes; false means this view has no rendered preview right now.
  resolveElements() {
    var _a, _b, _c, _d, _e;
    const scroller = this.container.querySelector(SCROLLER_SELECTOR);
    const sizer = (_a = scroller == null ? void 0 : scroller.querySelector(SIZER_SELECTOR)) != null ? _a : null;
    if (!scroller || !sizer) return false;
    if (this.scroller !== scroller || this.sizer !== sizer) {
      if (this.sizer && this.sizer !== sizer) {
        this.sizer.style.removeProperty("padding-left");
        this.sizer.style.removeProperty("padding-right");
      }
      (_b = this.scroller) == null ? void 0 : _b.removeClasses([
        "mdann-reading-gutter",
        "mdann-gutter-on-left",
        "mdann-gutter-on-right",
        "mdann-gutter-suppressed"
      ]);
      (_c = this.observer) == null ? void 0 : _c.disconnect();
      this.scroller = scroller;
      this.sizer = sizer;
      (_d = this.observer) == null ? void 0 : _d.observe(scroller);
      (_e = this.observer) == null ? void 0 : _e.observe(sizer);
    }
    scroller.addClass("mdann-reading-gutter");
    this.cards.mount(scroller);
    return true;
  }
  applyMargins(settings, content) {
    var _a, _b;
    this.width = clampGutterWidth(settings.gutterWidth);
    this.openTypes = gutterOpenTypes(settings, content, this.openTypes);
    this.activeSides = activeGutterSides(settings, this.openTypes);
    (_a = this.scroller) == null ? void 0 : _a.toggleClass("mdann-gutter-on-left", this.activeSides.left);
    (_b = this.scroller) == null ? void 0 : _b.toggleClass("mdann-gutter-on-right", this.activeSides.right);
    this.cards.setLayerWidth(this.width);
    this.applyPadding();
  }
  applyPadding() {
    const sizer = this.sizer;
    if (!sizer) return;
    const set = (prop, on) => {
      if (on) sizer.style.setProperty(prop, `${this.width}px`, "important");
      else sizer.style.removeProperty(prop);
    };
    set("padding-left", this.activeSides.left && !this.suppressed);
    set("padding-right", this.activeSides.right && !this.suppressed);
  }
  // ── Measure / position ───────────────────────────────────────────────────
  measure() {
    var _a;
    const scroller = this.scroller;
    const sizer = this.sizer;
    if (!scroller || !sizer) {
      return { leftX: 0, leftW: 0, rightX: 0, rightW: 0, suppressed: true, items: [] };
    }
    const reserved = (this.activeSides.left ? this.width : 0) + (this.activeSides.right ? this.width : 0);
    const suppressed = scroller.clientWidth < reserved + MIN_TEXT_WIDTH;
    if (suppressed) {
      return { leftX: 0, leftW: 0, rightX: 0, rightW: 0, suppressed, items: [] };
    }
    const scrollRect = scroller.getBoundingClientRect();
    const sizerRect = sizer.getBoundingClientRect();
    const originX = scrollRect.left - scroller.scrollLeft;
    const originY = scrollRect.top - scroller.scrollTop;
    const items = [];
    const shown = [];
    for (const [id, card] of this.cards.cards) {
      const anchor = sizer.querySelector(`[data-mdann-id="${CSS.escape(id)}"]`);
      const rect = anchor == null ? void 0 : anchor.getBoundingClientRect();
      if (!rect || rect.height === 0 && rect.width === 0) {
        items.push({ id, side: card.side, anchorY: null, height: 0 });
        continue;
      }
      shown.push({ id, card, top: rect.top });
    }
    this.cards.autoSizeAll(shown.map((s) => s.card));
    for (const { id, card, top } of shown) {
      items.push({ id, side: card.side, anchorY: top - originY, height: card.root.offsetHeight });
    }
    const style = (_a = this.doc.defaultView) == null ? void 0 : _a.getComputedStyle(sizer);
    const strip = (value) => {
      const n = value === void 0 ? Number.NaN : Number.parseFloat(value);
      return Number.isFinite(n) && n >= MIN_STRIP2 ? n : this.width;
    };
    const rightW = strip(style == null ? void 0 : style.paddingRight);
    return {
      leftX: sizerRect.left - originX,
      leftW: strip(style == null ? void 0 : style.paddingLeft),
      rightX: sizerRect.right - originX - rightW,
      rightW,
      suppressed,
      items
    };
  }
  position(m) {
    var _a;
    if (this.destroyed) return;
    (_a = this.scroller) == null ? void 0 : _a.toggleClass("mdann-gutter-suppressed", m.suppressed);
    if (this.suppressed !== m.suppressed) {
      this.suppressed = m.suppressed;
      this.applyPadding();
    }
    if (m.suppressed) return;
    this.cards.setLayerBox("left", m.leftX, m.leftW);
    this.cards.setLayerBox("right", m.rightX, m.rightW);
    this.cards.place(m.items);
  }
};

// src/editor/readingView.ts
var import_obsidian3 = require("obsidian");
var ATOM_SELECTOR = ".math, mjx-container";
var MATH_DELIMITERS = /\$|\\\(|\\\[/;
function collectTextSlices(root) {
  const slices = [];
  let text = "";
  const visit = (node) => {
    var _a, _b;
    if (node.nodeType === Node.TEXT_NODE) {
      const value = (_a = node.nodeValue) != null ? _a : "";
      slices.push({
        kind: "text",
        node,
        start: text.length,
        end: text.length + value.length
      });
      text += value;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node;
    if (el.matches(ATOM_SELECTOR)) {
      const value = ((_b = el.textContent) != null ? _b : "").replace(/\s+/g, " ").trim();
      slices.push({ kind: "atom", el, start: text.length, end: text.length + value.length });
      text += value;
      return;
    }
    for (const child of Array.from(node.childNodes)) visit(child);
  };
  for (const child of Array.from(root.childNodes)) visit(child);
  return { text, slices };
}
function restoreAtom(el) {
  el.removeClass(WIDGET_HL_CLASS);
  el.removeAttribute("data-mdann-id");
  for (const prop of HIGHLIGHT_STYLE_PROPS) el.style.removeProperty(prop);
  if (el.getAttribute("style") === "") el.removeAttribute("style");
}
function unwrapHighlightSpan(span) {
  const parent = span.parentNode;
  if (!parent) return;
  while (span.firstChild) parent.insertBefore(span.firstChild, span);
  parent.removeChild(span);
  parent.normalize();
}
function sweepHighlightSpans(root) {
  for (const span of Array.from(root.querySelectorAll(`span.${HIGHLIGHT_CLASS}`))) {
    unwrapHighlightSpan(span);
  }
  for (const marker of Array.from(
    root.querySelectorAll(`span.${MARKER_CLASS}, span.${ANCHOR_CLASS}:empty`)
  )) {
    marker.remove();
  }
  for (const atom of Array.from(root.querySelectorAll(`.${WIDGET_HL_CLASS}`))) {
    restoreAtom(atom);
  }
}
var HighlightRenderChild = class extends import_obsidian3.MarkdownRenderChild {
  constructor() {
    super(...arguments);
    this.spans = [];
    this.markers = [];
    // Elements we styled in place rather than wrapped (rendered maths). Their
    // internals belong to MathJax, so teardown restores them instead of
    // unwrapping them.
    this.atoms = [];
  }
  get spanCount() {
    return this.spans.length + this.markers.length + this.atoms.length;
  }
  // The flat text this element renders — what a caller compares against the
  // markdown source to decide whether an exact offset can be used.
  renderedText() {
    return collectTextSlices(this.containerEl).text;
  }
  // Where an annotation goes within the rendered text. `at` is an already
  // known offset pair (used for a table cell, whose exact position in the
  // note is established structurally rather than by matching); without it the
  // staged matcher resolves the selector, which is what absorbs the
  // difference between markdown source and rendered text.
  locate(text, selector, at) {
    if (at) {
      if (at.start < 0 || at.end > text.length || at.start > at.end) return null;
      return { start: at.start, end: at.end };
    }
    const result = resolveSelector(text, selector);
    return result.status === "matched" ? { start: result.start, end: result.end } : null;
  }
  // Resolve `selector` against this element's rendered text and wrap the
  // match. The rendered text differs from the markdown source (syntax is
  // stripped), which is exactly what the staged matcher tolerates.
  tryWrap(selector, classes, styleVars, annotationId, onClick, at = null) {
    const { text, slices } = collectTextSlices(this.containerEl);
    if (text === "") return;
    const found = this.locate(text, selector, at);
    if (!found) return;
    this.wrapRange(
      slices,
      found.start,
      found.end,
      classes,
      styleVars,
      annotationId,
      onClick,
      MATH_DELIMITERS.test(selector.exact)
    );
  }
  // Insert an invisible, zero-width element at a point selector's position.
  // Used when the marker itself is deliberately not drawn but the Reading-view
  // gutter still needs somewhere to align that comment's card to.
  tryAnchor(selector, annotationId, at = null) {
    const { text, slices } = collectTextSlices(this.containerEl);
    if (text === "") return;
    const found = this.locate(text, selector, at);
    if (!found) return;
    const span = this.containerEl.ownerDocument.createElement("span");
    span.className = ANCHOR_CLASS;
    span.setAttribute("data-mdann-id", annotationId);
    if (this.insertAt(slices, found.start, span)) this.markers.push(span);
  }
  // Resolve a point selector (empty quote) against the rendered text and
  // insert a marker icon at the matched position.
  tryMarker(selector, classes, styleVars, annotationId, label, onClick, at = null) {
    const { text, slices } = collectTextSlices(this.containerEl);
    if (text === "") return;
    const found = this.locate(text, selector, at);
    if (!found) return;
    const pos = found.start;
    const doc = this.containerEl.ownerDocument;
    const span = doc.createElement("span");
    span.className = classes;
    span.setAttribute("data-mdann-id", annotationId);
    span.setCssProps(styleVars);
    (0, import_obsidian3.setIcon)(span, "message-square");
    if (label !== "") {
      const num = doc.createElement("span");
      num.className = "mdann-marker-num";
      num.textContent = label;
      span.appendChild(num);
    }
    span.addEventListener("click", (e) => {
      e.preventDefault();
      onClick();
    });
    if (this.insertAt(slices, pos, span)) this.markers.push(span);
  }
  // Put `el` at flat-text offset `pos`, splitting the text node it lands
  // inside. False when the offset falls outside the collected slices, or the
  // node has already been detached.
  insertAt(slices, pos, el) {
    const slice = slices.find((s) => pos >= s.start && pos <= s.end);
    if (!slice) return false;
    if (slice.kind === "atom") {
      const parent2 = slice.el.parentNode;
      if (!parent2) return false;
      parent2.insertBefore(el, pos <= slice.start ? slice.el : slice.el.nextSibling);
      return true;
    }
    const local = pos - slice.start;
    const target = local > 0 && local < slice.node.length ? slice.node.splitText(local) : null;
    const anchor = target != null ? target : local === 0 ? slice.node : slice.node.nextSibling;
    const parent = slice.node.parentNode;
    if (!parent) return false;
    parent.insertBefore(el, anchor);
    return true;
  }
  wrapRange(slices, start, end, classes, styleVars, annotationId, onClick, absorbEdgeAtoms = false) {
    var _a;
    const doc = this.containerEl.ownerDocument;
    for (const slice of slices) {
      const from = Math.max(start, slice.start);
      const to = Math.min(end, slice.end);
      if (slice.kind === "atom") {
        const covered = slice.end > slice.start ? from < to : absorbEdgeAtoms ? slice.start >= start && slice.start <= end : slice.start > start && slice.start < end;
        if (covered) this.paintAtom(slice.el, styleVars, annotationId, onClick);
        continue;
      }
      if (from >= to) continue;
      let target = slice.node;
      const localFrom = from - slice.start;
      const localTo = to - slice.start;
      if (localFrom > 0) target = target.splitText(localFrom);
      if (localTo - localFrom < target.length) target.splitText(localTo - localFrom);
      const span = doc.createElement("span");
      span.className = classes;
      span.setAttribute("data-mdann-id", annotationId);
      span.setCssProps(styleVars);
      span.addEventListener("click", () => onClick());
      (_a = target.parentNode) == null ? void 0 : _a.insertBefore(span, target);
      span.appendChild(target);
      this.spans.push(span);
    }
  }
  // Style a rendered maths container in place. Deliberately not the ordinary
  // highlight class: teardown unwraps `span.mdann-hl`, which would dismantle
  // an element the plugin does not own.
  paintAtom(el, styleVars, annotationId, onClick) {
    if (el.hasClass(WIDGET_HL_CLASS)) return;
    el.addClass(WIDGET_HL_CLASS);
    el.setAttribute("data-mdann-id", annotationId);
    el.setCssProps(styleVars);
    el.addEventListener("click", () => onClick());
    this.atoms.push(el);
  }
  onunload() {
    for (const span of this.spans) unwrapHighlightSpan(span);
    this.spans = [];
    for (const marker of this.markers) marker.remove();
    this.markers = [];
    for (const atom of this.atoms) restoreAtom(atom);
    this.atoms = [];
  }
};
function sectionRange(info) {
  var _a;
  const lines = info.text.split("\n");
  if (info.lineStart >= lines.length) return null;
  let offset = 0;
  let start = 0;
  let end = info.text.length;
  for (let i = 0; i < lines.length; i++) {
    if (i === info.lineStart) start = offset;
    offset += ((_a = lines[i]) != null ? _a : "").length + 1;
    if (i === info.lineEnd) {
      end = Math.min(offset - 1, info.text.length);
      break;
    }
  }
  return { start, end };
}
function inSection(outcome, range) {
  if (outcome.start === outcome.end) {
    return outcome.start >= range.start && outcome.start <= range.end;
  }
  return outcome.start < range.end && outcome.end > range.start;
}
function drawAnnotations(child, items, host, path, state) {
  const settings = host.settings;
  const commentNumbers = numberComments(state.annotations, state.outcomes);
  const gutterWants = (annotation) => annotation.type === "comment" ? settings.gutterCommentsEnabled : settings.gutterAnnotationsEnabled;
  for (const { annotation, at } of items) {
    const outcome = state.outcomes.get(annotation.id);
    if ((outcome == null ? void 0 : outcome.status) !== "matched") continue;
    const selector = captureSelector(state.body, outcome.start, outcome.end);
    const reveal = () => host.revealAnnotation(path, annotation.id);
    if (outcome.start === outcome.end) {
      if (annotation.type !== "comment") continue;
      if (settings.commentsHiddenEnabled) {
        if (gutterWants(annotation)) child.tryAnchor(selector, annotation.id, at);
        continue;
      }
      const styled2 = settings.commentsFormattingEnabled;
      const number = commentNumbers.get(annotation.id);
      child.tryMarker(
        selector,
        markerClasses() + (styled2 ? "" : " mdann-marker-plain"),
        styled2 ? highlightStyleVars(annotation.type, annotation.category, settings) : {},
        annotation.id,
        number !== void 0 ? String(number) : "",
        reveal,
        at
      );
      continue;
    }
    const styled = annotation.type === "highlight" ? settings.annotationFormattingEnabled : settings.commentsFormattingEnabled;
    if (!styled) {
      if (!gutterWants(annotation)) continue;
      child.tryWrap(selector, unstyledHighlightClasses(), {}, annotation.id, reveal, at);
      continue;
    }
    child.tryWrap(
      selector,
      `${highlightClasses(annotation.type, annotation.category, settings)} mdann-hl-clickable`,
      highlightStyleVars(annotation.type, annotation.category, settings),
      annotation.id,
      reveal,
      at
    );
  }
}
function createReadingPostProcessor(host) {
  return async (el, ctx) => {
    if (el.closest("td, th") && ctx.getSectionInfo(el) === null) return;
    const state = await host.ensureFileState(ctx.sourcePath);
    if (!state || state.annotations.length === 0) return;
    let candidates = state.annotations.filter(
      (a) => {
        var _a;
        return ((_a = state.outcomes.get(a.id)) == null ? void 0 : _a.status) === "matched";
      }
    );
    if (candidates.length === 0) return;
    const section = ctx.getSectionInfo(el);
    const range = section ? sectionRange(section) : null;
    if (range) {
      candidates = candidates.filter((a) => {
        const outcome = state.outcomes.get(a.id);
        return (outcome == null ? void 0 : outcome.status) === "matched" && inSection(outcome, range);
      });
      if (candidates.length === 0) return;
    }
    const child = new HighlightRenderChild(el);
    drawAnnotations(
      child,
      candidates.map((annotation) => ({ annotation, at: null })),
      host,
      ctx.sourcePath,
      state
    );
    if (child.spanCount > 0) ctx.addChild(child);
    host.onReadingRendered(ctx.sourcePath);
  };
}
var tablePaints = /* @__PURE__ */ new WeakMap();
function paintLivePreviewTables(root, positionOf, host, path, state, generation) {
  var _a, _b, _c, _d;
  const widgets = Array.from(root.querySelectorAll(".cm-table-widget"));
  if (widgets.length === 0) return false;
  let grids = null;
  let changed = false;
  for (const widget of widgets) {
    const table = widget.querySelector("table");
    if (!table) continue;
    const wrappers = [];
    for (const tr of Array.from(table.rows)) {
      for (const td of Array.from(tr.cells)) {
        for (const wrapper of Array.from(td.children)) {
          if (!wrapper.instanceOf(HTMLElement) || !wrapper.hasClass("table-cell-wrapper")) continue;
          if (wrapper.querySelector(".cm-editor")) continue;
          if (((_a = tablePaints.get(wrapper)) == null ? void 0 : _a.generation) === generation) continue;
          wrappers.push({ wrapper, row: tr.rowIndex, col: td.cellIndex });
        }
      }
    }
    if (wrappers.length === 0) continue;
    grids != null ? grids : grids = tableGrids(state.body);
    const start = positionOf(widget);
    const rendered = Array.from(table.rows).map(
      (r) => Array.from(r.cells).map((c) => {
        var _a2;
        return ((_a2 = c.textContent) != null ? _a2 : "").trim();
      })
    );
    const grid = (_c = (_b = grids.find((g) => g.start === start)) != null ? _b : grids.find((g) => start !== null && start >= g.start && start <= g.end)) != null ? _c : matchTableGrid(grids, rendered);
    for (const { wrapper, row, col } of wrappers) {
      const previous = tablePaints.get(wrapper);
      if (previous) {
        previous.child.unload();
        changed = true;
      }
      const child = new HighlightRenderChild(wrapper);
      child.load();
      tablePaints.set(wrapper, { child, generation });
      if (!grid) continue;
      const cell = (_d = grid.rows[row]) == null ? void 0 : _d[col];
      if (!cell) continue;
      const source = state.body.slice(cell.start, cell.end);
      const rendered2 = child.renderedText();
      const toRendered = source === rendered2 ? (offset) => offset : sourceToRenderedOffsets(source, rendered2);
      const items = [];
      for (const annotation of state.annotations) {
        const outcome = state.outcomes.get(annotation.id);
        if ((outcome == null ? void 0 : outcome.status) !== "matched") continue;
        const local = placeInCell(grid, row, col, outcome.start, outcome.end);
        if (!local) continue;
        items.push({
          annotation,
          at: toRendered ? { start: toRendered(local.start), end: toRendered(local.end) } : null
        });
      }
      if (items.length === 0) continue;
      drawAnnotations(child, items, host, path, state);
      if (child.spanCount > 0) changed = true;
    }
  }
  return changed;
}

// src/navigation.ts
var import_obsidian5 = require("obsidian");

// src/ui/sidebar.ts
var import_obsidian4 = require("obsidian");
var SIDEBAR_VIEW_TYPE = "md-annotation-sidebar";
var FLASH_MS = 1200;
var COMMENT_FILTER = "c:";
function filterValue(annotation) {
  return annotation.category === "" ? COMMENT_FILTER : `f:${annotation.category}`;
}
function filterLabel(annotation) {
  return annotation.category === "" ? "Comment" : annotation.category;
}
var AnnotationSidebarView = class extends import_obsidian4.ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.unsubscribe = null;
    // One card element per annotation id, rebuilt each render, so reveal/sync
    // can scroll to and highlight a specific entry.
    this.cardEls = /* @__PURE__ */ new Map();
    // Ids of the cards currently rendered, in display order — what First/Last
    // jump to, so they honor the active search/filter.
    this.visibleOrder = [];
    // True until the first render after opening, so we can scroll to the entry
    // nearest the cursor exactly once on open.
    this.freshOpen = true;
    // Toolbar state, kept across re-renders (the panel rebuilds on every change).
    this.searchQuery = "";
    this.categoryFilter = "";
    // Fingerprint of everything the last full render drew from. A state
    // change that leaves it unchanged (the usual case: a typing pause that
    // re-resolved the note to the same places) skips the DOM rebuild.
    this.renderedKey = null;
  }
  getViewType() {
    return SIDEBAR_VIEW_TYPE;
  }
  getDisplayText() {
    return "Annotations";
  }
  getIcon() {
    return "highlighter";
  }
  onOpen() {
    this.freshOpen = true;
    this.renderedKey = null;
    this.unsubscribe = this.plugin.onStateChange(() => this.render());
    this.render();
    return Promise.resolve();
  }
  onClose() {
    var _a;
    (_a = this.unsubscribe) == null ? void 0 : _a.call(this);
    this.unsubscribe = null;
    return Promise.resolve();
  }
  render() {
    const active = this.contentEl.ownerDocument.activeElement;
    if (active && this.contentEl.contains(active) && active.tagName === "TEXTAREA") return;
    const root = this.contentEl;
    const file = this.plugin.activeMarkdownFile();
    const key = this.renderKey(file);
    if (key === this.renderedKey && !this.freshOpen) {
      if (file) {
        const reveal = this.plugin.consumePendingReveal(file.path);
        if (reveal) this.scrollToCard(reveal.id, { flash: reveal.flash, focus: reveal.focus });
      }
      return;
    }
    this.renderedKey = key;
    const prevScroll = root.scrollTop;
    const searchCaret = active instanceof HTMLInputElement && active.hasClass("mdann-search-input") ? active.selectionStart : null;
    root.empty();
    root.addClass("mdann-sidebar");
    this.cardEls.clear();
    this.visibleOrder = [];
    if (!file) {
      root.createEl("p", { text: "Open a note to see its annotations.", cls: "mdann-empty" });
      return;
    }
    const state = this.plugin.getState(file.path);
    root.createEl("div", { text: file.basename, cls: "mdann-file-title" });
    if (!state || state.annotations.length === 0 && state.unparseable.length === 0) {
      root.createEl("p", { text: "No annotations in this note yet.", cls: "mdann-empty" });
      return;
    }
    const commentNumbers = numberComments(state.annotations, state.outcomes);
    const matched = [];
    const orphaned = [];
    for (const annotation of state.annotations) {
      const outcome = state.outcomes.get(annotation.id);
      if ((outcome == null ? void 0 : outcome.status) === "matched") matched.push({ annotation, start: outcome.start });
      else orphaned.push(annotation);
    }
    matched.sort((a, b) => a.start - b.start);
    this.renderToolbar(root, state.annotations);
    const visibleMatched = matched.filter((m) => this.passesFilters(m.annotation));
    const visibleOrphaned = orphaned.filter((a) => this.passesFilters(a));
    if (visibleMatched.length > 0) {
      this.sectionHeader(root, this.countLabel("Annotations", visibleMatched.length, matched.length));
      for (const { annotation } of visibleMatched) {
        this.renderCard(
          root,
          file.path,
          annotation,
          state.outcomes.get(annotation.id),
          commentNumbers.get(annotation.id),
          state.body
        );
      }
    }
    if (visibleOrphaned.length > 0) {
      this.sectionHeader(root, this.countLabel("Orphaned", visibleOrphaned.length, orphaned.length));
      this.renderFixOrphans(root, file.path);
      for (const annotation of visibleOrphaned) {
        this.renderCard(
          root,
          file.path,
          annotation,
          state.outcomes.get(annotation.id),
          commentNumbers.get(annotation.id),
          state.body
        );
      }
    }
    if (visibleMatched.length === 0 && visibleOrphaned.length === 0 && state.annotations.length > 0) {
      root.createEl("p", {
        text: "No entries match the current search or filter.",
        cls: "mdann-empty"
      });
    }
    if (state.unparseable.length > 0) {
      this.sectionHeader(root, `Needs attention (${state.unparseable.length})`);
      root.createEl("p", {
        text: "These lines in the annotation block could not be read (often sync-conflict leftovers). They are preserved untouched until you delete them.",
        cls: "mdann-hint"
      });
      for (const raw of state.unparseable) this.renderUnparseable(root, file.path, raw);
    }
    this.restoreSearchFocus(searchCaret);
    this.applyRevealOrRestore(file.path, prevScroll);
  }
  // Everything render() draws from, as one comparable string: the note,
  // its annotations and where they resolved (line numbers included, since
  // comment cards show them), the toolbar state, and the settings that style
  // the cards.
  renderKey(file) {
    if (!file) return "none";
    const state = this.plugin.getState(file.path);
    const placed = [];
    if (state) {
      for (const a of state.annotations) {
        const o = state.outcomes.get(a.id);
        placed.push(
          (o == null ? void 0 : o.status) === "matched" ? [a.id, "m", o.start, a.type === "comment" ? lineNumberAt(state.body, o.start) : 0] : [a.id, o ? o.reason : "none", 0, 0]
        );
      }
    }
    return JSON.stringify([
      file.path,
      file.basename,
      state ? state.annotations : null,
      state ? state.unparseable : null,
      placed,
      this.searchQuery,
      this.categoryFilter,
      this.plugin.settings
    ]);
  }
  // "Annotations (3)" normally; "Annotations (3 of 11)" while narrowed.
  countLabel(name, shown, total) {
    return shown === total ? `${name} (${shown})` : `${name} (${shown} of ${total})`;
  }
  // The search box covers both halves of an entry: the note/comment you wrote
  // AND the annotated text itself (selector.exact), so searching for a phrase
  // you highlighted finds it even when you never wrote a note about it.
  passesFilters(annotation) {
    if (this.categoryFilter !== "" && filterValue(annotation) !== this.categoryFilter) return false;
    if (this.searchQuery === "") return true;
    if (annotation.comment.toLowerCase().includes(this.searchQuery)) return true;
    return annotation.selector.exact.toLowerCase().includes(this.searchQuery);
  }
  // ── Toolbar ──────────────────────────────────────────────────────────────
  renderToolbar(root, annotations) {
    const bar = root.createDiv({ cls: "mdann-toolbar" });
    const searchRow = bar.createDiv({ cls: "mdann-toolbar-row" });
    const search = searchRow.createEl("input", {
      cls: "mdann-search-input",
      attr: {
        type: "search",
        placeholder: "Search text, notes and comments\u2026",
        spellcheck: "false"
      }
    });
    search.value = this.searchQuery;
    search.addEventListener("input", () => {
      this.searchQuery = search.value.trim().toLowerCase();
      this.render();
    });
    const controlRow = bar.createDiv({ cls: "mdann-toolbar-row" });
    this.renderFilterSelect(controlRow, annotations);
    const first = controlRow.createEl("button", {
      text: "First",
      cls: "mdann-jump-btn",
      attr: { "aria-label": "Scroll to the first entry" }
    });
    const last = controlRow.createEl("button", {
      text: "Last",
      cls: "mdann-jump-btn",
      attr: { "aria-label": "Scroll to the last entry" }
    });
    first.addEventListener("click", () => this.jumpToEnd("first"));
    last.addEventListener("click", () => this.jumpToEnd("last"));
  }
  renderFilterSelect(row, annotations) {
    const select = row.createEl("select", { cls: "dropdown mdann-filter-select" });
    select.createEl("option", { text: "All categories", attr: { value: "" } });
    const present = /* @__PURE__ */ new Map();
    for (const annotation of annotations) present.set(filterValue(annotation), filterLabel(annotation));
    const entries = [...present.entries()].sort(([a], [b]) => {
      if (a === COMMENT_FILTER) return -1;
      if (b === COMMENT_FILTER) return 1;
      return a.localeCompare(b);
    });
    for (const [value, label] of entries) {
      select.createEl("option", { text: label, attr: { value } });
    }
    if (this.categoryFilter !== "" && !present.has(this.categoryFilter)) this.categoryFilter = "";
    select.value = this.categoryFilter;
    select.addEventListener("change", () => {
      this.categoryFilter = select.value;
      this.render();
    });
  }
  jumpToEnd(end) {
    const id = end === "first" ? this.visibleOrder[0] : this.visibleOrder[this.visibleOrder.length - 1];
    if (id === void 0) return;
    this.scrollToCard(id, { flash: false, focus: false });
  }
  restoreSearchFocus(caret) {
    if (caret === null) return;
    const search = this.contentEl.querySelector(".mdann-search-input");
    if (!search) return;
    search.focus();
    search.setSelectionRange(caret, caret);
  }
  // After a rebuild, either honor an explicit reveal request (click-from-text
  // or sync), scroll to the entry nearest the cursor on first open, or leave
  // the scroll position exactly where it was (so a status toggle, comment
  // edit, etc. never yanks the list — Update001 "Do not scroll SB on status
  // change").
  applyRevealOrRestore(path, prevScroll) {
    const reveal = this.plugin.consumePendingReveal(path);
    if (reveal) {
      this.scrollToCard(reveal.id, { flash: reveal.flash, focus: reveal.focus });
      this.freshOpen = false;
      return;
    }
    if (this.freshOpen) {
      this.freshOpen = false;
      const nearest = this.plugin.nearestToCursor(path);
      if (nearest) {
        this.scrollToCard(nearest, { flash: false, focus: false });
        return;
      }
    }
    this.contentEl.scrollTop = prevScroll;
  }
  scrollToCard(id, opts) {
    for (const el of this.cardEls.values()) el.removeClass("mdann-card-active");
    const card = this.cardEls.get(id);
    if (!card) return;
    card.addClass("mdann-card-active");
    card.scrollIntoView({ block: "center" });
    if (opts.flash) {
      card.addClass("mdann-flash");
      this.contentEl.win.setTimeout(() => card.removeClass("mdann-flash"), FLASH_MS);
    }
    if (opts.focus) {
      const textarea = card.querySelector("textarea");
      textarea == null ? void 0 : textarea.focus();
    }
  }
  sectionHeader(root, text) {
    root.createEl("div", { text, cls: "mdann-section" });
  }
  // Re-runs matching for the orphans in this note at a relaxed confidence
  // bar, adopting each result that lands somewhere unambiguous. Whatever it
  // cannot place with confidence stays orphaned for a manual re-anchor.
  renderFixOrphans(root, path) {
    const row = root.createDiv({ cls: "mdann-fix-orphans" });
    const btn = row.createEl("button", { text: "Fix orphans" });
    btn.setAttribute(
      "aria-label",
      "Search this note again for each orphaned annotation, at a lower confidence bar"
    );
    btn.addEventListener("click", () => {
      const repaired = this.plugin.repairOrphansInNote(path);
      new import_obsidian4.Notice(
        repaired === 0 ? "MD Annotation: no orphan could be placed with confidence" : `MD Annotation: re-anchored ${repaired} orphan${repaired === 1 ? "" : "s"}`
      );
    });
    const del = row.createEl("button", { text: "Delete all orphans", cls: "mod-warning" });
    del.setAttribute("aria-label", "Delete every orphaned annotation in this note");
    del.addEventListener("click", () => {
      const count = this.plugin.orphanCount(path);
      if (count === 0) {
        new import_obsidian4.Notice("MD Annotation: no orphans to delete");
        return;
      }
      new SidebarConfirmModal(
        this.app,
        `Delete ${count} orphaned annotation${count === 1 ? "" : "s"} from this note? This cannot be undone.`,
        () => {
          const deleted = this.plugin.deleteOrphansInNote(path);
          new import_obsidian4.Notice(
            `MD Annotation: deleted ${deleted} orphaned annotation${deleted === 1 ? "" : "s"}`
          );
        }
      ).open();
    });
  }
  renderCard(root, path, annotation, outcome, commentNumber, body) {
    const isOrphan = outcome === void 0 || outcome.status === "orphaned";
    const card = root.createDiv({ cls: "mdann-card" + (isOrphan ? " mdann-card-orphan" : "") });
    this.cardEls.set(annotation.id, card);
    this.visibleOrder.push(annotation.id);
    if (!isOrphan) {
      card.addClass("mdann-card-clickable");
      card.addEventListener("click", (event) => {
        const target = event.target;
        if (target == null ? void 0 : target.closest("button, select, textarea, input, a")) return;
        void this.plugin.jumpToAnnotation(path, annotation.id);
      });
    }
    const isPointComment = annotation.type === "comment" && annotation.selector.exact === "";
    const head = card.createDiv({ cls: "mdann-card-head" });
    const quote = head.createDiv({ cls: "mdann-quote" });
    if (isPointComment && commentNumber !== void 0) {
      quote.createEl("span", { text: String(commentNumber), cls: "mdann-card-num" });
    }
    const excerpt2 = annotation.selector.exact.length > 120 ? annotation.selector.exact.slice(0, 120) + "\u2026" : annotation.selector.exact;
    const chip = quote.createEl("span", {
      text: isPointComment ? "comment marker" : excerpt2 === "" ? "(empty quote)" : excerpt2,
      cls: highlightClasses(annotation.type, annotation.category, this.plugin.settings)
    });
    chip.setCssProps(highlightStyleVars(annotation.type, annotation.category, this.plugin.settings));
    if (annotation.type === "comment" && (outcome == null ? void 0 : outcome.status) === "matched") {
      head.createEl("span", {
        text: `line ${lineNumberAt(body, outcome.start)}`,
        cls: "mdann-card-line"
      });
    }
    if (isOrphan) {
      const reason = outcome && outcome.status === "orphaned" && outcome.reason === "ambiguous" ? "Multiple equally likely locations \u2014 select the right text and re-anchor." : "Original text not found \u2014 select the new text and re-anchor.";
      card.createEl("div", { text: reason, cls: "mdann-orphan-reason" });
    }
    this.renderCategorySelector(card, path, annotation, isOrphan);
    const comment = card.createEl("textarea", {
      cls: "mdann-comment-input",
      attr: { rows: "2", placeholder: annotation.type === "comment" ? "Comment\u2026" : "Note\u2026" }
    });
    comment.value = annotation.comment;
    comment.addEventListener("change", () => {
      this.plugin.setComment(path, annotation.id, comment.value);
    });
    comment.addEventListener("focus", () => {
      this.plugin.flashAnnotationInText(annotation.id);
    });
    const meta = card.createDiv({ cls: "mdann-meta" });
    const author = annotation.author === "" ? "unknown author" : annotation.author;
    const created = annotation.dateCreate.slice(0, 10);
    meta.setText(`${author} \xB7 ${created} \xB7 ${annotation.status}`);
    if (isOrphan) {
      const buttons = card.createDiv({ cls: "mdann-buttons" });
      const reanchor = buttons.createEl("button", { text: "Re-anchor to selection" });
      reanchor.addEventListener("click", () => {
        this.plugin.reanchorFromSelection(path, annotation.id);
      });
    }
  }
  // A category dropdown bound to one annotation, plus (in the same row) the
  // status toggle and delete icon buttons. Comments lead with a "Comment"
  // option (the dedicated comment style, stored as the empty category name).
  renderCategorySelector(card, path, annotation, isOrphan) {
    const row = card.createDiv({ cls: "mdann-category-select-row" });
    row.createEl("span", { text: "Category", cls: "mdann-category-select-label" });
    const select = row.createEl("select", { cls: "dropdown mdann-category-select" });
    if (annotation.type === "comment") {
      const def = select.createEl("option", { text: "Comment", attr: { value: "" } });
      if (annotation.category === "") def.selected = true;
    }
    const names = Object.keys(this.plugin.settings.categoryStyles);
    if (annotation.category !== "" && !names.includes(annotation.category)) {
      const missing = select.createEl("option", {
        text: `${annotation.category} (missing)`,
        attr: { value: annotation.category }
      });
      missing.selected = true;
    }
    for (const name of names) {
      const option = select.createEl("option", { text: name, attr: { value: name } });
      if (name === annotation.category) option.selected = true;
    }
    select.addEventListener("change", () => {
      this.plugin.setCategory(path, annotation.id, select.value);
    });
    if (!isOrphan) {
      const statusBtn = row.createEl("button", {
        cls: "mdann-icon-btn mdann-status-btn",
        attr: {
          type: "button",
          "aria-label": annotation.status === "open" ? "Mark closed" : "Reopen"
        }
      });
      statusBtn.createSpan({
        cls: "mdann-status-icon" + (annotation.status === "closed" ? " is-closed" : "")
      });
      statusBtn.addEventListener("click", () => {
        var _a, _b, _c;
        const current = (_c = (_b = (_a = this.plugin.getState(path)) == null ? void 0 : _a.annotations.find((a) => a.id === annotation.id)) == null ? void 0 : _b.status) != null ? _c : annotation.status;
        this.plugin.setStatus(path, annotation.id, current === "open" ? "closed" : "open");
      });
    }
    const delBtn = row.createEl("button", {
      cls: "mdann-icon-btn mdann-delete-btn",
      attr: { type: "button", "aria-label": "Delete" }
    });
    (0, import_obsidian4.setIcon)(delBtn, "circle-x");
    delBtn.addEventListener("click", () => {
      this.confirmDelete(annotation, () => this.plugin.deleteAnnotation(path, annotation.id));
    });
  }
  confirmDelete(annotation, onConfirm) {
    const isComment = annotation.type === "comment";
    const label = isComment ? "this comment" : "this annotation";
    new SidebarConfirmModal(this.app, `Delete ${label}? This cannot be undone.`, onConfirm).open();
  }
  renderUnparseable(root, path, raw) {
    const card = root.createDiv({ cls: "mdann-card mdann-card-orphan" });
    card.createEl("code", { text: raw, cls: "mdann-raw-line" });
    const buttons = card.createDiv({ cls: "mdann-buttons" });
    const del = buttons.createEl("button", { text: "Delete line", cls: "mod-warning" });
    del.addEventListener("click", () => {
      new SidebarConfirmModal(
        this.app,
        "Delete this unreadable block line? This cannot be undone.",
        () => this.plugin.deleteUnparseableLine(path, raw)
      ).open();
    });
  }
};
var SidebarConfirmModal = class extends import_obsidian4.Modal {
  constructor(app, message, onConfirm) {
    super(app);
    this.message = message;
    this.onConfirm = onConfirm;
  }
  onOpen() {
    this.contentEl.createEl("p", { text: this.message });
    const buttonRow = this.contentEl.createDiv("mdann-confirm-buttons");
    const cancelBtn = buttonRow.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());
    const confirmBtn = buttonRow.createEl("button", { text: "Delete", cls: "mod-warning" });
    const confirm = () => {
      this.onConfirm();
      this.close();
    };
    confirmBtn.addEventListener("click", confirm);
    this.scope.register([], "Enter", (evt) => {
      var _a;
      if (((_a = activeDocument.activeElement) == null ? void 0 : _a.tagName) === "BUTTON") return true;
      evt.preventDefault();
      confirm();
      return false;
    });
    window.setTimeout(() => confirmBtn.focus(), 0);
  }
  onClose() {
    this.contentEl.empty();
  }
};

// src/navigation.ts
var SYNC_DEBOUNCE_MS = 150;
var TEXT_FLASH_MS = 1200;
var TOGGLE_RIGHT_SIDEBAR_COMMAND_ID = "app:toggle-right-sidebar";
var Navigation = class {
  constructor(app, host) {
    this.app = app;
    this.host = host;
    // A one-shot request the sidebar consumes on its next render: scroll to
    // (and optionally flash/focus) the entry for `id`.
    this.pendingReveal = null;
    this.syncTimer = null;
  }
  dispose() {
    if (this.syncTimer !== null) {
      window.clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
  }
  // A note was renamed: a reveal still waiting for the sidebar follows it.
  renamePath(oldPath, newPath) {
    var _a;
    if (((_a = this.pendingReveal) == null ? void 0 : _a.path) === oldPath) this.pendingReveal.path = newPath;
  }
  // Sidebar entry → the annotation in the note. Governed by the General-tab
  // "Sidebar click jumps to text" toggle.
  async jumpToAnnotation(path, id) {
    var _a, _b, _c;
    if (!this.host.settings.sidebarClickJumpsToText) return;
    const outcome = (_a = this.host.getState(path)) == null ? void 0 : _a.outcomes.get(id);
    if (!outcome || outcome.status !== "matched") return;
    let view = this.app.workspace.getActiveViewOfType(import_obsidian5.MarkdownView);
    if (!view || ((_b = view.file) == null ? void 0 : _b.path) !== path) {
      await this.app.workspace.openLinkText(path, "", false);
      view = this.app.workspace.getActiveViewOfType(import_obsidian5.MarkdownView);
    }
    if (!view || ((_c = view.file) == null ? void 0 : _c.path) !== path) return;
    const editor = view.editor;
    const from = editor.offsetToPos(outcome.start);
    const to = editor.offsetToPos(outcome.end);
    editor.setSelection(from, to);
    editor.scrollIntoView({ from, to }, true);
    this.flashAnnotationInText(id);
  }
  // Called when annotated text or a comment marker is clicked in the editor
  // or Reading view: open the sidebar, scroll to the entry, flash it, and
  // focus its comment box. Governed by "Text click jumps to sidebar".
  revealAnnotation(path, id) {
    if (!this.host.settings.textClickJumpsToSidebar) return;
    void this.revealInSidebar(path, id, { flash: true, focus: true, activate: true });
  }
  // A gutter card was clicked: scroll the sidebar to the same entry, but only
  // when it is already open. Opening it would move panes around underneath
  // the click, and focusing its comment box would steal the caret from the
  // card the user just clicked into — so this reveals without doing either.
  revealFromGutter(path, id) {
    if (!this.hasSidebar()) return;
    void this.revealInSidebar(path, id, { flash: true, focus: false, activate: false });
  }
  // Cursor moved in an editor — when sync is on and the sidebar is open,
  // scroll it to the nearest entry.
  onEditorSelectionChange(view) {
    if (!this.host.settings.syncTextAndSidebar) return;
    const path = editorViewPath(view);
    if (path === null || !this.hasSidebar()) return;
    const offset = view.state.selection.main.head;
    if (this.syncTimer !== null) window.clearTimeout(this.syncTimer);
    this.syncTimer = window.setTimeout(() => {
      this.syncTimer = null;
      const state = this.host.getState(path);
      if (!state) return;
      const id = nearestAnnotationId(state.annotations, state.outcomes, offset);
      if (id) void this.revealInSidebar(path, id, { flash: false, focus: false, activate: false });
    }, SYNC_DEBOUNCE_MS);
  }
  // The matched entry nearest the active editor's cursor (used to scroll the
  // sidebar on open and when sync is switched on).
  nearestToCursor(path) {
    var _a;
    const state = this.host.getState(path);
    if (!state) return null;
    let offset = 0;
    const view = this.app.workspace.getActiveViewOfType(import_obsidian5.MarkdownView);
    if (view && ((_a = view.file) == null ? void 0 : _a.path) === path) {
      offset = view.editor.posToOffset(view.editor.getCursor("head"));
    }
    return nearestAnnotationId(state.annotations, state.outcomes, offset);
  }
  async revealInSidebar(path, id, opts) {
    this.pendingReveal = { path, id, flash: opts.flash, focus: opts.focus };
    if (opts.activate) await this.activateSidebar();
    this.host.notifyChange();
  }
  consumePendingReveal(path) {
    const reveal = this.pendingReveal;
    if (reveal && reveal.path === path) {
      this.pendingReveal = null;
      return { id: reveal.id, flash: reveal.flash, focus: reveal.focus };
    }
    return null;
  }
  hasSidebar() {
    return this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE).length > 0;
  }
  // Briefly highlight every rendered occurrence of an annotation in the note.
  // The sidebar also fires it when you click into an entry's Note field — the
  // flash points out where that entry lives in the text.
  flashAnnotationInText(id) {
    const selector = `[data-mdann-id="${CSS.escape(id)}"]`;
    this.app.workspace.iterateAllLeaves((leaf) => {
      for (const el of Array.from(leaf.view.containerEl.querySelectorAll(selector))) {
        const node = el;
        node.addClass("mdann-flash-text");
        window.setTimeout(() => node.removeClass("mdann-flash-text"), TEXT_FLASH_MS);
      }
    });
  }
  async activateSidebar() {
    const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)[0];
    if (existing) {
      await this.app.workspace.revealLeaf(existing);
      return;
    }
    const leaf = this.app.workspace.getRightLeaf(false);
    if (!leaf) return;
    await leaf.setViewState({ type: SIDEBAR_VIEW_TYPE, active: true });
    await this.app.workspace.revealLeaf(leaf);
  }
  // Ribbon icon / command entry point: closes the sidebar if it's the
  // front-most tab in an expanded right split, otherwise reveals it (same
  // as activateSidebar). Other call sites (new comment, explicit reveal
  // from the note) always want a reveal and must keep calling
  // activateSidebar directly — they must never toggle the sidebar shut.
  async toggleSidebar() {
    const existing = this.app.workspace.getLeavesOfType(SIDEBAR_VIEW_TYPE)[0];
    const visible = existing !== void 0 && !this.app.workspace.rightSplit.collapsed && existing.view.containerEl.offsetParent !== null;
    if (visible) {
      this.app.commands.executeCommandById(TOGGLE_RIGHT_SIDEBAR_COMMAND_ID);
      return;
    }
    await this.activateSidebar();
  }
};

// src/settingsTab.ts
var import_obsidian6 = require("obsidian");

// src/ui/toolbarHighlight.ts
var SKIP_ITEM_TYPES = /* @__PURE__ */ new Set(["separator", "break", "spreader", "group"]);
var HIGHLIGHT_CLASS2 = "mdann-toolbar-highlight";
function getNoteToolbarPlugin(app) {
  var _a, _b;
  const registry = app.plugins;
  if (!((_a = registry == null ? void 0 : registry.enabledPlugins) == null ? void 0 : _a.has("note-toolbar"))) return null;
  const plugin = (_b = registry.plugins) == null ? void 0 : _b["note-toolbar"];
  return plugin !== null && typeof plugin === "object" ? plugin : null;
}
function rawToolbars(app) {
  var _a, _b;
  const toolbars = (_b = (_a = getNoteToolbarPlugin(app)) == null ? void 0 : _a.settings) == null ? void 0 : _b.toolbars;
  return Array.isArray(toolbars) ? toolbars : [];
}
function rawItems(toolbar) {
  return Array.isArray(toolbar.items) ? toolbar.items : [];
}
function isNoteToolbarAvailable(app) {
  return getNoteToolbarPlugin(app) !== null;
}
function listToolbars(app) {
  return rawToolbars(app).filter((t) => typeof t.uuid === "string").map((t) => ({
    uuid: t.uuid,
    name: typeof t.name === "string" && t.name !== "" ? t.name : "(untitled toolbar)"
  }));
}
function listHighlightableItems(app, toolbarUuid) {
  const toolbar = rawToolbars(app).find((t) => t.uuid === toolbarUuid);
  if (!toolbar) return [];
  return rawItems(toolbar).filter((i) => typeof i.uuid === "string").filter((i) => {
    var _a;
    const type = (_a = i.linkAttr) == null ? void 0 : _a.type;
    return typeof type === "string" && !SKIP_ITEM_TYPES.has(type);
  }).filter(
    (i) => typeof i.label === "string" && i.label !== "" || typeof i.icon === "string" && i.icon !== ""
  ).map((i) => ({
    uuid: i.uuid,
    label: typeof i.label === "string" ? i.label : "",
    tooltip: typeof i.tooltip === "string" ? i.tooltip : "",
    icon: typeof i.icon === "string" ? i.icon : ""
  }));
}
function itemDisplayName(item) {
  return item.label || item.tooltip || item.icon || "(untitled item)";
}
var ToolbarHighlighter = class {
  constructor(app, getTargets) {
    this.app = app;
    this.getTargets = getTargets;
  }
  // Re-applies every target for the current toggle states. Cheap and
  // idempotent, so it is safe to call on any workspace event.
  refresh() {
    var _a;
    this.clear();
    const targets = this.getTargets().filter(
      (t) => t.highlight.toolbarUuid !== "" && t.highlight.itemUuid !== ""
    );
    if (targets.length === 0) return;
    const containers = this.toolbarContainers();
    if (containers.length === 0) return;
    for (const { highlight, active } of targets) {
      const toolbar = rawToolbars(this.app).find((t) => t.uuid === highlight.toolbarUuid);
      if (!toolbar) continue;
      const index = rawItems(toolbar).findIndex((i) => i.uuid === highlight.itemUuid);
      if (index === -1) continue;
      for (const container of containers) {
        if (container.id !== highlight.toolbarUuid) continue;
        const target = (_a = container.querySelector(`li[data-index="${index}"]`)) == null ? void 0 : _a.firstElementChild;
        if (!(target instanceof HTMLElement)) continue;
        const dark = target.ownerDocument.body.classList.contains("theme-dark");
        const bg = toolbarHighlightColor(highlight, active, dark);
        if (bg === "") continue;
        target.addClass(HIGHLIGHT_CLASS2);
        target.style.setProperty("background-color", bg);
      }
    }
  }
  // Removes every colour this plugin applied, wherever it currently lives.
  clear() {
    for (const container of this.toolbarContainers()) {
      for (const el of Array.from(
        container.querySelectorAll(`.${HIGHLIGHT_CLASS2}`)
      )) {
        el.removeClass(HIGHLIGHT_CLASS2);
        el.style.removeProperty("background-color");
        el.style.removeProperty("color");
      }
    }
  }
  // Every rendered Note Toolbar container across the workspace. Walking the
  // leaves rather than one document means popout windows are covered too.
  toolbarContainers() {
    const containers = [];
    this.app.workspace.iterateAllLeaves((leaf) => {
      containers.push(
        ...Array.from(
          leaf.view.containerEl.querySelectorAll(".cg-note-toolbar-container")
        )
      );
    });
    return containers;
  }
};

// src/settingsTab.ts
var SLIDER_SAVE_DEBOUNCE_MS = 250;
function isValidHex2(v) {
  return /^#[0-9a-fA-F]{6}$/.test(v);
}
function enabledColor2(opt) {
  return opt.enabled && isValidHex2(opt.color) ? opt.color : "";
}
var MdAnnotationSettingTab = class extends import_obsidian6.PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.pendingCategoryName = "";
    this.activeTab = "general";
    this.saveTimer = null;
    // A redraw triggered by an in-tab control (renaming a category, picking a
    // toolbar item, importing categories…) should leave the scroll position alone
    // — display() rebuilds the whole pane from scratch, which would otherwise
    // snap it back to the top every time. Only an explicit tab-bar click resets
    // it, since that is a real navigation to different content.
    this.resetScrollOnDisplay = false;
  }
  isDarkTheme() {
    return this.containerEl.ownerDocument.body.classList.contains("theme-dark");
  }
  display() {
    const { containerEl } = this;
    const prevScroll = containerEl.scrollTop;
    const resetScroll = this.resetScrollOnDisplay;
    this.resetScrollOnDisplay = false;
    containerEl.empty();
    containerEl.addClass("mdann-settings");
    containerEl.createDiv({
      cls: "mdann-settings-version",
      text: `MD Annotation v${this.plugin.manifest.version}`
    });
    const tabBar = containerEl.createDiv("mdann-tab-bar");
    const tabs = [
      { id: "general", label: "General" },
      { id: "annotations", label: "Annotations" },
      { id: "comments", label: "Comments" },
      { id: "gutter", label: "Gutter" },
      { id: "toolbar", label: "Note Toolbar" }
    ];
    for (const tab of tabs) {
      const btn = tabBar.createEl("button", {
        text: tab.label,
        cls: "mdann-tab-btn" + (this.activeTab === tab.id ? " mdann-tab-btn-active" : "")
      });
      btn.addEventListener("click", () => {
        this.activeTab = tab.id;
        this.resetScrollOnDisplay = true;
        this.display();
      });
    }
    if (this.activeTab === "annotations") {
      this.renderAnnotationsTab(containerEl);
    } else if (this.activeTab === "comments") {
      this.renderCommentsTab(containerEl);
    } else if (this.activeTab === "gutter") {
      this.renderGutterTab(containerEl);
    } else if (this.activeTab === "toolbar") {
      this.renderToolbarTab(containerEl);
    } else {
      this.renderGeneralTab(containerEl);
    }
    containerEl.scrollTop = resetScroll ? 0 : prevScroll;
  }
  async saveAndRefresh() {
    await this.plugin.saveSettings();
  }
  // ── General tab ──────────────────────────────────────────────────────────
  renderGeneralTab(containerEl) {
    const infoPanel = containerEl.createDiv({ cls: "mdann-info-panel" });
    const p1 = infoPanel.createEl("p");
    p1.appendText("If you encounter errors or have questions, please submit an Issue on the ");
    p1.createEl("a", {
      text: "GitHub page",
      href: "https://github.com/jsglazer/md-annotation",
      attr: { target: "_blank", rel: "noopener" }
    });
    p1.appendText(".");
    const p2 = infoPanel.createEl("p");
    p2.appendText(
      "Annotations and comments are queryable from dataviewjs / datacorejs via "
    );
    p2.createEl("code", { text: "app.plugins.plugins['md-annotation'].api" });
    p2.appendText(".");
    new import_obsidian6.Setting(containerEl).setName("Author").setDesc("Name recorded on every annotation and comment you create").addText(
      (text) => text.setValue(this.plugin.settings.author).onChange(async (value) => {
        this.plugin.settings.author = value.trim();
        await this.plugin.saveSettings();
      })
    );
    this.renderNavigationSection(containerEl);
    this.renderNoteLayoutSection(containerEl);
    this.renderOrphanSection(containerEl);
    this.renderCategoryTransferSection(containerEl);
  }
  // ── Gutter tab ───────────────────────────────────────────────────────────
  // Everything about the margin gutter in one place: what it shows, which
  // margin each type uses, and how wide it is. The optional Note Toolbar
  // items that light up with it live on their own tab.
  renderGutterTab(containerEl) {
    containerEl.createEl("p", {
      text: "Notes can be shown as cards in the margin, level with the line they are anchored to, and edited in place \u2014 in Live Preview, Source mode and Reading view. A gutter is dropped automatically while a pane is too narrow to give up the space.",
      cls: "setting-item-description"
    });
    new import_obsidian6.Setting(containerEl).setName("Annotation gutter").setHeading();
    this.renderToggle(
      containerEl,
      "Show annotations in the gutter",
      `Show each annotation's note as a card in the margin beside its line (also toggled by the "Show/hide annotations in the gutter" command)`,
      () => this.plugin.settings.gutterAnnotationsEnabled,
      (v) => {
        this.plugin.settings.gutterAnnotationsEnabled = v;
      }
    );
    this.renderGutterSide(
      containerEl,
      "Annotation gutter side",
      "Which margin annotation cards sit in",
      () => this.plugin.settings.gutterAnnotationsSide,
      (v) => {
        this.plugin.settings.gutterAnnotationsSide = v;
      }
    );
    new import_obsidian6.Setting(containerEl).setName("Comment gutter").setHeading();
    this.renderToggle(
      containerEl,
      "Show comments in the gutter",
      'Show each comment as a card in the margin beside its marker (also toggled by the "Show/hide comments in the gutter" command)',
      () => this.plugin.settings.gutterCommentsEnabled,
      (v) => {
        this.plugin.settings.gutterCommentsEnabled = v;
      }
    );
    this.renderGutterSide(
      containerEl,
      "Comment gutter side",
      "Which margin comment cards sit in",
      () => this.plugin.settings.gutterCommentsSide,
      (v) => {
        this.plugin.settings.gutterCommentsSide = v;
      }
    );
    new import_obsidian6.Setting(containerEl).setName("When to reserve the margin").setHeading();
    this.renderToggle(
      containerEl,
      "Only on notes with annotations",
      "Keep the margin for notes that actually have something to show in it, instead of every note. The text reflows when a note gains its first annotation or loses its last \u2014 the change is animated, and a margin already open stays open while an annotation is being re-anchored",
      () => this.plugin.settings.gutterOnlyWhenAnnotated,
      (v) => {
        this.plugin.settings.gutterOnlyWhenAnnotated = v;
      }
    );
    new import_obsidian6.Setting(containerEl).setName("Size").setHeading();
    new import_obsidian6.Setting(containerEl).setName("Gutter width").setDesc("Room each gutter takes from the note, in pixels").addSlider(
      (slider) => slider.setLimits(GUTTER_MIN_WIDTH, GUTTER_MAX_WIDTH, 10).setValue(clampGutterWidth(this.plugin.settings.gutterWidth)).setDynamicTooltip().onChange((value) => {
        this.plugin.settings.gutterWidth = clampGutterWidth(value);
        this.saveDebounced();
      })
    );
    this.renderGutterFontSize(
      containerEl,
      "Annotation card font size",
      () => this.plugin.settings.gutterAnnotationsFontSize,
      (v) => {
        this.plugin.settings.gutterAnnotationsFontSize = v;
      }
    );
    this.renderGutterFontSize(
      containerEl,
      "Comment card font size",
      () => this.plugin.settings.gutterCommentsFontSize,
      (v) => {
        this.plugin.settings.gutterCommentsFontSize = v;
      }
    );
  }
  // ── Note Toolbar tab ─────────────────────────────────────────────────────
  // Note Toolbar has no API for third-party styling, so the tab simply says
  // so when the plugin is not installed — there is nothing to point at.
  renderToolbarTab(containerEl) {
    new import_obsidian6.Setting(containerEl).setName("Note Toolbar buttons").setHeading();
    if (!isNoteToolbarAvailable(this.app)) {
      containerEl.createEl("p", {
        text: "Install and enable the Note Toolbar plugin to have one of its buttons change colour while the toggle it runs is on.",
        cls: "setting-item-description"
      });
      return;
    }
    containerEl.createEl("p", {
      text: `Pick the toolbar button that runs each toggle command below and it will take the On colour while that toggle is on, so the toolbar reads as pressed, and the Off colour while it is off. Either colour left unticked leaves the button to Note Toolbar for that state \u2014 Off is unticked by default, so only "on" stands out. Backgrounds only: the icon and label colour stay Note Toolbar's.`,
      cls: "setting-item-description"
    });
    this.renderToolbarItemPicker(
      containerEl,
      "Annotations button",
      this.plugin.settings.gutterAnnotationsToolbar
    );
    this.renderToolbarItemPicker(
      containerEl,
      "Comments button",
      this.plugin.settings.gutterCommentsToolbar
    );
    this.renderToolbarItemPicker(
      containerEl,
      "Text click jumps to sidebar button",
      this.plugin.settings.textClickJumpToolbar
    );
    this.renderToolbarHighlightGrid(containerEl);
  }
  // Toolbar + item dropdowns for one of the two buttons. Changing the toolbar
  // clears the item, since item uuids belong to a single toolbar.
  renderToolbarItemPicker(containerEl, name, highlight) {
    new import_obsidian6.Setting(containerEl).setName(name).setDesc("Toolbar, then the button within it").addDropdown((dropdown) => {
      dropdown.addOption("", "None");
      for (const toolbar of listToolbars(this.app)) {
        dropdown.addOption(toolbar.uuid, toolbar.name);
      }
      dropdown.setValue(highlight.toolbarUuid).onChange(async (value) => {
        highlight.toolbarUuid = value;
        highlight.itemUuid = "";
        await this.saveAndRefresh();
        this.display();
      });
    }).addDropdown((dropdown) => {
      const items = highlight.toolbarUuid ? listHighlightableItems(this.app, highlight.toolbarUuid) : [];
      dropdown.addOption("", items.length === 0 ? "No buttons" : "None");
      for (const item of items) dropdown.addOption(item.uuid, itemDisplayName(item));
      dropdown.setDisabled(items.length === 0);
      dropdown.setValue(highlight.itemUuid).onChange(async (value) => {
        highlight.itemUuid = value;
        await this.saveAndRefresh();
      });
    });
  }
  // The three colour rows, laid out like the category grid so light/dark per
  // button reads the same way here as everywhere else in these settings. The
  // per-theme pair is On/Off rather than Fr/Bg: a toolbar button only ever
  // takes a background from this plugin.
  renderToolbarHighlightGrid(containerEl) {
    const wrap = containerEl.createDiv("mdann-grid-wrap");
    const table = wrap.createEl("table", { cls: "mdann-grid-table" });
    const thead = table.createEl("thead");
    const r1 = thead.createEl("tr");
    r1.createEl("th", { text: "Button", attr: { rowspan: "2" }, cls: "mdann-grid-name-h" });
    r1.createEl("th", { text: "Light", attr: { colspan: "2" }, cls: "mdann-grid-sep" });
    r1.createEl("th", { text: "Dark", attr: { colspan: "2" }, cls: "mdann-grid-sep" });
    r1.createEl("th", { text: "Example", attr: { rowspan: "2" }, cls: "mdann-grid-sep" });
    const r2 = thead.createEl("tr");
    for (let i = 0; i < 4; i++) {
      r2.createEl("th", {
        text: i % 2 === 0 ? "On" : "Off",
        cls: i % 2 === 0 ? "mdann-grid-sep" : ""
      });
    }
    const tbody = table.createEl("tbody");
    this.renderToolbarHighlightRow(tbody, "Annotations", this.plugin.settings.gutterAnnotationsToolbar);
    this.renderToolbarHighlightRow(tbody, "Comments", this.plugin.settings.gutterCommentsToolbar);
    this.renderToolbarHighlightRow(tbody, "Text click", this.plugin.settings.textClickJumpToolbar);
  }
  renderToolbarHighlightRow(tbody, label, highlight) {
    const tr = tbody.createEl("tr");
    tr.createEl("td", { text: label, cls: "mdann-grid-name" });
    let exampleTd = null;
    const refreshExample = () => {
      if (!exampleTd) return;
      exampleTd.empty();
      const theme = this.isDarkTheme() ? "dark" : "light";
      this.appendExampleSpan(exampleTd, "On", "", enabledColor2(highlight.on[theme]), "");
      exampleTd.appendText(" ");
      this.appendExampleSpan(exampleTd, "Off", "", enabledColor2(highlight.off[theme]), "");
    };
    for (const theme of ["light", "dark"]) {
      for (const state of ["on", "off"]) {
        const td = tr.createEl("td", { cls: state === "on" ? "mdann-grid-sep" : "" });
        this.renderColorCell(td, highlight[state][theme], refreshExample);
      }
    }
    exampleTd = tr.createEl("td", { cls: "mdann-grid-example mdann-grid-sep" });
    refreshExample();
  }
  saveDebounced() {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.saveAndRefresh();
    }, SLIDER_SAVE_DEBOUNCE_MS);
  }
  // Left/right chooser for one annotation type's gutter cards.
  renderGutterSide(containerEl, name, desc, getValue, setValue) {
    new import_obsidian6.Setting(containerEl).setName(name).setDesc(desc).addDropdown(
      (dropdown) => dropdown.addOption("left", "Left").addOption("right", "Right").setValue(getValue()).onChange(async (value) => {
        setValue(value === "left" ? "left" : "right");
        await this.saveAndRefresh();
      })
    );
  }
  // Font size for one type's gutter cards. Separate from a category's own Size
  // column (Annotations/Comments tabs) — that one styles the in-text highlight
  // and the sidebar quote chip; this one styles only the gutter card, on
  // either editor or Reading-view gutters. Same free-text validation as the
  // per-category field: a plain CSS length or bare keyword, reverting on blur
  // otherwise.
  renderGutterFontSize(containerEl, name, getValue, setValue) {
    new import_obsidian6.Setting(containerEl).setName(name).setDesc("Example: 13px. Leave blank to use the default. Does not affect the sidebar.").addText((text) => {
      text.setPlaceholder("\u2014").setValue(getValue());
      text.inputEl.addEventListener("change", () => {
        const value = text.getValue().trim();
        if (value !== "" && !isValidFontSize(value)) {
          new import_obsidian6.Notice(`"${value}" is not a valid font size`);
          text.setValue(getValue());
          return;
        }
        setValue(value);
        text.setValue(value);
        void this.saveAndRefresh();
      });
    });
  }
  // The three text ⇄ sidebar navigation behaviours, each independently
  // switchable. All default on.
  renderNavigationSection(containerEl) {
    new import_obsidian6.Setting(containerEl).setName("Navigation").setHeading();
    this.renderToggle(
      containerEl,
      "Sync text and sidebar",
      'Moving the cursor in the note scrolls the sidebar to the nearest entry (also toggled by the "Sync text and sidebar" command)',
      () => this.plugin.settings.syncTextAndSidebar,
      (v) => {
        this.plugin.settings.syncTextAndSidebar = v;
      }
    );
    this.renderToggle(
      containerEl,
      "Sidebar click jumps to text",
      "Clicking an annotation or comment entry in the sidebar selects and scrolls to that text in the note",
      () => this.plugin.settings.sidebarClickJumpsToText,
      (v) => {
        this.plugin.settings.sidebarClickJumpsToText = v;
      }
    );
    this.renderToggle(
      containerEl,
      "Text click jumps to sidebar",
      'Clicking annotated text or a comment marker opens the sidebar, scrolls to that entry and puts the cursor in its comment box (also toggled by the "Text click jumps to sidebar" command). Turn off if clicking into an annotation to select or copy text keeps distractingly popping the sidebar open.',
      () => this.plugin.settings.textClickJumpsToSidebar,
      (v) => {
        this.plugin.settings.textClickJumpsToSidebar = v;
      }
    );
  }
  // What the note itself looks like around the annotation data: whether the
  // storage block at the foot of the file is visible at all, and whether the
  // end of the body text is marked with a rule.
  renderNoteLayoutSection(containerEl) {
    new import_obsidian6.Setting(containerEl).setName("Note layout").setHeading();
    this.renderToggle(
      containerEl,
      "Hide the annotation block",
      'Collapse the %%md-annotation block at the foot of the note in Live Preview and Source mode, so its JSON stops competing with your text (also toggled by the "Show/hide the annotation block" command). Reading view never shows it. The block is only hidden from view \u2014 it is still there, and still written to.',
      () => this.plugin.settings.hideAnnotationBlock,
      (v) => {
        this.plugin.settings.hideAnnotationBlock = v;
      }
    );
    this.renderToggle(
      containerEl,
      "Show a line at the end of the text",
      'Draw a rule under the last line of body text, so the note has a visible bottom edge once the annotation block is hidden (also toggled by the "Show/hide the end-of-text line" command)',
      () => this.plugin.settings.bodyEndLineEnabled,
      (v) => {
        this.plugin.settings.bodyEndLineEnabled = v;
      }
    );
    containerEl.createEl("p", {
      text: "Colour of that rule, per theme. Uncheck a theme to fall back to whatever divider colour the theme itself uses.",
      cls: "setting-item-description"
    });
    this.renderEndLineColors(containerEl);
  }
  // The rule's two colours, laid out like the other colour grids (checkbox,
  // swatch, hex) but with one column per theme — a line has no Fr/Bg pair.
  renderEndLineColors(containerEl) {
    const wrap = containerEl.createDiv("mdann-grid-wrap");
    const table = wrap.createEl("table", { cls: "mdann-grid-table" });
    const thead = table.createEl("thead");
    const hr = thead.createEl("tr");
    hr.createEl("th", { text: "Light" });
    hr.createEl("th", { text: "Dark", cls: "mdann-grid-sep" });
    const tr = table.createEl("tbody").createEl("tr");
    for (const theme of ["light", "dark"]) {
      const td = tr.createEl("td", { cls: theme === "dark" ? "mdann-grid-sep" : "" });
      this.renderColorCell(td, this.plugin.settings.bodyEndLineColor[theme], () => void 0);
    }
  }
  // An annotation whose text was edited beyond recognition is orphaned rather
  // than guessed at. The sidebar's "Fix orphans" button searches again at a
  // lower bar; this makes that pass automatic.
  renderOrphanSection(containerEl) {
    new import_obsidian6.Setting(containerEl).setName("Orphaned annotations").setHeading();
    containerEl.createEl("p", {
      text: 'An annotation is orphaned when the text it was anchored to has changed too much to be recognised, or when two places in the note are equally good matches. Orphans are listed in their own section of the sidebar, where "Fix orphans" searches the note again at a lower confidence bar and re-anchors whatever it can place unambiguously. Anything still in doubt is left alone for you to re-anchor by hand.',
      cls: "setting-item-description"
    });
    this.renderToggle(
      containerEl,
      "Fix orphans automatically",
      "Run the same pass whenever a note is read, instead of waiting for the button. Off by default: a repair at the lower bar can move a highlight without you seeing it happen",
      () => this.plugin.settings.autoRepairOrphans,
      (v) => {
        this.plugin.settings.autoRepairOrphans = v;
      }
    );
    this.renderToggle(
      containerEl,
      "Tell me when an annotation orphans",
      "Show a notice naming the annotation whose text has gone, with a button that deletes it on the spot. Ignoring the notice keeps the annotation \u2014 it is only ever removed by pressing that button, or from the sidebar",
      () => this.plugin.settings.promptOnNewOrphan,
      (v) => {
        this.plugin.settings.promptOnNewOrphan = v;
      }
    );
  }
  // Categories are stored in this vault's own data.json. Obsidian Sync
  // replicates a vault to itself on other devices — it never bridges two
  // different vaults — so moving categories between vaults is an explicit
  // copy/paste.
  renderCategoryTransferSection(containerEl) {
    new import_obsidian6.Setting(containerEl).setName("Share categories between vaults").setHeading();
    containerEl.createEl("p", {
      text: "Categories live in this vault only. Obsidian Sync copies a vault to your other devices, not to your other vaults, so categories added in one vault never appear in another. Export them here and import the result in the other vault.",
      cls: "setting-item-description"
    });
    new import_obsidian6.Setting(containerEl).setName("Export categories").setDesc("Copy every category (and the comment style) to the clipboard as JSON").addButton(
      (btn) => btn.setButtonText("Copy to clipboard").onClick(() => {
        const json = exportCategories(this.plugin.settings);
        void navigator.clipboard.writeText(json).then(
          () => {
            const count = Object.keys(this.plugin.settings.categoryStyles).length;
            new import_obsidian6.Notice(`Copied ${count} category${count === 1 ? "" : "ies"} to the clipboard`);
          },
          () => new import_obsidian6.Notice("Could not write to the clipboard")
        );
      })
    );
    new import_obsidian6.Setting(containerEl).setName("Import categories").setDesc("Paste an exported payload to add its categories to this vault").addButton(
      (btn) => btn.setButtonText("Paste and import").setCta().onClick(() => {
        new ImportCategoriesModal(this.app, (text, mode) => this.importCategories(text, mode)).open();
      })
    );
  }
  // Returns an outcome message for the modal; null means the import ran and
  // the modal can close.
  importCategories(text, mode) {
    const parsed = parseCategoriesImport(text);
    if (!parsed) return "That does not look like an exported category payload.";
    const result = mergeCategories(this.plugin.settings.categoryStyles, parsed.categoryStyles, mode);
    this.plugin.settings.categoryStyles = result.categoryStyles;
    if (parsed.commentStyle) this.plugin.settings.commentStyle = parsed.commentStyle;
    void this.saveAndRefresh().then(() => this.display());
    const added = result.added.length;
    const skipped = result.skipped.length;
    new import_obsidian6.Notice(
      mode === "replace" ? `Replaced categories with ${added} imported categor${added === 1 ? "y" : "ies"}` : `Imported ${added} categor${added === 1 ? "y" : "ies"}` + (skipped > 0 ? `, kept ${skipped} already here` : "")
    );
    return null;
  }
  // ── Annotations tab ──────────────────────────────────────────────────────
  renderAnnotationsTab(containerEl) {
    new import_obsidian6.Setting(containerEl).setName("Annotation Visibility").setHeading();
    this.renderToggle(
      containerEl,
      "Annotation colors",
      'Apply category colors to annotated text (also toggled by the "Show/hide annotation colors" command)',
      () => this.plugin.settings.annotationFormattingEnabled,
      (v) => {
        this.plugin.settings.annotationFormattingEnabled = v;
      }
    );
    containerEl.createEl("p", {
      // eslint-disable-next-line obsidianmd/ui/sentence-case -- 'Gutter' names a tab in this settings pane
      text: "Margin cards for annotations live on the Gutter tab.",
      cls: "setting-item-description"
    });
    new import_obsidian6.Setting(containerEl).setName("Annotation Categories").setHeading();
    containerEl.createEl("p", {
      text: "Per-category colors for annotations. Fr = text color, Bg = background. Each checkbox controls whether that color is applied. Uncheck Use to disable a row without deleting it. Renaming a category also updates every note that references the old name.",
      cls: "setting-item-description"
    });
    this.renderCategoryGrid(containerEl);
    new import_obsidian6.Setting(containerEl).setName("Add category").setDesc("Name shown in the category picker and stored on each annotation").addText(
      (text) => text.setPlaceholder("Key").onChange((v) => {
        this.pendingCategoryName = v.trim();
      })
    ).addButton(
      (btn) => btn.setButtonText("Add").setCta().onClick(async () => {
        const name = this.pendingCategoryName;
        if (!name || isUnsafeKey(name) || this.plugin.settings.categoryStyles[name]) return;
        this.plugin.settings.categoryStyles[name] = makeCategoryStyle();
        await this.saveAndRefresh();
        this.display();
      })
    );
  }
  renderCategoryGrid(containerEl) {
    const names = Object.keys(this.plugin.settings.categoryStyles).sort();
    if (names.length === 0) {
      containerEl.createEl("p", {
        text: "No categories configured yet \u2014 add one below.",
        cls: "setting-item-description"
      });
      return;
    }
    const wrap = containerEl.createDiv("mdann-grid-wrap");
    const table = wrap.createEl("table", { cls: "mdann-grid-table" });
    const thead = table.createEl("thead");
    const r1 = thead.createEl("tr");
    r1.createEl("th", { text: "Use", attr: { rowspan: "2" } });
    r1.createEl("th", { text: "Name", attr: { rowspan: "2" }, cls: "mdann-grid-name-h" });
    r1.createEl("th", { text: "Light", attr: { colspan: "2" }, cls: "mdann-grid-sep" });
    r1.createEl("th", { text: "Dark", attr: { colspan: "2" }, cls: "mdann-grid-sep" });
    r1.createEl("th", { text: "Size", attr: { rowspan: "2" }, cls: "mdann-grid-sep" });
    r1.createEl("th", { text: "Example", attr: { rowspan: "2" } });
    r1.createEl("th", { text: "", attr: { rowspan: "2" } });
    const r2 = thead.createEl("tr");
    for (let i = 0; i < 4; i++) {
      r2.createEl("th", {
        text: i % 2 === 0 ? "Fr" : "Bg",
        cls: i % 2 === 0 ? "mdann-grid-sep" : ""
      });
    }
    const tbody = table.createEl("tbody");
    for (const name of names) this.renderCategoryRow(tbody, name);
  }
  renderCategoryRow(tbody, name) {
    const style = this.plugin.settings.categoryStyles[name];
    if (!style) return;
    const tr = tbody.createEl("tr");
    tr.toggleClass("mdann-grid-row-unused", !style.use);
    const useTd = tr.createEl("td");
    const useCheck = useTd.createEl("input", {
      attr: { type: "checkbox" },
      cls: "mdann-grid-check"
    });
    useCheck.checked = style.use;
    useCheck.addEventListener("change", () => {
      style.use = useCheck.checked;
      tr.toggleClass("mdann-grid-row-unused", !style.use);
      void this.saveAndRefresh();
    });
    this.renderCategoryNameCell(tr, name);
    let exampleTd = null;
    const refreshExample = () => {
      if (exampleTd) this.renderCategoryExample(exampleTd, name);
    };
    for (const theme of ["light", "dark"]) {
      for (const field of ["fr", "bg"]) {
        const td = tr.createEl("td", { cls: field === "fr" ? "mdann-grid-sep" : "" });
        this.renderColorCell(td, style[theme][field], refreshExample);
      }
    }
    const sizeTd = tr.createEl("td", { cls: "mdann-grid-sep" });
    const sizeInput = sizeTd.createEl("input", {
      cls: "mdann-grid-size-input",
      attr: { type: "text", placeholder: "\u2014" }
    });
    sizeInput.value = style.fontSize;
    sizeInput.addEventListener("change", () => {
      style.fontSize = sizeInput.value.trim();
      void this.saveAndRefresh();
      refreshExample();
    });
    exampleTd = tr.createEl("td", { cls: "mdann-grid-example" });
    refreshExample();
    const delTd = tr.createEl("td");
    const delBtn = delTd.createEl("button", { text: "Del", cls: "mdann-grid-del" });
    delBtn.addEventListener("click", () => {
      if (Object.keys(this.plugin.settings.categoryStyles).length <= 1) {
        new import_obsidian6.Notice("At least one category must remain");
        return;
      }
      new ConfirmModal(this.app, `Delete the category "${name}"? This cannot be undone.`, () => {
        delete this.plugin.settings.categoryStyles[name];
        void this.saveAndRefresh().then(() => this.display());
      }).open();
    });
  }
  // Editable name cell: renaming a category moves its style to the new key AND
  // rewrites the stored name in every annotated note (plugin.renameCategory).
  // Validates against blanks, prototype-unsafe keys, and existing names; on
  // a bad name the input reverts to the original and a Notice explains why.
  renderCategoryNameCell(tr, name) {
    const td = tr.createEl("td", { cls: "mdann-grid-name" });
    const input = td.createEl("input", {
      cls: "mdann-grid-name-input",
      attr: { type: "text", spellcheck: "false" }
    });
    input.value = name;
    const commit = () => {
      const next = input.value.trim();
      if (next === name) {
        input.value = name;
        return;
      }
      const styles = this.plugin.settings.categoryStyles;
      if (!next || isUnsafeKey(next) || styles[next]) {
        new import_obsidian6.Notice(
          !next ? "Category name cannot be empty" : styles[next] ? `Category "${next}" already exists` : `"${next}" is not a valid category name`
        );
        input.value = name;
        return;
      }
      void this.plugin.renameCategory(name, next).then((ok) => {
        if (!ok) input.value = name;
        this.display();
      });
    };
    input.addEventListener("change", commit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        input.blur();
      } else if (e.key === "Escape") {
        input.value = name;
        input.blur();
      }
    });
  }
  renderCategoryExample(td, name) {
    td.empty();
    const style = this.plugin.settings.categoryStyles[name];
    if (!style) return;
    const theme = this.isDarkTheme() ? "dark" : "light";
    this.appendExampleSpan(
      td,
      "Sample text",
      enabledColor2(style[theme].fr),
      enabledColor2(style[theme].bg),
      isValidFontSize(style.fontSize) ? style.fontSize.trim() : ""
    );
  }
  appendExampleSpan(td, text, color, backgroundColor, fontSize) {
    const span = td.createEl("span", { text });
    span.setCssStyles({ color, backgroundColor, fontSize });
  }
  // One cell bound to a ColorOption: a checkbox, a swatch (native picker), and
  // an editable hex field. The hex field is the primary way to read/set the
  // color — type or paste #rrggbb (the # is optional) and the swatch follows.
  // Setting a color by either control auto-enables the checkbox; the checkbox
  // alone toggles whether the stored color is applied.
  renderColorCell(td, opt, onChanged) {
    const wrap = td.createDiv("mdann-grid-cell");
    const check = wrap.createEl("input", { attr: { type: "checkbox" }, cls: "mdann-grid-check" });
    check.checked = opt.enabled;
    const picker = wrap.createEl("input", { attr: { type: "color" }, cls: "mdann-grid-color" });
    picker.value = isValidHex2(opt.color) ? opt.color : "#888888";
    const hex = wrap.createEl("input", {
      cls: "mdann-grid-hex",
      // eslint-disable-next-line obsidianmd/ui/sentence-case -- '#hex' is a hex-notation placeholder, not prose
      attr: { type: "text", maxlength: "7", placeholder: "#hex", spellcheck: "false" }
    });
    hex.value = isValidHex2(opt.color) ? opt.color : "";
    const autoEnable = () => {
      if (!opt.enabled) {
        opt.enabled = true;
        check.checked = true;
      }
    };
    check.addEventListener("change", () => {
      opt.enabled = check.checked;
      if (opt.enabled && !isValidHex2(opt.color)) {
        opt.color = picker.value;
        hex.value = picker.value;
      }
      void this.saveAndRefresh();
      onChanged();
    });
    picker.addEventListener("input", () => {
      opt.color = picker.value;
      hex.value = picker.value;
      autoEnable();
      onChanged();
    });
    picker.addEventListener("change", () => {
      opt.color = picker.value;
      hex.value = picker.value;
      void this.saveAndRefresh();
      onChanged();
    });
    hex.addEventListener("input", () => {
      const norm = normalizeHex(hex.value);
      if (!norm) return;
      opt.color = norm;
      picker.value = norm;
      autoEnable();
      onChanged();
    });
    hex.addEventListener("change", () => {
      const norm = normalizeHex(hex.value);
      if (norm) {
        hex.value = norm;
        opt.color = norm;
        picker.value = norm;
        autoEnable();
        void this.saveAndRefresh();
        onChanged();
      } else {
        hex.value = isValidHex2(opt.color) ? opt.color : "";
      }
    });
  }
  // ── Comments tab ─────────────────────────────────────────────────────────
  renderCommentsTab(containerEl) {
    new import_obsidian6.Setting(containerEl).setName("Comment visibility").setHeading();
    this.renderToggle(
      containerEl,
      "Hide comment markers",
      "Hide comment markers entirely in Live Preview and Reading view",
      () => this.plugin.settings.commentsHiddenEnabled,
      (v) => {
        this.plugin.settings.commentsHiddenEnabled = v;
      }
    );
    this.renderToggle(
      containerEl,
      "Comment colors",
      'Apply the comment colors to markers (also toggled by the "Show/hide comment colors" command)',
      () => this.plugin.settings.commentsFormattingEnabled,
      (v) => {
        this.plugin.settings.commentsFormattingEnabled = v;
      }
    );
    containerEl.createEl("p", {
      // eslint-disable-next-line obsidianmd/ui/sentence-case -- 'Gutter' names a tab in this settings pane
      text: "Margin cards for comments live on the Gutter tab.",
      cls: "setting-item-description"
    });
    new import_obsidian6.Setting(containerEl).setName("Comment category").setHeading();
    containerEl.createEl("p", {
      text: "Colors for comment markers (comments are added with no text selected and render as a small icon at the insertion point). Fr = icon color, Bg = background.",
      cls: "setting-item-description"
    });
    this.renderCommentGrid(containerEl, this.plugin.settings.commentStyle);
  }
  renderCommentGrid(containerEl, style) {
    const wrap = containerEl.createDiv("mdann-grid-wrap");
    const table = wrap.createEl("table", { cls: "mdann-grid-table" });
    const thead = table.createEl("thead");
    const r1 = thead.createEl("tr");
    r1.createEl("th", { text: "Light", attr: { colspan: "2" } });
    r1.createEl("th", { text: "Dark", attr: { colspan: "2" }, cls: "mdann-grid-sep" });
    r1.createEl("th", { text: "Example", attr: { rowspan: "2" }, cls: "mdann-grid-sep" });
    const r2 = thead.createEl("tr");
    for (let i = 0; i < 4; i++) {
      r2.createEl("th", {
        text: i % 2 === 0 ? "Fr" : "Bg",
        cls: i > 0 && i % 2 === 0 ? "mdann-grid-sep" : ""
      });
    }
    const tbody = table.createEl("tbody");
    const tr = tbody.createEl("tr");
    let exampleTd = null;
    const refreshExample = () => {
      if (!exampleTd) return;
      exampleTd.empty();
      const theme = this.isDarkTheme() ? "dark" : "light";
      const part = style[theme];
      this.appendExampleSpan(exampleTd, "\u{1F4AC} comment", enabledColor2(part.fr), enabledColor2(part.bg), "");
    };
    for (const theme of ["light", "dark"]) {
      for (const field of ["fr", "bg"]) {
        const td = tr.createEl("td", {
          cls: theme === "dark" && field === "fr" ? "mdann-grid-sep" : ""
        });
        this.renderColorCell(td, style[theme][field], refreshExample);
      }
    }
    exampleTd = tr.createEl("td", { cls: "mdann-grid-example mdann-grid-sep" });
    refreshExample();
  }
  // ── Shared small controls ────────────────────────────────────────────────
  renderToggle(containerEl, name, desc, getValue, setValue) {
    new import_obsidian6.Setting(containerEl).setName(name).setDesc(desc).addToggle(
      (toggle) => toggle.setValue(getValue()).onChange(async (v) => {
        setValue(v);
        await this.saveAndRefresh();
      })
    );
  }
};
var ImportCategoriesModal = class extends import_obsidian6.Modal {
  constructor(app, onImport) {
    super(app);
    this.onImport = onImport;
  }
  onOpen() {
    this.contentEl.createEl("h3", { text: "Import categories" });
    this.contentEl.createEl("p", {
      text: "Paste the JSON copied by the export button in the other vault.",
      cls: "setting-item-description"
    });
    const input = this.contentEl.createEl("textarea", {
      cls: "mdann-import-input",
      attr: { rows: "10", placeholder: '{ "version": 1, "categoryStyles": { \u2026 } }', spellcheck: "false" }
    });
    const error = this.contentEl.createEl("p", { cls: "mdann-import-error" });
    const run = (mode) => {
      const message = this.onImport(input.value, mode);
      if (message === null) {
        this.close();
        return;
      }
      error.setText(message);
    };
    const buttonRow = this.contentEl.createDiv("mdann-confirm-buttons");
    const cancelBtn = buttonRow.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());
    const replaceBtn = buttonRow.createEl("button", { text: "Replace all", cls: "mod-warning" });
    replaceBtn.addEventListener("click", () => {
      new ConfirmModal(
        this.app,
        "Replace every category in this vault with the imported ones? Annotations using a category that is not in the payload will fall back to the first enabled category until you reassign them.",
        () => run("replace"),
        "Replace all"
      ).open();
    });
    const mergeBtn = buttonRow.createEl("button", { text: "Merge", cls: "mod-cta" });
    mergeBtn.addEventListener("click", () => run("merge"));
    input.focus();
  }
  onClose() {
    this.contentEl.empty();
  }
};
var ConfirmModal = class extends import_obsidian6.Modal {
  constructor(app, message, onConfirm, confirmText = "Delete") {
    super(app);
    this.message = message;
    this.onConfirm = onConfirm;
    this.confirmText = confirmText;
  }
  onOpen() {
    this.contentEl.createEl("p", { text: this.message });
    const buttonRow = this.contentEl.createDiv("mdann-confirm-buttons");
    const cancelBtn = buttonRow.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());
    const confirmBtn = buttonRow.createEl("button", { text: this.confirmText, cls: "mod-warning" });
    confirmBtn.addEventListener("click", () => {
      this.onConfirm();
      this.close();
    });
  }
  onClose() {
    this.contentEl.empty();
  }
};

// src/state.ts
function stateDescribes(state, doc) {
  const block = state.blockRange;
  if (block !== null && state.body.length === doc.length && state.body.length > block.end) {
    return doc.slice(0, block.start) === state.body.slice(0, block.start) && doc.slice(block.end) === state.body.slice(block.end);
  }
  return doc.slice(0, state.body.length) === state.body;
}

// src/ui/categorySuggest.ts
var import_obsidian7 = require("obsidian");
var CategorySuggestModal = class extends import_obsidian7.FuzzySuggestModal {
  constructor(app, names, onChoose) {
    super(app);
    this.names = names;
    this.onChoose = onChoose;
    this.setPlaceholder("Choose a category");
  }
  getItems() {
    return this.names;
  }
  getItemText(name) {
    return name;
  }
  onChooseItem(name) {
    this.onChoose(name);
  }
};

// src/main.ts
var WRITE_DEBOUNCE_MS = 500;
var DISK_REFRESH_DEBOUNCE_MS = 400;
var ORPHAN_PROMPT_DELAY_MS = 4e3;
var ORPHAN_NOTICE_MS = 2e4;
var READING_GUTTER_DEBOUNCE_MS = 60;
var TOOLBAR_HIGHLIGHT_DELAY_MS = 50;
var EXCERPT_LENGTH = 48;
var windowScheduler = {
  set: (fn, ms) => window.setTimeout(fn, ms),
  clear: (handle) => window.clearTimeout(handle)
};
var MdAnnotationPlugin = class extends import_obsidian8.Plugin {
  constructor() {
    super(...arguments);
    this.settings = normalizeSettings(null);
    this.states = /* @__PURE__ */ new Map();
    this.editors = /* @__PURE__ */ new Set();
    // One margin gutter per open editor, created and torn down with it.
    this.gutters = /* @__PURE__ */ new Map();
    // The same cards for Reading view, one per markdown leaf currently in
    // preview mode (keyed by the view's own container element, which outlives
    // the preview DOM that Obsidian rebuilds on every re-render).
    this.readingGutters = /* @__PURE__ */ new Map();
    this.readingGutterTimer = null;
    // Bumped by every decoration pass; a Live Preview table cell painted under
    // an older value is repainted (see paintLivePreviewTables).
    this.tablePaintGeneration = 0;
    this.editorTimers = /* @__PURE__ */ new Map();
    this.diskTimers = /* @__PURE__ */ new Map();
    // Bumped every time a path's state is rebuilt. An async refresh that read
    // the note before an await compares it afterwards, so an older snapshot
    // never replaces state a newer one (e.g. an editor resolve) produced.
    this.stateGen = /* @__PURE__ */ new Map();
    // Per-path memo of selectors that came out orphaned against an unchanged
    // body, so re-resolving after every block write skips the fuzzy scan.
    this.resolveCaches = /* @__PURE__ */ new Map();
    // The note each orphan Notice that is still on screen acts on. Kept as a
    // mutable holder so a rename while the Notice is up retargets its Delete.
    this.orphanNoticeTargets = /* @__PURE__ */ new Set();
    this.changeListeners = /* @__PURE__ */ new Set();
    // Paths whose already-rendered Reading view has been re-rendered once after
    // annotations first loaded (fixes formatting not appearing until a toggle).
    this.initialRendered = /* @__PURE__ */ new Set();
    // Category names that currently have a generated "Apply - <name>" command,
    // so syncCategoryCommands can diff against settings and add/remove as they
    // change.
    this.categoryCommandNames = /* @__PURE__ */ new Set();
  }
  async onload() {
    this.settings = normalizeSettings(await this.loadData());
    this.api = createApi(
      this.app.vault,
      () => Object.keys(this.settings.categoryStyles),
      // Notes the plugin already has parsed answer from its own state,
      // which includes edits still in the write queue and unsaved editor
      // text — so a dataview table agrees with the sidebar.
      (path) => {
        var _a, _b;
        return (_b = (_a = this.states.get(path)) == null ? void 0 : _a.annotations) != null ? _b : null;
      }
    );
    this.queue = new WriteQueue(
      {
        process: async (path, mutate) => {
          if (applyThroughEditors(this.editors, editorViewPath, path, mutate)) return;
          const file = this.app.vault.getFileByPath(path);
          if (!file) throw new Error(`note not found: ${path}`);
          await this.app.vault.process(file, mutate);
        }
      },
      WRITE_DEBOUNCE_MS,
      windowScheduler,
      (key, error) => {
        console.error("MD Annotation: write failed", key, error);
        new import_obsidian8.Notice(`MD Annotation: failed to write ${key}`);
      }
    );
    this.orphans = new OrphanTracker(
      windowScheduler,
      ORPHAN_PROMPT_DELAY_MS,
      () => this.settings.promptOnNewOrphan,
      (path, ids) => this.promptForOrphans(path, ids)
    );
    this.nav = new Navigation(this.app, this);
    this.clipboard = new AnnotationClipboard({
      readEditorNote: (path, doc) => this.readEditorNote(path, doc),
      addPlaced: (path, placed) => this.addPlaced(path, placed)
    });
    this.registerEditorExtension(buildEditorExtension(this));
    this.registerMarkdownPostProcessor(createReadingPostProcessor(this));
    this.registerView(SIDEBAR_VIEW_TYPE, (leaf) => new AnnotationSidebarView(leaf, this));
    this.addSettingTab(new MdAnnotationSettingTab(this.app, this));
    this.addRibbonIcon("highlighter", "Toggle annotation sidebar", () => {
      void this.toggleSidebar();
    });
    this.addCommand({
      id: "annotate",
      name: "Annotate",
      icon: "highlighter",
      editorCallback: (editor, ctx) => {
        this.annotateOrComment(editor, ctx);
      }
    });
    this.addCommand({
      id: "open-sidebar",
      name: "Toggle annotation sidebar",
      icon: "panel-right",
      callback: () => {
        void this.toggleSidebar();
      }
    });
    this.addCommand({
      id: "toggle-sync",
      name: "Sync text and sidebar",
      icon: "arrow-left-right",
      callback: () => {
        this.settings.syncTextAndSidebar = !this.settings.syncTextAndSidebar;
        void this.saveSettings();
        new import_obsidian8.Notice(`Text/sidebar sync ${this.settings.syncTextAndSidebar ? "on" : "off"}`);
        if (this.settings.syncTextAndSidebar && this.hasSidebar()) {
          const file = this.activeMarkdownFile();
          if (file) {
            const nearest = this.nearestToCursor(file.path);
            if (nearest) {
              void this.nav.revealInSidebar(file.path, nearest, {
                flash: false,
                focus: false,
                activate: false
              });
            }
          }
        }
      }
    });
    this.addCommand({
      id: "toggle-text-click-jump",
      name: "Text click jumps to sidebar",
      icon: "mouse-pointer-click",
      callback: () => {
        this.settings.textClickJumpsToSidebar = !this.settings.textClickJumpsToSidebar;
        void this.saveSettings();
        new import_obsidian8.Notice(
          `Text click jump to sidebar ${this.settings.textClickJumpsToSidebar ? "on" : "off"}`
        );
      }
    });
    this.addCommand({
      // Command ids are what user hotkeys bind to, so they keep their
      // pre-1.0.20 spelling even though the visible names now say "colors".
      id: "toggle-annotation-formats",
      name: "Show/hide annotation colors",
      callback: () => {
        this.settings.annotationFormattingEnabled = !this.settings.annotationFormattingEnabled;
        void this.saveSettings();
        new import_obsidian8.Notice(
          `Annotation colors ${this.settings.annotationFormattingEnabled ? "shown" : "hidden"}`
        );
      }
    });
    this.addCommand({
      id: "toggle-comment-formats",
      name: "Show/hide comment colors",
      callback: () => {
        this.settings.commentsFormattingEnabled = !this.settings.commentsFormattingEnabled;
        void this.saveSettings();
        new import_obsidian8.Notice(
          `Comment colors ${this.settings.commentsFormattingEnabled ? "shown" : "hidden"}`
        );
      }
    });
    this.addCommand({
      id: "toggle-annotation-block",
      name: "Show/hide the annotation block",
      icon: "code",
      callback: () => {
        this.settings.hideAnnotationBlock = !this.settings.hideAnnotationBlock;
        void this.saveSettings();
        new import_obsidian8.Notice(
          `Annotation block ${this.settings.hideAnnotationBlock ? "hidden" : "shown"}`
        );
      }
    });
    this.addCommand({
      id: "toggle-body-end-line",
      name: "Show/hide the end-of-text line",
      icon: "minus",
      callback: () => {
        this.settings.bodyEndLineEnabled = !this.settings.bodyEndLineEnabled;
        void this.saveSettings();
        new import_obsidian8.Notice(
          `End-of-text line ${this.settings.bodyEndLineEnabled ? "shown" : "hidden"}`
        );
      }
    });
    this.addCommand({
      id: "toggle-annotation-gutter",
      name: "Show/hide annotations in the gutter",
      icon: "panel-right",
      callback: () => {
        this.settings.gutterAnnotationsEnabled = !this.settings.gutterAnnotationsEnabled;
        void this.saveSettings();
        new import_obsidian8.Notice(
          `Annotations in the gutter ${this.settings.gutterAnnotationsEnabled ? "shown" : "hidden"}`
        );
      }
    });
    this.addCommand({
      id: "toggle-comment-gutter",
      name: "Show/hide comments in the gutter",
      icon: "message-square",
      callback: () => {
        this.settings.gutterCommentsEnabled = !this.settings.gutterCommentsEnabled;
        void this.saveSettings();
        new import_obsidian8.Notice(
          `Comments in the gutter ${this.settings.gutterCommentsEnabled ? "shown" : "hidden"}`
        );
      }
    });
    this.addCommand({
      id: "copy-with-annotations",
      name: "Copy selection with annotations",
      icon: "copy",
      editorCallback: (editor, ctx) => {
        this.clipboard.copy(editor, ctx);
      }
    });
    this.addCommand({
      id: "paste-with-annotations",
      name: "Paste with annotations",
      icon: "clipboard-paste",
      editorCallback: (editor, ctx) => {
        this.clipboard.paste(editor, ctx);
      }
    });
    this.syncCategoryCommands();
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor, ctx) => {
        const hasSelection = editor.getSelection() !== "";
        menu.addItem(
          (item) => item.setTitle(hasSelection ? "Annotate selection" : "Insert comment").setIcon(hasSelection ? "highlighter" : "message-square").onClick(() => {
            this.annotateOrComment(editor, ctx);
          })
        );
      })
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (!this.states.has(file.path)) return;
        this.scheduleDiskRefresh(file.path);
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        this.onRename(oldPath, file.path);
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        this.queue.discard(file.path);
        this.forgetPath(file.path);
        this.notifyChange();
      })
    );
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        if (file && file.extension === "md") void this.ensureFileState(file.path);
        this.notifyChange();
      })
    );
    this.toolbarHighlighter = new ToolbarHighlighter(this.app, () => [
      {
        highlight: this.settings.gutterAnnotationsToolbar,
        active: this.settings.gutterAnnotationsEnabled
      },
      {
        highlight: this.settings.gutterCommentsToolbar,
        active: this.settings.gutterCommentsEnabled
      },
      {
        highlight: this.settings.textClickJumpToolbar,
        active: this.settings.textClickJumpsToSidebar
      }
    ]);
    const onWorkspaceChange = () => {
      this.scheduleReadingGutterSync();
      window.setTimeout(() => this.toolbarHighlighter.refresh(), TOOLBAR_HIGHLIGHT_DELAY_MS);
    };
    this.registerEvent(this.app.workspace.on("layout-change", onWorkspaceChange));
    this.registerEvent(this.app.workspace.on("active-leaf-change", onWorkspaceChange));
    this.registerEvent(this.app.workspace.on("css-change", onWorkspaceChange));
    this.app.workspace.onLayoutReady(onWorkspaceChange);
  }
  onunload() {
    var _a;
    for (const timer of this.editorTimers.values()) window.clearTimeout(timer);
    this.editorTimers.clear();
    for (const timer of this.diskTimers.values()) window.clearTimeout(timer);
    this.diskTimers.clear();
    this.orphans.dispose();
    this.orphanNoticeTargets.clear();
    this.nav.dispose();
    if (this.readingGutterTimer !== null) {
      window.clearTimeout(this.readingGutterTimer);
      this.readingGutterTimer = null;
    }
    for (const gutter of this.gutters.values()) gutter.destroy();
    this.gutters.clear();
    for (const gutter of this.readingGutters.values()) gutter.destroy();
    this.readingGutters.clear();
    (_a = this.toolbarHighlighter) == null ? void 0 : _a.clear();
    void this.queue.flush().finally(() => this.queue.dispose());
    this.app.workspace.iterateAllLeaves((leaf) => {
      sweepHighlightSpans(leaf.view.containerEl);
    });
  }
  async saveSettings() {
    var _a;
    await this.saveData(this.settings);
    this.syncCategoryCommands();
    for (const view of this.editors) this.decorate(view);
    this.rerenderPreviews();
    (_a = this.toolbarHighlighter) == null ? void 0 : _a.refresh();
    this.notifyChange();
  }
  // ── Per-category commands ("Apply - <name>", one per category) ───────────
  //
  // Registered dynamically so a category added in the settings tab immediately
  // gains its own command — which also lets a Note Toolbar JavaScript item
  // build a live "apply category" menu via ntb.menu() (see README). Removed or
  // renamed categories have their stale command torn down. addCommand prefixes
  // the id with the plugin id; removeCommand needs that full prefixed id.
  categoryCommandId(categoryName) {
    return `apply-${categoryName}`;
  }
  syncCategoryCommands() {
    const current = new Set(Object.keys(this.settings.categoryStyles));
    for (const name of current) {
      if (this.categoryCommandNames.has(name)) continue;
      this.addCommand({
        id: this.categoryCommandId(name),
        name: `Apply - ${name}`,
        icon: "highlighter",
        editorCheckCallback: (checking, editor, ctx) => {
          if (!this.settings.categoryStyles[name]) return false;
          if (checking) return true;
          this.applyNamedCategory(editor, ctx, name);
          return true;
        }
      });
      this.categoryCommandNames.add(name);
    }
    for (const name of [...this.categoryCommandNames]) {
      if (current.has(name)) continue;
      this.removeCommand(`${this.manifest.id}:${this.categoryCommandId(name)}`);
      this.categoryCommandNames.delete(name);
    }
  }
  // Selection → highlight with this category; bare cursor → comment carrying it
  // (the marker then renders in that category's color).
  applyNamedCategory(editor, ctx, categoryName) {
    const from = editor.posToOffset(editor.getCursor("from"));
    const to = editor.posToOffset(editor.getCursor("to"));
    const type = from === to ? "comment" : "highlight";
    this.addAnnotationFromEditor(editor, ctx, type, categoryName);
  }
  // ── Per-file state ───────────────────────────────────────────────────────
  getState(path) {
    var _a;
    return (_a = this.states.get(path)) != null ? _a : null;
  }
  async ensureFileState(path) {
    var _a, _b;
    const cached = this.states.get(path);
    if (cached) return cached;
    const file = this.app.vault.getFileByPath(path);
    if (!file || file.extension !== "md") return null;
    const gen = (_a = this.stateGen.get(path)) != null ? _a : 0;
    const doc = await this.app.vault.cachedRead(file);
    const fresh = this.states.get(path);
    if (fresh && ((_b = this.stateGen.get(path)) != null ? _b : 0) !== gen) return fresh;
    const state = this.setStateFromDoc(path, doc);
    this.scheduleInitialPreviewRender(path);
    return state;
  }
  scheduleInitialPreviewRender(path) {
    if (this.initialRendered.has(path)) return;
    this.initialRendered.add(path);
    window.setTimeout(() => this.rerenderPreviewsForPath(path), 0);
  }
  rerenderPreviewsForPath(path) {
    var _a;
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (view instanceof import_obsidian8.MarkdownView && view.getMode() === "preview" && ((_a = view.file) == null ? void 0 : _a.path) === path) {
        view.previewMode.rerender(true);
      }
    }
  }
  // Parse + resolve one document snapshot, persist self-healed selectors,
  // and cache the result.
  //
  // The snapshot is first run through every block edit still waiting in the
  // write queue for this note. A re-resolve that lands inside the 500 ms
  // write debounce — typing right after adding a highlight, toggling a
  // status, or deleting — would otherwise rebuild state from text that does
  // not contain the change yet, and the edit would visibly revert until the
  // write landed.
  setStateFromDoc(path, snapshot) {
    var _a;
    const doc = this.queue.hasPending(path) ? this.queue.preview(path, snapshot) : snapshot;
    const parsed = parseDocument(doc);
    if (parsed.legacyCategoryKey) {
      this.queue.request(path, (text) => normalizeBlock(text));
    }
    let cache = this.resolveCaches.get(path);
    if (!cache) {
      cache = new ResolveCache();
      this.resolveCaches.set(path, cache);
    }
    const outcomes = resolveSelectors(
      parsed.matchBody,
      parsed.annotations.map((a) => ({ id: a.id, selector: a.selector })),
      cache
    );
    for (const annotation of parsed.annotations) {
      const outcome = outcomes.get(annotation.id);
      if ((outcome == null ? void 0 : outcome.status) === "matched" && outcome.refreshedSelector) {
        const refreshed = outcome.refreshedSelector;
        annotation.selector = refreshed;
        this.queue.request(
          path,
          (text) => updateAnnotation(text, annotation.id, { selector: refreshed })
        );
      }
    }
    if (this.settings.autoRepairOrphans) {
      this.repairOrphans(parsed.matchBody, parsed.annotations, outcomes, path);
    }
    this.orphans.track(path, parsed.annotations, outcomes);
    const state = {
      body: parsed.matchBody,
      blockRange: parsed.blockRange,
      annotations: parsed.annotations,
      unparseable: parsed.unparseable,
      outcomes
    };
    this.states.set(path, state);
    this.stateGen.set(path, ((_a = this.stateGen.get(path)) != null ? _a : 0) + 1);
    this.notifyChange();
    return state;
  }
  scheduleDiskRefresh(path) {
    const existing = this.diskTimers.get(path);
    if (existing !== void 0) window.clearTimeout(existing);
    this.diskTimers.set(
      path,
      window.setTimeout(() => {
        this.diskTimers.delete(path);
        if (this.hasEditorFor(path)) return;
        void (async () => {
          var _a, _b;
          const file = this.app.vault.getFileByPath(path);
          if (!file) return;
          const gen = (_a = this.stateGen.get(path)) != null ? _a : 0;
          const doc = await this.app.vault.cachedRead(file);
          if (((_b = this.stateGen.get(path)) != null ? _b : 0) !== gen || this.hasEditorFor(path)) return;
          this.setStateFromDoc(path, doc);
        })();
      }, DISK_REFRESH_DEBOUNCE_MS)
    );
  }
  // A note (or a folder holding notes) was renamed. Every per-path record
  // moves with it — above all the write queue: an edit still inside its
  // debounce window would otherwise fire against the old path and be lost.
  // Obsidian may report a folder rename once for the folder and again for
  // each note in it; re-keying is a no-op the second time.
  onRename(oldPath, newPath) {
    const moves = [];
    const prefix = oldPath + "/";
    const known = /* @__PURE__ */ new Set([
      ...this.states.keys(),
      ...this.queue.pendingKeys(),
      ...this.diskTimers.keys()
    ]);
    for (const key of known) {
      if (key === oldPath) moves.push([key, newPath]);
      else if (key.startsWith(prefix)) moves.push([key, newPath + key.slice(oldPath.length)]);
    }
    for (const [from, to] of moves) {
      this.queue.rename(from, to);
      const state = this.states.get(from);
      this.states.delete(from);
      if (state) this.states.set(to, state);
      const gen = this.stateGen.get(from);
      this.stateGen.delete(from);
      if (gen !== void 0) this.stateGen.set(to, gen);
      const cache = this.resolveCaches.get(from);
      this.resolveCaches.delete(from);
      if (cache) this.resolveCaches.set(to, cache);
      if (this.initialRendered.delete(from)) this.initialRendered.add(to);
      const timer = this.diskTimers.get(from);
      if (timer !== void 0) {
        window.clearTimeout(timer);
        this.diskTimers.delete(from);
        this.scheduleDiskRefresh(to);
      }
      this.orphans.rename(from, to);
      for (const target of this.orphanNoticeTargets) if (target.path === from) target.path = to;
      this.nav.renamePath(from, to);
    }
    this.notifyChange();
  }
  forgetPath(path) {
    this.states.delete(path);
    this.stateGen.delete(path);
    this.resolveCaches.delete(path);
    this.initialRendered.delete(path);
    this.orphans.forget(path);
  }
  // The note as `doc` (the editor's current text) reads, resolved — what a
  // command acting on the selection checks against. The cached state is
  // reused when it still describes this text; otherwise (an edit the
  // debounced resolve has not caught up with) it is resolved afresh.
  readEditorNote(path, doc) {
    var _a;
    const parsed = parseDocument(this.queue.hasPending(path) ? this.queue.preview(path, doc) : doc);
    const state = this.states.get(path);
    if (state && state.body === parsed.matchBody) {
      return {
        body: state.body,
        blockRange: parsed.blockRange,
        annotations: state.annotations,
        outcomes: state.outcomes
      };
    }
    const outcomes = resolveSelectors(
      parsed.matchBody,
      parsed.annotations.map((a) => ({ id: a.id, selector: a.selector })),
      (_a = this.resolveCaches.get(path)) != null ? _a : null
    );
    return {
      body: parsed.matchBody,
      blockRange: parsed.blockRange,
      annotations: parsed.annotations,
      outcomes
    };
  }
  // Queue new annotations and show them straight away at the ranges they
  // were created at, rather than after the next re-resolve.
  addPlaced(path, placed) {
    if (placed.length === 0) return;
    const annotations = placed.map((p) => p.annotation);
    this.queue.request(path, (text) => annotations.reduce((acc, a) => upsertAnnotation(acc, a), text));
    const state = this.states.get(path);
    if (state) {
      for (const { annotation, start, end } of placed) {
        state.annotations.push(annotation);
        state.outcomes.set(annotation.id, {
          status: "matched",
          start,
          end,
          confidence: 1,
          refreshedSelector: null
        });
      }
      this.decorateAllFor(path);
      this.rerenderPreviewsForPath(path);
    }
    this.notifyChange();
  }
  // ── Editor attachment (called by the CodeMirror ViewPlugin) ──────────────
  attachEditor(view) {
    this.editors.add(view);
    this.gutters.set(view, new EditorGutter(view, this));
  }
  detachEditor(view) {
    var _a;
    this.editors.delete(view);
    (_a = this.gutters.get(view)) == null ? void 0 : _a.destroy();
    this.gutters.delete(view);
    const timer = this.editorTimers.get(view);
    if (timer !== void 0) {
      window.clearTimeout(timer);
      this.editorTimers.delete(view);
    }
  }
  // The editor reflowed or scrolled — re-place the gutter cards without
  // re-resolving anything.
  onEditorGeometryChange(view) {
    var _a;
    (_a = this.gutters.get(view)) == null ? void 0 : _a.requestLayout();
  }
  scheduleEditorResolve(view, delayMs) {
    const existing = this.editorTimers.get(view);
    if (existing !== void 0) window.clearTimeout(existing);
    this.editorTimers.set(
      view,
      window.setTimeout(() => {
        this.editorTimers.delete(view);
        this.resolveEditor(view);
      }, delayMs)
    );
  }
  resolveEditor(view) {
    if (isEmbeddedEditorView(view)) {
      this.detachEditor(view);
      return;
    }
    const path = editorViewPath(view);
    if (path === null) return;
    this.setStateFromDoc(path, view.state.doc.toString());
    this.decorateAllFor(path);
  }
  hasEditorFor(path) {
    for (const view of this.editors) {
      if (editorViewPath(view) === path) return true;
    }
    return false;
  }
  decorate(view) {
    var _a;
    const path = editorViewPath(view);
    if (path === null) return;
    const state = this.states.get(path);
    if (!state) return;
    applyEditorDecorations(view, state.body, state.annotations, state.outcomes, this.settings, (id) => {
      this.revealAnnotation(path, id);
    });
    this.tablePaintGeneration++;
    this.paintTables(view);
    (_a = this.gutters.get(view)) == null ? void 0 : _a.sync(path, state.annotations, state.outcomes, this.settings);
  }
  onEditorRedrawn(view) {
    var _a;
    if (this.paintTables(view)) (_a = this.gutters.get(view)) == null ? void 0 : _a.requestLayout();
  }
  // Paint annotations into the Live Preview table widgets of one editor.
  // Skipped while the cached state describes a different text than the
  // editor holds (an edit not yet re-resolved): its offsets would land in the
  // wrong cells. The decoration pass that follows resolution repaints.
  paintTables(view) {
    var _a;
    if (!((_a = view.dom.closest(".markdown-source-view")) == null ? void 0 : _a.classList.contains("is-live-preview"))) return false;
    const path = editorViewPath(view);
    if (path === null) return false;
    const state = this.states.get(path);
    if (!state || !view.contentDOM.querySelector(".cm-table-widget")) return false;
    if (!stateDescribes(state, view.state.doc.toString())) return false;
    return paintLivePreviewTables(
      view.contentDOM,
      (el) => {
        try {
          return view.posAtDOM(el);
        } catch (e) {
          return null;
        }
      },
      this,
      path,
      state,
      this.tablePaintGeneration
    );
  }
  decorateAllFor(path) {
    for (const view of this.editors) {
      if (editorViewPath(view) === path) this.decorate(view);
    }
  }
  rerenderPreviews() {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (view instanceof import_obsidian8.MarkdownView && view.getMode() === "preview") {
        view.previewMode.rerender(true);
      }
    }
  }
  // ── Reading-view gutters ─────────────────────────────────────────────────
  // A section of a note finished rendering — its highlight spans and markers
  // (the things the Reading gutter measures) have just moved.
  onReadingRendered(_path) {
    this.scheduleReadingGutterSync();
  }
  scheduleReadingGutterSync() {
    if (this.readingGutterTimer !== null) window.clearTimeout(this.readingGutterTimer);
    this.readingGutterTimer = window.setTimeout(() => {
      this.readingGutterTimer = null;
      this.syncReadingGutters();
    }, READING_GUTTER_DEBOUNCE_MS);
  }
  // Create a gutter for every markdown leaf now in Reading view, refresh the
  // ones that already exist, and tear down any whose leaf has closed or
  // switched back to editing.
  syncReadingGutters() {
    var _a;
    const live = /* @__PURE__ */ new Set();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (!(view instanceof import_obsidian8.MarkdownView) || view.getMode() !== "preview") continue;
      const path = (_a = view.file) == null ? void 0 : _a.path;
      if (path === void 0) continue;
      const state = this.states.get(path);
      if (!state) {
        void this.ensureFileState(path);
        continue;
      }
      const key = view.contentEl;
      live.add(key);
      let gutter = this.readingGutters.get(key);
      if (!gutter) {
        gutter = new ReadingGutter(key, this);
        this.readingGutters.set(key, gutter);
      }
      gutter.sync(path, state.annotations, state.outcomes, this.settings);
    }
    for (const [key, gutter] of this.readingGutters) {
      if (live.has(key)) continue;
      gutter.destroy();
      this.readingGutters.delete(key);
    }
  }
  // ── Annotation CRUD (used by commands and the sidebar) ───────────────────
  // Selection → annotation (highlight, category picked when several exist);
  // no selection → comment marker at the cursor.
  annotateOrComment(editor, ctx) {
    const from = editor.posToOffset(editor.getCursor("from"));
    const to = editor.posToOffset(editor.getCursor("to"));
    if (from === to) {
      this.addAnnotationFromEditor(editor, ctx, "comment", "");
      return;
    }
    const names = usableCategoryNames(this.settings);
    const first = names[0];
    if (names.length === 0) {
      new import_obsidian8.Notice("No annotation categories are enabled \u2014 check the plugin settings");
      return;
    }
    if (names.length === 1 && first !== void 0) {
      this.addAnnotationFromEditor(editor, ctx, "highlight", first);
      return;
    }
    new CategorySuggestModal(this.app, names, (name) => {
      this.addAnnotationFromEditor(editor, ctx, "highlight", name);
    }).open();
  }
  addAnnotationFromEditor(editor, ctx, type, categoryName) {
    var _a;
    const path = (_a = ctx.file) == null ? void 0 : _a.path;
    if (path === void 0) return;
    const from = editor.posToOffset(editor.getCursor("from"));
    const to = editor.posToOffset(editor.getCursor("to"));
    if (from === to && type !== "comment") {
      new import_obsidian8.Notice("Select some text to annotate");
      return;
    }
    const note = this.readEditorNote(path, editor.getValue());
    if (to > note.body.length || touchesBlock(note.blockRange, from, to)) {
      new import_obsidian8.Notice("The annotation block itself cannot be annotated");
      return;
    }
    if (findConflictingAnnotation(note.annotations, note.outcomes, from, to)) {
      new import_obsidian8.Notice(
        from === to ? "A comment cannot be placed inside an existing annotation" : "The selection overlaps an existing annotation \u2014 select text outside it"
      );
      return;
    }
    const selector = captureSelector(note.body, from, to);
    if (from === to && selector.prefix === "" && selector.suffix === "") {
      new import_obsidian8.Notice("Cannot anchor a comment in an empty note");
      return;
    }
    const nowMs = Date.now();
    const [id] = generateUniqueIds(
      1,
      nowMs,
      Math.random,
      new Set(note.annotations.map((a) => a.id))
    );
    if (id === void 0) return;
    const annotation = createAnnotation({
      id,
      type,
      category: categoryName,
      selector,
      comment: "",
      author: this.settings.author,
      nowMs
    });
    this.addPlaced(path, [{ annotation, start: from, end: to }]);
    if (type === "comment") void this.activateSidebar();
  }
  setComment(path, id, comment) {
    this.patchAnnotation(path, id, { comment, dateModified: formatTimestamp(Date.now()) });
  }
  setStatus(path, id, status) {
    const now = formatTimestamp(Date.now());
    this.patchAnnotation(path, id, {
      status,
      dateClosed: status === "closed" ? now : null,
      dateModified: now
    });
  }
  // Reassign one annotation to a different category (sidebar dropdown).
  setCategory(path, id, categoryName) {
    this.patchAnnotation(path, id, {
      category: categoryName,
      dateModified: formatTimestamp(Date.now())
    });
    this.decorateAllFor(path);
    this.rerenderPreviews();
  }
  // Rename a category in settings AND rewrite the "category" field in every
  // annotated note that references the old name (they store the name).
  async renameCategory(oldName, newName) {
    const styles = this.settings.categoryStyles;
    const current = styles[oldName];
    if (!current) return false;
    if (newName === "" || isUnsafeKey(newName) || styles[newName]) return false;
    const next = {};
    for (const [key, value] of Object.entries(styles)) {
      next[key === oldName ? newName : key] = value;
    }
    this.settings.categoryStyles = next;
    await this.saveSettings();
    let fileCount = 0;
    for (const file of this.app.vault.getMarkdownFiles()) {
      const doc = await this.app.vault.cachedRead(file);
      if (!doc.includes(BLOCK_OPEN)) continue;
      const { annotations } = parseDocument(doc);
      if (!annotations.some((a) => a.category === oldName)) continue;
      this.queue.request(file.path, (text) => renameAnnotationCategory(text, oldName, newName));
      fileCount++;
      const state = this.states.get(file.path);
      if (state) {
        for (const a of state.annotations) {
          if (a.category === oldName) a.category = newName;
        }
      }
    }
    if (fileCount > 0) {
      new import_obsidian8.Notice(
        `MD Annotation: renamed category in ${fileCount} note${fileCount === 1 ? "" : "s"}`
      );
      this.notifyChange();
    }
    return true;
  }
  // Re-resolve every orphaned annotation at the relaxed repair bar, and adopt
  // each one that lands somewhere unambiguous. Mutates `annotations` and
  // `outcomes` in place and queues the new selectors; returns how many were
  // re-anchored. Ambiguous orphans are left alone — two plausible sites are
  // never guessed between, at any confidence bar.
  repairOrphans(body, annotations, outcomes, path) {
    let repaired = 0;
    for (const annotation of annotations) {
      if (!isOrphaned(outcomes.get(annotation.id))) continue;
      const result = repairSelector(body, annotation.selector);
      if (result.status !== "matched") continue;
      const selector = captureSelector(body, result.start, result.end);
      const dateModified = formatTimestamp(Date.now());
      annotation.selector = selector;
      annotation.dateModified = dateModified;
      outcomes.set(annotation.id, { ...result, refreshedSelector: null });
      this.queue.request(
        path,
        (text) => updateAnnotation(text, annotation.id, { selector, dateModified })
      );
      repaired++;
    }
    return repaired;
  }
  // ── Orphan prompting ─────────────────────────────────────────────────────
  // Ids that are still orphaned annotations of `path` right now. Both the
  // prompt and its Delete button re-check through this: the note may have
  // changed (an undo re-matched the text) since the ids were collected.
  stillOrphaned(path, ids) {
    const state = this.states.get(path);
    if (!state) return [];
    const current = new Set(orphanIds(state.annotations, state.outcomes));
    return ids.filter((id) => current.has(id));
  }
  // One Notice per settled batch, naming a single orphan by its text or
  // counting several. Its Delete button removes exactly the ids in the batch
  // that are STILL orphaned when it is clicked; letting the Notice expire
  // keeps them, still listed in the sidebar.
  promptForOrphans(path, pending) {
    var _a;
    const ids = this.stillOrphaned(path, pending);
    if (ids.length === 0) return;
    const state = this.states.get(path);
    const first = state == null ? void 0 : state.annotations.find((a) => a.id === ids[0]);
    const quote = (_a = first == null ? void 0 : first.selector.exact) != null ? _a : "";
    const label = ids.length > 1 ? `${ids.length} annotations no longer match any text in this note` : quote === "" ? "A comment marker no longer matches anywhere in this note" : `Annotation "${excerpt(quote, EXCERPT_LENGTH)}" no longer matches any text in this note`;
    const target = { path };
    this.orphanNoticeTargets.add(target);
    window.setTimeout(() => this.orphanNoticeTargets.delete(target), ORPHAN_NOTICE_MS);
    const frag = activeDocument.createDocumentFragment();
    frag.createDiv({ text: `MD Annotation: ${label}`, cls: "mdann-notice-text" });
    const row = frag.createDiv({ cls: "mdann-notice-buttons" });
    const del = row.createEl("button", {
      text: ids.length > 1 ? `Delete ${ids.length}` : "Delete",
      cls: "mod-warning"
    });
    del.addEventListener("click", () => {
      this.orphanNoticeTargets.delete(target);
      const live = this.stillOrphaned(target.path, ids);
      if (live.length === 0) {
        new import_obsidian8.Notice("MD Annotation: nothing to delete \u2014 those annotations match again");
        return;
      }
      this.deleteAnnotations(target.path, live);
      new import_obsidian8.Notice(
        `MD Annotation: deleted ${live.length} orphaned annotation${live.length === 1 ? "" : "s"}`
      );
    });
    const keep = row.createEl("button", { text: "Keep" });
    keep.setAttribute("aria-label", "Leave it in the sidebar to re-anchor later");
    new import_obsidian8.Notice(frag, ORPHAN_NOTICE_MS);
    void keep;
  }
  // ── Bulk deletion ────────────────────────────────────────────────────────
  // One queued rewrite for the whole batch rather than one per id, so a
  // cleanup of twenty orphans is a single edit to the note.
  deleteAnnotations(path, ids) {
    if (ids.length === 0) return 0;
    const drop = new Set(ids);
    this.queue.request(path, (text) => removeAnnotations(text, ids));
    const state = this.states.get(path);
    let removed = ids.length;
    if (state) {
      const before = state.annotations.length;
      state.annotations = state.annotations.filter((a) => !drop.has(a.id));
      removed = before - state.annotations.length;
      for (const id of drop) state.outcomes.delete(id);
      this.decorateAllFor(path);
      this.rerenderPreviewsForPath(path);
      this.notifyChange();
    }
    this.orphans.drop(path, drop);
    return removed;
  }
  // How many orphans the note currently holds, for the sidebar's delete
  // confirmation (which counts the whole note, not just the filtered list).
  orphanCount(path) {
    const state = this.states.get(path);
    if (!state) return 0;
    return orphanIds(state.annotations, state.outcomes).length;
  }
  // Sidebar "Delete all orphans" button.
  deleteOrphansInNote(path) {
    const state = this.states.get(path);
    if (!state) return 0;
    return this.deleteAnnotations(path, orphanIds(state.annotations, state.outcomes));
  }
  // Sidebar "Fix orphans" button: the same pass, on the note already parsed.
  repairOrphansInNote(path) {
    const state = this.states.get(path);
    if (!state) return 0;
    const repaired = this.repairOrphans(state.body, state.annotations, state.outcomes, path);
    if (repaired > 0) {
      this.decorateAllFor(path);
      this.rerenderPreviewsForPath(path);
      this.notifyChange();
    }
    return repaired;
  }
  reanchorFromSelection(path, id) {
    var _a;
    const view = this.app.workspace.getActiveViewOfType(import_obsidian8.MarkdownView);
    if (!view || ((_a = view.file) == null ? void 0 : _a.path) !== path) {
      new import_obsidian8.Notice("Open the note in an editor and select the new text first");
      return;
    }
    const editor = view.editor;
    const from = editor.posToOffset(editor.getCursor("from"));
    const to = editor.posToOffset(editor.getCursor("to"));
    if (from === to) {
      new import_obsidian8.Notice("Select the text to re-anchor this annotation to");
      return;
    }
    const note = this.readEditorNote(path, editor.getValue());
    if (to > note.body.length || touchesBlock(note.blockRange, from, to)) {
      new import_obsidian8.Notice("The annotation block itself cannot be annotated");
      return;
    }
    if (findConflictingAnnotation(note.annotations, note.outcomes, from, to, id)) {
      new import_obsidian8.Notice("The selection overlaps an existing annotation \u2014 select text outside it");
      return;
    }
    const selector = captureSelector(note.body, from, to);
    this.patchAnnotation(path, id, { selector, dateModified: formatTimestamp(Date.now()) });
    const state = this.states.get(path);
    if (state) {
      state.outcomes.set(id, {
        status: "matched",
        start: from,
        end: to,
        confidence: 1,
        refreshedSelector: null
      });
      this.decorateAllFor(path);
      this.rerenderPreviewsForPath(path);
      this.notifyChange();
    }
  }
  patchAnnotation(path, id, patch) {
    this.queue.request(path, (text) => updateAnnotation(text, id, patch));
    const state = this.states.get(path);
    if (state) {
      const idx = state.annotations.findIndex((a) => a.id === id);
      const current = state.annotations[idx];
      if (current) state.annotations[idx] = { ...current, ...patch, id };
      this.notifyChange();
    }
  }
  deleteAnnotation(path, id) {
    this.queue.request(path, (text) => removeAnnotation(text, id));
    const state = this.states.get(path);
    if (state) {
      state.annotations = state.annotations.filter((a) => a.id !== id);
      state.outcomes.delete(id);
      this.decorateAllFor(path);
      this.rerenderPreviewsForPath(path);
      this.notifyChange();
    }
  }
  deleteUnparseableLine(path, raw) {
    this.queue.request(path, (text) => removeUnparseableLine(text, raw));
    const state = this.states.get(path);
    if (state) {
      const idx = state.unparseable.indexOf(raw);
      if (idx !== -1) state.unparseable.splice(idx, 1);
      this.notifyChange();
    }
  }
  // ── Navigation & sidebar (see navigation.ts) ─────────────────────────────
  jumpToAnnotation(path, id) {
    return this.nav.jumpToAnnotation(path, id);
  }
  revealAnnotation(path, id) {
    this.nav.revealAnnotation(path, id);
  }
  revealFromGutter(path, id) {
    this.nav.revealFromGutter(path, id);
  }
  onEditorSelectionChange(view) {
    this.nav.onEditorSelectionChange(view);
  }
  nearestToCursor(path) {
    return this.nav.nearestToCursor(path);
  }
  consumePendingReveal(path) {
    return this.nav.consumePendingReveal(path);
  }
  flashAnnotationInText(id) {
    this.nav.flashAnnotationInText(id);
  }
  activateSidebar() {
    return this.nav.activateSidebar();
  }
  toggleSidebar() {
    return this.nav.toggleSidebar();
  }
  hasSidebar() {
    return this.nav.hasSidebar();
  }
  activeMarkdownFile() {
    const file = this.app.workspace.getActiveFile();
    return file && file.extension === "md" ? file : null;
  }
  // ── Change notification (sidebar refresh) ────────────────────────────────
  onStateChange(listener) {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }
  notifyChange() {
    for (const listener of this.changeListeners) listener();
    this.scheduleReadingGutterSync();
  }
};
