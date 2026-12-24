// Turns YAMNet's per-frame scores into a decision.
// No browser code in here.

// Find the column number of every label we care about.
// Fails loudly on a typo.
export function buildGroups(classNames, labels) {
  const groups = {};

  for (const [group, names] of Object.entries(labels)) {
    groups[group] = names.map((name) => {
      const i = classNames.indexOf(name);

      if (i < 0) {
        throw new Error(`Label not found in class map: "${name}"`);
      }

      return i;
    });
  }

  return groups;
}

// Read display_name (3rd column) from yamnet_class_map.csv.
// Names may be quoted.
export function parseClassMap(csv) {
  return csv.trim().split(/\r?\n/).slice(1).map((line) => {
    const name = line.slice(line.indexOf(',', line.indexOf(',') + 1) + 1);

    return name.startsWith('"')
      ? name.slice(1, -1).replace(/""/g, '"')
      : name;
  });
}

// frames = array of rows, each row has 521 scores.
export function groupScores(frames, groups, threshold) {
  const out = {};

  for (const [group, indexes] of Object.entries(groups)) {
    const perFrame = frames.map((row) =>
      Math.max(...indexes.map((i) => row[i]))
    );

    out[group] = {
      max: Math.max(0, ...perFrame),
      hits: perFrame.filter((s) => s >= threshold).length,
    };
  }

  return out;
}

export function decide(scores, activeGroups, config) {
  const flagged = activeGroups
    .filter((g) => scores[g].hits >= config.frames_needed)
    .sort((a, b) => scores[b].max - scores[a].max)[0] || null;

  const voiced = scores.speech.max >= config.speech_threshold;

  return {
    group: flagged,
    confidence: flagged ? scores[flagged].max : 0,
    voiced,
  };
}