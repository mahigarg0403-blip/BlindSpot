// Groups flagged windows into one incident and decides when to send it.
export function createIncidentBuilder(config, onReady) {
  let current = null;

  async function send() {
    if (!current || current.sent) return;

    current.sent = true;
    const { clips, ...info } = current;
    const windows = clips.splice(0);
    await onReady({ ...info, windows });
  }

  async function close() {
    await send();
    current = null;
  }

  return {
    async add(result, samples, ruleId, startedAt) {
      if (!result.group) {
        samples.fill(0);
        await close();
        return;
      }

      if (current && current.group !== result.group) await close();

      current ??= {
        group: result.group,
        ruleId,
        startedAt,
        count: 0,
        confidence: 0,
        voiced: false,
        sent: false,
        clips: [],
      };

      current.count += 1;
      current.confidence = Math.max(current.confidence, result.confidence);

      if (result.voiced) {
        current.voiced = true;
        samples.fill(0);
      } else if (!current.sent && current.clips.length < config.clip_max_windows) {
        current.clips.push(samples);
      } else {
        samples.fill(0);
      }

      const limit = Math.min(config.send_after_windows, config.clip_max_windows);
      if (current.count >= limit) await send();
    },

    close,

    discard() {
      current?.clips.forEach((c) => c.fill(0));
      current = null;
    },

    secondsHeld: () =>
      current ? current.clips.length * config.window_s : 0,
  };
}