
import * as tf from '@tensorflow/tfjs';
import { buildGroups, parseClassMap } from './detect.js';

export async function loadYamnet(config) {
  await tf.ready();

  const model = await tf.loadGraphModel('/model/model.json');
  console.log('YAMNet inputs:', model.inputs);
  console.log('YAMNet outputs:', model.outputs);
  const res = await fetch('/model/yamnet_class_map.csv');

  if (!res.ok) {
    throw new Error('yamnet_class_map.csv is missing from public/model');
  }

  const classNames = parseClassMap(await res.text());

  if (classNames.length !== 521) {
    throw new Error(`Class map has ${classNames.length} rows, expected 521`);
  }

  const groups = buildGroups(classNames, config.labels);

  // samples: Float32Array, mono, 16 kHz, values from -1 to 1
  async function classify(samples) {
    const input = tf.tensor1d(samples);
    const outputs = [].concat(model.predict(input));
    console.log(
  'YAMNet SHAPES:',
  JSON.stringify(outputs.map(t => t.shape))
);
    const scores = outputs.find(
      (t) => t.shape.length === 2 && t.shape[1] === 521
    );

    const frames = await scores.array();

    tf.dispose([input, ...outputs]);

    return { frames, classNames };
  }

  await classify(
    new Float32Array(config.window_s * config.sample_rate)
  ); // warm-up

  return { classify, groups, backend: tf.getBackend() };
}
