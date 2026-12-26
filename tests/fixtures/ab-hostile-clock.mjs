// story: e58s01
// Preload (NODE_OPTIONS=--import) that replays, every time, what a busy CI runner does to wall-clock
// tests once in hundreds of runs. AB_CLOCK picks one:
//   early  every timer looks 1 ms short by Date.now (Node really does this: 100 + 200 ms reads 299)
//   stall  the process freezes for 250 ms when its first timer is due
//   slow   40 ms pass between any two Date.now() calls
const mode = process.env.AB_CLOCK;
const realNow = Date.now;
const realSetTimeout = globalThis.setTimeout;
let offset = 0;
let stalled = false;

Date.now = () => {
  if (mode === "slow") offset += 40;
  return realNow() + offset;
};

globalThis.setTimeout = (fn, ms = 0, ...args) => {
  const due = realNow() + offset + ms;
  return realSetTimeout(() => {
    if (mode === "early") offset = Math.min(offset, due - 1 - realNow());
    if (mode === "stall" && !stalled) {
      stalled = true;
      const end = realNow() + 250;
      while (realNow() < end);
    }
    fn(...args);
  }, ms);
};
