import test from 'node:test'
import assert from 'node:assert/strict'
import { marked } from 'marked'
import { initializeBlueskyEmbeds, renderBlogMarkdown } from './blueskyEmbeds.js'

const url = 'https://bsky.app/profile/example.bsky.social/post/3example'

test('embeds standalone Bluesky post URLs, including multiple posts', () => {
  const second = 'https://bsky.app/profile/did:plc:abc123/post/3other?ref=share'
  const output = renderBlogMarkdown(`${url}\n\n${second}`)
  assert.equal((output.match(/class="bluesky-post-embed"/g) || []).length, 2)
  assert.match(output, /href="https:\/\/bsky\.app\/profile\/example\.bsky\.social\/post\/3example"/)
  assert.ok(output.includes(encodeURIComponent(second)))
})

test('leaves other Markdown and malformed URLs unchanged', () => {
  for (const input of [
    `A post: ${url}`,
    `[A post](${url})`,
    `\`${url}\``,
    `\`\`\`\n${url}\n\`\`\``,
    `https://bsky.app.evil.example/profile/a/post/123`,
    'https://bsky.app/profile/a',
    'http://bsky.app/profile/a/post/123',
    `${url}/extra`,
    `${url}\nmore text`
  ]) {
    assert.equal(renderBlogMarkdown(input), marked.parse(input), input)
  }
})

test('loads multiple embeds and leaves a link when a request fails', async t => {
  const original = {
    window: globalThis.window,
    document: globalThis.document,
    DOMParser: globalThis.DOMParser,
    fetch: globalThis.fetch,
    error: console.error
  }
  t.after(() => {
    Object.assign(globalThis, {
      window: original.window,
      document: original.document,
      DOMParser: original.DOMParser,
      fetch: original.fetch
    })
    console.error = original.error
  })

  const scans = []
  globalThis.window = {
    bluesky: {
      scan(element) {
        scans.push(element)
        element.iframe = {}
      }
    }
  }
  globalThis.document = {
    createElement() {
      return { dataset: {} }
    }
  }
  globalThis.DOMParser = class {
    parseFromString() {
      return {
        querySelector() {
          return { getAttribute: () => 'at://did:plc:abc123/app.bsky.feed.post/3example' }
        }
      }
    }
  }
  const errors = []
  console.error = (...args) => errors.push(args)
  globalThis.fetch = async endpoint => endpoint.searchParams.get('url').includes('broken')
    ? { ok: false, status: 404 }
    : { ok: true, json: async () => ({ html: '<blockquote></blockquote>' }) }

  const element = path => ({
    dataset: { blueskyUrl: encodeURIComponent(`https://bsky.app/profile/example.bsky.social/post/${path}`) },
    isConnected: true,
    prepend(placeholder) { this.placeholder = placeholder },
    querySelector() { return this.iframe }
  })
  const elements = [element('first'), element('second'), element('broken')]
  initializeBlueskyEmbeds({ querySelectorAll: () => elements }, new AbortController().signal)
  await new Promise(resolve => setImmediate(resolve))

  assert.equal(scans.length, 2)
  assert.equal(elements[0].placeholder.dataset.blueskyUri, 'at://did:plc:abc123/app.bsky.feed.post/3example')
  assert.equal(elements[0].iframe.title, 'Bluesky post')
  assert.equal(elements[2].placeholder, undefined)
  assert.equal(errors.length, 1)
})
