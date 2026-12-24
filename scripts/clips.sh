#!/bin/sh
# Encode the site's clips for the browsers that can do better than H.264.
#
#   ./scripts/clips.sh [public/path/to/clip.mp4 ...]      default: all of them
#
# Needs ffmpeg with libsvtav1 and libx265, and the `sharp` Astro installs.
# Reads <clip>.mp4 and writes, beside it:
#
#   <clip>.av1.mp4    AV1, 10-bit. Chrome, Edge, Firefox, recent Apple silicon.
#   <clip>.hevc.mp4   HEVC, for every other Apple device. The 404's only.
#   <clip>.avif       the poster, which is the clip's own first frame. Same.
#
# The H.264 file is both the master and the last fallback, so it is never
# rewritten. It is already lossy: the quality here is set to look the same as it
# does at the size it is shown, not to improve on it. The size is 340 CSS pixels
# for the 404's clips, judged at 2x. VMAF against the master lands between 85
# and 92 for all of them. minecraft is the hard one, all texture and all moving,
# and at everyone else's setting its edges go soft.
#
# THE LOOP. 404.astro promises a seam of one ordinary frame. That only holds if
# the encode keeps every frame, so the script counts them and fails on a
# mismatch: 990 in, 990 out, 33.000 seconds, same first timestamp.
#   -fps_mode passthrough   never duplicate or drop to fit a rate
#   -copyts                 a clip that starts a frame late still does
#   -g 9999                 one keyframe; `loop` only ever seeks to frame 0
#   +faststart              the index first, so play() starts on the first bytes
set -eu
cd "$(dirname "$0")/.."
[ $# -gt 0 ] || set -- \
  public/brainrot/subway.mp4 public/brainrot/minecraft.mp4 \
  public/brainrot/soap.mp4 public/brainrot/press.mp4 \
  public/brainrot/sand.mp4 public/brainrot/ramp.mp4

frames() {
  ffprobe -v error -select_streams v -count_frames \
    -show_entries stream=nb_read_frames,start_time,duration -of csv=p=0 "$1" |
    awk -F, '{ printf "starts %.2f, lasts %.3f, %d frames", $1, $2, $3 }'
}

for f in "$@"; do
  c="${f%.mp4}"
  made="av1"
  case "$c" in
  */minecraft) crf=47 ;;
  *) crf=52 ;;
  esac
  nice ffmpeg -y -v error -copyts -i "$f" -an -map_metadata -1 -fps_mode passthrough \
    -c:v libsvtav1 -preset 2 -crf $crf -g 9999 -pix_fmt yuv420p10le \
    -svtav1-params tune=0:lp=5 -movflags +faststart "$c.av1.mp4" 2>/dev/null

  case "$c" in
  */brainrot/*)
    made="av1 hevc"
    nice ffmpeg -y -v error -copyts -i "$f" -an -map_metadata -1 -fps_mode passthrough \
      -c:v libx265 -preset veryslow -crf 32 -pix_fmt yuv420p -tag:v hvc1 \
      -x265-params log-level=error:pools=5:keyint=9999 \
      -movflags +faststart "$c.hevc.mp4"
    still="$(mktemp -d)/still.png"
    ffmpeg -y -v error -i "$f" -frames:v 1 -update 1 "$still"
    node -e 'require("sharp")(process.argv[1]).avif({quality:46,effort:9}).toFile(process.argv[2])' \
      "$still" "$PWD/$c.avif"
    rm -r "$(dirname "$still")"
    ;;
  esac

  want=$(frames "$f")
  echo "$f: $(wc -c <"$f") h264"
  for x in $made; do
    got=$(frames "$c.$x.mp4")
    [ "$got" = "$want" ] || {
      echo "$c.$x: $got, wanted $want" >&2
      exit 1
    }
    echo "  $x: $(wc -c <"$c.$x.mp4")"
  done
done
