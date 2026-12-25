# Signature check, 2026-12-25

For each repository from today's leads: what the project says it is about, and
whether the thing its author is known for got a guide. "Failed" means a draft
was written and did not pass the audit. "Queued" means the map stage named the
part and it was never drafted, because only the best two parts of each
repository were drafted. "Unseen" means the map stage never named it; it reads
the 36 most telling files, so in a large repository the signature work can fall
outside that cut, as it did for Onyro/onyro-tools.

83 repositories: 41 covered, 25 signature missed, 15 partly missed, 2 with
nothing to write.

## Signature missed (25)

No guide at all:

| Repository                         | What it says it is                                                                          | What happened                                                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3merillon/mote                     | Whole worlds as Gaussian splats made straight from a density field, no training, no sorting | Failed: untrained splats from density field, density brick octree. Queued: sortless splat rasterization                                            |
| AdamJSturrock/AstrobotanyJS        | A seed goes in and an alien plant comes out, 421 families                                   | Failed: living-plant vertex shader, growth animation. The seed-to-species generator itself is queued at a low rating and mostly unseen (404 files) |
| dunkean/magna-urbis                | Procedural regions and cities, 115 urban cultures, streets to roofs                         | Failed: street graph with parcels, vector rivers. Buildings and cultures unseen (4085 files)                                                       |
| hxtnv/citygen                      | Procedural towns from one seed: streets, junctions, lots, lane markings                     | Failed: street growth, junction meshing. Queued: lot filling, lane graph                                                                           |
| loktar00/sprite-stack-engine       | A sprite-stacking renderer in plain WebGL2                                                  | Failed: the sprite stacking renderer itself                                                                                                        |
| matthewthedude/rallybench          | One rally stage with its own renderer and car physics                                       | Failed: windscreen droplets, synthesised car sound. Queued: the four-wheel car model, dent field                                                   |
| ovidiuvio/worldsmith               | Procedural planets, 101 kinds of world                                                      | Failed: planet baking, nebula skies. Queued: black hole lensing                                                                                    |
| rhinoc/xprite-phase                | 2.5D geometry and phase-field weathering for pixel art                                      | Failed: both                                                                                                                                       |
| SamG-Coder/SmartImposter           | Ray-traced forests where every distant plant is a parallax octahedral impostor              | Failed: the impostors, forest succession                                                                                                           |
| joonspk-research/generative_agents | Generative agents: memory, reflection and planning for simulated people                     | Unseen: the map stage read 8 files and found nothing; the persona modules were outside its view                                                    |

Has guides, but not for the signature:

| Repository                                 | What it says it is                                                         | Guides we wrote                     | What is missing                                                    |
| ------------------------------------------ | -------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------ |
| Auburn/FastNoise2                          | SIMD node-graph noise                                                      | Domain warping                      | Failed: the SIMD node graph                                        |
| debuffjp/spryte                            | Very fast 2D renderer                                                      | Shared GL context embedding         | Failed: the instanced sprite batching that makes it fast           |
| dmitrykurash/vhs-productions               | Analogue video filters built as models of the machine                      | Video scan processor                | Failed: the VHS tape deck model. Queued: CRT tube model            |
| fungos/cr                                  | Hot reload for C in one header                                             | Static state transfer               | Queued: the hot reload itself. Failed: crash rollback              |
| isaac-mason/navcat                         | Navigation mesh construction and querying                                  | Primitive voxelization              | Failed: the navmesh pipeline. Queued: crowd, pathfinding           |
| kenjinp/hello-terrain                      | Variable LOD terrain for earth-scale worlds                                | GPU terrain readback                | Failed: the quadtree LOD                                           |
| lampmaker/ShadyTracer                      | A path tracer in real photometric units                                    | Caustic photon mapping, CAD fitting | Queued: the photometric path tracer, spectral transport            |
| mrdav30/FixedMathSharp                     | Deterministic Q32.32 fixed-point math                                      | Curved contact, exact intersection  | Queued: the fixed-point math itself                                |
| OndrejNepozitek/Edgar-DotNet               | Graph-based procedural layout generator                                    | Room configuration spaces           | Failed: the generator (chains plus simulated annealing)            |
| pmndrs/klipp                               | Camera toolkit that picks the right shot and blends                        | Camera collision                    | Queued: priority camera blending. Failed: subject framing          |
| serdarozturk/three-drape                   | Cloth on a learned solver (NeDO)                                           | Contact truncation                  | Failed: the neural solver                                          |
| takram-design-engineering/three-geospatial | Atmosphere and clouds for geospatial three.js                              | Epipolar light shafts               | Failed: clouds. Queued: atmosphere with aerial perspective         |
| Themaister/Granite                         | Vulkan renderer; its README names the render graph as the interesting part | Clustered shading                   | Failed: the render graph                                           |
| TokisanGames/Terrain3D                     | Editable clipmap terrain for Godot                                         | Texture splatting                   | Failed: the clipmap LOD                                            |
| VictorZakharov/threejs-nanites             | A million trees through a Nanite-style cluster LOD                         | Software rasterization              | Failed: the cluster DAG with foliage. Queued: relit impostor atlas |

## Partly missed (15)

The signature has a guide, but a part that is unusual and the author's own does not.

| Repository                        | Covered                              | Still open                                                                                                    |
| --------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| 00vchannel/00GameDevs-VFX-Library | Ground fog                           | 102 effects, one guide. Failed: textureless fire. Queued: lightning bolts, swing trails, seekable fireworks   |
| EclipsingLines/GodotSynth         | Pattern notation, physical modelling | Queued: the virtual analog oscillators, formant voices, cue-driven music                                      |
| felixpy/tailfin                   | Map tile streaming                   | Failed: clouds. Queued: engine sound, windshield rain. Flight model unseen (527 files)                        |
| gokayfem/glsl-studies             | Feathers, SDF foliage wind           | 1000 studies, two guides. Queued: opal shading, coral SDF growth, succession scatter. Most collections unseen |
| iamgatz/Bone-2D                   | Auto-meshing, bone physics           | Queued: skeleton inferred from painted layers                                                                 |
| koerye/foliage-mass-prototype     | Bark sculpting                       | Failed: growth morph rig. Queued: the tree generator, branch collar welding, crop staging                     |
| nem0/LumixEngine                  | Fiber job system                     | Failed: particle bytecode VM                                                                                  |
| NicoZweifel/bevy_feronia          | Wind bending, paged wind             | Queued: the scattering itself (layers with avoidance, chunk LOD)                                              |
| nvpro-samples/vk_lod_clusters     | GPU allocator, streaming             | Queued: the cluster LOD traversal, BLAS sharing                                                               |
| opopina/fashioncraft              | Cloth self-contact                   | Failed: vertex block descent solve. Queued: sewing pattern triangulation                                      |
| rornic/ochre                      | Storm cells                          | Failed: world map. Queued: voxel LOD rings, trodden paths                                                     |
| SamG-Coder/hearth-and-levy        | Voxel ray traversal                  | Failed: recipe-driven trees                                                                                   |
| software-mansion/typegpu-kit      | Area lights                          | Failed: FFT ocean. Queued: streamed splats, splat collision                                                   |
| sparkjsdev/spark                  | Splat sorting, splat LOD             | Queued: LOD tree building, SDF splat editing                                                                  |
| zeux/meshoptimizer                | Simplifier, meshlets                 | Queued: cluster LOD DAG, vertex and index codecs                                                              |

## Covered (41)

agargaro/instanced-mesh, AnisB/large_cbt, antzGames/Godot-Compatibility-Decal-Node,
apekshik/three-nanite, avianphysics/avian, braedonsaunders/voidstrike,
cgerikj/binary-greedy-meshing, cobanov/pixelart-gaussiansplat,
danieljan-design/noxe-pixel-engine, DanilKhmyrov/godot-active-ragdoll,
dgreenheck/ez-tree, directed-games/directed-ocean,
ebruneton/precomputed_atmospheric_scattering, EricLengyel/Slug,
ForgottenHistory/Archon-Engine, FrogCosmonaut/cosmo_tree_gen,
gamesmiths-guild/forge-godot, Garume/MeatMotion, giusdp/bevy_talks,
gschup/bevy_ggrs, guzhezao/sandcove, HeatXD/GekkoNet, hh-hang/spark-shadow,
holtsetio/flow, ig-shadow-walker/openClothSim, JimmyLefevre/kb,
KilledByAPixel/ZzFX, madmanbros/godot-pixel-beach-water, mas-bandwidth/netcode,
mas-bandwidth/reliable, opencodepers/openember, orangeduck/Spring-It-On,
owenyuwono/poseidon, pmndrs/upscaler, SamG-Coder/iso-native, Scthe/nanite-webgpu,
sebh/UnrealEngineSkyAtmosphere, tr-nc/re-flora, trecs/trecs, turol/smaaDemo,
YarnSpinnerTool/YarnSpinner.

Onyro/onyro-tools is not one of the 83; its growth guides are being written separately.

One thing to decide about a covered repository: Garume/MeatMotion's README now
opens with an apology that its benchmark figures were hacked and asks people not
to use it. Our guide (data-oriented tween batching) describes the mechanism and
repeats no speed claim, but it may be better taken down.

## Nothing to write (2)

- EugenyN/BehaviorTrees: a textbook behaviour tree with a WinForms editor.
- vitaminclaude/voidstruck: the game is one HTML file; the map stage found no readable source.

## What happens next

1. Map again, with hints taken from each README, the repositories where the signature was unseen: AstrobotanyJS, magna-urbis, generative_agents, glsl-studies, tailfin, rallybench.
2. Retry the failed signature drafts, fixing or dropping the one contradicted claim where that is all that failed.
3. Draft the queued signature parts, then the other queued new techniques rated 7 or higher.
