
import * as tf from '@tensorflow/tfjs';
import { buildGroups, parseClassMap } from './detect.js';

export async function loadYamnet(config) {
  await tf.ready();

  const model = await tf.loadGraphModel('/model/model.json');

  const res = await fetch('/model/yamnet_class_map.csv');
  if (!res.ok) {
    throw new Error('yamnet_class_map.csv is missing from public/model');
  }

  const classNames = parseClassMap(await res.text());

  if (classNames.length !== 521) {
    throw new Error(`Class map has ${classNames.length} rows, expected 521`);
  }

  const groups = buildGroups(classNames, config.labels);

  const headRes = await fetch('/model/head.json');
  if (!headRes.ok) {
    throw new Error('Trained classifier head is missing from public/model');
  }

  const head = await headRes.json();

  if (
    head.weights?.length !== head.classes?.length ||
    head.weights.some(row => row.length !== 1024) ||
    head.bias?.length !== head.classes?.length ||
    !Number.isFinite(head.threshold)
  ) {
    throw new Error('Trained classifier head has invalid dimensions or values');
  }

  // samples: Float32Array, mono, 16 kHz, values from -1 to 1
  async function classify(samples) {
    const input = tf.tensor1d(samples);
    const outputs = [].concat(model.predict(input));

    const scoreTensor = outputs.find(
      t => t.shape.length === 2 && t.shape[1] === 521
    );

    const embeddingTensor = outputs.find(
      t => t.shape.length === 2 && t.shape[1] === 1024
    );

    if (!scoreTensor || !embeddingTensor) {
      tf.dispose([input, ...outputs]);
      throw new Error('Unexpected YAMNet output dimensions');
    }

    try {
      const [frames, embeddings] = await Promise.all([
        scoreTensor.array(),
        embeddingTensor.array(),
      ]);

      return { frames, embeddings, classNames };
    } finally {
      tf.dispose([input, ...outputs]);
    }
  }

  // Warm up the model before real audio arrives.
  await classify(
    new Float32Array(config.window_s * config.sample_rate)
  );

  return {
    classify,
    groups,
    head,
    backend: tf.getBackend(),
  };
}