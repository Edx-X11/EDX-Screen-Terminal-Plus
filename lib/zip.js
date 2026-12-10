'use strict';
// Minimal ZIP support, no dependencies:
//  - read one small file out of a .jar (plugin.yml, version.json)
//  - write zips as a stream (folder downloads, backups), with ZIP64 for big worlds.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CRC_TABLE = (function () {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf, prev) {
  let c = prev === undefined ? -1 : ~prev;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

// ---------------------------------------------------------------- reading
function readEntry(zipFile, wanted, maxBytes) {
  const fd = fs.openSync(zipFile, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const tailLen = Math.min(size, 65557);
    const tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, size - tailLen);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return null;
    const count = tail.readUInt16LE(eocd + 10);
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (cdSize > 64 * 1024 * 1024) return null;
    const cd = Buffer.alloc(cdSize);
    fs.readSync(fd, cd, 0, cdSize, cdOffset);
    const names = Array.isArray(wanted) ? wanted : [wanted];
    let p = 0;
    for (let i = 0; i < count && p + 46 <= cd.length; i++) {
      if (cd.readUInt32LE(p) !== 0x02014b50) break;
      const method = cd.readUInt16LE(p + 10);
      const compSize = cd.readUInt32LE(p + 20);
      const rawSize = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      const localOffset = cd.readUInt32LE(p + 42);
      const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
      p += 46 + nameLen + extraLen + commentLen;
      if (names.indexOf(name) < 0) continue;
      if (rawSize > (maxBytes || 2 * 1024 * 1024) || compSize > 64 * 1024 * 1024) return null;
      const lh = Buffer.alloc(30);
      fs.readSync(fd, lh, 0, 30, localOffset);
      if (lh.readUInt32LE(0) !== 0x04034b50) return null;
      const dataStart = localOffset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
      const data = Buffer.alloc(compSize);
      fs.readSync(fd, data, 0, compSize, dataStart);
      if (method === 0) return { name: name, data: data };
      if (method === 8) return { name: name, data: zlib.inflateRawSync(data, { maxOutputLength: (maxBytes || 2 * 1024 * 1024) + 1 }) };
      return null;
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

// ---------------------------------------------------------------- writing
// Writes entries to `out` (a writable stream). Uses data descriptors so files are
// streamed, never fully loaded, and ZIP64 records when anything passes 4 GB.
class ZipWriter {
  constructor(out) {
    this.out = out;
    this.offset = 0;
    this.entries = [];
  }

  write(buf) {
    this.offset += buf.length;
    const out = this.out;
    if (out.write(buf)) return Promise.resolve();
    return new Promise(function (resolve) { out.once('drain', resolve); });
  }

  async addFile(name, file, mtime) {
    const st = fs.statSync(file);
    const store = /\.(zip|jar|gz|png|jpg|mca|mcc|7z|rar|ogg|mp3|mp4)$/i.test(name) || st.size > 512 * 1024 * 1024;
    await this.addStream(name, fs.createReadStream(file), mtime || st.mtime, store);
  }

  async addBuffer(name, buf, mtime) {
    const { Readable } = require('stream');
    const s = new Readable({ read: function () { this.push(buf); this.push(null); } });
    await this.addStream(name, s, mtime || new Date(), false);
  }

  async addDir(name, mtime) {
    await this.header(name.replace(/\/?$/, '/'), mtime || new Date(), 0, true);
    const e = this.entries[this.entries.length - 1];
    e.crc = 0; e.compSize = 0; e.size = 0;
    await this.descriptor(e);
  }

  async header(name, mtime, method, isDir) {
    const nameBuf = Buffer.from(name.replace(/\\/g, '/'), 'utf8');
    const d = dosTime(mtime);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(45, 4);                 // version needed (ZIP64-capable)
    h.writeUInt16LE(0x0808, 6);             // bit 3 data descriptor + bit 11 UTF-8
    h.writeUInt16LE(method, 8);
    h.writeUInt16LE(d.time, 10);
    h.writeUInt16LE(d.date, 12);
    // crc/sizes are zero here; they follow in the data descriptor
    h.writeUInt16LE(nameBuf.length, 26);
    const entry = { nameBuf: nameBuf, method: method, time: d.time, date: d.date, offset: this.offset, isDir: !!isDir };
    this.entries.push(entry);
    await this.write(Buffer.concat([h, nameBuf]));
  }

  async addStream(name, input, mtime, store) {
    const method = store ? 0 : 8;
    await this.header(name, mtime, method, false);
    const entry = this.entries[this.entries.length - 1];
    let crc = 0;
    let size = 0;
    let compSize = 0;
    const self = this;
    await new Promise(function (resolve, reject) {
      let source = input;
      input.on('data', function (c) { crc = crc32(c, crc); size += c.length; });
      input.on('error', reject);
      if (!store) {
        const def = zlib.createDeflateRaw({ level: 6 });
        input.pipe(def);
        source = def;
        def.on('error', reject);
      }
      let pending = Promise.resolve();
      source.on('data', function (c) {
        compSize += c.length;
        source.pause();
        pending = pending.then(function () { return self.write(c); }).then(function () { source.resume(); }, reject);
      });
      source.on('end', function () { pending.then(resolve, reject); });
    });
    entry.crc = crc; entry.size = size; entry.compSize = compSize;
    await this.descriptor(entry);
  }

  async descriptor(e) {
    const zip64 = e.size >= 0xffffffff || e.compSize >= 0xffffffff;
    e.zip64Sizes = zip64;
    const b = Buffer.alloc(zip64 ? 24 : 16);
    b.writeUInt32LE(0x08074b50, 0);
    b.writeUInt32LE(e.crc >>> 0, 4);
    if (zip64) { writeU64(b, e.compSize, 8); writeU64(b, e.size, 16); }
    else { b.writeUInt32LE(e.compSize, 8); b.writeUInt32LE(e.size, 12); }
    await this.write(b);
  }

  async finish() {
    const cdStart = this.offset;
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i];
      const needs64 = e.size >= 0xffffffff || e.compSize >= 0xffffffff || e.offset >= 0xffffffff;
      let extra = Buffer.alloc(0);
      if (needs64) {
        extra = Buffer.alloc(28);
        extra.writeUInt16LE(0x0001, 0);
        extra.writeUInt16LE(24, 2);
        writeU64(extra, e.size, 4);
        writeU64(extra, e.compSize, 12);
        writeU64(extra, e.offset, 20);
      }
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(0x0300 | 45, 4);      // made by Unix (keeps modes simple), v4.5
      h.writeUInt16LE(45, 6);
      h.writeUInt16LE(0x0808, 8);
      h.writeUInt16LE(e.method, 10);
      h.writeUInt16LE(e.time, 12);
      h.writeUInt16LE(e.date, 14);
      h.writeUInt32LE(e.crc >>> 0, 16);
      h.writeUInt32LE(needs64 ? 0xffffffff : e.compSize, 20);
      h.writeUInt32LE(needs64 ? 0xffffffff : e.size, 24);
      h.writeUInt16LE(e.nameBuf.length, 28);
      h.writeUInt16LE(extra.length, 30);
      h.writeUInt32LE(e.isDir ? ((0o40755 << 16) | 0x10) >>> 0 : (0o100644 << 16) >>> 0, 38);
      h.writeUInt32LE(needs64 ? 0xffffffff : e.offset, 42);
      await this.write(Buffer.concat([h, e.nameBuf, extra]));
    }
    const cdSize = this.offset - cdStart;
    const count = this.entries.length;
    if (count >= 0xffff || cdStart >= 0xffffffff || cdSize >= 0xffffffff) {
      const z64Start = this.offset;
      const z = Buffer.alloc(56);
      z.writeUInt32LE(0x06064b50, 0);
      writeU64(z, 44, 4);
      z.writeUInt16LE(45, 12);
      z.writeUInt16LE(45, 14);
      writeU64(z, count, 24);
      writeU64(z, count, 32);
      writeU64(z, cdSize, 40);
      writeU64(z, cdStart, 48);
      const loc = Buffer.alloc(20);
      loc.writeUInt32LE(0x07064b50, 0);
      writeU64(loc, z64Start, 8);
      loc.writeUInt32LE(1, 16);
      await this.write(Buffer.concat([z, loc]));
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(Math.min(count, 0xffff), 8);
    end.writeUInt16LE(Math.min(count, 0xffff), 10);
    end.writeUInt32LE(Math.min(cdSize, 0xffffffff), 12);
    end.writeUInt32LE(Math.min(cdStart, 0xffffffff), 16);
    await this.write(end);
    const out = this.out;
    await new Promise(function (resolve) { out.end(resolve); });
  }
}

function writeU64(buf, value, at) {
  buf.writeUInt32LE(value % 0x100000000, at);
  buf.writeUInt32LE(Math.floor(value / 0x100000000), at + 4);
}

function dosTime(d) {
  d = d instanceof Date ? d : new Date(d);
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  };
}

// Adds a whole folder. `skip(relPath, isDir)` returns true to leave something out.
async function addFolder(writer, root, prefix, skip) {
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    let names;
    try { names = fs.readdirSync(path.join(root, rel)); } catch (e) { continue; }
    names.sort();
    for (let i = 0; i < names.length; i++) {
      const childRel = rel ? rel + '/' + names[i] : names[i];
      const full = path.join(root, childRel);
      let st;
      try { st = fs.lstatSync(full); } catch (e) { continue; }
      if (st.isSymbolicLink()) continue;
      if (skip && skip(childRel, st.isDirectory())) continue;
      if (st.isDirectory()) {
        await writer.addDir(prefix + childRel, st.mtime);
        stack.push(childRel);
      } else if (st.isFile()) {
        try { await writer.addFile(prefix + childRel, full, st.mtime); } catch (e) {
          // A file locked by the running server (session.lock on Windows) is skipped.
          if (e.code !== 'EBUSY' && e.code !== 'EPERM' && e.code !== 'EACCES') throw e;
        }
      }
    }
  }
}

module.exports = { readEntry: readEntry, ZipWriter: ZipWriter, addFolder: addFolder, crc32: crc32 };
