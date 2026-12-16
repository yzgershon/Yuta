// The compact player and the full player feed the same lighting rig. Keep
// fast changes out of React. The only clock driving the waves is the audio.
export function reactiveLight(stage: HTMLElement) {
  const bands = ['--bass', '--mid', '--high'];
  const knots = Array.from(stage.querySelectorAll<SVGPathElement>('.rim-thread'));
  const strength = new Float32Array(3);
  const average = new Float32Array(3).fill(0.45);
  const ranges = [
    [0, 6],
    [6, 15],
    [15, 24],
  ];
  const values = new Float32Array(25);
  let phase = 0,
    previous = 0;

  function paint(line: SVGPathElement, index: number) {
    const [bass, mid, high] = strength;
    const center = 33 + 4 * index;
    for (let i = 0; i < values.length; ++i) {
      const u = i / (values.length - 1);
      const envelope = Math.sin(u * Math.PI);
      const sway = Math.sin(u * 8 - phase + index * 0.64) * (5 + 13 * mid);
      const shimmer = Math.cos(u * 13 + phase * 1.37 + index * 0.48) * (3 + 9 * high);
      const kick = 16 * bass * Math.sin(u * Math.PI) * (1 - 0.12 * index);
      values[i] = center + envelope * (sway + shimmer + kick);
    }
    // Quadratic midpoints keep the illuminated silk smooth even at full width.
    let d = 'M0 ' + values[0];
    for (let i = 1; i < values.length - 1; i++) {
      d +=
        ' Q' +
        i * 25 +
        ' ' +
        values[i].toFixed(1) +
        ' ' +
        (i * 25 + 12.5) +
        ' ' +
        ((values[i] + values[i + 1]) / 2).toFixed(1);
    }
    line.setAttribute('d', d + ' T600 ' + values[values.length - 1]);
  }

  function update(levels: readonly number[], energy: number, time: number) {
    const dt = Math.min(60, time - previous);
    previous = time;
    stage.style.setProperty('--energy', energy.toFixed(3));
    for (let i = 0; i < ranges.length; i++) {
      const [start, end] = ranges[i];
      let sum = 0,
        peak = 0;
      for (let j = start; j < end; j++) {
        sum += levels[j] || 0;
        peak = Math.max(peak, levels[j] || 0);
      }
      // Use a blend of peak and mean. A cymbal or a single bass note should
      // produce a visible accent even when the surrounding bands are quiet.
      const input = ((sum / (end - start)) * 0.68 + peak * 0.32) * (1.23 + i * 0.28);
      const raw = Math.min(1, input) ** 1.4;
      // Keep contrast on the louder, compressed sections too. The short
      // envelope rides on a slower reference so it can recede between hits.
      average[i] += (raw - average[i]) * (1 - Math.exp(-dt / 730));
      const target = Math.min(1, Math.max(0, raw + (raw - average[i]) * 0.95 - 0.08));
      strength[i] += (target - strength[i]) * (1 - Math.exp(-dt / (target > strength[i] ? 49 : 124)));
      stage.style.setProperty(bands[i], strength[i].toFixed(3));
    }
    if (energy < 0.001) {
      strength.fill(0);
      for (const band of bands) stage.style.setProperty(band, '0');
      return;
    }
    phase += dt * (0.0004 + energy * 0.0042 + strength[0] * 0.001);
    // Slide two highlights along the actual curved perimeter, staying close
    // to its shoulders regardless of how wide the display is.
    stage.style.setProperty('--left-stop', (0.52 + 0.24 * Math.sin(phase) + strength[1] * 0.35).toFixed(3));
    stage.style.setProperty(
      '--right-stop',
      (0.58 + 0.22 * Math.cos(phase * 1.28) + strength[2] * 0.3).toFixed(3)
    );
    knots.forEach(paint);
  }
  return {
    update,
    reset() {
      for (const key of [...bands, '--energy', '--left-stop', '--right-stop']) stage.style.removeProperty(key);
      for (const line of knots) line.removeAttribute('d');
    },
  };
}
