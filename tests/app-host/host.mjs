// A stand-in chat host for the in-chat cards, built on the MCP Apps SDK's own
// host bridge (AppBridge). It connects to the MCP endpoint as a real client,
// reads the ui:// resource, draws it in a sandboxed iframe under the content
// policy the resource asks for, and records what the cards ask of the host.
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client'
import {
  AppBridge,
  PostMessageTransport,
} from '@modelcontextprotocol/ext-apps/app-bridge'
const q = new URLSearchParams(location.search)
const theme = q.get('theme') || 'dark'
const args = JSON.parse(q.get('args') || '{"ids":["ocean-waves"]}')
document.documentElement.dataset.theme = theme
const log = (window.hostLog = [])
const note = (kind, detail) => {
  log.push({ kind, detail })
  const li = document.createElement('li')
  li.textContent = kind + ': ' + JSON.stringify(detail).slice(0, 400)
  document.getElementById('log').append(li)
}
const client = new Client(
  { name: 'blueprintbin-test-host', version: '1.0.0' },
  {
    capabilities: {
      extensions: {
        'io.modelcontextprotocol/ui': {
          mimeTypes: ['text/html;profile=mcp-app'],
        },
      },
    },
  },
)
await client.connect(
  new StreamableHTTPClientTransport(new URL('/mcp', location.href), {
    requestInit: q.get('token')
      ? { headers: { Authorization: 'Bearer ' + q.get('token') } }
      : {},
  }),
)
const { tools } = await client.listTools()
const tool = tools.find((t) => t.name === 'show_techniques')
const uri = tool._meta.ui.resourceUri
const page = (await client.readResource({ uri })).contents[0]
window.hostView = { uri, mimeType: page.mimeType, meta: page._meta }
const csp = page._meta?.ui?.csp || {}
const from = (list) => (list || []).join(' ')
// What a host enforces: nothing from anywhere the resource did not name.
const policy =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: " +
  from(csp.resourceDomains) +
  '; font-src ' +
  (from(csp.resourceDomains) || "'none'") +
  '; connect-src ' +
  (from(csp.connectDomains) || "'none'")
const frame = document.getElementById('view')
const bridge = new AppBridge(
  client,
  { name: 'blueprintbin-test-host', version: '1.0.0' },
  {
    openLinks: {},
    serverTools: {},
    logging: {},
    ...(q.get('bare')
      ? {}
      : { message: { text: {} }, updateModelContext: { text: {} } }),
  },
  {
    hostContext: {
      theme,
      ...(q.get('named')
        ? {
            styles: {
              variables: {
                '--color-background-primary': getComputedStyle(
                  document.documentElement,
                ).getPropertyValue('--bg'),
              },
            },
          }
        : {}),
      displayMode: 'inline',
      availableDisplayModes: ['inline', 'fullscreen'],
      containerDimensions: { maxHeight: 5000 },
      platform: 'web',
    },
  },
)
bridge.onsizechange = ({ height }) => {
  if (height != null) frame.style.height = height + 'px'
  window.hostHeight = height
}
bridge.onmessage = async (p) => (note('message', p), {})
bridge.onopenlink = async (p) => (note('open-link', p), {})
bridge.onupdatemodelcontext = async (p) => (note('model-context', p), {})
bridge.onrequestdisplaymode = async ({ mode }) => {
  note('display-mode', mode)
  document.body.classList.toggle('full', mode === 'fullscreen')
  bridge.setHostContext({
    theme,
    displayMode: mode,
    availableDisplayModes: ['inline', 'fullscreen'],
    ...(mode === 'fullscreen'
      ? { containerDimensions: { height: innerHeight } }
      : { containerDimensions: { maxHeight: 5000 } }),
  })
  return { mode }
}
bridge.oninitialized = async () => {
  note('initialized', bridge.getAppVersion?.() || {})
  await bridge.sendToolInput({ arguments: args })
  if (q.get('slow')) await new Promise((r) => setTimeout(r, +q.get('slow')))
  const result = await client.callTool({ name: tool.name, arguments: args })
  window.hostResult = result
  await bridge.sendToolResult(result)
  note('tool-result', { cards: result.structuredContent?.cards?.length })
}
if (page._meta?.ui?.permissions?.clipboardWrite && !q.get('strict'))
  frame.allow = 'clipboard-write'
// Listen first: the page says hello the moment it is read.
await bridge.connect(
  new PostMessageTransport(frame.contentWindow, frame.contentWindow),
)
frame.srcdoc = page.text.replace(
  '<head>',
  '<head><meta http-equiv="Content-Security-Policy" content="' +
    policy +
    '" />',
)
window.hostReady = true
