const { loadStory, validateStory } = require('../src/engine/story');

let errors;
try {
  errors = validateStory(loadStory(process.argv[2] || 'data'));
} catch (e) {
  errors = [`읽기 실패: ${e.message}`];
}
if (errors.length) console.log(errors.join('\n'));
process.exit(errors.length ? 1 : 0);
