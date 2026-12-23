// RockBot X firmware for the ESP32-S3. Compiles, but has not run on a real robot yet: check every servo with the legs off first.
#include <Arduino.h>
#include <SparkFun_BMI270_Arduino_Library.h>
#include <VL53L1X.h>
#include <WiFi.h>
#include <Wire.h>
#include <driver/i2s.h>
#include <esp_camera.h>
#include <esp_http_server.h>
#include "brain.h"
#include "gait.h"
#include "pins.h"
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

enum Mode { MANUAL, EXPLORING, SEEKING, CHARGING, ROCK };
static const char *MODE_NAMES[] = {"manual", "explore", "seek", "charge", "rock"};
static volatile Mode mode = ROCK;
static volatile bool automatic = false;
static volatile float driveV = 0, driveW = 0;
static volatile uint32_t driveAt = 0;
static Senses senses = {0.5f, 0, 0, 12, false, 25};
static float volts = 7.4f, watts = 0, phase = 0, petals = 0;  // petals: 0 closed, 1 open
static uint16_t distanceMm = 4000;
static VL53L1X tof;
static BMI270 imu;
static bool tofOk = false, imuOk = false, cameraOk = false, micOk = false;

// The camera and microphone may only be used while exploring or being driven. The red light follows this.
static bool mayStream() { return mode == MANUAL || mode == EXPLORING; }

// ---------- small I2C drivers
static bool write8(uint8_t a, uint8_t r, uint8_t v) { Wire.beginTransmission(a); Wire.write(r); Wire.write(v); return Wire.endTransmission() == 0; }
static bool write16(uint8_t a, uint8_t r, uint16_t v, bool littleEndian = false) { Wire.beginTransmission(a); Wire.write(r); Wire.write(littleEndian ? v & 0xff : v >> 8); Wire.write(littleEndian ? v >> 8 : v & 0xff); return Wire.endTransmission() == 0; }
static uint16_t read16(uint8_t a, uint8_t r, bool littleEndian = false) { Wire.beginTransmission(a); Wire.write(r); if (Wire.endTransmission(false) || Wire.requestFrom(a, (uint8_t)2) != 2) return 0; const uint8_t x = Wire.read(), y = Wire.read(); return littleEndian ? (y << 8 | x) : (x << 8 | y); }

// ---------- servos: lift servos are mounted 35 degrees off centre so one servo reaches both standing and folded. Channels 0-11 are leg yaw and lift, 12 is the petals
static float trimDeg[13] = {};  // measure during calibration
static void servo(int ch, float deg) {
  const float us = 1500 + constrain(deg + trimDeg[ch], -85.f, 85.f) * 10.f; const uint16_t off = us * 4096 / 20000;
  Wire.beginTransmission(ADDR_PCA9685); Wire.write(0x06 + 4 * ch); Wire.write(0); Wire.write(0); Wire.write(off & 0xff); Wire.write(off >> 8); Wire.endTransmission();
}
static void servoPower(bool on) { digitalWrite(PIN_SERVO_POWER, on); digitalWrite(PIN_SERVO_OE, !on); }
static void startServos() { write8(ADDR_PCA9685, 0x00, 0x10); write8(ADDR_PCA9685, 0xFE, 121); write8(ADDR_PCA9685, 0x00, 0x20); delay(5); }  // 50 Hz
static void poseLegs(float v, float w, float folded) {
  for (int i = 0; i < 6; i++) { const auto j = gait::leg(i, phase, v, w); const float side = i % 2 ? -1 : 1; servo(i * 2, degrees(j.yaw) * side * (1 - folded)); servo(i * 2 + 1, (degrees(j.lift) * (1 - folded) - 117 * folded + 35) * side); }
}

// ---------- senses
static float batteryFrom(float v) {  // resting voltage of a 2S Li-ion pack
  static const float V[] = {6.0, 6.8, 7.2, 7.4, 7.6, 7.9, 8.2, 8.4}, B[] = {0, .08, .22, .42, .6, .78, .94, 1};
  if (v <= V[0]) return 0; for (int i = 1; i < 8; i++) if (v < V[i]) return B[i - 1] + (B[i] - B[i - 1]) * (v - V[i - 1]) / (V[i] - V[i - 1]); return 1;
}
static float soundLevel() {  // 0 quiet, 1 loud. Only a loudness number is kept, and only while the microphone is allowed
  if (!micOk || !mayStream()) return 0; static int32_t buf[256]; size_t n = 0; i2s_read(I2S_NUM_0, buf, sizeof buf, &n, 0); if (n < 64) return 0;
  double sum = 0; const int c = n / 4; for (int i = 0; i < c; i++) { const double s = (buf[i] >> 8) / 8388608.0; sum += s * s; } return constrain((20 * log10(sqrt(sum / c) + 1e-7) + 60) / 40, 0.0, 1.0);
}
static uint32_t decideAt = 0, alarmAt = 0, goodSince = 0;  // goodSince: standing still in a promising place
static void sense() {
  volts = volts * 0.9f + read16(ADDR_INA226, 0x02) * 0.00125f * 0.1f; watts = (int16_t)read16(ADDR_INA226, 0x01) * 2.5e-6f / 0.01f * volts; senses.battery = batteryFrom(volts);
  senses.light = min(1.f, read16(ADDR_VEML7700, 0x04, true) * 2.1504f / 80000.f);  // gain 1/8, 25 ms; full sun is about 80,000 lux here
  float moved = 0; if (tofOk && tof.dataReady()) { const uint16_t d = tof.read(false); if (tof.ranging_data.range_status == VL53L1X::RangeValid) { moved = min(1.f, abs((int)d - (int)distanceMm) / 600.f); distanceMm = d; } else distanceMm = 4000; }
  const float busy = max(soundLevel(), (mode == CHARGING || mode == ROCK || goodSince) ? moved : 0.f); senses.activity += (busy - senses.activity) * (busy > senses.activity ? 0.3f : 0.02f);
  if (imuOk && imu.getSensorData() == BMI2_OK && fabsf(imu.data.accelZ) < 0.4f && mode != ROCK) { mode = ROCK; automatic = false; }  // tipped over or picked up
  senses.temp = temperatureRead(); senses.parked = mode == CHARGING; struct tm t; if (getLocalTime(&t, 0)) senses.hour = t.tm_hour + t.tm_min / 60.f;
}

// ---------- what to do next
static bool startled() { return mode == CHARGING && (senses.activity > 0.5f || distanceMm < 600); }
static void think() {
  const uint32_t now = millis(); if (!automatic) { if (mode != MANUAL && mode != ROCK) mode = ROCK; return; }
  if (startled()) { mode = ROCK; alarmAt = now; }                       // someone is close: fold up and wait
  if (alarmAt && now - alarmAt < 60000) { if (senses.activity > 0.3f) alarmAt = now; return; }
  alarmAt = 0;
  if (mode == SEEKING) {  // there is no map on the real robot, so it accepts a place that has been bright and quiet for 20 s
    if (senses.light > LIGHT_EDGES[1] && senses.activity < ACTIVITY_EDGES[0]) { if (!goodSince) goodSince = now; if (now - goodSince > 20000) { mode = CHARGING; goodSince = 0; } } else goodSince = 0; }
  if (senses.battery < 0.06f && mode != CHARGING) { mode = CHARGING; goodSince = 0; return; }  // nearly empty: open where it stands
  if (now - decideAt < 30000 && decideAt) return; decideAt = now;
  switch (decide(senses)) { case EXPLORE: mode = EXPLORING; break; case CHARGE: if (mode != CHARGING) mode = SEEKING; break; case REST: mode = ROCK; break; }
}
static void move(float dt) {
  static float folded = 1, v = 0, w = 0, turnUntil = 0; const float now = millis() / 1000.f; float tv = 0, tw = 0; const bool open = mode == CHARGING, closed = mode == ROCK || mode == CHARGING;
  if (mode == MANUAL) { if (millis() - driveAt < 600) { tv = driveV; tw = driveW; } }  // stops by itself if the connection drops
  else if (goodSince && mode == SEEKING) {}  // wait and watch for people before opening
  else if (mode == EXPLORING || mode == SEEKING) { static float lastLight = 0; if (distanceMm < 250) turnUntil = now + 1.5f; if (mode == SEEKING && fmodf(now, 5) < dt) { if (senses.light < lastLight * 0.95f) turnUntil = now + 1.2f; lastLight = senses.light; } if (now < turnUntil) tw = 0.5f; else tv = 0.045f; }
  v += (tv - v) * min(1.f, dt * 5); w += (tw - w) * min(1.f, dt * 5); const float want = closed ? 1 : 0; folded += constrain(want - folded, -dt / 1.5f, dt / 1.5f); petals += constrain((open ? 1.f : 0.f) - petals, -dt / 2, dt / 2);
  const bool walking = fabsf(v) > 0.003f || fabsf(w) > 0.03f; if (walking) phase = fmodf(phase + dt / gait::CYCLE, 1);
  static uint32_t busyAt = 0; if (walking || (folded > 0.001f && folded < 0.999f) || (petals > 0.001f && petals < 0.999f)) busyAt = millis();
  const bool power = mode == MANUAL || mode == EXPLORING || mode == SEEKING || millis() - busyAt < 800; servoPower(power); if (power) { poseLegs(walking ? v : 0, walking ? w : 0, folded); servo(12, -80 + 160 * petals); }
  digitalWrite(PIN_STREAM_LED, mayStream());
}

// ---------- web: page and controls on port 80, video on 81, sound on 82
static bool allowed(httpd_req_t *r) { char q[160], k[80]; if (httpd_req_get_url_query_str(r, q, sizeof q) == ESP_OK && httpd_query_key_value(q, "key", k, sizeof k) == ESP_OK && strcmp(k, ACCESS_KEY) == 0) return true; httpd_resp_set_status(r, "401 Unauthorized"); httpd_resp_sendstr(r, "Wrong or missing key"); return false; }
static float number(httpd_req_t *r, const char *name) { char q[160], v[24]; return httpd_req_get_url_query_str(r, q, sizeof q) == ESP_OK && httpd_query_key_value(q, name, v, sizeof v) == ESP_OK ? atof(v) : 0; }
static const char PAGE[] = R"(<!doctype html><meta name=viewport content="width=device-width"><title>RockBot X</title><style>body{font:18px system-ui;background:#14100e;color:#fff;text-align:center}img{width:min(100%,640px);background:#000;min-height:200px}button{font:inherit;padding:12px 18px;margin:4px}</style><h1>RockBot X</h1><img id=v alt="Camera is off"><p id=s>Connecting</p><p>Drive with W A S D</p><button data-m=manual>Drive</button><button data-m=auto>Automatic</button><button data-m=rock>Fold into a rock</button><script>const key=new URLSearchParams(location.search).get('key')||prompt('Access key'),k='key='+encodeURIComponent(key),d={},v=document.getElementById('v');onkeydown=e=>d[e.code]=1;onkeyup=e=>delete d[e.code];onblur=()=>{for(const c in d)delete d[c]};setInterval(()=>{const f=(d.KeyW?1:0)-(d.KeyS?1:0),t=(d.KeyA?1:0)-(d.KeyD?1:0);if(f||t)fetch(`/drive?${k}&v=${f*.05}&w=${t*.6}`)},200);document.querySelectorAll('button').forEach(b=>b.onclick=()=>fetch(`/mode?${k}&m=${b.dataset.m}`));let on=false;setInterval(async()=>{try{const s=await(await fetch('/status?'+k)).json();document.getElementById('s').textContent=`${s.mode}, battery ${Math.round(s.battery*100)}%, ${s.watts.toFixed(1)} W`;if(s.camera!==on){on=s.camera;v.src=on?`http://${location.hostname}:81/video?${k}`:''}}catch{document.getElementById('s').textContent='No connection'}},1000)</script>)";
static esp_err_t onPage(httpd_req_t *r) { httpd_resp_set_type(r, "text/html"); return httpd_resp_sendstr(r, PAGE); }
static esp_err_t onDrive(httpd_req_t *r) { if (!allowed(r)) return ESP_OK; if (mode == MANUAL) { driveV = constrain(number(r, "v"), -0.05f, 0.05f); driveW = constrain(number(r, "w"), -0.6f, 0.6f); driveAt = millis(); } return httpd_resp_sendstr(r, "ok"); }
static esp_err_t onMode(httpd_req_t *r) { if (!allowed(r)) return ESP_OK; char q[160], m[12] = ""; httpd_req_get_url_query_str(r, q, sizeof q); httpd_query_key_value(q, "m", m, sizeof m); if (!strcmp(m, "manual")) { automatic = false; mode = MANUAL; } else if (!strcmp(m, "auto")) { decideAt = 0; automatic = true; } else if (!strcmp(m, "rock")) { automatic = false; mode = ROCK; } return httpd_resp_sendstr(r, "ok"); }
static esp_err_t onStatus(httpd_req_t *r) { if (!allowed(r)) return ESP_OK; char b[240]; snprintf(b, sizeof b, "{\"mode\":\"%s\",\"battery\":%.2f,\"volts\":%.2f,\"watts\":%.2f,\"light\":%.2f,\"activity\":%.2f,\"distance\":%u,\"camera\":%s}", MODE_NAMES[mode], senses.battery, volts, watts, senses.light, senses.activity, distanceMm, mayStream() && cameraOk ? "true" : "false"); httpd_resp_set_type(r, "application/json"); return httpd_resp_sendstr(r, b); }
static esp_err_t onVideo(httpd_req_t *r) {
  if (!allowed(r)) return ESP_OK; if (!cameraOk || !mayStream()) { httpd_resp_set_status(r, "403 Forbidden"); return httpd_resp_sendstr(r, "The camera is off"); }
  httpd_resp_set_type(r, "multipart/x-mixed-replace;boundary=frame"); char head[80];
  while (mayStream()) { camera_fb_t *f = esp_camera_fb_get(); if (!f) return ESP_FAIL; const int n = snprintf(head, sizeof head, "\r\n--frame\r\nContent-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n", (unsigned)f->len); esp_err_t e = httpd_resp_send_chunk(r, head, n); if (e == ESP_OK) e = httpd_resp_send_chunk(r, (const char *)f->buf, f->len); esp_camera_fb_return(f); if (e != ESP_OK) return e; vTaskDelay(pdMS_TO_TICKS(60)); }
  return httpd_resp_send_chunk(r, nullptr, 0);
}
static esp_err_t onSound(httpd_req_t *r) {  // 16 kHz, 16-bit mono WAV that keeps going
  if (!allowed(r)) return ESP_OK; if (!micOk || !mayStream()) { httpd_resp_set_status(r, "403 Forbidden"); return httpd_resp_sendstr(r, "The microphone is off"); }
  static const uint8_t wav[44] = {'R','I','F','F',0xff,0xff,0xff,0x7f,'W','A','V','E','f','m','t',' ',16,0,0,0,1,0,1,0,0x80,0x3e,0,0,0,0x7d,0,0,2,0,16,0,'d','a','t','a',0xdb,0xff,0xff,0x7f};
  httpd_resp_set_type(r, "audio/wav"); if (httpd_resp_send_chunk(r, (const char *)wav, 44) != ESP_OK) return ESP_FAIL; static int32_t in[512]; static int16_t out[512]; size_t n;
  while (mayStream()) { i2s_read(I2S_NUM_0, in, sizeof in, &n, pdMS_TO_TICKS(200)); const int c = n / 4; for (int i = 0; i < c; i++) out[i] = in[i] >> 14; if (c && httpd_resp_send_chunk(r, (const char *)out, c * 2) != ESP_OK) return ESP_FAIL; }
  return httpd_resp_send_chunk(r, nullptr, 0);
}
static void serve(int port, std::initializer_list<std::pair<const char *, esp_err_t (*)(httpd_req_t *)>> routes) { httpd_config_t c = HTTPD_DEFAULT_CONFIG(); c.server_port = port; c.ctrl_port += port; httpd_handle_t h = nullptr; if (httpd_start(&h, &c) != ESP_OK) return; for (auto &x : routes) { httpd_uri_t u = {}; u.uri = x.first; u.method = HTTP_GET; u.handler = x.second; httpd_register_uri_handler(h, &u); } }

// ---------- camera, sound and start-up
static bool startCamera() {
  camera_config_t c = {}; c.ledc_channel = LEDC_CHANNEL_0; c.ledc_timer = LEDC_TIMER_0; c.pin_pwdn = c.pin_reset = -1; c.pin_xclk = PIN_CAM_XCLK; c.pin_sccb_sda = PIN_CAM_SIOD; c.pin_sccb_scl = PIN_CAM_SIOC;
  c.pin_d0 = PIN_CAM_Y2; c.pin_d1 = PIN_CAM_Y3; c.pin_d2 = PIN_CAM_Y4; c.pin_d3 = PIN_CAM_Y5; c.pin_d4 = PIN_CAM_Y6; c.pin_d5 = PIN_CAM_Y7; c.pin_d6 = PIN_CAM_Y8; c.pin_d7 = PIN_CAM_Y9; c.pin_vsync = PIN_CAM_VSYNC; c.pin_href = PIN_CAM_HREF; c.pin_pclk = PIN_CAM_PCLK;
  c.xclk_freq_hz = 20000000; c.pixel_format = PIXFORMAT_JPEG; c.frame_size = FRAMESIZE_VGA; c.jpeg_quality = 12; c.fb_count = 2; c.fb_location = CAMERA_FB_IN_PSRAM; c.grab_mode = CAMERA_GRAB_LATEST; c.sccb_i2c_port = 1; return esp_camera_init(&c) == ESP_OK;
}
static bool startSound() {
  i2s_config_t c = {}; c.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_RX); c.sample_rate = 16000; c.bits_per_sample = I2S_BITS_PER_SAMPLE_32BIT; c.channel_format = I2S_CHANNEL_FMT_ONLY_LEFT; c.communication_format = I2S_COMM_FORMAT_STAND_I2S; c.dma_buf_count = 4; c.dma_buf_len = 512;
  i2s_pin_config_t p = {}; p.mck_io_num = I2S_PIN_NO_CHANGE; p.bck_io_num = PIN_MIC_SCK; p.ws_io_num = PIN_MIC_WS; p.data_out_num = I2S_PIN_NO_CHANGE; p.data_in_num = PIN_MIC_SD; if (i2s_driver_install(I2S_NUM_0, &c, 0, nullptr) != ESP_OK || i2s_set_pin(I2S_NUM_0, &p) != ESP_OK) return false;
  c.mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX); c.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT; c.tx_desc_auto_clear = true; p.bck_io_num = PIN_SPK_BCLK; p.ws_io_num = PIN_SPK_LRC; p.data_out_num = PIN_SPK_DIN; p.data_in_num = I2S_PIN_NO_CHANGE; if (i2s_driver_install(I2S_NUM_1, &c, 0, nullptr) == ESP_OK && i2s_set_pin(I2S_NUM_1, &p) == ESP_OK) { static int16_t s[3200]; for (int i = 0; i < 3200; i++) s[i] = 3000 * sinf(i * 2 * PI * 660 / 16000) * (1 - i / 3200.f); size_t n; i2s_write(I2S_NUM_1, s, sizeof s, &n, pdMS_TO_TICKS(400)); }  // start-up beep
  return true;
}
void setup() {
  pinMode(PIN_SERVO_OE, OUTPUT); pinMode(PIN_SERVO_POWER, OUTPUT); pinMode(PIN_STREAM_LED, OUTPUT); servoPower(false); Serial.begin(115200);
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, 400000); startServos(); write16(ADDR_VEML7700, 0x00, 0x1300, true); tof.setBus(&Wire); tof.setTimeout(100); tofOk = tof.init(); if (tofOk) { tof.setDistanceMode(VL53L1X::Long); tof.setMeasurementTimingBudget(50000); tof.startContinuous(60); } imuOk = imu.beginI2C(ADDR_BMI270) == BMI2_OK; volts = read16(ADDR_INA226, 0x02) * 0.00125f;
  cameraOk = startCamera(); micOk = startSound(); WiFi.mode(WIFI_STA); WiFi.begin(WIFI_NAME, WIFI_PASSWORD); configTzTime(TIMEZONE, "pool.ntp.org");
  serve(80, {{"/", onPage}, {"/drive", onDrive}, {"/mode", onMode}, {"/status", onStatus}}); serve(81, {{"/video", onVideo}}); serve(82, {{"/sound", onSound}});
  Serial.printf("camera %d, microphone %d, distance %d, motion %d\n", cameraOk, micOk, tofOk, imuOk);
}
void loop() { static uint32_t last = millis(), senseAt = 0; const uint32_t now = millis(); const float dt = min(0.05f, (now - last) / 1000.f); last = now; if (now - senseAt > 100) { senseAt = now; sense(); think(); } move(dt); delay(20); }
