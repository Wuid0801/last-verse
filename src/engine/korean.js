const TEMPLATE_FALLBACKS = { '무기': '맨손', '마지막 적': '어둠', '주제 물건': '빈손' };

const PAIRS = {
  '은/는': ['은', '는'],
  '이/가': ['이', '가'],
  '을/를': ['을', '를'],
  '와/과': ['과', '와'],
  '으로/로': ['으로', '로'],
};

// Final consonant index of the last char: 0 = none (or not Hangul), 8 = ㄹ.
function finalIndex(word) {
  const code = word.charCodeAt(word.length - 1);
  return code >= 0xAC00 && code <= 0xD7A3 ? (code - 0xAC00) % 28 : 0;
}

function withJosa(word, pair) {
  const p = PAIRS[pair];
  if (!p) return word;
  const f = finalIndex(word);
  const noFinal = pair === '으로/로' ? f === 0 || f === 8 : f === 0;
  return word + (noFinal ? p[1] : p[0]);
}

function fillTemplate(text, vars, fallbacks = {}) {
  return text.replace(/\{([^{}:]+)(?::([^{}]+))?\}/g, (_, key, pair) => {
    const value = vars[key] || fallbacks[key] || '';
    return pair && value ? withJosa(value, pair) : value;
  });
}

const TEMPLATE_VARS = ['층', '무기', '마지막 적', '주제 물건', '금화', '변주']; // 변주: 사건 변주의 한 구절(없으면 빈 글)

module.exports = { withJosa, fillTemplate, TEMPLATE_FALLBACKS, PAIRS, TEMPLATE_VARS };
