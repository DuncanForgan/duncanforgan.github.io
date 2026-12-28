import { Marked } from 'marked'

const postPath = /^\/profile\/(?:[a-zA-Z0-9.-]+|did:[a-zA-Z0-9:._-]+)\/post\/[a-zA-Z0-9_~:-][a-zA-Z0-9._~:-]*$/
const postUri = /^at:\/\/did:[a-zA-Z0-9:._-]+\/app\.bsky\.feed\.post\/[a-zA-Z0-9_~:-][a-zA-Z0-9._~:-]*$/

function blueskyPostUrl(text) {
  if (!/^https:\/\/bsky\.app\/\S+$/.test(text)) return null
  try {
    const url = new URL(text)
    if (url.origin !== 'https://bsky.app' || !postPath.test(url.pathname)) return null
    return url.href
  } catch {
    return null
  }
}

const markdown = new Marked()
markdown.use({
  renderer: {
    paragraph(token) {
      const url = blueskyPostUrl(token.text.trim())
      if (!url || token.raw.trim() !== token.text.trim()) return false
      const encoded = encodeURIComponent(url)
      const href = url.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
      return `<div class="bluesky-post-embed" data-bluesky-url="${encoded}"><a href="${href}">View post on Bluesky</a></div>\n`
    }
  }
})

export function renderBlogMarkdown(content) {
  return markdown.parse(content)
}

let widgetPromise

function loadWidget() {
  if (window.bluesky?.scan) return Promise.resolve()
  if (!widgetPromise) {
    widgetPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://embed.bsky.app/static/embed.js'
      script.async = true
      script.onload = resolve
      script.onerror = () => {
        script.remove()
        reject(new Error('Could not load the Bluesky embed script'))
      }
      document.head.appendChild(script)
    }).catch(error => {
      widgetPromise = undefined
      throw error
    })
  }
  return widgetPromise
}

export function initializeBlueskyEmbeds(container, signal) {
  for (const element of container.querySelectorAll('[data-bluesky-url]')) {
    const url = decodeURIComponent(element.dataset.blueskyUrl)
    const endpoint = new URL('https://embed.bsky.app/oembed')
    endpoint.searchParams.set('url', url)

    ;(async () => {
      try {
        const response = await fetch(endpoint, { signal })
        if (!response.ok) throw new Error(`Bluesky oEmbed returned ${response.status}`)
        const data = await response.json()
        const html = new DOMParser().parseFromString(data.html, 'text/html')
        const uri = html.querySelector('blockquote.bluesky-embed')?.getAttribute('data-bluesky-uri')
        if (!uri || !postUri.test(uri)) throw new Error('Invalid Bluesky oEmbed response')
        await loadWidget()
        if (signal.aborted || !element.isConnected) return

        const placeholder = document.createElement('blockquote')
        placeholder.dataset.blueskyUri = uri
        element.prepend(placeholder)
        window.bluesky.scan(element)
        const iframe = element.querySelector('iframe')
        if (iframe) iframe.title = 'Bluesky post'
      } catch (error) {
        if (!signal.aborted) console.error('Unable to embed Bluesky post:', error)
      }
    })()
  }
}
