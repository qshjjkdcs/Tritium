// Deuterium model package validator + loader (defensive, structure/dimension/weight checks).
// No I/O besides reading the package path on load; no npm dependencies.
import { readFileSync } from 'node:fs';
import {
  MODEL_SCHEMA, MODEL_SCHEMA_VERSION, MODEL_TYPE, FEATURE_SCHEMA_VERSION, FEATURE_NAMES,
  NUM_FEATURES, CATEGORIES,
} from './deuterium_schema.mjs';
import { softmax, argmax } from './deuterium_util.mjs';
import { evaluateTree } from './deuterium_gbdt.mjs';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isNonNegativeInt = (v) => Number.isInteger(v) && v >= 0;
const isPositiveInt = (v) => Number.isInteger(v) && v >= 1;
const isNonEmptyString = (v) => typeof v === 'string' && v.trim().length > 0;

function validateMetrics(metrics, label, errors) {
  if (metrics === null) return;
  if (!isObject(metrics)) { errors.push(`${label} metrics must be an object or null`); return; }
  if (!isPositiveInt(metrics.rows)) errors.push(`${label}.rows must be a positive integer`);
  for (const key of ['accuracy', 'logLoss', 'brier', 'macroF1', 'ece']) {
    const v = metrics[key];
    if (key === 'accuracy' && !(isFiniteNumber(v) && v >= 0 && v <= 1)) errors.push(`${label}.${key} must be a finite probability`);
    else if (key === 'ece' && !(isFiniteNumber(v) && v >= 0 && v <= 1)) errors.push(`${label}.${key} must be a finite value in [0,1]`);
    else if (key !== 'accuracy' && key !== 'ece' && !(isFiniteNumber(v) && v >= 0)) errors.push(`${label}.${key} must be a finite number >= 0`);
  }
  if (!isObject(metrics.perClass) || Object.keys(metrics.perClass).length === 0) errors.push(`${label}.perClass missing`);
  if (!Array.isArray(metrics.confusionMatrix)) errors.push(`${label}.confusionMatrix missing`);
}

// Returns { ok, errors[] } and never throws for malformed input objects.
export function validateModelPackage(pkg) {
  const errors = [];
  if (!isObject(pkg)) return { ok: false, errors: ['package must be a JSON object'] };

  if (pkg.schema !== MODEL_SCHEMA) errors.push(`schema must be "${MODEL_SCHEMA}"`);
  if (pkg.schemaVersion !== MODEL_SCHEMA_VERSION) errors.push(`unsupported schemaVersion ${JSON.stringify(pkg.schemaVersion)} (expected ${MODEL_SCHEMA_VERSION})`);
  if (!isNonEmptyString(pkg.version)) errors.push('version must be a non-empty string');
  if (pkg.modelType !== MODEL_TYPE) errors.push(`modelType must be "${MODEL_TYPE}"`);

  const categories = pkg.categories;
  let C = 0;
  if (!Array.isArray(categories) || categories.length < 2) {
    errors.push('categories must be an array with at least two classes');
  } else {
    C = categories.length;
    if (!categories.every(isNonEmptyString)) errors.push('categories must be non-empty strings');
    if (new Set(categories).size !== C) errors.push('categories must be unique');
  }

  let D = 0;
  const featureDefs = pkg.featureDefs;
  if (!Array.isArray(featureDefs) || featureDefs.length === 0) {
    errors.push('featureDefs must be a non-empty array');
  } else {
    D = featureDefs.length;
    const names = [];
    for (let j = 0; j < featureDefs.length; j++) {
      const f = featureDefs[j];
      if (!isObject(f)) { errors.push(`featureDefs[${j}] must be an object`); continue; }
      if (!isNonEmptyString(f.name)) errors.push(`featureDefs[${j}].name must be a non-empty string`);
      else names.push(f.name);
      if (f.availability !== 'pre-move' && f.availability !== 'actual-move') errors.push(`featureDefs[${j}].availability is invalid`);
      if (!isNonEmptyString(f.description)) errors.push(`featureDefs[${j}].description must be a non-empty string`);
    }
    if (new Set(names).size !== names.length) errors.push('featureDefs names must be unique');
    const fv = pkg.compatibility?.featureDefsVersion;
    if (fv === FEATURE_SCHEMA_VERSION) {
      if (D !== NUM_FEATURES) errors.push(`featureDefs length ${D} does not match ${FEATURE_SCHEMA_VERSION} contract (${NUM_FEATURES})`);
      for (let j = 0; j < Math.min(names.length, FEATURE_NAMES.length); j++) {
        if (names[j] !== FEATURE_NAMES[j]) { errors.push(`featureDefs[${j}] name "${names[j]}" does not match ${FEATURE_SCHEMA_VERSION} contract "${FEATURE_NAMES[j]}"`); break; }
      }
    }
  }

  if (!isObject(pkg.compatibility)) {
    errors.push('compatibility must be an object');
  } else {
    if (!isNonEmptyString(pkg.compatibility.engine)) errors.push('compatibility.engine must be a non-empty string');
    if (!isNonEmptyString(pkg.compatibility.minVersion)) errors.push('compatibility.minVersion must be a non-empty string');
    if (!isNonEmptyString(pkg.compatibility.featureDefsVersion)) errors.push('compatibility.featureDefsVersion must be a non-empty string');
  }
  if (!isObject(pkg.calibration)) errors.push('calibration must be an object');
  if (!isObject(pkg.training)) errors.push('training must be an object');
  if (!isObject(pkg.provenance)) errors.push('provenance must be an object');
  if (!isObject(pkg.validation)) errors.push('validation must be an object');

  if (!Array.isArray(pkg.baseScores) || pkg.baseScores.length !== C) {
    errors.push(`baseScores must be an array of length ${C}`);
  } else {
    pkg.baseScores.forEach((v, i) => { if (!isFiniteNumber(v)) errors.push(`baseScores[${i}] must be finite`); });
  }

  const boosting = pkg.boosting;
  const rounds = boosting?.rounds;
  if (!isObject(boosting)) {
    errors.push('boosting must be an object');
  } else {
    if (!isPositiveInt(boosting.rounds)) errors.push('boosting.rounds must be a positive integer');
    if (!isPositiveInt(boosting.maxDepth) || boosting.maxDepth > 8) errors.push('boosting.maxDepth must be an integer in [1,8]');
    if (!(isFiniteNumber(boosting.learningRate) && boosting.learningRate > 0 && boosting.learningRate <= 1)) errors.push('boosting.learningRate must be in (0,1]');
    if (!isPositiveInt(boosting.minSamplesLeaf)) errors.push('boosting.minSamplesLeaf must be a positive integer');
    if (!(isFiniteNumber(boosting.l2) && boosting.l2 >= 0)) errors.push('boosting.l2 must be finite and >= 0');
    if (!(isFiniteNumber(boosting.minGain) && boosting.minGain >= 0)) errors.push('boosting.minGain must be finite and >= 0');
    if (!(isFiniteNumber(boosting.subsample) && boosting.subsample > 0 && boosting.subsample <= 1)) errors.push('boosting.subsample must be in (0,1]');
    if (!(isFiniteNumber(boosting.featureSubsample) && boosting.featureSubsample > 0 && boosting.featureSubsample <= 1)) errors.push('boosting.featureSubsample must be in (0,1]');
    if (boosting.featureCount !== D) errors.push(`boosting.featureCount ${boosting.featureCount} does not match featureDefs length ${D}`);
    if (boosting.treeCount !== undefined && boosting.treeCount !== rounds * C) errors.push('boosting.treeCount does not match rounds * classes');
  }

  if (!Array.isArray(pkg.trees)) {
    errors.push('trees must be an array');
  } else {
    if (isPositiveInt(rounds) && C > 0 && pkg.trees.length !== rounds * C) {
      errors.push(`trees length ${pkg.trees.length} does not match rounds*classes ${rounds * C}`);
    }
    const seenPairs = new Set();
    const maxDepth = isPositiveInt(boosting?.maxDepth) ? boosting.maxDepth : null;
    for (let t = 0; t < pkg.trees.length; t++) {
      const tree = pkg.trees[t];
      const prefix = `trees[${t}]`;
      if (!isObject(tree)) { errors.push(`${prefix} must be an object`); continue; }
      if (!Number.isInteger(tree.classId) || tree.classId < 0 || tree.classId >= C) errors.push(`${prefix}.classId out of range`);
      if (!Number.isInteger(tree.round) || tree.round < 0 || !(tree.round < rounds)) errors.push(`${prefix}.round out of range`);
      if (Number.isInteger(tree.classId) && Number.isInteger(tree.round)) {
        const pair = `${tree.classId}:${tree.round}`;
        if (seenPairs.has(pair)) errors.push(`${prefix} duplicates classId/round ${pair}`);
        seenPairs.add(pair);
      }
      const nodes = tree.nodes;
      if (!Array.isArray(nodes) || nodes.length === 0) { errors.push(`${prefix}.nodes must be a non-empty array`); continue; }
      let nodesOk = true;
      for (let n = 0; n < nodes.length; n++) {
        const node = nodes[n];
        if (!isObject(node)) { errors.push(`${prefix}.nodes[${n}] must be an object`); nodesOk = false; break; }
        const isLeaf = Object.prototype.hasOwnProperty.call(node, 'value');
        if (isLeaf) {
          if (!isFiniteNumber(node.value)) { errors.push(`${prefix}.nodes[${n}].value must be finite`); nodesOk = false; break; }
          if ('feature' in node || 'threshold' in node || 'left' in node || 'right' in node) { errors.push(`${prefix}.nodes[${n}] mixes leaf and split fields`); nodesOk = false; break; }
        } else {
          if (!Number.isInteger(node.feature) || node.feature < 0 || node.feature >= D) { errors.push(`${prefix}.nodes[${n}].feature out of range`); nodesOk = false; break; }
          if (!isFiniteNumber(node.threshold)) { errors.push(`${prefix}.nodes[${n}].threshold must be finite`); nodesOk = false; break; }
          if (!Number.isInteger(node.left) || !Number.isInteger(node.right) || node.left < 0 || node.right < 0 || node.left >= nodes.length || node.right >= nodes.length) {
            errors.push(`${prefix}.nodes[${n}] child index out of range`); nodesOk = false; break;
          }
          // Parent-before-child ordering makes cycles impossible by construction.
          if (node.left <= n || node.right <= n || node.left === node.right) {
            errors.push(`${prefix}.nodes[${n}] must reference two distinct later child nodes`); nodesOk = false; break;
          }
        }
      }
      if (!nodesOk) continue;
      // Reachability + unique parent + depth limit.
      const parent = new Array(nodes.length).fill(-1);
      let maxSeenDepth = 0, visited = 0, stackValid = true;
      const stack = [[0, 0]];
      while (stack.length > 0) {
        const [n, depth] = stack.pop();
        if (n < 0 || n >= nodes.length) { stackValid = false; break; }
        if (parent[n] !== -1 || (n === 0 && visited > 0)) { errors.push(`${prefix}.nodes[${n}] is reachable twice`); stackValid = false; break; }
        parent[n] = n === 0 ? 0 : 1;
        visited++;
        if (depth > maxSeenDepth) maxSeenDepth = depth;
        const node = nodes[n];
        if (node.value === undefined) {
          if (node.left > n) { stack.push([node.left, depth + 1]); stack.push([node.right, depth + 1]); }
        }
      }
      if (!stackValid) continue; // error already recorded
      if (visited !== nodes.length) errors.push(`${prefix} has ${nodes.length - visited} unreachable node(s)`);
      if (maxDepth !== null && maxSeenDepth > maxDepth) errors.push(`${prefix} depth ${maxSeenDepth} exceeds boosting.maxDepth ${maxDepth}`);
    }
  }

  if (isObject(pkg.validation)) {
    const v = pkg.validation;
    if (!Object.prototype.hasOwnProperty.call(v, 'real')) errors.push('validation.real is required (object or null)');
    if (!Object.prototype.hasOwnProperty.call(v, 'simulated')) errors.push('validation.simulated is required (object or null)');
    validateMetrics(v.real, 'validation.real', errors);
    validateMetrics(v.simulated, 'validation.simulated', errors);
    if (!Object.prototype.hasOwnProperty.call(v, 'train')) errors.push('validation.train is required');
    else validateMetrics(v.train, 'validation.train', errors);
    if (v.primary !== 'real' && v.primary !== 'simulated') errors.push('validation.primary must be "real" or "simulated"');
    if (v.primary === 'real' && (!isObject(v.real) || !isPositiveInt(v.real.rows))) errors.push('validation.primary is "real" but validation.real has no rows');
    if (v.primary === 'simulated' && (!isObject(v.simulated) || !isPositiveInt(v.simulated.rows))) errors.push('validation.primary is "simulated" but validation.simulated has no rows');
    if (v.primary === 'simulated' && isObject(v.real) && isPositiveInt(v.real.rows)) {
      errors.push('validation.primary must be "real" when real validation rows exist');
    }
    if (!isObject(v.split) || !isNonEmptyString(v.split.method)) errors.push('validation.split.method missing');
  }

  if (isObject(pkg.provenance)) {
    const p = pkg.provenance;
    if (!isNonEmptyString(p.kind)) errors.push('provenance.kind must be a non-empty string');
    if (typeof p.realDataIncluded !== 'boolean') errors.push('provenance.realDataIncluded must be boolean');
    if (!isNonNegativeInt(p.realRows)) errors.push('provenance.realRows must be a non-negative integer');
    if (!isNonNegativeInt(p.simulatedRows)) errors.push('provenance.simulatedRows must be a non-negative integer');
    if (!isObject(p.real) || typeof p.real.present !== 'boolean') errors.push('provenance.real.present must be boolean');
    if (!isObject(p.simulated) || typeof p.simulated.present !== 'boolean') errors.push('provenance.simulated.present must be boolean');
    if (!isObject(p.mix)) errors.push('provenance.mix must be an object');
    if (isNonNegativeInt(p.realRows) && isObject(p.real) && p.real.present !== (p.realRows > 0)) errors.push('provenance.real.present contradicts provenance.realRows');
    if (isNonNegativeInt(p.simulatedRows) && isObject(p.simulated) && p.simulated.present !== (p.simulatedRows > 0)) errors.push('provenance.simulated.present contradicts provenance.simulatedRows');
    if (typeof p.realDataIncluded === 'boolean' && isNonNegativeInt(p.realRows) && p.realDataIncluded !== (p.realRows > 0)) errors.push('provenance.realDataIncluded contradicts provenance.realRows');
    if (p.realDataIncluded === false && isNonEmptyString(p.kind) && !/simulated/i.test(p.kind)) errors.push('provenance.kind must say simulated when no real data is included');
    if (isObject(p.mix) && isNonNegativeInt(p.realRows) && p.mix.realRows !== p.realRows) errors.push('provenance.mix.realRows contradicts provenance.realRows');
    if (isObject(p.mix) && isNonNegativeInt(p.simulatedRows) && p.mix.simulatedRows !== p.simulatedRows) errors.push('provenance.mix.simulatedRows contradicts provenance.simulatedRows');
    // Provenance and validation blocks must tell the same story.
    if (isObject(pkg.validation)) {
      if (isNonNegativeInt(p.realRows) && p.realRows === 0 && pkg.validation.real !== null) errors.push('validation.real must be null when provenance.realRows is 0');
      if (isNonNegativeInt(p.realRows) && p.realRows > 0 && !isObject(pkg.validation.real)) errors.push('validation.real missing for real rows');
      if (isNonNegativeInt(p.simulatedRows) && p.simulatedRows === 0 && pkg.validation.simulated !== null) errors.push('validation.simulated must be null when provenance.simulatedRows is 0');
      if (isNonNegativeInt(p.simulatedRows) && p.simulatedRows > 0 && !isObject(pkg.validation.simulated)) errors.push('validation.simulated missing for simulated rows');
    }
  }

  return { ok: errors.length === 0, errors };
}

export function assertValidModelPackage(pkg) {
  const result = validateModelPackage(pkg);
  if (!result.ok) {
    const more = result.errors.length > 8 ? ` (+${result.errors.length - 8} more)` : '';
    throw new Error(`invalid deuterium model package: ${result.errors.slice(0, 8).join('; ')}${more}`);
  }
  return pkg;
}

function buildPredictor(pkg) {
  const categories = pkg.categories.slice();
  const features = pkg.featureDefs.map((f) => f.name);
  const predict = (x) => {
    if (!Array.isArray(x) || x.length !== features.length) {
      throw new Error(`feature length mismatch: expected ${features.length}, got ${Array.isArray(x) ? x.length : typeof x}`);
    }
    for (let j = 0; j < x.length; j++) {
      if (typeof x[j] !== 'number' || !Number.isFinite(x[j])) throw new Error(`feature "${features[j]}" (index ${j}) is not a finite number`);
    }
    const scores = pkg.baseScores.slice();
    for (const tree of pkg.trees) scores[tree.classId] += evaluateTree(tree.nodes, x);
    return softmax(scores);
  };
  const predictLabel = (x) => {
    const probabilities = predict(x);
    const index = argmax(probabilities);
    return { label: categories[index], index, probability: probabilities[index], probabilities };
  };
  return { predict, predictLabel, features, categories };
}

// Load + validate a package. `input` may be a file path or an already-parsed object.
// Returns an immutable-ish facade { name, version, features, categories, predict(x),
// predictLabel(x), package, provenance, validation, compatibility }.
export function loadDeuteriumModel(input, options = {}) {
  let pkg;
  if (typeof input === 'string') {
    let text;
    try { text = readFileSync(input, 'utf8'); } catch (e) { throw new Error(`cannot read deuterium model package "${input}": ${e.message}`); }
    try { pkg = JSON.parse(text); } catch (e) { throw new Error(`invalid JSON in deuterium model package "${input}": ${e.message}`); }
  } else {
    pkg = input;
  }
  assertValidModelPackage(pkg);
  if (pkg.compatibility.featureDefsVersion !== FEATURE_SCHEMA_VERSION) {
    throw new Error(`unsupported featureDefsVersion "${pkg.compatibility.featureDefsVersion}" (this loader supports ${FEATURE_SCHEMA_VERSION} / schemaVersion ${MODEL_SCHEMA_VERSION})`);
  }
  if (options.requireRealData === true && pkg.provenance.realDataIncluded !== true) {
    throw new Error('model package was trained on SIMULATED data only; real data required by caller');
  }
  const { predict, predictLabel, features, categories } = buildPredictor(pkg);
  return {
    name: pkg.version,
    version: pkg.version,
    schemaVersion: pkg.schemaVersion,
    modelType: pkg.modelType,
    features,
    categories,
    featureDefs: pkg.featureDefs,
    provenance: pkg.provenance,
    validation: pkg.validation,
    compatibility: pkg.compatibility,
    package: pkg,
    predict,
    predictLabel,
    predictBatch(batch) {
      return batch.map((item) => predict(Array.isArray(item) ? item : item.features));
    },
  };
}

export { CATEGORIES };
