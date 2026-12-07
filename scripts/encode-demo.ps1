$ErrorActionPreference='Stop'
for ($i=0; $i -lt 8; $i++) {
  $wav="demo/render/frame$i.wav"
  ffmpeg -y -loglevel error -f lavfi -i "flite=textfile=demo/render/frame$i.txt:voice=slt" -af 'atempo=0.9' $wav
  if ($LASTEXITCODE -ne 0) { throw "Narration segment $i failed" }
  ffmpeg -y -loglevel error -loop 1 -framerate 12 -i "demo/render/frame$i.png" -i $wav -af 'apad=pad_dur=1.3' -shortest -vf 'scale=1280:900,format=yuv420p' -c:v libx264 -preset veryfast -tune stillimage -crf 21 -c:a aac -ar 44100 -b:a 96k "demo/render/part$i.mp4"
  if ($LASTEXITCODE -ne 0) { throw "ffmpeg segment $i failed" }
}
0..7 | ForEach-Object { "file 'part$_.mp4'" } | Set-Content -Encoding ascii demo/render/concat.txt
ffmpeg -y -loglevel error -f concat -safe 0 -i demo/render/concat.txt -c copy -movflags +faststart demo/Prewise-Demo.mp4
if ($LASTEXITCODE -ne 0) { throw 'ffmpeg concat failed' }
ffprobe -v error -show_entries format=duration,size -of json demo/Prewise-Demo.mp4
