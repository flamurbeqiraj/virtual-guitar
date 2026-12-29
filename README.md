# Airstrings

[Play Airstrings on GitHub Pages](https://flamurbeqiraj.github.io/virtual-guitar/).

Play synthetic Qifteli and guitar strings in a mirrored camera view. The page requests video when opened and starts with an empty playing area. It runs hand tracking in a local MediaPipe worker. Frames never leave the browser. The microphone is not requested. Close the tab to release the camera.

## Playing

1. Show both hands. Pinch thumb to index finger on each hand, then pull apart. Keep both pinches in the frame. The note above the string changes as you stretch it.
2. Open one hand to pin that end. The closed pinch still controls the other end. Cross the string with the free index finger to pluck it while changing pitch.
3. Open the second hand to leave the string in place. Repeat to add strings at any angle. An index finger sweep plays all the strings it crosses.
4. Pinch a single endpoint to move and retune it. To remove the string, bring it almost all the way back to its opposite end and release.
5. Hold up a V with your index and middle fingers for about one second, with the remaining fingers curled and the other hand relaxed. This swaps Qifteli and Guitar and preserves the pitches and positions. Lower your hand before repeating.
6. Hold two closed fists for about 1.3 seconds to clear everything.

For best results, keep both wrists visible with light facing your hands. If the browser displays a sound prompt, tap the page once. Performance then uses only camera gestures.

## Reference and tuning

The [reference video](https://www.instagram.com/p/DhhuCjoB6ds/) shows thumb-index contact on both hands, followed by independent anchoring. Around 3 seconds the free hand can cross a string while the other endpoint still moves. Later there are multiple strings, including diagonals that cross. Labels on the held string change with its length. The creator's exact pitch algorithm was unavailable.

The mapping in `src/strings.ts` approximates these observations. For example, about 32% of the width gives A4 and 43.5% gives C4 in a 16:9 view. The distance between endpoints sets pitch regardless of tilt. The wider end of the range tapers to E2. A small margin around each semitone boundary keeps the note steady when hands shake. The sound switch and clear gestures are additions for hands-free operation.

Both voices use original synthesized plucks, with different picking positions, string stiffness, body resonance, and damping. Qifteli has the brighter attack and shorter ring. For a familiar two-string starting point, create B3 and E4. See [Húrember's instrument description](https://hurember.hu/en/cifteli/). Guitar open pitches are E2, A2, D3, G3, B3 and E4. The free placement mode supports up to 16 strings with either voice.

## Development

Use recent Node.js (tested on 26) and npm. Run `npm ci`, then `npm run dev` for a loopback development server. `npm test` checks pitch, sound, and gesture logic. `npm run build` type-checks and creates the static site in `dist`. The [MediaPipe Hand Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker) [float16 model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) is in `public`. Vite bundles the matching WebAssembly runtime from npm. No CDN is needed during play.

## Windows LAN server

After a production build, run `npm start -- <LAN IPv4 address>` in this directory. Restart the server after rebuilding because it reads the assets at startup. On the same subnet, open the HTTPS address printed by the server. On the host PC, use [the loopback link](http://127.0.0.1:8080/). The server serves only the built files and does not accept uploads.

Camera access needs a secure browser context. The LAN certificate was issued with mkcert and is stored outside the project in `%LOCALAPPDATA%\Airstrings`. A device that does not trust the issuing local CA can show a certificate warning or block camera access. No trust settings were changed. Never share private key files.

If the PC's LAN address changes, generate a matching certificate with the existing mkcert installation and use the new address when starting the app.

```powershell
$ip = Read-Host "Enter this PC's LAN IPv4 address"
$directory = Join-Path $env:LOCALAPPDATA 'Airstrings'
New-Item -ItemType Directory -Force -Path $directory
mkcert -cert-file "$directory\$ip.pem" -key-file "$directory\$ip-key.pem" $ip localhost 127.0.0.1
npm start -- $ip
```

## Third-party components

The bundled MediaPipe Hand Landmarker model and runtime use the [Apache License 2.0](public/licenses/MediaPipe.txt). Manrope and IBM Plex Mono use the SIL Open Font License. See the included notices for [Manrope](public/licenses/Manrope.txt) and [IBM Plex Mono](public/licenses/IBM-Plex-Mono.txt).
