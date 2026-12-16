#!/bin/sh
set -eu

# Installer supplies the destination and the target volume (home for a user-domain install).
destination=${2%/}
volume=${3%/}
if [ "$destination" = /Applications ]; then
  if [ -n "$volume" ]; then
    destination="$volume/Applications"
  elif [ "$(/usr/bin/id -u)" != 0 ]; then
    destination="$HOME/Applications"
  fi
fi
case "$destination" in
  /*/Applications|/Applications) ;;
  *) exit 1 ;;
esac
bundle="$destination/Orca Direct.app"
exe="$bundle/Contents/MacOS/Orca Direct"
[ -f "$exe" ] || exit 0
[ ! -L "$bundle" ] && [ ! -L "$exe" ] || exit 1

# Also catch an instance held by another logged-in user. Never force it to exit.
busy() {
  if result=$(/usr/sbin/lsof -nP -Fp -- "$exe" 2>&1); then
    return 0
  else
    # lsof returns 1 without output when there are no holders. Errors must not permit replacement.
    [ "$?" = 1 ] && [ -z "$result" ] || exit 1
    return 1
  fi
}
busy || exit 0
if [ "$(/usr/bin/id -u)" = 0 ]; then
  uid=$(/usr/bin/stat -f %u /dev/console)
  [ "$uid" -gt 0 ] || exit 1
  set -- /bin/launchctl asuser "$uid" /usr/bin/sudo -n -H -u "#$uid"
else
  set --
fi
"$@" /usr/bin/osascript -l JavaScript - "$bundle" <<'JXA'
ObjC.import('AppKit')
function run(argv) {
  const target = $(argv[0]).stringByResolvingSymlinksInPath
  const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier('dev.orca.direct')
  for (let i = 0; i < apps.count; i++) {
    const app = apps.objectAtIndex(i)
    if (app.bundleURL.path.stringByResolvingSymlinksInPath.isEqualToString(target)) {
      app.terminate
    }
  }
}
JXA

attempt=0
while busy; do
  if [ "$attempt" -ge 30 ]; then
    /usr/bin/printf '%s\n' 'Orca Direct is still in use. Check for unsaved work before installing.' >&2
    exit 1
  fi
  /bin/sleep 1
  attempt=$((attempt + 1))
done
