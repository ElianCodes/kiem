# Motion, by nature

Add `data-scroll="fade-up"` to a figure. Scroll partway into the print, stop and reverse direction. This experiment builds the effect with native CSS. See the [draft RFC](../../docs/rfcs/native-motion.md) for the other presets, browser fallbacks and open questions.

From the repository root, install the project dependencies and run the following command.

```sh
npm run demo:motion
```

Open the standalone files in `examples/motion/dist/`.

- **Kiem-Motion.html** lets you switch between **Before** and **After** on the same prints. Expand **CSS for this line** for the fade in isolation or **See the generated CSS** for all six presets. The page runs with JavaScript off.
- **Kiem-Motion-Playground.html** opens the [playground](../../apps/playground/README.md) directly on the editable example. Open **Motion CSS**, replace `fade-up` with `zoom-in`, then remove the attribute. The CSS byte count updates with each edit. The editor uses JavaScript to run the compiler. This example needs none in the preview.
- **Kiem-Stack-Playground.html** opens the Ghent walk. In **Data**, add `"Portus Ganda"` after `"Patershol"`. Compare **Motion CSS** before and after the edit. The same rules handle all seven cards.

For a new project on this branch, run `kiem add motion` in its root to set `experimental.motion` in `kiem.config.json`. This example has already opted in. To build just the static demo, run `npm run build:framework` and `node examples/motion/preview.mjs`. Each build replaces the example's `dist/`.

For live editing or a closer look at the output, use the commands below.

```sh
node bin/kiem.mjs check --root examples/motion --static --links --max-js 0
node bin/kiem.mjs why / --root examples/motion --motion --source
node bin/kiem.mjs dev --root examples/motion
```

## Four experiments

1. Scroll partway into a print. Reverse direction. The first and third prints share one fade rule. The middle one scales.
2. Open **Field note** with Enter. Narrow the window and try again. A browser without intrinsic size interpolation opens it immediately.
3. Choose **Show inks** near the bottom of the window. Try Escape. Placement and motion are independent. Switch on reduced motion and repeat.
4. Scroll a few pixels into the daisy and stop. A browser supporting the experimental CSS trigger keeps animating for 350 ms. Other browsers show the finished print.

## Change one thing

In [the template](src/pages/index.kiem), change `zoom-in` to `fade-up` on the marigold. Run `why` again. Three prints now use the same rule and the zoom keyframes disappear. Put the original value back to restore the example.
