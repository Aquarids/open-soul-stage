export function referenceRequest(text, reference) {
  function field(value, binary = false) {
    const data = Buffer.from(value);
    const header = Buffer.alloc(5);
    header[0] = binary ? 0xc6 : 0xdb;
    header.writeUInt32BE(data.length, 1);
    return Buffer.concat([header, data]);
  }
  return Buffer.concat([
    Buffer.from([0x83]),
    field("text"),
    field(text),
    field("format"),
    field("wav"),
    field("references"),
    Buffer.from([0x91, 0x82]),
    field("audio"),
    field(reference.audio, true),
    field("text"),
    field(reference.transcript),
  ]);
}
