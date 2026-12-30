#!/usr/bin/env bash
# Construit l'APK avec les seuls outils du SDK Android : aucune bibliothèque tierce.
#
# Sans clé : APK d'essai « io.github.sinaurele.expressreader.test », installable à côté de la version finale.
# Avec KEYSTORE_FILE, KEYSTORE_PASSWORD et KEY_ALIAS : APK final signé.
set -euo pipefail
cd "$(dirname "$0")/.."

sdk=${ANDROID_HOME:-/usr/lib/android-sdk}
tools=$(ls -d "$sdk"/build-tools/*/ 2>/dev/null | sort -V | tail -1 || true)
PATH="${tools%/}:$PATH"
platform=$(ls "$sdk"/platforms/android-*/android.jar | sort -V | tail -1)

version=$(node -p "require('./package.json').version")
code=$(node -p "const [a,b,c]='$version'.split('.').map(Number); a*10000+b*100+c")
work=build/android
rm -rf "$work"
mkdir -p "$work"/{assets,classes,dex} build

node scripts/build.js
cp -r build/android-web "$work/assets/web"

if [[ -n "${KEYSTORE_FILE:-}" ]]; then
  package=io.github.sinaurele.expressreader
  apk="build/ExpressReader-$version.apk"
else
  package=io.github.sinaurele.expressreader.test
  apk="build/ExpressReader-$version-essai.apk"
  KEYSTORE_FILE=build/essai.keystore KEYSTORE_PASSWORD=essai-local KEY_ALIAS=essai
  [[ -f $KEYSTORE_FILE ]] || keytool -genkeypair -keystore "$KEYSTORE_FILE" -storepass "$KEYSTORE_PASSWORD" \
    -alias "$KEY_ALIAS" -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Express Reader (essai)"
fi

aapt2 compile --dir android/res -o "$work/res.zip"
aapt2 link -I "$platform" --manifest android/AndroidManifest.xml --rename-manifest-package "$package" \
  --min-sdk-version 26 --target-sdk-version 34 --version-code "$code" --version-name "$version" \
  -A "$work/assets" -o "$work/app.apk" "$work/res.zip"

javac -Xlint:-options -source 8 -target 8 -encoding UTF-8 -bootclasspath "$platform" \
  -d "$work/classes" android/java/io/github/sinaurele/expressreader/*.java
if command -v d8 >/dev/null; then
  find "$work/classes" -name '*.class' -print0 | xargs -0 d8 --release --min-api 26 --lib "$platform" --output "$work/dex"
else
  dalvik-exchange --dex --min-sdk-version=26 --output="$work/dex/classes.dex" "$work/classes"
fi
(cd "$work/dex" && zip -q -X ../app.apk classes.dex)

zipalign -f 4 "$work/app.apk" "$apk"
export KEYSTORE_PASSWORD
apksigner sign --ks "$KEYSTORE_FILE" --ks-key-alias "$KEY_ALIAS" --ks-pass env:KEYSTORE_PASSWORD "$apk"
apksigner verify "$apk"
echo "$apk"
