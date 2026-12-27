# Test log and evidence

## Current three-LED version

Chrome reloaded the saved [Wokwi project](https://wokwi.com/projects/484455972943193089). The following serial samples were local, with no MQTT credential loaded. The simulator time is device uptime.

| Sample | Uptime (ms) | Median (cm) | Motion | State and indicator |
|---|---:|---:|---|---|
| 118 | 25031 | 152.14 | No | NORMAL, green |
| 123 | 26031 | null | No | Fault switch active, UNKNOWN, yellow |
| 148 | 31031 | 152.14 | No | Switch returned to Run, NORMAL, green |
| 271 | 55628 | 89.26 | Yes | NORMAL, green |
| 342 | 69825 | 42.60 | Yes | WARNING, red, unmuted |
| 363 | 74028 | 89.26 | Yes | WARNING, red, unmuted |
| 398 | 81031 | 146.03 | Yes | NORMAL, green |

Samples 271 and 363 have the same median and PIR state. The different outputs show that the previous warning decision is retained in the band. The 88 cm slider produced a median of 89.26 cm in this run.

### Repeatable checks

- `python tests/firmware_test.py` compiled the sketch's sensing task on a host with simulated time and inputs. All 365 cycles passed the state, LED and sound checks. With continuous warning, ACKs at 3 and 8 seconds restored sound at 13 seconds. Repeating ACK every 200 ms through the expiry tick also restored sound at 13 seconds. A later new request can mute again. The harness also checked 80/90 cm boundaries, motion loss, an invalid reading during mute, three-sample recovery and clock wraparound.
- `node tests/dashboard.test.js` used a mock client. Double clicking issued one publish. An unmuted update left the button locked while waiting. Confirmation, missing confirmation at 5 seconds, retry, publish failure, disconnect, stale data and delayed callbacks passed. Chrome showed a disabled control in both warning and fault previews.

## Dashboard observations on 27 December 2026

| Dashboard time | Observed response | Report |
|---|---|---|
| 13:06:49 | 40.5 cm, no motion, NORMAL, buzzer off, ACK disabled | A2.2 |
| 13:08:06 | 40.5 cm, motion detected, WARNING, buzzer on, ACK enabled | A2.3 |
| 13:09:07 | 40.5 cm, motion detected, WARNING, device confirmed temporary silence and ACK was disabled | 5b |

Figure 5a shows a separate pending request. The captures establish the indicated states. They cannot measure the delay of a particular command or the ten-second mute duration. A5 shows that the browser cleared device state while Wokwi was paused and the broker was still connected. A3 shows the yellow fault lamp and UNKNOWN. Figures 4 and 6 are earlier broker observations from 26 December.

## Timing and limits

The device sample timestamps for 236–241 and 1432–1437 each span 1,000 ms over five intervals. Both averages are 200 ms. The local C++ test fixes the clock at 10,000 ms and exercises the send condition.

| Age in ms | Gap in ms | Expected | Observed |
|---:|---:|---|---|
| 100 | 999 | Skip | Skip |
| 100 | 1000 | Allow | Allow |
| 100 | 1001 | Allow | Allow |
| 1499 | 2000 | Allow | Allow |
| 1500 | 2000 | Allow | Allow |
| 1501 | 2000 | Skip | Skip |

The tests do not measure live publish intervals, physical accuracy, radio outage recovery or broker ACL enforcement. The supplied automated checks require no live MQTT connection.
