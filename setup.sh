#!/bin/bash
set -e
npm install -g eas-cli
npx --yes create-expo-app@latest tmp-app --template blank --no-install
for f in package.json index.js babel.config.js metro.config.js; do [ -f "tmp-app/$f" ] && cp "tmp-app/$f" . ; done
rm -rf tmp-app
npm install
npx expo install @supabase/supabase-js @react-native-async-storage/async-storage react-native-url-polyfill expo-location
echo ""
echo "Setup finished. Next type: eas login"
