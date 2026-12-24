#!/bin/sh
# One benchmark at a time on this laptop: a dozen agents share one GPU, and a
# frame-rate read while others render is fiction.
#   lock.sh acquire <track>   waits up to 50s; exit 75 means busy, try later
#   lock.sh release <track>
# A lock older than 120s is considered abandoned.
L=/tmp/jassgg-overnight-bench.lock
case "$1" in
  acquire)
    i=0
    while ! mkdir "$L" 2>/dev/null; do
      age=$(( $(date +%s) - $(stat -f %m "$L" 2>/dev/null || date +%s) ))
      [ "$age" -gt 120 ] && { rm -f "$L/owner"; rmdir "$L" 2>/dev/null; continue; }
      i=$((i+1)); [ "$i" -gt 100 ] && { echo "busy: $(cat "$L/owner" 2>/dev/null)"; exit 75; }
      sleep 0.5
    done
    echo "$2" > "$L/owner"; echo "acquired" ;;
  release)
    [ "$(cat "$L/owner" 2>/dev/null)" = "$2" ] && rm -f "$L/owner" && rmdir "$L"; echo "released" ;;
esac
