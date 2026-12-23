const fs = require('fs');

module.exports = function replaceOnce(file, original, replacement) {
    const source = fs.readFileSync(file, 'utf8');
    if (source.includes('\r\n')) {
        original = original.replaceAll('\n', '\r\n');
        replacement = replacement.replaceAll('\n', '\r\n');
    }
    if (source.includes(replacement)) return;
    if (source.split(original).length !== 2) {
        throw new Error(`Unexpected plugin source in ${file}`);
    }
    fs.writeFileSync(file, source.replace(original, replacement));
};
