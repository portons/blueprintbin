// The www address: every request gets a permanent redirect to the bare
// address, path and query kept. It is its own small Worker because the site's
// pages are static assets, which Cloudflare serves before any Worker code runs.
export default {
  fetch(request) {
    const url = new URL(request.url)
    // Any other host would be sent back to itself.
    if (!url.hostname.startsWith('www.'))
      return new Response('Not found', { status: 404 })
    url.protocol = 'https:'
    url.hostname = url.hostname.slice(4)
    return Response.redirect(url.href, 301)
  },
}
