# Static HTTP caching and video seeking

The Node server and local preview apply these rules when they serve a
file. Request loaders, actions, APIs and redirects retain their own headers.
A custom 404 stays a 404 even when the visitor sends a validator or a range.
The Vite development server keeps its existing cache policy.

| Resource | Cache-Control |
| --- | --- |
| `/_kiem/client-<hash>.js`, `/_kiem/motion-<hash>.css`, `/_kiem/tailwind-<hash>.css` | `public, max-age=31536000, immutable` |
| HTML, public files, fixed names such as `/_kiem/tailwind.css`, other static output | `no-cache` |

The fingerprint is exactly twelve lowercase hexadecimal characters. Only
the matching file at its reserved path gets the one-year lifetime. Keep
previously referenced assets available when switching deployments. A cache
can store a `no-cache` response and must revalidate it before reuse.

## Revalidation

For a successful static GET or HEAD, Kiem sends an ETag, Last-Modified,
Accept-Ranges and the full Content-Length. A matching If-None-Match returns
304 with no body. A weak tag, a matching tag in a list or `*` also works.
If-Modified-Since applies only when If-None-Match is absent. If-Match and
If-Unmodified-Since are checked first and a failed precondition returns 412.

Fingerprint URLs identify generated revisions. For other files Kiem derives
an opaque tag from filesystem identity, size, modification and change times.
This avoids hashing video contents at request time. Replace built output
atomically. In-place changes on a filesystem with coarse timestamps can
defeat metadata-based validation. HTTP dates have one-second precision.
Prefer an ETag for resuming downloads, especially across rapid updates.

## Single byte ranges

A GET with `Range: bytes=0-9` requests ten bytes. Kiem seeks to the start
offset and streams through the inclusive end. A 206 response reports the
selected length and a Content-Range such as `bytes 0-9/16`. For the same
16-byte file, `bytes=10-` returns the last six bytes and `bytes=-3` the
last three. A requested end past the file is clipped.

- An unsatisfiable range, reversed offsets or a zero-byte suffix returns
  416 with `Content-Range: bytes */16`. For an empty file the total is zero.
- Kiem ignores malformed syntax, other units and multiple ranges and sends
  the ordinary full response. HEAD ignores Range and omits the body.
- If-Range requires the current strong ETag or the exact Last-Modified date.
  A stale or weak validator requests a fresh full response. Standard
  preconditions take precedence over Range.

## Cloudflare and compression

Kiem leaves static cache policy to the hosting service on Cloudflare. The
adapter emits no generated cache rules or Worker header overrides. A site
with custom edge policies can supply its own `public/_headers` or configure
the account. Preserve the distinction between fingerprinted URLs and
mutable pages. Verify both asset and Worker routes on the deployed host.
Local Node preview cannot establish the behavior of a remote cache.

Configure gzip or Brotli at the reverse proxy or CDN. Kiem serves identity
bytes. Keep byte ranges consistent with the chosen representation, vary
negotiated responses on Accept-Encoding and use distinct strong validators
for transformed bytes. Avoid recompressing video or changing a partial
response's bytes after Kiem sets its range and length.

## Verify locally

Run the [HTTP fixture](../test/http-cache.test.mjs) from a checkout with
dependencies installed. It exercises a generated Node server entry and
preview's static file server over loopback, comparing actual headers and
binary bodies. A separate local check on Linux with Node 22.18.0 and
24.24.0 requested the last four bytes of a 4,294,967,333-byte sparse file.
Both servers returned the exact marker bytes with status 206 and
`Content-Range: bytes 4294967329-4294967332/4294967333`.

```sh
npm run build:framework
node --test test/http-cache.test.mjs test/http.test.mjs
```

With a local server serving `/movie.mp4`, copy the quoted ETag from the
first response into `ETAG`. Check the first ten bytes and revalidate the
file. Substitute your server's port if needed.

```sh
curl -I http://127.0.0.1:3000/movie.mp4
curl -sS -D - -H 'Range: bytes=0-9' -o first-ten.bin http://127.0.0.1:3000/movie.mp4
curl -i -H "If-None-Match: $ETAG" http://127.0.0.1:3000/movie.mp4
```
