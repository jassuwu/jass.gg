#!/bin/sh
# A rota for live pages. The charger gives 33 W and ten teams rendering at once
# take 46, so only a few may have a page running at a time.
#   power.sh take <track>   waits up to 50s for a slot; exit 75 means try later
#   power.sh give <track>   hand it back, after your tab is on about:blank
#   power.sh slots [n]      read or set how many slots there are
# Always run it by its path in the main checkout, so everyone shares one rota.
# A slot older than 6 minutes is considered abandoned.
R=/tmp/jassgg-overnight-power
mkdir -p "$R"; [ -f "$R/slots" ] || echo 3 > "$R/slots"
sweep() { find "$R" -name 'slot-*' -mmin +6 -delete 2>/dev/null; }
case "$1" in
  take)
    i=0
    while :; do
      sweep; n=1; max=$(cat "$R/slots")
      while [ "$n" -le "$max" ]; do
        s="$R/slot-$n"
        [ "$(cat "$s" 2>/dev/null)" = "$2" ] && { touch "$s"; echo "you have slot $n"; exit 0; }
        n=$((n+1))
      done
      n=1
      while [ "$n" -le "$max" ]; do
        if (set -C; echo "$2" > "$R/slot-$n") 2>/dev/null; then echo "slot $n of $max"; exit 0; fi
        n=$((n+1))
      done
      i=$((i+1)); [ "$i" -gt 24 ] && { echo "busy: $(cat "$R"/slot-* 2>/dev/null | tr '\n' ' ')"; exit 75; }
      sleep 2
    done ;;
  give) for s in "$R"/slot-*; do [ "$(cat "$s" 2>/dev/null)" = "$2" ] && rm -f "$s"; done; echo "given" ;;
  slots) [ -n "$2" ] && echo "$2" > "$R/slots"; cat "$R/slots" ;;
esac
