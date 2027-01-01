#!/bin/sh

npm run --prefix ezra-bible-app bundle
cordova build
cordova run