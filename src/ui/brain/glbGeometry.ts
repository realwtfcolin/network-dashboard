// V1.5.108: reads only the shape (positions and triangles) out of a .glb; textures, normals and UVs are left behind.
// Pure and import-free: used by the `.glb?geometry` loader in vite.config.ts and by the build's self-test.
export interface Shape { pos: Float32Array; idx: Uint32Array }

export function readGlb(bytes: Uint8Array): Shape {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a .glb file');
  const jsonLen = dv.getUint32(12, true), bin = 20 + jsonLen + 8;
  const g = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
  const prim = g.meshes[0].primitives[0];
  const at = (i: number) => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView];
    return { a, off: bin + (v.byteOffset || 0) + (a.byteOffset || 0), stride: v.byteStride || 0 };
  };
  const p = at(prim.attributes.POSITION), t = at(prim.indices);
  if (p.a.componentType !== 5126 || (t.a.componentType !== 5125 && t.a.componentType !== 5123)) throw new Error('unsupported .glb layout (compressed?)');
  const pos = new Float32Array(p.a.count * 3), idx = new Uint32Array(t.a.count), step = p.stride || 12;
  for (let i = 0; i < p.a.count; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = dv.getFloat32(p.off + i * step + k * 4, true);
  for (let i = 0; i < t.a.count; i++) idx[i] = t.a.componentType === 5125 ? dv.getUint32(t.off + i * 4, true) : dv.getUint16(t.off + i * 2, true);
  return { pos, idx };
}
