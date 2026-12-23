# RockBot X

A tiny six-legged robot that folds into a rock. You can drive it and watch its camera live. When the battery runs low, it walks to a sunny place with few people, opens four solar petals and charges itself.

**[Drive it in your browser](https://deepan-ragunandhan.github.io/rockbot-x/)**

![RockBot X with its solar petals open](docs/charging.jpg)

> **Status:** designed and simulated, not built yet. The firmware compiles for the ESP32-S3 but has not run on a real robot.

## What works today

| Part | State |
|---|---|
| 3D simulator with driving, live view, charging and people | Works in the browser |
| Walking: leg angles, balance and servo load | Calculated and tested |
| Choosing when to explore, charge or rest | Learned in simulation, tested on unseen days |
| Wiring and parts list | Checked for pin, address and current clashes |
| ESP32-S3 firmware | Compiles. 18% of RAM, 13% of flash |
| Shell, chassis, circuit board, real robot | Not made yet |

## Simulator

- **Drive:** W A S D or the arrow keys. On a phone, use the buttons.
- **Automatic:** the robot decides for itself when to explore, charge or rest.
- **Drain battery:** makes the battery low, so you can watch it look for a quiet, sunny spot.
- **Quiet map:** green is where few people pass or can see the robot.
- Walk someone past it while it charges and it folds shut until they have gone.

The robot is drawn 4 times larger than real life and moves 12 times faster, so it is easy to see. Trips use 40% of the real walking power, because a day passes in 9 minutes. The results below use the real figures.

To run it on your computer:

```
cd web
python -m http.server 8000
```

Then open http://localhost:8000.

## How it picks a charging spot

It scores every half metre of the courtyard for sunlight over the next hours, how often people walk there, how easily it can be seen from the paths, and how far it is. Then it takes a route that avoids busy paths.

Averages per simulated day, 60 runs of 10 days on days that training never saw:

| Charging spot | Times a person interrupted it |
|---|---|
| Nearest sunny place | 11.82 |
| Quiet, sunny place | **0.23** |

## How it decides what to do

A small table is learned from simulated days (reinforcement learning, 960 situations). Fixed safety rules always come first: low battery means charge, and too hot means rest.

| Method | Hours explored a day | Times the battery ran flat a day | Interruptions a day |
|---|---|---|---|
| Random choices | 4.45 | 7.96 | 0.15 |
| Simple hand-written rule | 1.73 | 0.00 | **0.17** |
| Learned table | **2.09** | 0.00 | 0.23 |

The learned table explores about 20% longer than the simple rule, with slightly more interruptions. In 577 of the 960 situations it never got enough practice, so it uses the simple rule there.

## Walking

| | |
|---|---|
| Top speed | 5.4 cm/s |
| Smallest balance margin | 9 mm |
| Highest load on a lift servo | 0.106 N·m, about half of what an MG90S can hold before stalling |
| Weight | 560 g (estimate) |

## Circuit

![Circuit connections](docs/circuit.svg)

- [Every connection](hardware/connections.csv) and the [parts list](hardware/bom.csv)
- [connections.json](hardware/connections.json) is the only file to edit. `node tools/hardware.mjs` checks it and makes the pin file, the table and this drawing.

Problems found in the first draft of the design, and the fix for each:

| First draft | Problem | Now |
|---|---|---|
| INA226 at its default address | Same address as the PCA9685 (0x40) | Set to 0x41 |
| Four 5 V panels | Too little voltage to charge a 7.4 V pack in parallel | Wired in series for 20 V |
| 1080p video | The OV2640 stops at 1600 x 1200 | Streams at 640 x 480 |
| Tiny servos with 5 to 7 kg·cm | Servos this size give about 2.2 kg·cm | Shorter stride and lighter body |
| Any free pin | GPIO35 to 37 are used by this chip's extra memory | Left empty |

**Lithium batteries can catch fire.** Use a pack with protection and balancing, keep the fuse, and test the charger on a bench first.

## Privacy

The robot hides so it can charge without being stepped on or taken. It must not be used to watch people in secret.

- The camera and microphone work only while it explores or is being driven. They are off while it looks for a spot, charges or sits as a rock.
- A red light on the outside is on whenever the camera is allowed.
- Watching or driving needs an access key, and nothing is recorded.
- Tell people it is there, and follow local rules on cameras.

## Firmware

1. Install [PlatformIO](https://platformio.org/).
2. Copy `firmware/include/secrets.example.h` to `secrets.h` and fill in your Wi-Fi and a long access key.
3. Take the legs off the servos, then run `pio run -d firmware -t upload`.
4. Open the robot's address in a browser on the same Wi-Fi.

The page is not encrypted, so use it only on a network you trust.

## Tests

```
npm test
```

GitHub also compiles the firmware and checks that its decisions and walk match the simulator in 1,600 cases.

## What the simulation does not prove

- Crowds, sunlight and power use are models with estimated numbers. The charging result depends on them.
- The simulator knows the courtyard map. The real robot has no map yet, so its firmware looks for a bright place that stays quiet for 20 seconds.
- Balance is worked out on flat ground. Grass, slopes and slipping are not included.

## Files

| Folder | What is inside |
|---|---|
| `web/` | Simulator. `web/core/` has the walking, world and decision code |
| `firmware/` | ESP32-S3 code |
| `hardware/` | Connections and parts |
| `tools/` | Training and wiring scripts |
| `tests/` | Tests |

Made by [Deepan Ragunandhan](https://deepan-ragunandhan.deepan-portfolio.workers.dev). MIT licence. The simulator uses [three.js](https://threejs.org/).
