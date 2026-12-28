# Layouts & slots

Share the head, navigation and footer across pages while keeping each page in control of its content.

## [Create a layout](#shell)

Run `kiem make layout Shell`. A layout is a complete document with one default slot in the `<body>`. Replace the generated file with this shell to add an optional named slot.

```kiem src/layouts/Shell.kiem
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ props.title }} · Field notes</title>
    <slot name="head" />
  </head>
  <body>
    <nav><a href="/">Home</a></nav>
    <main><slot /></main>
  </body>
</html>
```

## [Fill a named slot](#fill)

Use the layout as the only root element of the page. A direct `<template>` child with a `slot` attribute supplies content for the named outlet. Everything else goes in the default slot.

```kiem src/pages/about.kiem
<Shell title="About">
  <template slot="head">
    <meta name="description" content="How we grow basil in Ghent.">
  </template>
  <h1>About the garden</h1>
</Shell>
```

> The `<template>` wrapper disappears from the output. Use `data-bind-title="title"` to read a title from the page loader.

## [Provide a fallback](#fallback)

A component can also have named slots. Give an outlet children to use when the caller omits it. Slot content sees the caller’s variables, while the fallback sees the component’s `props`.

```kiem src/components/Notice.kiem
<aside>
  <h2><slot name="heading">Good to know</slot></h2>
  <slot />
</aside>
```

## [Trace a shared dependency](#trace)

A layout participates in the same component graph as its pages. Each page that renders an interactive component from its layout includes that component’s bindings in its [browser module](/docs/state/#bundle).

```shell Terminal
kiem inspect /about
kiem why /about --js
kiem check /about --static --max-js 0
```

> Layouts and components share one namespace. Give every file a unique PascalCase name.
