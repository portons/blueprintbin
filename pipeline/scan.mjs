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
export const isSource = (path) =>
  (ext.test(path) ||
    (!nonSource.test(path) && /\.[a-zA-Z][\w+-]{0,17}$/.test(path))) &&
  !ignore.test(path)
// Best-effort category from any text: a path, a description, a topic list.
export const guess = (text) =>
  types.find((t) => new RegExp(t[2], 'i').test(text))?.[0] || ''
// Why a file's text is not source someone wrote, or '' when it is. Size is
// never the reason: a long file a person wrote is read like any other, in
// parts (see excerpt in lib/guide.mjs).
//   binary     bytes that are not text
//   generated  says so in its opening lines
//   minified   packed onto lines no one would write
export function unwritten(text) {
  if (text.includes('\u0000') || text.includes('\ufffd')) return 'binary'
  const lines = text.split('\n')
  if (
    /@generated\b|\bauto-?generated\b|\bautomatically generated\b|(?:^|\n)\W*(?:[\w.-]+ ){0,2}generated (?:by|from|with|file)\b|\b(?:code|file|header|source|module|bindings?) (?:(?:is|was|has been|were) )?generated (?:by|from|with)\b|\bdo not (?:edit|modify)\b|\bthis file (?:is|was) generated\b/i.test(
      lines.slice(0, 40).join('\n').slice(0, 6000),
    )
  )
    return 'generated'
  const long = lines.filter((l) => l.length > 1000)
  if (
    text.length > 3000 &&
    (text.length / lines.length > 300 ||
      long.reduce((n, l) => n + l.length, 0) > text.length / 2)
  )
    return 'minified'
  return ''
}
// every: all declarations, for cutting a file into parts. Otherwise the list
// is kept short enough to hand to a model: 40 names, and for a long file one
// more for every 40 lines, spread over the whole file so its end is on the
// map as well as its start.
export function facts({ path, text }, every = false) {
  const lines = text.split('\n')
  let names = []
  const deps = []
  const most = every ? Infinity : Math.max(40, Math.floor(lines.length / 40))
  for (const [i, line] of lines.entries()) {
    let m = line.match(
      /^\s*(?:(?:pub(?:\([^)]*\))?|async|export|default|static|public|private|protected|virtual|override|inline|unsafe|abstract|const|extern)\s+)*(?:(?:fn|func|def|fun|proc|sub|fnc|function|class|struct|enum|trait|interface|kernel|module|protocol|type)\s+([A-Za-z_]\w*)|(?:void|int|bool|float\d?|double|vec\d|[A-Z][\w:<>]+)\s+(?:\w+::)?(\w+)\s*\(|(\w+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>)/,
    )
    const fallback = line.match(
      /^\s*([a-zA-Z_]\w*)\s*::\s*(?:proc|struct|enum|\()/,
    )
    if (m || fallback)
      names.push({ name: m ? m[1] || m[2] || m[3] : fallback[1], line: i + 1 })
    let dep = line.match(
      /^\s*(?:import\s+.*?from\s+|#include\s+|use\s+|from\s+|import\s+)["'<]?([\w@.\/:-]+)/,
    )
    if (dep && deps.length < 8) deps.push(dep[1])
  }
  if (names.length > most) {
    const all = names
    names = Array.from(
      { length: most },
      (_, i) => all[Math.floor((i * all.length) / most)],
    )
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
