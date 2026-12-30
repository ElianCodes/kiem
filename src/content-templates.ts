// The CLI writes these as ordinary editable .kiem files. The framework never
// regenerates a template during a build or after a user has changed it.
function page(body: string, head = '') {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ meta.title }}</title>
    <meta data-if="meta.description" name="description" data-bind-content="meta.description">
    <meta data-if="meta.noindex" name="robots" content="noindex">
    <link data-if="meta.canonical" rel="canonical" data-bind-href="meta.canonical">
    <meta data-if="meta.socialImage" property="og:image" data-bind-content="meta.socialImage">${head}
    <script type="application/ld+json" data-if="meta.graph" data-json="meta.graph"></script>
    <link data-if="meta.rss" rel="alternate" type="application/rss+xml" data-bind-href="meta.rss">
  </head>
  <body>
    <main>
${body}
    </main>
  </body>
</html>
`
}

const pager = `      <a data-if="previous" rel="prev" data-bind-href="previous.href">{{ previous.title }}</a>
      <a data-if="next" rel="next" data-bind-href="next.href">{{ next.title }}</a>`
const posts = `      <article data-each="post of posts">
        <h2><a data-bind-href="post.href">{{ post.title }}</a></h2>
        <time data-bind-datetime="post.date">{{ post.dateLabel }}</time>
        <p>{{ post.summary }}</p>
      </article>`

export const contentTemplates = {
  'blog/index.kiem': page(`      <h1>{{ meta.title }}</h1>
      <p data-if="empty">No articles yet.</p>
${posts}
      <nav data-if="pagination" aria-label="More posts">
        <a data-if="pagination.previous" rel="prev" data-bind-href="pagination.previous">Newer posts</a>
        <a data-if="pagination.next" rel="next" data-bind-href="pagination.next">Older posts</a>
      </nav>`),
  'blog/[slug].kiem': page(`      <article>
        <h1>{{ post.title }}</h1>
        <time data-bind-datetime="post.date">{{ post.dateLabel }}</time>
        <a data-each="tag of post.tags" data-if="tag.href" rel="tag" data-bind-href="tag.href">{{ tag.label }}</a>
        <div data-markdown="post.body" />
      </article>
${pager}`, `
    <meta data-each="field of meta.properties" data-bind-property="field.property" data-bind-content="field.content">
    <link data-if="meta.markdown" rel="alternate" type="text/markdown" data-bind-href="meta.markdown">`),
  'blog/tags/[tag].kiem': page(`      <h1>{{ tag.label }}</h1>
${posts}`),
  'docs/index.kiem': page(`      <h1>{{ meta.title }}</h1>
      <section data-each="group of navigation">
        <h2>{{ group.title }}</h2>
        <ul>
          <li data-each="topic of group.pages">
            <a data-bind-href="topic.href">{{ topic.title }}</a>
            <p>{{ topic.summary }}</p>
          </li>
        </ul>
      </section>`),
  'docs/[topic].kiem': page(`      <nav aria-label="Docs">
        <section data-each="group of navigation">
          <h2>{{ group.title }}</h2>
          <a data-each="entry of group.pages" data-bind-href="entry.href"
             data-bind-aria-current="entry.current">{{ entry.title }}</a>
        </section>
      </nav>
      <article>
        <h1>{{ page.title }}</h1>
        <nav aria-label="On this page">
          <a data-each="heading of page.headings" data-bind-href="heading.anchor">{{ heading.title }}</a>
        </nav>
        <div data-markdown="page.body" />
      </article>
${pager}`),
}
