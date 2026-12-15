// Source-file filters and a cheap declaration index. Pure: runs in Node and Workers.
export const types = [
  ['Atmosphere', 'Cloud rendering', 'cloud|atmospher|sky|weather|fog|aerial'],
  [
    'Water',
    'Water rendering',
    'water|river|ocean|wave|caustic|seafoam|hydrolog',
  ],
  [
    'Terrain',
    'Terrain generation',
    'terrain|heightmap|erosion|landscape|quadtree|clipmap|elevation',
  ],
  [
    'Vegetation',
    'Vegetation',
    'grass|tree|foliage|vegetation|forest|canopy|impostor',
  ],
  [
    'Physics',
    'Vehicle dynamics',
    'suspension|tyre|tire|drivetrain|vehicle|wheel|chassis|engineforce',
  ],
  [
    'World',
    'World streaming',
    'streaming|chunk|lods?|world|voxel|tilemap|prefetch',
  ],
  [
    'Physics',
    'Physics simulation',
    'physic|integrat|rigid|collision|constraint|inertia|contact|solver',
  ],
  ['Camera', 'Camera control', 'camera|orbitcontrol|followcam|viewcontrol'],
  [
    'Rendering',
    'Lighting & reflections',
    'light|shadow|reflection|illumination|brdf|occlusion|bloom',
  ],
  [
    'Rendering',
    'Render pipeline',
    'render|shad|material|texture|mesh|wgsl|glsl|hlsl',
  ],
  ['AI', 'Pathfinding', 'navmesh|navigation|astar|pathfind|corridor|detour'],
  [
    'Gameplay',
    'Player controls',
    'input|controller|player|gamepad|keyboard|character',
  ],
  [
    'Performance',
    'Performance & testing',
    'profil|benchmark|timing|playtest|replay|capture',
  ],
  ['Audio', 'Audio', 'music|audio|sound|mixer|synth'],
  ['Animation', 'Animation', 'animat|skeleton|blendshape|keyframe|rigg'],
]
const nonSource =
  /\.(?:png|gif|bmp|tga|svg|jpeg|jpg|avif|webp|dds|ico|pdf|tiff?|exr|hdr|psd|mp\d|mpg|avi|mov|webm|wav|ogg|flac|aac|ttf|woff2?|obj|gltf|glb|fbx|blend|dae|abc|mtl|otf|md|mdx|rst|html?|css|scss|less|txt|license|json|csv|xml|log|ini|yaml|yml|toml|lock|sum|zip|gz|bin|xz|bz2|7z|a|o|dylib|so|dll|exe|lib|pdb|pyc|class|pak|jar|data|map|mat|unity|meta|db|wasm|spv|asset)$/i
const ext =
  /\.(?:jsx?|mjs|[ct]?tsx?|vue|cpp|cs|cc|c|h|hpp|glsl|hlsl|wgsl|shader|compute|frag|vert|py|java|rs|lua|gd|go|swift|zig|kt|metal|usf|odin|gml)$/i
const ignore =
  /(^|\/)(?:docs?|documentation|vendor|node_modules|target|dist|third[_-]?party|external|build|builds|generated|\.git)(\/|$)|\.min\.|\.d\.ts$/i
export const categories = [
  ...new Set(types.map((t) => t[0])),
  'Procgen',
  'Netcode',
  'Tools',
  'UI',
  'Engine',
  'Engineering',
]
// The largest file, in bytes, that is read as source. Larger ones are
// generated or bundled far more often than written, and cost a model more
// than they teach it. Whoever leaves one out says so.
export const MAX_SOURCE = 400000
export const isSource = (path) =>
  (ext.test(path) ||
    (!nonSource.test(path) && /\.[a-zA-Z][\w+-]{0,17}$/.test(path))) &&
  !ignore.test(path)
// Best-effort category from any text: a path, a description, a topic list.
export const guess = (text) =>
  types.find((t) => new RegExp(t[2], 'i').test(text))?.[0] || ''
export function facts({ path, text }) {
  const lines = text.split('\n')
  const names = [],
    deps = []
  for (const [i, line] of lines.entries()) {
    let m = line.match(
      /^\s*(?:(?:pub(?:\([^)]*\))?|async|export|default|static|public|private|protected|virtual|override|inline|unsafe|abstract|const|extern)\s+)*(?:(?:fn|func|def|fun|proc|sub|fnc|function|class|struct|enum|trait|interface|kernel|module|protocol|type)\s+([A-Za-z_]\w*)|(?:void|int|bool|float\d?|double|vec\d|[A-Z][\w:<>]+)\s+(?:\w+::)?(\w+)\s*\(|(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>)/,
    )
    const fallback = line.match(
      /^\s*([a-zA-Z_]\w*)\s*::\s*(?:proc|struct|enum|\()/,
    )
    if ((m || fallback) && names.length < 40)
      names.push({ name: m ? m[1] || m[2] || m[3] : fallback[1], line: i + 1 })
    let dep = line.match(
      /^\s*(?:import\s+.*?from\s+|#include\s+|use\s+|from\s+|import\s+)["'<]?([\w@.\/:-]+)/,
    )
    if (dep && deps.length < 8) deps.push(dep[1])
  }
  return { path, names, deps, lines: lines.length }
}
// A readable stack label from file names: ['a.frag', 'b.c'] → 'GLSL / C'.
const languages = {
  frag: 'GLSL',
  vert: 'GLSL',
  glsl: 'GLSL',
  comp: 'GLSL',
  wgsl: 'WGSL',
  hlsl: 'HLSL',
  usf: 'HLSL',
  shader: 'ShaderLab',
  compute: 'HLSL',
  metal: 'Metal',
  gdshader: 'Godot shader',
  gd: 'GDScript',
  c: 'C',
  h: 'C',
  cpp: 'C++',
  cc: 'C++',
  hpp: 'C++',
  cs: 'C#',
  rs: 'Rust',
  ts: 'TypeScript',
  tsx: 'TypeScript',
  js: 'JavaScript',
  mjs: 'JavaScript',
  jsx: 'JavaScript',
  py: 'Python',
  go: 'Go',
  zig: 'Zig',
  lua: 'Lua',
  swift: 'Swift',
  kt: 'Kotlin',
  java: 'Java',
  odin: 'Odin',
  gml: 'GML',
  vue: 'Vue',
}
export const stackOf = (paths) =>
  [
    ...new Set(
      paths.map((p) => {
        const x = p.split('.').at(-1).toLowerCase()
        return languages[x] || x.toUpperCase()
      }),
    ),
  ].join(' / ')
