#!/bin/bash

usage() {
  echo "Usage:"
  echo "  ./build.sh -p android              # debug build for android"
  echo "  ./build.sh -p ios                  # debug build for ios"
  echo "  ./build.sh -p android -m release   # release build for android"
  echo "  ./build.sh -p ios -m release       # release build for ios"
  echo "  ./build.sh -c -p android           # clean and build android"
  echo "  ./build.sh -c -p ios               # clean and setup ios"
  echo "  ./build.sh -p android --fast       # incremental frontend-only debug APK"
  echo "  ./build.sh -p android --fast --deploy [--serial DEVICE_SERIAL]"
}

MODE=debug
CLEAN=false
PLATFORM=""
FAST=false
DEPLOY=false
SERIAL=""

# Parse arguments
while [ "$#" -gt 0 ]; do
  case "$1" in
    -c|--clean)
      CLEAN=true
      shift
      ;;
    -m|--mode)
      [ "$#" -ge 2 ] && [[ "$2" != -* ]] || { echo "Missing value for $1" >&2; exit 1; }
      MODE="$2"
      shift 2
      ;;
    -p|--platform)
      [ "$#" -ge 2 ] && [[ "$2" != -* ]] || { echo "Missing value for $1" >&2; exit 1; }
      PLATFORM="$2"
      shift 2
      ;;
    --fast)
      FAST=true
      shift
      ;;
    --deploy)
      DEPLOY=true
      shift
      ;;
    --serial)
      [ "$#" -ge 2 ] && [[ "$2" != -* ]] || { echo "Missing value for $1" >&2; exit 1; }
      SERIAL="$2"
      [ -n "$SERIAL" ] || { echo "Device serial must not be empty" >&2; exit 1; }
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown parameter: $1"
      exit 1
      ;;
  esac
done

if [ -z "$PLATFORM" ]; then
  usage >&2
  exit 1
fi

if [ "$FAST" = true ]; then
  if [ "$PLATFORM" != android ] || [ "$MODE" != debug ] || [ "$CLEAN" = true ]; then
    echo "--fast requires an Android debug build without --clean." >&2
    exit 1
  fi
  if [ -n "$SERIAL" ] && [ "$DEPLOY" != true ]; then
    echo "--serial requires --deploy." >&2
    exit 1
  fi

  (
    set -e
    cd "$(dirname "$0")"
    assets="platforms/android/app/src/main/assets/www"
    apk="platforms/android/app/build/outputs/apk/debug/app-debug.apk"
    for path in ezra-bible-app/index.html ezra-bible-app/node_modules/.bin/browserify \
      platforms/android/gradlew "$assets/dist" www/dist; do
      if [ ! -e "$path" ]; then
        echo "Fast build prerequisite missing: $path. Run a full Android build first." >&2
        exit 1
      fi
    done
    if [ "$DEPLOY" = true ]; then
      if ! command -v adb >/dev/null 2>&1; then
        echo "adb is required for --deploy." >&2
        exit 1
      fi
      if [ -n "$SERIAL" ]; then
        adb -s "$SERIAL" get-state >/dev/null
      else
        adb get-state >/dev/null
      fi
    fi

    echo "Fast build: updating bundled frontend JavaScript and root index.html only."
    echo "Run a full build for other web assets, templates, dependencies, plugins, or native changes."
    npm --prefix ezra-bible-app run bundle
    for bundle in ezra_init.js codemirror.js strongs.js chart.js fuse.js dropbox.js; do
      cp "ezra-bible-app/dist/$bundle" "www/dist/$bundle"
      cp "ezra-bible-app/dist/$bundle" "$assets/dist/$bundle"
    done
    cp ezra-bible-app/index.html www/index.html
    cp ezra-bible-app/index.html "$assets/index.html"
    node hooks/minify_bundles.js android
    (cd platforms/android && ./gradlew :app:assembleDebug)
    if [ ! -f "$apk" ]; then
      echo "Debug APK was not created: $apk" >&2
      exit 1
    fi
    echo "Debug APK: $apk"
    if [ "$DEPLOY" = true ]; then
      if [ -n "$SERIAL" ]; then
        adb -s "$SERIAL" install -r "$apk"
      else
        adb install -r "$apk"
      fi
    fi
  )
  exit $?
fi

if [ "$DEPLOY" = true ] || [ -n "$SERIAL" ]; then
  echo "--deploy and --serial are only supported with --fast." >&2
  exit 1
fi

# Check if critical directories are missing
if [ ! -d "platforms" ] || [ ! -d "plugins" ] || [ ! -d "node_modules" ]; then
  echo "One or more critical directories (platforms, plugins, node_modules) are missing. Forcing clean build."
  CLEAN=true
fi

rm -rf www/node_modules
rm -rf www/nodejs-project/node_modules

# node-sword-interface is included separately underneith www/nodesjs-project, therefore uninstall it here
npm --prefix ezra-bible-app uninstall node-sword-interface

npm --prefix ezra-bible-app run compile-pug
npm --prefix ezra-bible-app run commit-info

# Create JavaScript distribution (using Browserify)
npm --prefix ezra-bible-app run bundle
npm --prefix www/nodejs-project install --ignore-scripts
(cd www/nodejs-project && npx patch-package)
./ezra-bible-app/node_modules/.bin/clean-modules clean -y ./www/nodejs-project/node_modules/

if [ "$PLATFORM" = "android" ]; then
  node scripts/prune-android-node-assets.js www/nodejs-project/node_modules || exit 1
fi

# Remove all directories under www whose path contains '.bin'
# For some reason those directories cause Cordova build issues
find www -type d -name '*.bin*' -prune -exec rm -rf {} +

git clone https://github.com/karlkleinpaste/biblesync.git www/nodejs-project/node_modules/node-sword-interface/biblesync
git -C www/nodejs-project/node_modules/node-sword-interface/biblesync checkout 2.1.0
rm -rf www/nodejs-project/node_modules/node-sword-interface/biblesync/.git

echo ""

# Perform clean if requested
if [ "$CLEAN" = true ]; then
  echo "Cleaning Cordova platforms, plugins, node_modules directories."
  rm -rf platforms plugins node_modules

  npm install cordova@13.0.0
  
  if [ "$PLATFORM" = "ios" ]; then
    cordova platform add ios@8.2.0 || exit 1

    # cordova-plugin-deeplinks bundles plist@5 which is ESM-only and breaks its
    # afterPrepareHook on Node >= 18, aborting the after_prepare hook chain
    # (which silently drops nodejs-mobile-cordova's build phases).
    # Pin to the last CJS-compatible release.
    (cd plugins/cordova-plugin-deeplinks && npm install plist@3.1.0 --no-save)

    cordova prepare ios

    echo "iOS platform added. Exiting to allow manual tinkering."
    echo "Run './build.sh -p ios' (without -c) to build."
    exit 0
  elif [ "$PLATFORM" = "android" ]; then
    cordova platform add android@14.0.1 || exit 1

    # cordova-plugin-deeplinks bundles plist@5 which is ESM-only and breaks its
    # afterPrepareHook on Node >= 18, aborting the after_prepare hook chain
    # (which silently drops nodejs-mobile-cordova's build phases).
    # Pin to the last CJS-compatible release.
    (cd plugins/cordova-plugin-deeplinks && npm install plist@3.1.0 --no-save)
  fi
fi

echo ""

if [ "$PLATFORM" = "android" ]; then
  if [ "$MODE" = "release" ]; then
    echo "Running Cordova release build for Android..."
    cordova build android --release -- --packageType=apk
  else
    echo "Running Cordova debug build for Android..."
    cordova build android
  fi
elif [ "$PLATFORM" = "ios" ]; then
  if [ "$MODE" = "release" ]; then
    echo "Running Cordova release build for iOS..."
    cordova build ios --release || exit $?
  else
    echo "Running Cordova debug simulator build for iOS..."
    cordova build ios --emulator --debug -- --developmentTeam="62TW7J7JJ7" || exit $?
  fi
fi
