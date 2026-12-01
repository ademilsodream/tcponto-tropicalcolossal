#!/bin/bash
# Assina o AAB (Android App Bundle) do TCPonto para enviar para a Google Play.
# Usa a mesma chave da APK: ~/TCPonto-chave/tcponto-2026.keystore (fora do repositório).
# Outra chave: TCPONTO_KEYSTORE=/caminho/chave.keystore bash scripts/assinar-aab.sh
# Pede a palavra-passe da chave uma vez no terminal; não a guarda em lado nenhum.
# Antes: cd android && ./gradlew bundleRelease
# Uso: bash scripts/assinar-aab.sh
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export PATH="$JAVA_HOME/bin:$PATH"

VERSAO=$(grep -m1 'versionName' android/app/build.gradle | sed -E 's/.*"(.*)".*/\1/')
CODIGO=$(grep -m1 'versionCode' android/app/build.gradle | sed -E 's/[^0-9]*([0-9]+).*/\1/')
ENTRADA="android/app/build/outputs/bundle/release/app-release.aab"
SAIDA="TCPonto-${VERSAO}-${CODIGO}.aab"
CHAVE="${TCPONTO_KEYSTORE:-$HOME/TCPonto-chave/tcponto-2026.keystore}"

[ -f "$CHAVE" ] || { echo "Não encontrei a chave em $CHAVE."; exit 1; }
[ -f "$ENTRADA" ] || { echo "Não encontrei $ENTRADA. Gere primeiro: cd android && ./gradlew bundleRelease"; exit 1; }

read -r -s -p "Palavra-passe da chave: " TCPONTO_PASS; echo
export TCPONTO_PASS
trap 'unset TCPONTO_PASS' EXIT

LISTA=$(keytool -list -keystore "$CHAVE" -storepass:env TCPONTO_PASS 2>&1 || true)
ALIAS=$(printf '%s\n' "$LISTA" | awk -F, '/PrivateKeyEntry/{print $1; exit}')
if [ -z "$ALIAS" ]; then
  echo "Não consegui abrir a chave:"
  printf '%s\n' "$LISTA" | grep -iE "error|erro|password|incorrect" | head -3 || true
  echo "Verifique a palavra-passe e corra o script de novo."
  exit 1
fi

cp "$ENTRADA" "$SAIDA"
echo "A assinar ${SAIDA} (alias ${ALIAS})..."
jarsigner -keystore "$CHAVE" -storepass:env TCPONTO_PASS -keypass:env TCPONTO_PASS \
  -sigalg SHA256withRSA -digestalg SHA-256 "$SAIDA" "$ALIAS" >/dev/null

echo
jarsigner -verify "$SAIDA" | tail -1
keytool -printcert -jarfile "$SAIDA" | grep -E "Owner|SHA256" | head -2
echo
echo "Pronto: $(pwd)/$SAIDA"
echo "Envie este ficheiro na Play Console (Teste interno > Criar versão)."
