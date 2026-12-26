// Measure browser pacing before battle. A loaded 120 Hz device can otherwise
// look just like a 60 Hz display when it misses every other refresh.
export let refreshTarget = 60;

export function estimateRefreshTarget(intervals: number[]) {
  const sorted = intervals.slice().sort((a, b) => a - b);
  const ms = sorted[Math.floor(sorted.length / 4)];
  if (ms <= 9.5) return 120;
  if (ms <= 12) return 90;
  return 60;
}

export function sampleRefreshRate() {
  const intervals: number[] = [];
  let last: number | undefined;
  function sample(now: number) {
    if (last !== undefined && now > last) intervals.push(now - last);
    last = now;
    if (intervals.length < 40) requestAnimationFrame(sample);
    else refreshTarget = estimateRefreshTarget(intervals);
  }
  requestAnimationFrame(sample);
}
