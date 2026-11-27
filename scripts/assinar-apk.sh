#!/bin/bash
# Assina a APK de release do TCPonto.
# Chave: ~/TCPonto-chave/tcponto-2026.keystore (fora do repositório; não enviar para o GitHub).
# Outra chave: TCPONTO_KEYSTORE=/caminho/chave.keystore bash scripts/assinar-apk.sh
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
CHAVE="${TCPONTO_KEYSTORE:-$HOME/TCPonto-chave/tcponto-2026.keystore}"

if [ ! -f "$CHAVE" ]; then
  echo "Não encontrei a chave em $CHAVE."
  exit 1
fi

if [ ! -f "$ENTRADA" ]; then
  echo "Não encontrei $ENTRADA. Gere primeiro a APK (./gradlew assembleRelease em android/)."
  exit 1
fi

"$BT/zipalign" -f -p 4 "$ENTRADA" "$ALINHADA"
echo "A assinar ${SAIDA} com ${CHAVE}..."
"$BT/apksigner" sign --ks "$CHAVE" --out "$SAIDA" "$ALINHADA"
rm -f "$ALINHADA"

echo
echo "Verificação da assinatura:"
"$BT/apksigner" verify --print-certs "$SAIDA" | grep -E "certificate DN|SHA-256"
echo
echo "Guarde este SHA-256: todas as próximas versões têm de mostrar o mesmo."
echo "Pronto: $(pwd)/$SAIDA"
