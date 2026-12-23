#!/usr/bin/env node

const path = require('path');

// Define the list of hooks to run
const hookPaths = [
  '../../node_modules/@tobias-klein/nodejs-mobile-cordova/install/hooks/ios/before-plugin-install.js',
  '../../node_modules/@tobias-klein/nodejs-mobile-cordova/install/hooks/ios/after-plugin-install.js',
  '../../node_modules/@tobias-klein/nodejs-mobile-cordova/install/hooks/ios/fix-xcframework-path.js'
];

// Mock the Cordova context object
const context = {
  opts: {
    platforms: ['ios'],
    projectRoot: path.resolve(__dirname, '../../')
  }
};

async function runHooks() {
  console.log('Running hooks manually...');
  for (const hookPath of hookPaths) {
    console.log(`\n--- Executing: ${hookPath} ---`);
    const hook = require(hookPath);
    await hook(context);
    console.log(`--- Success: ${hookPath} ---`);
  }
  console.log('\nAll hooks executed.');
}

runHooks().catch((error) => {
  console.error('Error executing iOS hooks:', error);
  process.exitCode = 1;
});
