# Local benchmark · 28 December 2026

Kiem 0.0.1-alpha (local working tree based on f13f423), Astro 7.5.2 and Void 1.12.2 with @void/react 1.12.2 and React 19.3.1. All three ran locally on macOS arm64 with Node 24.22.3. Kiem and Void used Vite 8.4.0, Astro used Vite 8.4.2.

For 500 articles and a counter with the same DOM handler, Kiem took 206 ms, Astro 468 ms and Void 397 ms. At 5,000 articles the gap narrowed. The static article shipped zero JavaScript in all three projects. These measurements cover a very small template with local data. They cannot establish a general ranking for full websites.

> The measurements predate the diagnostic changes made later the same day. With structured client errors, the shared interactive runtime measured 3,794 B raw and 1,642 B at gzip level 9 on the Kiem homepage. Syntax highlighting renders as HTML and CSS. The static guide still ships 0 B JS. The comparisons below retain the original measurements.

## Static builds

Each project generates one route per article from a single dynamic template and a separate counter page. Both tables show median elapsed time and the minimum–maximum interval of nine runs. Each series starts with an untimed build per framework. Timed runs rotate Kiem, Astro and Void through the first, second and third positions equally. Each build starts a new Node process. Output is deleted before timing and build caches are retained. The test checks the title, heading, body, CSS link and absence of scripts in every generated article after each series.

- Kiem CLI build uses paths and a page loader. The output lives under dist/client.
- Astro CLI build uses getStaticPaths and props. The output lives under dist.
- Void uses Vite build with the React plugin, static output, Node target, island pages and getPrerenderPaths. The output lives under dist/client. Its automatic 404 page is extra.
- The timer includes CLI startup, compilation, rendering and writes. Dependencies were installed and Kiem itself compiled beforehand. Standard output was discarded. This differs from the [in-process benchmark](internals.md#reproduce-the-benchmarks).

### Same DOM event handler

| Articles + counter | Kiem | Astro | Void |
| --- | ---: | ---: | ---: |
| 1 + 1 | 155 ms (153–164) | 341 ms (333–346) | 298 ms (295–315) |
| 500 + 1 | 206 ms (196–213) | 468 ms (454–498) | 397 ms (385–433) |
| 5,000 + 1 | 889 ms (854–935) | 1282 ms (1260–1338) | 1036 ms (1007–1056) |

Each article contains the following content with a different number. Frameworks may serialize this differently. The shared stylesheet is 28 B including the final newline.

```html
<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Post 0</title><link rel="stylesheet" href="/style.css"></head><body><main><h1>Post 0</h1><p>Made for the web.</p></main></body></html>
```

```css
body{font-family:system-ui}
```

The counter replaces the title and heading with Counter and the paragraph with a button and this script. Astro processes the script with its default bundler.

```html
<button type="button">Count: 0</button><script>const b=document.querySelector("button");let n=0;b.addEventListener("click",()=>{b.textContent="Count: "+ ++n});</script>
```

### Different state implementations

Kiem used data-state and data-on-click, Astro kept the same DOM script and Void hydrated a React useState island on load. This compares implementation choices. The JavaScript required for React belongs to that choice.

| Articles + counter | Kiem | Astro | Void |
| --- | ---: | ---: | ---: |
| 1 + 1 | 155 ms (154–163) | 338 ms (334–365) | 330 ms (321–349) |
| 500 + 1 | 213 ms (206–231) | 471 ms (454–486) | 426 ms (411–451) |
| 5,000 + 1 | 886 ms (862–950) | 1313 ms (1268–1335) | 1066 ms (1033–1095) |

## Browser payload

For /post-0/, Kiem and Astro emitted 268 B of HTML each and Void emitted 302 B. All included 28 B of external CSS and 0 B of script. HTML and CSS compressed separately at gzip level 9 totalled 250 B, 257 B and 272 B respectively.

The table covers a first visit to /counter/ with an empty cache. Every size is in bytes. JavaScript includes inline script text where applicable. Totals count inline code only once, inside HTML. External files are counted once each. Gzip is calculated per response body at level 9. There are no HTTP headers, connection costs or server compression thresholds in these numbers.

| Implementation | HTML | JS | External JS files | HTML + CSS + JS | Total gzip |
| --- | ---: | ---: | ---: | ---: | ---: |
| Kiem · inline | 414 | 112 | 0 | 442 | 337 |
| Astro · bundled inline | 422 | 106 | 0 | 450 | 349 |
| Void · inline | 448 | 112 | 0 | 476 | 359 |
| Kiem · data-state | 433 | 3,412 | 1 | 3,873 | 1,804 |
| Void · React island | 535 | 231,079 | 5 | 231,642 | 73,702 |

The test loaded production scripts under JSDOM, traced imported modules through Node's module loader and checked the visible count after three successive clicks. The Kiem runtime was 1,462 B gzipped. The five modules loaded for the React island were 73,302 B gzipped. An unused sixth file in the output directory was excluded. These figures do not measure browser execution speed or interaction latency.

## Server rendering

Each project rendered a separate, uncached GET /hello?name=Eli%26anN route. Each response had to contain the correct HTML-escaped greeting for that request and status 200. Production entry points were Kiem's generated Node handler, Astro's createApp().render(request) through a minimal server adapter and Void's generated Node app.fetch(request). The timer starts after Request creation and ends after reading the full HTML response body.

| Framework | Median | P95 |
| --- | ---: | ---: |
| Kiem | 14.75 µs | 21.37 µs |
| Astro | 23.42 µs | 32.75 µs |
| Void | 24.42 µs | 40.33 µs |

Each cell is the median of nine processes' corresponding percentile. Each process discarded 500 warm-up requests, then timed 5,000 requests sequentially. There were no sockets, external data, concurrency or edge deployments. This fixture uses different page code and a different Node version from the older Kiem-only benchmark.

## Fresh

Deno 2.9.10 ran locally. The Fresh 2 package was absent from the local cache and the JSR manifest for @fresh/core could not be fetched. Fresh has no measured score in this comparison. The npm package named fresh is an HTTP cache helper and was excluded.

## Individual samples

### Identical DOM handler

| Articles | Framework | Build times (ms) |
| ---: | --- | --- |
| 1 | Kiem | 153, 159, 164, 155, 153, 153, 155, 154, 156 |
| 1 | Astro | 343, 346, 345, 340, 334, 341, 341, 333, 338 |
| 1 | Void | 306, 303, 315, 296, 295, 298, 296, 296, 300 |
| 500 | Kiem | 208, 204, 213, 198, 205, 210, 206, 206, 196 |
| 500 | Astro | 469, 498, 468, 459, 462, 477, 478, 460, 454 |
| 500 | Void | 433, 414, 425, 389, 397, 413, 385, 396, 392 |
| 5000 | Kiem | 888, 878, 926, 876, 889, 935, 854, 928, 904 |
| 5000 | Astro | 1338, 1260, 1314, 1274, 1282, 1278, 1322, 1277, 1284 |
| 5000 | Void | 1056, 1010, 1056, 1036, 1007, 1014, 1025, 1056, 1043 |

### Different state implementations

| Articles | Framework | Build times (ms) |
| ---: | --- | --- |
| 1 | Kiem | 163, 156, 154, 154, 154, 155, 154, 162, 162 |
| 1 | Astro | 365, 338, 335, 336, 335, 334, 340, 357, 360 |
| 1 | Void | 349, 330, 325, 322, 321, 323, 343, 343, 344 |
| 500 | Kiem | 207, 206, 231, 211, 213, 214, 206, 215, 225 |
| 500 | Astro | 477, 466, 474, 462, 474, 469, 471, 454, 486 |
| 500 | Void | 437, 422, 451, 439, 426, 426, 411, 420, 444 |
| 5000 | Kiem | 901, 865, 889, 892, 873, 862, 950, 868, 886 |
| 5000 | Astro | 1288, 1313, 1335, 1268, 1295, 1328, 1315, 1324, 1303 |
| 5000 | Void | 1035, 1092, 1095, 1044, 1066, 1033, 1078, 1082, 1046 |

### Production server handlers

| Framework | Statistic | Per-process samples (µs) |
| --- | --- | --- |
| Kiem | median | 15.29, 14.67, 14.75, 14.75, 14.67, 14.96, 14.83, 14.54, 15.25 |
| Kiem | p95 | 22.50, 21.12, 21.33, 21.25, 21.21, 21.54, 21.96, 21.37, 22.29 |
| Astro | median | 23.67, 24.29, 23.21, 23.67, 23.08, 23.38, 23.04, 23.42, 24.75 |
| Astro | p95 | 32.29, 32.29, 32.79, 33.08, 33.25, 32.75, 32.29, 32.38, 33.67 |
| Void | median | 25.13, 24.04, 24.29, 24.17, 24.46, 24.50, 24.42, 24.17, 25.58 |
| Void | p95 | 41.79, 40.33, 40.17, 40.58, 40.62, 40.08, 40.33, 39.83, 43.04 |
