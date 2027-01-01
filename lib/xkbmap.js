// XkbGetMap, asked for the key symbols alone. node-x11 does not bind it; this
// is written so it can move there as it is.
//
// The core keyboard map lays XKB's groups out in pairs for the first two, then
// the further levels of each, then the third and fourth groups. With an AltGr
// row in either of the first two layouts the third does not start where pairs
// would put it, so a layout past the second can only be read from here.
//
// Protocol: https://www.x.org/releases/X11R7.7/doc/kbproto/xkbproto.html#requests:Querying_and_Changing_Keyboard_Mappings

const GET_MAP = 8;
const KEY_SYMS = 1 << 1;
const GROUPS = 4;
const LEVELS = 2;

// groupInfo: how many groups the key has, and what an active group past them
// means for it
const GROUP_COUNT = 0x0f;
const OUT_OF_RANGE = 0xc0;
const CLAMP = 0x40;
const REDIRECT = 0x80;

/**
 * Fetch every key's symbols, as `{ [keycode]: [g1l1, g1l2, g2l1, ...] }`:
 * four groups of two levels, the shape `decodeKey` reads. `callback` gets
 * undefined where the server would not answer.
 */
export function getKeyGroups(X, xkb, callback) {
  X.seq_num++;
  const b = Buffer.alloc(28);
  b.writeUInt8(xkb.majorOpcode, 0);
  b.writeUInt8(GET_MAP, 1);
  b.writeUInt16LE(b.length / 4, 2);
  b.writeUInt16LE(xkb.UseCoreKbd, 4);
  // `full`: this part for every key, so the ranges after it stay zero
  b.writeUInt16LE(KEY_SYMS, 6);
  X.pack_stream.put(b);
  X.replies[X.seq_num] = [parseKeyGroups, (error, table) => callback(error ? undefined : table)];
  X.pack_stream.submit(true);
}

/** A GetMap reply, from its ninth byte on, as node-x11 hands it over. */
export function parseKeyGroups(buf) {
  if (!(buf.readUInt16LE(4) & KEY_SYMS)) return undefined;
  const firstKey = buf.readUInt8(9);
  const keys = buf.readUInt8(12);
  const table = {};
  let at = 32;
  for (let key = 0; key < keys; key++) {
    // four key type indices, then these
    const info = buf.readUInt8(at + 4);
    const width = buf.readUInt8(at + 5);
    const count = buf.readUInt16LE(at + 6);
    at += 8;
    table[firstKey + key] = pairs(buf, at, info, width, count);
    at += count * 4;
  }
  return table;
}

function pairs(buf, at, info, width, count) {
  const groups = info & GROUP_COUNT;
  const out = [];
  if (!groups) return out;
  for (let group = 0; group < GROUPS; group++) {
    const from = group < groups ? group : outOfRange(group, info, groups);
    for (let level = 0; level < LEVELS; level++) {
      const i = from * width + level;
      out.push(level < width && i < count ? buf.readUInt32LE(at + i * 4) : 0);
    }
  }
  return out;
}

/** The group a key without `group` uses instead: most wrap round. */
function outOfRange(group, info, groups) {
  if ((info & OUT_OF_RANGE) === CLAMP) return groups - 1;
  if ((info & OUT_OF_RANGE) === REDIRECT) {
    const to = (info & 0x30) >> 4;
    return to < groups ? to : 0;
  }
  return group % groups;
}
