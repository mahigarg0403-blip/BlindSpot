
import config from '../../../contract/config.json';
import { resample } from './capture.js';
import { groupScores, decide } from './detect.js';
import { predictHead } from './head.js';

const FILES = [
  ...Array.from({ length: 4 }, (_, i) => `drilling_0${i + 1}.wav`),
  ...Array.from({ length: 5 }, (_, i) => `fireworks_0${i + 1}.wav`),
  ...Array.from({ length: 5 }, (_, i) => `hammering_0${i + 1}.wav`),
  ...Array.from({ length: 10 }, (_, i) => `heavy_engine_${String(i + 1).padStart(2, '0')}.wav`),
  ...Array.from({ length: 10 }, (_, i) => `loud_music_${String(i + 1).padStart(2, '0')}.wav`),
  ...Array.from({ length: 5 }, (_, i) => `speech_0${i + 1}.wav`),
  ...Array.from({ length: 4 }, (_, i) => `speech_over_drilling_0${i + 1}.wav`),
  ...Array.from({ length: 6 }, (_, i) => `traffic_0${i + 1}.wav`),
];

const expectedGroup = {
  drilling: 'construction',
  hammering: 'construction',
  fireworks: 'fireworks',
  heavy_engine: 'heavy_engine',
  loud_music: 'none',
  speech: 'none',
  speech_over_drilling: 'construction',
  traffic: 'none',
};

function groundTruth(filename) {
  const label = filename.replace(/_\d+\.wav$/, '');
  return expectedGroup[label];
}

function chooseHead(probabilities, threshold) {
  let best = 'none';
  let confidence = 0;

  for (const name of ['construction', 'fireworks', 'heavy_engine']) {
    if (probabilities[name] > confidence) {
      best = name;
      confidence = probabilities[name];
    }
  }

  return confidence >= threshold ? best : 'none';
}

function metrics(rows, field) {
  const classes = ['construction', 'fireworks', 'heavy_engine', 'none'];

  const correct = rows.filter(row => row[field] === row.expected).length;
  const confusion = {};

  for (const actual of classes) {
    confusion[actual] = {};
    for (const predicted of classes) {
      confusion[actual][predicted] = rows.filter(
        row => row.expected === actual && row[field] === predicted
      ).length;
    }
  }

  return {
    correct,
    total: rows.length,
    accuracy: `${(100 * correct / rows.length).toFixed(1)}%`,
    confusion,
  };
}

export async function runBatchTest(yamnet) {
  if (!yamnet) throw new Error('YAMNet is not ready');

  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const rows = [];

  try {
    for (let index = 0; index < FILES.length; index++) {
      const filename = FILES[index];
      const expected = groundTruth(filename);

      const response = await fetch(`/eval-clips/${filename}`);
      if (!response.ok) throw new Error(`Cannot load ${filename}`);

      const audio = await ctx.decodeAudioData(await response.arrayBuffer());

      const mono = new Float32Array(audio.length);

      for (let channel = 0; channel < audio.numberOfChannels; channel++) {
        const data = audio.getChannelData(channel);
        for (let i = 0; i < data.length; i++) {
          mono[i] += data[i] / audio.numberOfChannels;
        }
      }

      const samples = await resample(mono, audio.sampleRate, 16000);
      const windowSize = config.window_s * config.sample_rate;

      const count = Math.max(
        1,
        Math.ceil(samples.length / windowSize)
      );

      let ruleScores = {};
      let ruleVoiced = false;
      const headProbabilities = Object.fromEntries(
        ['construction', 'fireworks', 'heavy_engine', 'none'].map(name => [name, 0])
      );

      for (let n = 0; n < count; n++) {
        const chunk = new Float32Array(windowSize);
        chunk.set(samples.subarray(n * windowSize, (n + 1) * windowSize));

        const { frames, embeddings, classNames } = await yamnet.classify(chunk);

        const scores = groupScores(
          frames,
          yamnet.groups,
          config.frame_threshold
        );

        for (const [group, value] of Object.entries(scores)) {
          if (!ruleScores[group]) {
            ruleScores[group] = { max: 0, hits: 0 };
          }

          ruleScores[group].max = Math.max(
            ruleScores[group].max,
            value.max
          );

          ruleScores[group].hits += value.hits;
        }

        ruleVoiced ||= scores.speech.max >= config.speech_threshold;

        const head = predictHead(
          frames,
          embeddings,
          classNames,
          yamnet.head
        );

        for (const [name, probability] of Object.entries(head.probabilities)) {
          headProbabilities[name] = Math.max(
            headProbabilities[name] || 0,
            probability
          );
        }

        chunk.fill(0);
      }

      const rule = decide(
        ruleScores,
        ['construction', 'fireworks', 'heavy_engine'],
        config
      );

      const headPrediction = chooseHead(
        headProbabilities,
        yamnet.head.threshold
      );

      const row = {
        file: filename,
        expected,
        rule: rule.group || 'none',
        ruleVoiced,
        head: headPrediction,
        headConfidence: Math.max(
          headProbabilities.construction,
          headProbabilities.fireworks,
          headProbabilities.heavy_engine
        ),
        headScores: { ...headProbabilities },
      };

      rows.push(row);
      samples.fill(0);

      console.log(`[${index + 1}/${FILES.length}]`, row);
    }

    const report = {
      recordings: rows.length,
      ruleMetrics: metrics(rows, 'rule'),
      headMetrics: metrics(rows, 'head'),
      results: rows,
    };

    console.log('BATCH EVALUATION REPORT');
    console.log(report);
    console.table(rows);
    console.log('Rule confusion matrix:', report.ruleMetrics.confusion);
    console.log('Head confusion matrix:', report.headMetrics.confusion);

    return report;
  } finally {
    await ctx.close();
  }
}
