#!/usr/bin/env bash
# Generates the placeholder clips used in development and tests.
# Every picture is drawn by FFmpeg, so no footage from anyone else is involved.
# Usage: scripts/make-placeholder-clips.sh [path to a .ttf font]
set -euo pipefail

cd "$(dirname "$0")/.."
OUT=frontend/public/media/placeholder
FONT=${1:-/usr/share/fonts/truetype/dejavu/DejaVuSans-ExtraLight.ttf}
mkdir -p "$OUT"

# scene <letter> <background> <blocks> <lines> <width> <height> <fps> <seconds>
scene() {
  echo "color=c=$2:s=$5x$6:r=$7:d=$8,\
$(block 0.3 0.26 0.34 0.42 "$3" "$4"),$(block 0.72 0.14 0.19 0.28 "$3" "$4"),\
$(block 0.1 0.79 0.4 0.1 "$3" "$4"),$(block 0.76 0.6 0.1 0.1 "$3" "$4"),\
drawtext=fontfile=$FONT:text=$1:fontsize=min(w\,h)*0.24:fontcolor=$4:x=w*0.47-text_w/2:y=h*0.47-text_h/2,\
format=yuv420p"
}

# block <left> <top> <width> <height> <fill> <line>, all as parts of the picture
block() {
  echo "drawbox=x=iw*$1:y=ih*$2:w=iw*$3:h=ih*$4:c=$5:t=fill,drawbox=x=iw*$1:y=ih*$2:w=iw*$3:h=ih*$4:c=$6@0.6:t=3"
}

# render <slug> <fps> <filter graph ending in [v]>
render() {
  local slug=$1 fps=$2 graph=$3
  local label="drawtext=fontfile=$FONT:text='PLACEHOLDER  frame %{n}':fontsize=min(w\,h)*0.034:\
fontcolor=0x8f8f99:x=24:y=h-text_h-30"
  # A keyframe every 6 frames keeps scrubbing and frame stepping quick.
  ffmpeg -v error -y -filter_complex "$graph;[v]fps=$fps,$label,format=yuv420p[out]" -map '[out]' \
    -c:v libx264 -preset slow -crf 27 -g 6 -bf 0 -t 3 -movflags +faststart -an "$OUT/$slug.mp4"
  ffmpeg -v error -y -i "$OUT/$slug.mp4" -vf "scale='if(gt(iw,ih),-2,360)':'if(gt(iw,ih),360,-2)'" \
    -c:v libx264 -preset slow -crf 30 -movflags +faststart -an "$OUT/$slug-preview.mp4"
  ffmpeg -v error -y -ss 1.9 -i "$OUT/$slug-preview.mp4" -frames:v 1 -q:v 4 "$OUT/$slug.jpg"
}

# The same muted tones as the box version of a clip: background, blocks and lines.
A="0x100e17 0x2c2936 0xa6a0be"
B="0x170f10 0x3a282b 0xcea0a7"

two_scenes() { echo "$(scene A $A "$1" "$2" "$3" "$4")[a];$(scene B $B "$1" "$2" "$3" "$4")[b]"; }

render pixel-block-transition 30 \
  "$(two_scenes 720 1280 30 2);[a][b]xfade=transition=pixelize:duration=1:offset=1[v]"

render whip-pan 24 \
  "$(two_scenes 1280 720 24 2);[a][b]xfade=transition=smoothleft:duration=0.5:offset=1.25,\
trim=duration=3,avgblur=sizeX=60:sizeY=1:enable='between(t,1.25,1.7)',tpad=stop_mode=clone:stop_duration=1,trim=duration=3[v]"

render flash-cut 60 \
  "$(two_scenes 720 1280 60 1.25);[a][b]xfade=transition=fadewhite:duration=0.5:offset=0.75[v]"

render punch-in-zoom 30 \
  "$(scene A $A 1440 2560 30 3),\
zoompan=z='if(lt(on,30),1,if(lt(on,36),1+(on-30)*0.08,max(1,1.48-(on-36)*0.016)))':\
x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=720x1280:fps=30[v]"

render impact-shake 30 \
  "$(scene A $A 864 1536 30 3),\
crop=720:1280:x='72+70*sin(n*2.3)*between(t,1,2)*(2-t)':y='128+110*sin(n*3.1)*between(t,1,2)*(2-t)'[v]"

render rgb-split 30 \
  "$(scene B $B 720 1280 30 3),format=gbrp,\
rgbashift=rh=-14:bh=14:enable='between(t,1,1.99)',\
rgbashift=rh=-22:bh=22:enable='between(t,1.3,1.7)'[v]"

render gray-to-color 30 \
  "$(scene B $B 1280 720 30 3),hue=s='clip((t-0.5)/1.5,0,1)'[v]"

typed="" word="TYPING"
for i in 1 2 3 4 5 6; do
  from=$(awk "BEGIN{print 0.5+($i-1)*0.22}")
  to=$(awk "BEGIN{print ($i==6)?9:0.5+$i*0.22-0.001}")
  typed+=",drawtext=fontfile=$FONT:text=${word:0:i}:fontsize=130:fontcolor=0xa6a0be:x=60:y=(h-text_h)/2:enable='between(t,$from,$to)'"
done
render typewriter-text 30 "color=c=0x100e17:s=720x1280:r=30:d=3$typed[v]"

render bouncing-title 30 \
  "color=c=0x061212:s=720x1280:r=30:d=3,\
drawtext=fontfile=$FONT:text=POP:fontcolor=0x84aead:x=(w-text_w)/2:y=(h-text_h)/2:\
fontsize='if(lt(t,0.5),1,max(1,240*(1-exp(-6*(t-0.5))*cos(12*(t-0.5)))))'[v]"

# A stand-in for the speed curve picture.
ffmpeg -v error -y -f lavfi -i "color=0x070708:s=640x400,format=rgb24,\
geq=r='if(lt(abs(Y-(360-320/(1+exp(-(X-320)/45)))),3+260*exp(-pow((X-320)/70,2))/45),179,r(X,Y))':\
g='if(lt(abs(Y-(360-320/(1+exp(-(X-320)/45)))),3+260*exp(-pow((X-320)/70,2))/45),171,g(X,Y))':\
b='if(lt(abs(Y-(360-320/(1+exp(-(X-320)/45)))),3+260*exp(-pow((X-320)/70,2))/45),206,b(X,Y))',\
drawtext=fontfile=$FONT:text=PLACEHOLDER:fontsize=18:fontcolor=0x8f8f99:x=20:y=20" \
  -frames:v 1 "$OUT/speed-curve.png"

du -sh "$OUT"
