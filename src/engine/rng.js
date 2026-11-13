// mulberry32: 상태는 uint32 하나라 저장/복원이 쉽다.
function restoreRng(state) {
  let s = state >>> 0;
  return {
    next() {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    state: () => s,
  };
}

const createRng = (seed) => restoreRng(seed);

module.exports = { createRng, restoreRng };
