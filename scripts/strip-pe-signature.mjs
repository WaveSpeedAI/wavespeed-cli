// Remove the Authenticode signature from a Windows PE file, like `signtool remove /s`.
// node.exe ships signed; injecting the SEA blob changes the file, which leaves a
// signature that no longer matches (and, after postject rewrites the sections, a
// certificate-table entry that points into .rsrc). Antivirus treats a broken
// signature as suspicious, so the copy is stripped before injection.
import fs from 'node:fs';

export function stripPeSignature(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt16LE(0) !== 0x5a4d) throw new Error(`${file}: not a PE file`);
  const pe = buf.readUInt32LE(0x3c);
  if (buf.readUInt32LE(pe) !== 0x00004550) throw new Error(`${file}: missing PE signature`);
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  if (magic !== 0x10b && magic !== 0x20b) throw new Error(`${file}: unknown optional header 0x${magic.toString(16)}`);
  const dirs = opt + (magic === 0x20b ? 112 : 96);
  if (buf.readUInt32LE(dirs - 4) <= 4) return false; // no certificate-table entry
  const entry = dirs + 4 * 8; // IMAGE_DIRECTORY_ENTRY_SECURITY
  const offset = buf.readUInt32LE(entry); // a file offset, not an RVA
  const size = buf.readUInt32LE(entry + 4);
  if (size === 0) return false;
  if (offset + size !== buf.length) {
    throw new Error(`${file}: certificate table at ${offset}+${size} is not at the end of the ${buf.length}-byte file`);
  }
  buf.writeUInt32LE(0, entry);
  buf.writeUInt32LE(0, entry + 4);
  buf.writeUInt32LE(0, opt + 64); // CheckSum; 0 is valid for executables
  fs.writeFileSync(file, buf.subarray(0, offset));
  return true;
}
