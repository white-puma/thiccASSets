#!/bin/sh
# The command inside the container: `thiccassets`, `thiccassets backup`, `thiccassets reset-link …`
#
# The container starts as root for one reason: to give the data folder to the user that runs the
# application. It then gives up root for good. Started with `--user`, it never has root at all.
set -eu

run="node /app/src/server/main.ts"

if [ "$(id -u)" -ne 0 ]; then
  if [ ! -w "$DATA_DIR" ]; then
    echo "The data folder $DATA_DIR is not writable by user $(id -u):$(id -g)." >&2
    exit 1
  fi
  exec $run "$@"
fi

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"
case "$PUID$PGID" in
  *[!0-9]*)
    echo "PUID and PGID must be numbers, not \"$PUID\" and \"$PGID\"." >&2
    exit 1
    ;;
esac
if [ "$PUID" -eq 0 ]; then
  echo "ThiccASSets does not run as root. Set PUID to an ordinary user, such as 1000." >&2
  exit 1
fi

mkdir -p "$DATA_DIR"
# Only touches what belongs to somebody else, so a normal start changes nothing.
if ! find "$DATA_DIR" \( ! -user "$PUID" -o ! -group "$PGID" \) -exec chown -h "$PUID:$PGID" {} +; then
  echo "Could not give $DATA_DIR to $PUID:$PGID. Set PUID and PGID to the folder's owner." >&2
fi

exec setpriv --reuid "$PUID" --regid "$PGID" --clear-groups --no-new-privs $run "$@"
