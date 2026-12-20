// Standard MIDI file, format 0. Times stay in beats until this boundary.
const ppq = 960;
function delta(value) {
  const bytes = [value & 127];
  while ((value >>= 7)) bytes.unshift(128 | (value & 127));
  return bytes;
}
export function midi({ bpm, beats, hits }, part = 'drums') {
  const channel = { drums: 9, bass: 0, rhythm: 1 }[part];
  const kit = part === 'drums';
  const microseconds = Math.round(60000000 / bpm);
  const track = [
    0,
    255,
    81,
    3,
    microseconds >> 16,
    (microseconds >> 8) & 255,
    microseconds & 255,
    0,
    255,
    88,
    4,
    4,
    2,
    24,
    8,
  ];
  const messages = [];
  const end = Math.round(beats * ppq);
  if (!kit) track.push(0, 0xc0 | channel, part === 'bass' ? 34 : 29);
  for (const { at, key, level, length } of hits) {
    const tick = Math.round(at * ppq);
    // Both of our snare voices are acoustic. GM 40 would select an electronic one.
    const note = kit && key === 40 ? 38 : key;
    const duration = kit ? 72 : Math.max(1, Math.round(length * ppq));
    messages.push([tick, 0x90 | channel, note, Math.max(1, Math.round(127 * level))]);
    messages.push([Math.min(end, tick + duration), 0x80 | channel, note, 0]);
  }
  let previous = 0;
  messages.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [tick, status, key, value] of messages) {
    track.push(...delta(tick - previous), status, key, value);
    previous = tick;
  }
  track.push(...delta(end - previous), 255, 47, 0);
  const header = Buffer.from('4d546864000000060000000103c04d54726b00000000', 'hex');
  header.writeUInt16BE(ppq, 12);
  header.writeUInt32BE(track.length, 18);
  return Buffer.concat([header, Buffer.from(track)]);
}
