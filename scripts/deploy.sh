#!/usr/bin/env bash
# Envoie dist/ sur l'hébergement. Le dossier distant est réservé à l'application :
# tout fichier qui n'est pas dans dist/ y est supprimé.
set -euo pipefail
: "${SFTP_HOST:?}" "${SFTP_USER:?}" "${LFTP_PASSWORD:?}" "${SFTP_KNOWN_HOSTS:?}"
if [[ ! "${SFTP_DIR:-}" =~ ^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$ || "$SFTP_DIR" == *..* \
  || "$SFTP_DIR" =~ ^(\.|www|\./www|home)$ ]]; then
  echo "SFTP_DIR doit être un dossier réservé à l'application, par exemple « expressreader »." >&2
  exit 1
fi

known_hosts=$(mktemp)
trap 'rm -f "$known_hosts"' EXIT
printf '%s\n' "$SFTP_KNOWN_HOSTS" > "$known_hosts"

# sw.js part en dernier : les appareils ne voient la nouvelle version qu'une fois complète.
lftp -c "
set cmd:fail-exit yes
set net:max-retries 3
set net:timeout 20
set sftp:connect-program 'ssh -a -x -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$known_hosts'
open --env-password -u '$SFTP_USER' 'sftp://$SFTP_HOST'
mkdir -p -f '$SFTP_DIR'
mirror --reverse --delete --transfer-all --no-perms --exclude '^sw\.js$' dist '$SFTP_DIR'
put -O '$SFTP_DIR' dist/sw.js
"
