// Checks the wiring list for mistakes, then makes pins.h, connections.csv and the circuit drawing from it.
import { readFileSync, writeFileSync } from 'node:fs';
const at = p => new URL('../' + p, import.meta.url), H = JSON.parse(readFileSync(at('hardware/connections.json'), 'utf8'));
export function check(h = H) {
  const bad = [], pins = new Map(), adr = new Map();
  for (const g of h.gpio) { if (pins.has(g.pin)) bad.push(`GPIO${g.pin} is used by both ${pins.get(g.pin)} and ${g.name}`); pins.set(g.pin, g.name);
    if (g.pin >= 22 && g.pin <= 34) bad.push(`GPIO${g.pin} (${g.name}) does not exist or is used by flash`); if (g.pin >= 35 && g.pin <= 37) bad.push(`GPIO${g.pin} (${g.name}) is used by the octal PSRAM`); if ([0, 3, 45, 46].includes(g.pin)) bad.push(`GPIO${g.pin} (${g.name}) sets the boot mode`); if (g.pin > 48) bad.push(`GPIO${g.pin} does not exist`); }
  for (const d of h.i2c) { if (adr.has(d.address)) bad.push(`I2C address ${d.address} is used by both ${adr.get(d.address)} and ${d.part}`); adr.set(d.address, d.part); }
  if (h.servos.length > 16) bad.push('Too many servos for one PCA9685');
  const b = h.budget, amps = (b.servos_loaded_at_once + b.servos_swinging_at_once) * b.servo_moving_A; if (amps > b.regulator_A) bad.push(`Walking needs ${amps.toFixed(1)} A but the regulator gives ${b.regulator_A} A`);
  return { bad, walkingAmps: amps, allStalled: h.servos.length * b.servo_stall_A };
}
function drawing() {
  const INK = '#1d2b33', out = [], esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const text = (x, y, s, o = '') => out.push(`<text x="${x}" y="${y}" ${o}>${esc(s)}</text>`), box = (x, y, w, h, t, lines, fill) => { out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${fill}" stroke="${INK}" stroke-width="1.6"/>`); text(x + 12, y + 24, t, 'font-weight="700" font-size="16"'); lines.forEach((l, i) => text(x + 12, y + 46 + i * 19, l, 'font-size="13.5"')); };
  const wire = (pts, c, label, lx, ly) => { out.push(`<polyline points="${pts.map(p => p.join()).join(' ')}" fill="none" stroke="${c}" stroke-width="3"/>`); if (label) text(lx, ly, label, `font-size="13" fill="${c}" font-weight="600"`); };
  const G = n => H.gpio.find(g => g.name === n).pin, P = '#c2410c', D = '#0f6b8f', A = '#6d3fb3', S = '#26734d';
  text(40, 46, 'RockBot X: circuit connections', 'font-size="26" font-weight="700"'); text(40, 72, 'Orange = power, blue = I2C, purple = audio, green = camera, black = control. All grounds meet at the battery negative.', 'font-size="14.5"');
  // power chain
  box(40, 100, 230, 88, 'Solar petals', ['4 x 5 V 1.2 W, in series', '20 V at 0.24 A'], '#fdf0d5'); box(330, 100, 200, 88, 'BQ24650 charger', ['Input 20 V', 'Charges 2S to 8.4 V'], '#fbe3cf'); box(590, 100, 220, 88, '2S Li-ion battery', ['7.4 V 2500 mAh', 'Protection + balancing'], '#fbe3cf'); box(870, 100, 210, 88, 'Fuse, switch, INA226', ['5 A fuse, 10 mohm shunt', 'I2C 0x41'], '#fbe3cf');
  box(1150, 100, 210, 88, '6 V 5 A regulator', [`Enable: GPIO${G('SERVO_POWER')}`, '1000 uF at the driver'], '#fbe3cf'); box(1150, 220, 210, 70, '3.3 V 1 A regulator', ['ESP32, sensors, camera'], '#fbe3cf'); box(1150, 640, 210, 70, '5 V regulator', ['Speaker amplifier only'], '#fbe3cf');
  wire([[270, 144], [330, 144]], P); wire([[530, 144], [590, 144]], P); wire([[810, 144], [870, 144]], P); wire([[1080, 144], [1150, 144]], P, '7.4 V', 1092, 136); wire([[1114, 144], [1114, 255], [1150, 255]], P); wire([[1360, 144], [1400, 144], [1400, 675], [1360, 675]], P, '6 V', 1370, 136);
  // main chip
  box(560, 300, 290, 440, 'ESP32-S3-WROOM-1-N16R8', ['Wi-Fi, 8 MB PSRAM', 'GPIO35-37: kept free (PSRAM)', 'GPIO0, 3, 45, 46: kept free (boot)', `USB-C: GPIO${G('USB_DM')} D-, GPIO${G('USB_DP')} D+`, `Camera-on LED: GPIO${G('STREAM_LED')} + 330 ohm`], '#dcebf2'); wire([[1150, 275], [1000, 275], [1000, 330], [850, 330]], P, '3.3 V', 1010, 268);
  // I2C parts
  H.i2c.forEach((d, i) => { const y = 290 + i * 78; box(40, y - 78, 250, 66, d.part, [`I2C ${d.address}`], '#e3f1f6'); wire([[290, y - 45], [410, y - 45], [410, 440], [560, 440]], D); }); text(425, 414, `SDA GPIO${G('I2C_SDA')}`, `font-size="13" fill="${D}" font-weight="600"`); text(425, 432, `SCL GPIO${G('I2C_SCL')}`, `font-size="13" fill="${D}" font-weight="600"`); text(425, 460, '4.7k pull-ups to 3.3 V', `font-size="13" fill="${D}"`);
  // camera
  box(40, 640, 330, 140, 'OV2640 camera', [`XCLK ${G('CAM_XCLK')}  SDA ${G('CAM_SIOD')}  SCL ${G('CAM_SIOC')}`, `VSYNC ${G('CAM_VSYNC')}  HREF ${G('CAM_HREF')}  PCLK ${G('CAM_PCLK')}`, `D0-D3: ${['Y2', 'Y3', 'Y4', 'Y5'].map(k => G('CAM_' + k)).join(', ')}`, `D4-D7: ${['Y6', 'Y7', 'Y8', 'Y9'].map(k => G('CAM_' + k)).join(', ')}`], '#ddf0e4'); wire([[370, 700], [560, 700]], S, '14 GPIO lines', 415, 692);
  // servos
  box(960, 380, 250, 96, 'PCA9685 servo driver', ['I2C 0x40', `Off switch (OE): GPIO${G('SERVO_OE')}`], '#e3f1f6'); wire([[850, 428], [960, 428]], D, 'I2C + OE', 868, 420); wire([[1400, 400], [1210, 400]], P); box(960, 500, 250, 74, '12 leg servos, 1 petal servo', ['Channels 0-11 legs, 12 petals'], '#eef0ee'); wire([[1085, 476], [1085, 500]], INK);
  // audio
  box(960, 610, 150, 96, 'MAX98357A', [`BCLK ${G('SPK_BCLK')}  LRC ${G('SPK_LRC')}`, `DIN ${G('SPK_DIN')}`], '#ebe2f7'); wire([[850, 650], [960, 650]], A, 'Speaker', 868, 642); wire([[1150, 675], [1110, 675]], P); box(960, 725, 230, 74, 'ICS-43434 microphone', [`SCK ${G('MIC_SCK')}  WS ${G('MIC_WS')}  SD ${G('MIC_SD')}`], '#ebe2f7'); wire([[850, 715], [905, 715], [905, 762], [960, 762]], A, 'Mic', 868, 707);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 830" font-family="Segoe UI, Helvetica, Arial, sans-serif" fill="${INK}"><rect width="1440" height="830" fill="#fff"/>${out.join('\n')}</svg>\n`;
}
if (process.argv[1]?.endsWith('hardware.mjs')) {
  const r = check(); if (r.bad.length) { console.error(r.bad.join('\n')); process.exit(1); }
  const q = s => `"${String(s).replace(/"/g, '""')}"`; writeFileSync(at('hardware/connections.csv'), 'Type,Name,Pin or address,Connects to\n' + [...H.gpio.map(g => ['GPIO', g.name, g.pin, g.to]), ...H.i2c.map(d => ['I2C', d.part, d.address, d.note]), ...H.servos.map((s, i) => ['Servo', s, 'channel ' + i, 'PCA9685']), ...H.power.map(p => ['Power', p.from, '', `${p.to}. ${p.why}`])].map(l => l.map(q).join()).join('\n') + '\n');
  writeFileSync(at('firmware/include/pins.h'), `// Made by tools/hardware.mjs from hardware/connections.json. Do not edit by hand.\n#pragma once\n${H.gpio.filter(g => !g.name.startsWith('USB')).map(g => `constexpr int PIN_${g.name} = ${g.pin};`).join('\n')}\n${H.i2c.map(d => `constexpr uint8_t ADDR_${d.part.split(' ')[0]} = ${d.address};`).join('\n')}\n`);
  writeFileSync(at('docs/circuit.svg'), drawing()); console.log(`Wiring is consistent. ${H.gpio.length} GPIO pins, ${H.i2c.length} I2C parts. Walking needs about ${r.walkingAmps.toFixed(1)} A; all servos stalled at once would need ${r.allStalled.toFixed(1)} A.`);
}
