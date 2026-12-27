# Loading Area Proximity Warning — educational prototype

This project uses an ESP32, HC-SR04 and PIR sensor to demonstrate a local warning and a browser dashboard. It is a **simulation only**, not a device for protecting people. PIR indicates motion and cannot reliably detect a stationary person. The AND warning logic will miss a nearby stationary person, and a false reading can suppress an alarm.

## CSC4700 Group 01

The Wokwi circuit and browser client implement the simulated transportation project in the design report. The work covers sensor interfaces, firmware, MQTT, browser controls and integration tests.

- [Wokwi simulation](https://wokwi.com/projects/484455972943193089)
- [Group 01 GitHub repository](https://github.com/227179-hub/CSC4700-Loading-Area-Warning). Anyone can view or clone this public repository. The ZIP includes the complete project snapshot.
- **Live evidence**. At 40.5 cm the dashboard showed NORMAL without motion and WARNING with motion. A separate update confirmed temporary silence while WARNING was active. See report Figures A2.2, A2.3 and 5b.
- **Offline checks**. The sensing task passed 365 host cycles. Six timing boundary cases passed separately. The browser test uses a mock broker. See [test log](docs/TEST_LOG.md).

## Start here

1. Extract the entire archive. Open the Wokwi link in Chrome. If the online revision differs, create an ESP32 DevKit V1 Arduino project and copy the four files from Wokwi/ into the corresponding project tabs. Keep broker_ca.h as a separate tab and install PubSubClient using the Library Manager.
2. Start the simulation. Local operation needs no token. Set the Fault / Run switch to Run. Wait for the green light before changing the distance.
3. Open Dashboard/index.html in a second Chrome window with its vendor folder in place. For live MQTT, use the two credentials and exact topics described below. Enter credentials off screen. A broker connection alone does not confirm a device update.
4. For a quick demonstration, try 150 cm, then 40 cm with no motion. At 40 cm choose Simulate motion, acknowledge the warning early and observe sound recovery. Switch to Fault to see yellow. Restore Run. Pause Wokwi for over five seconds to check the stale display.

## Local simulation

Start the simulator with the switch on Run. Click the HC-SR04 to set distance. Click the PIR and choose **Simulate motion** for a 30-second motion pulse. Decisions use the median of three consecutive valid readings at 200 ms intervals. The slider setting can differ from the measured median.

| Indicator | Meaning | Sound |
|---|---|---|
| Green, GPIO 25 | NORMAL. No motion or the warning condition has cleared. | Off |
| Red, GPIO 26 | WARNING. With motion, enter at ≤ 80 cm and clear at ≥ 90 cm. Inside the band, retain the previous decision. | On unless temporarily muted |
| Yellow, GPIO 33 | UNKNOWN. Distance is invalid or fewer than three valid readings are available. | Off |

Each LED has a 220 Ω resistor. The Fault / Run switch grounds GPIO 32 in Fault. Pin 1 connects to GND, pin 2 to GPIO 32 with an internal pull-up, and pin 3 is unused. A fault clears the median history. A fault or loss of motion clears the warning and mute. On recovery in the band the default is NORMAL.

## MQTT and dashboard

The device publishes `csc4700/loading-demo/state` and subscribes to `csc4700/loading-demo/command`. It connects to `mqtt.flespi.io:8883` over TLS after the operator enters `TOKEN <device-token>` in the serial monitor. A scoped device token needs permission to publish the state topic and subscribe to the command topic. Never save a token in Wokwi source; a public project is visible to others.

The local vendor folder contains MQTT.js 5.10.4 and its license. Open Dashboard/index.html directly in Chrome or serve it locally. Live use requires internet access. Supply a separate scoped dashboard token with permission to subscribe to the state topic and publish to the command topic. It uses `wss://mqtt.flespi.io:443`. Token values are not saved by the page but exist in the MQTT client while connected; do not screen-share them. The button sends `ack` only for a live, fresh, unmuted warning and locks immediately. A muted warning confirms silence. If updates continue without confirmation, the page reports a timeout after 5 seconds. There is no automatic retry. The ESP32 ignores ACKs at warning onset and during silence, including the expiry tick. A new ACK after expiry can start another interval. QoS 0 and a non-retained command do not guarantee delivery. The page marks data stale after five seconds without a message. Hostnames, trust chain, ACLs, browser origins, availability, network, and permissions must be verified at use time.

For an offline interface-only preview, open `Dashboard/index.html` and choose Sample normal, Sample warning or Sample fault. The screen identifies them as sample data. The acknowledgement button remains disabled because no device is connected. 

Each simulation restart clears the device token. Wait for clock synchronization and MQTT connected after entering the device credential once. Before loading a token, CHECK runs a TLS-only diagnostic. Keep the Wokwi and dashboard windows visible together. For a live demo set the distance near 42 cm, trigger the PIR, wait for WARNING, then click Acknowledge alert while motion remains active. Check the device's muted field and the dashboard confirmation. Acknowledge early in the 30-second motion pulse to observe the 10-second expiry. Check that the red light stays on, then verify sound resumes while the warning continues.

## Regression checks

Run the following commands from the extracted project root. Use Python 3, a C++17 compiler (g++, clang++ or an MSVC Developer Command Prompt) and a current Node.js installation. No live credentials or npm installation are required.

    python tests/firmware_test.py
    node tests/dashboard.test.js

The Python command checks the circuit and sensing task, then compiles tests/n1.cpp from Appendix A6. It first checks that the network timing expression and HEARTBEAT match the included sketch. Expected results are 365 cycles and six boundary passes. The Node test runs the bundled app logic with simulated browser elements and MQTT callbacks.

## Troubleshooting

- [LOCAL] means that the sketch is reporting over serial without an active MQTT connection. Enter the device credential again after a restart.
- If the broker connects but data stays stale, check the exact topic and direction of each permission. After an ESP32 restart, reconnect the dashboard with a fresh session to reset its counter history.
- QoS 0 allows lost messages. Check the returned muted flag before assuming the command took effect. The public CA certificate in broker_ca.h is needed to verify the broker.

## Development references

- Arduino core for ESP32: https://github.com/espressif/arduino-esp32
- flespi MQTT broker: https://flespi.com/mqtt-broker

- CSC4700 Mini Project Instruction and Topics 3, 6–8 supplied by the lecturer.
- Wokwi HC-SR04: https://docs.wokwi.com/parts/wokwi-hc-sr04
- Wokwi PIR: https://docs.wokwi.com/parts/wokwi-pir-motion-sensor
- Wokwi networking: https://docs.wokwi.com/guides/esp32-wifi
- flespi MQTT connections: https://flespi.com/kb/how-to-consume-telematics-hub-messages-via-mqtt
- PubSubClient: https://github.com/knolleary/pubsubclient
- MQTT.js: https://github.com/mqttjs/MQTT.js

## Development tools

The team used AI assistance for research, drafting and reviewing prototype code, running local checks, and preparing project documentation.
