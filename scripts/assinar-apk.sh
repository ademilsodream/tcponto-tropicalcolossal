#!/bin/bash
# Assina a APK de release do TCPonto com a chave de sempre (CN=TCPonto).
# Pede a palavra-passe da chave no terminal; não a guarda em lado nenhum.
# Uso: bash scripts/assinar-apk.sh
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$HOME/Library/Android/sdk/build-tools/36.1.0"

VERSAO=$(grep -m1 'versionName' android/app/build.gradle | sed -E 's/.*"(.*)".*/\1/')
ENTRADA="android/app/build/outputs/apk/release/app-release-unsigned.apk"
ALINHADA="android/app/build/outputs/apk/release/app-release-aligned.apk"
SAIDA="TCPonto-${VERSAO}.apk"

if [ ! -f "$ENTRADA" ]; then
  echo "Não encontrei $ENTRADA. Gere primeiro a APK (./gradlew assembleRelease em android/)."
  exit 1
fi

"$BT/zipalign" -f -p 4 "$ENTRADA" "$ALINHADA"
echo "A assinar $SAIDA com android/tcponto-release.keystore…"
"$BT/apksigner" sign --ks android/tcponto-release.keystore --out "$SAIDA" "$ALINHADA"
rm -f "$ALINHADA"

echo
echo "Verificação da assinatura:"
"$BT/apksigner" verify --print-certs "$SAIDA" | grep -E "certificate DN|SHA-256"
echo
echo "Deve aparecer: CN=TCPonto e SHA-256 6a55ba20…d79b816 (a mesma chave das versões anteriores)."
echo "Pronto: $(pwd)/$SAIDA"
