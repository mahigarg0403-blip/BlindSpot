// Runs E's trained logistic-regression classifier on YAMNet embeddings.

export function predictHead(frames, embeddings, classNames, head) {
  const silenceIndex = classNames.indexOf('Silence');

  if (silenceIndex < 0) {
    throw new Error('YAMNet class map does not contain Silence');
  }

  if (frames.length !== embeddings.length) {
    throw new Error('YAMNet scores and embeddings have different frame counts');
  }

  const classCount = head.classes.length;
  const maxProbabilities = Array(classCount).fill(0);

  for (let i = 0; i < embeddings.length; i++) {
    // Match E's training-time silence filtering.
    if (frames[i][silenceIndex] >= 0.5) continue;

    const embedding = embeddings[i];

    if (embedding.length !== 1024) {
      throw new Error('Expected 1024-dimensional YAMNet embeddings');
    }

    const logits = head.weights.map((weights, classIndex) => {
      let score = head.bias[classIndex];

      for (let j = 0; j < 1024; j++) {
        score += embedding[j] * weights[j];
      }

      return score;
    });

    const maxLogit = Math.max(...logits);
    const exps = logits.map(value => Math.exp(value - maxLogit));
    const total = exps.reduce((sum, value) => sum + value, 0);
    const probabilities = exps.map(value => value / total);

    for (let c = 0; c < classCount; c++) {
      maxProbabilities[c] = Math.max(
        maxProbabilities[c],
        probabilities[c]
      );
    }
  }

  let bestClass = 'none';
  let confidence = 0;

  for (let c = 0; c < classCount; c++) {
    const name = head.classes[c];

    if (name === 'none') continue;

    if (maxProbabilities[c] > confidence) {
      bestClass = name;
      confidence = maxProbabilities[c];
    }
  }

  if (confidence < head.threshold) {
    bestClass = 'none';
  }

  return {
    group: bestClass,
    confidence,
    probabilities: Object.fromEntries(
      head.classes.map((name, i) => [name, maxProbabilities[i]])
    ),
  };
}