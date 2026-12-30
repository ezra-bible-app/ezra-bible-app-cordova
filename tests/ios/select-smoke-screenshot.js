const fs = require('fs');
const path = require('path');

const preferredTests = ['testFirstLaunchReachesPrivacyOptions', 'testCordovaWebViewLaunches'];

function selectScreenshot(manifest, directory, testNames = preferredTests) {
  if (!Array.isArray(manifest)) throw new Error('Invalid attachment manifest');
  for (const testName of testNames) {
    const matches = manifest.filter(test =>
      typeof test.testIdentifier === 'string' &&
      new RegExp(`(?:^|/)${testName}\\(\\)$`).test(test.testIdentifier));
    for (const test of matches.reverse()) {
      if (!Array.isArray(test.attachments)) continue;
      for (const attachment of [...test.attachments].reverse()) {
        const name = attachment.suggestedHumanReadableName;
        const exported = attachment.exportedFileName;
        if (typeof name !== 'string' || !/^Ezra app screen(?:_\d+_[0-9a-f-]+)?\.png$/i.test(name) ||
            typeof exported !== 'string' || path.basename(exported) !== exported || !/\.png$/i.test(exported)) continue;
        const source = path.join(directory, exported);
        if (fs.existsSync(source) && fs.statSync(source).isFile()) return source;
      }
    }
  }
  throw new Error('No Ezra app screen attachment found for the iOS smoke tests');
}

if (require.main === module) {
  try {
    const [directory, destination] = process.argv.slice(2);
    if (!directory || !destination) throw new Error('Usage: node tests/ios/select-smoke-screenshot.js <attachments-directory> <destination>');
    const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
    const source = selectScreenshot(manifest, directory);
    fs.copyFileSync(source, destination);
    console.log(`Using XCTest screenshot: ${path.basename(source)}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { selectScreenshot };